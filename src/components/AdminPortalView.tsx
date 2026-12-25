import {
  Activity,
  ArrowLeft,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { loginOrg, logoutOrg, setupOrgAdmin } from '../lib/auth';
import type { OrgSessionInfo } from '../lib/auth';
import { fetchAuditLogs, triggerRetentionCleanup } from '../lib/storage';
import type { ClientAuditLogEntry } from '../lib/storage';

interface AdminPortalViewProps {
  session: OrgSessionInfo | null;
  setupRequired: boolean;
  storageBackend: 'supabase' | 'memory' | 'offline';
  retentionDays: number;
  onAuthenticated: (session: OrgSessionInfo) => void;
  onSignedOut: () => void;
  onBackHome: () => void;
  onOpenHistory: () => void;
  onNotify: (msg: string) => void;
}

export function AdminPortalView({
  session,
  setupRequired,
  storageBackend,
  retentionDays,
  onAuthenticated,
  onSignedOut,
  onBackHome,
  onOpenHistory,
  onNotify,
}: AdminPortalViewProps) {
  const [orgId, setOrgId] = useState('default');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [auditLogs, setAuditLogs] = useState<ClientAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [runningRetention, setRunningRetention] = useState(false);

  useEffect(() => {
    if (!session) {
      setAuditLogs([]);
      return;
    }
    let cancelled = false;
    setLoadingLogs(true);
    fetchAuditLogs(60).then(({ items }) => {
      if (!cancelled) {
        setAuditLogs(items);
        setLoadingLogs(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (setupRequired) {
        const created = await setupOrgAdmin({
          orgId: orgId.trim() || 'default',
          email: email.trim(),
          password,
        });
        setPassword('');
        onAuthenticated(created);
      } else {
        const signedIn = await loginOrg({
          email: email.trim(),
          password,
        });
        setPassword('');
        onAuthenticated(signedIn);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid password or credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    try {
      await logoutOrg();
      onSignedOut();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetentionPurge = async () => {
    setRunningRetention(true);
    try {
      const res = await triggerRetentionCleanup(retentionDays);
      onNotify(`Retention check complete: purged ${res.deletedCount} expired record(s).`);
      const { items } = await fetchAuditLogs(60);
      setAuditLogs(items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Retention purge failed.');
    } finally {
      setRunningRetention(false);
    }
  };

  if (!session) {
    return (
      <div className="mx-auto max-w-[460px] py-8">
        <div className="mb-5 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A3F47] transition-colors hover:text-[#521B29] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to PageLens</span>
          </button>
          <span className="font-mono text-[11px] text-[#785B63]">/admin/sufiyan</span>
        </div>

        <div className="rounded-2xl surface-plate p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#521B29] to-[#762B3C] text-[#FFF9F0] shadow-sm">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-semibold text-[#241016]">
                {setupRequired ? 'Initialize Admin Access' : 'Admin Password Required'}
              </h1>
              <p className="text-xs text-[#5A3F47]">
                {setupRequired
                  ? 'Set up the primary admin password once to lock workspace controls.'
                  : 'Enter your admin credentials to unlock organization controls.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {setupRequired && (
              <div>
                <label className="block text-xs font-medium text-[#241016]" htmlFor="sufiyan-org-id">
                  Organization ID
                </label>
                <input
                  id="sufiyan-org-id"
                  type="text"
                  required
                  value={orgId}
                  onChange={(e) => setOrgId(e.target.value)}
                  placeholder="default"
                  className="mt-1 w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 font-mono text-sm text-[#241016] focus:border-[#521B29] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#241016]" htmlFor="sufiyan-admin-email">
                Admin Email
              </label>
              <input
                id="sufiyan-admin-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@pagelens.app"
                className="mt-1 w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-sm text-[#241016] focus:border-[#521B29] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#241016]" htmlFor="sufiyan-admin-password">
                Password
              </label>
              <input
                id="sufiyan-admin-password"
                type="password"
                required
                autoFocus
                minLength={setupRequired ? 12 : 1}
                autoComplete={setupRequired ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={setupRequired ? 'Create password (min 12 characters)' : 'Enter admin password'}
                className="mt-1 w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-sm text-[#241016] focus:border-[#521B29] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-[#BE123C]/25 bg-[#FFF5F6] px-3 py-2 text-xs text-[#BE123C]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-4 py-2.5 text-sm font-semibold text-[#FFF9F0] shadow-[0_12px_24px_-12px_rgba(82,27,41,0.5)] transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? setupRequired
                  ? 'Creating admin...'
                  : 'Verifying password...'
                : setupRequired
                  ? 'Create Admin & Unlock'
                  : 'Unlock Admin'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1040px] space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A3F47] transition-colors hover:text-[#521B29] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to PageLens</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-medium text-[#241016] hover:border-[#521B29] cursor-pointer"
          >
            Open History
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#BE123C]/30 bg-[#FFF5F6] px-3 py-1.5 text-xs font-semibold text-[#BE123C] hover:bg-[#FEE2E2] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Session Overview */}
      <section className="rounded-2xl surface-burgundy p-6 text-[#FFF9F0]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-[#6EE7B7]" />
            <div>
              <div className="font-mono text-xs text-[#EEDEE2]">
                Admin Session Active · /admin/sufiyan
              </div>
              <h1 className="font-display text-2xl font-semibold">
                {session.email}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#EEDEE2]">
            <span>org: {session.orgId}</span>
            <span className="text-[#EEDEE2]/40">·</span>
            <span>db: {storageBackend}</span>
            <span className="text-[#EEDEE2]/40">·</span>
            <span>retention: {retentionDays}d</span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#FFF9F0]/15 pt-4 text-xs">
          <button
            type="button"
            onClick={handleRetentionPurge}
            disabled={runningRetention}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFF9F0] px-3.5 py-2 font-semibold text-[#521B29] hover:bg-[#F3EDE2] disabled:opacity-60 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{runningRetention ? 'Running cleanup...' : `Purge older than ${retentionDays}d`}</span>
          </button>
          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FFF9F0]/30 px-3.5 py-2 font-medium text-[#FFF9F0] hover:bg-[#FFF9F0]/10"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>API Health</span>
          </a>
        </div>
      </section>

      {/* Organization Audit Log */}
      <section className="overflow-x-auto rounded-2xl surface-plate">
        <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#241016]">
            <ShieldCheck className="h-4 w-4 text-[#059669]" />
            <span>Organization Audit Log ({session.orgId})</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoadingLogs(true);
              fetchAuditLogs(60).then(({ items }) => {
                setAuditLogs(items);
                setLoadingLogs(false);
              });
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#5A3F47] hover:text-[#521B29] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {loadingLogs ? (
          <p className="px-5 py-8 text-xs text-[#785B63]">Loading audit events...</p>
        ) : auditLogs.length === 0 ? (
          <p className="px-5 py-8 text-xs text-[#785B63]">No organization events recorded yet.</p>
        ) : (
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="bg-[#EAE1D3]/55 text-[#5A3F47]">
              <tr className="border-b border-[#DDD0C2]">
                <th className="px-5 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE1D3]">
              {auditLogs.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#F3EDE2]/65">
                  <td className="px-5 py-3 font-mono font-medium text-[#241016]">{ev.action}</td>
                  <td className="px-4 py-3 text-[#4A2530]">{ev.actor}</td>
                  <td className="px-4 py-3 text-[#5A3F47] max-w-[260px] truncate">{ev.target || '—'}</td>
                  <td className="px-5 py-3 text-right font-mono text-[#785B63] whitespace-nowrap">
                    {new Date(ev.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
