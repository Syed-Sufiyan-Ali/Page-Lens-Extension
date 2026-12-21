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
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E4B50] transition-colors hover:text-[#241016] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to PageLens</span>
          </button>
          <span className="font-mono text-[11px] text-[#7A6369]">/admin/sufiyan</span>
        </div>

        <div className="rounded-2xl border border-[#E5D8CE] bg-[#FFFFFF] p-6 shadow-[0_24px_60px_-24px_rgba(59,10,22,0.22)] sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3B0A16] text-[#FBF7F2]">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-semibold text-[#241016]">
                {setupRequired ? 'Initialize Admin Access' : 'Admin Password Required'}
              </h1>
              <p className="text-xs text-[#5E4B50]">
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
                  className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 font-mono text-sm text-[#241016] focus:border-[#5C1025] focus:outline-none"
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
                className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 text-sm text-[#241016] focus:border-[#5C1025] focus:outline-none"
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
                className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 text-sm text-[#241016] focus:border-[#5C1025] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-[#DC2626]/25 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#5C1025] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#3B0A16] disabled:opacity-60 cursor-pointer"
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
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E4B50] transition-colors hover:text-[#241016] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to PageLens</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            className="rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#241016] hover:border-[#241016] cursor-pointer"
          >
            Open History
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Session Overview */}
      <section className="rounded-2xl border border-[#4A0C1C] bg-[#3B0A16] p-6 text-[#FBF7F2]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-[#6EE7B7]" />
            <div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#F3C4CE]">
                Admin Session Active · /admin/sufiyan
              </div>
              <h1 className="font-display text-2xl font-semibold">
                {session.email}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md border border-[#FBF7F2]/20 bg-[#2A0710] px-3 py-1.5 font-mono">
              org: {session.orgId}
            </span>
            <span className="rounded-md border border-[#FBF7F2]/20 bg-[#2A0710] px-3 py-1.5 font-mono">
              db: {storageBackend}
            </span>
            <span className="rounded-md border border-[#FBF7F2]/20 bg-[#2A0710] px-3 py-1.5 font-mono">
              retention: {retentionDays}d
            </span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#FBF7F2]/15 pt-4 text-xs">
          <button
            type="button"
            onClick={handleRetentionPurge}
            disabled={runningRetention}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FBF7F2] px-3.5 py-2 font-semibold text-[#3B0A16] hover:bg-[#F3ECE2] disabled:opacity-60 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{runningRetention ? 'Running cleanup...' : `Purge older than ${retentionDays}d`}</span>
          </button>
          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FBF7F2]/30 px-3.5 py-2 font-medium text-[#FBF7F2] hover:bg-[#FFFFFF]/10"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>API Health</span>
          </a>
        </div>
      </section>

      {/* Organization Audit Log */}
      <section className="overflow-x-auto rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
        <div className="flex items-center justify-between border-b border-[#E5D8CE] px-5 py-3.5">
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
            className="inline-flex items-center gap-1 text-xs font-medium text-[#5E4B50] hover:text-[#241016] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {loadingLogs ? (
          <p className="px-5 py-8 text-xs text-[#7A6369]">Loading audit events...</p>
        ) : auditLogs.length === 0 ? (
          <p className="px-5 py-8 text-xs text-[#7A6369]">No organization events recorded yet.</p>
        ) : (
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="bg-[#F3ECE2] text-[#5E4B50]">
              <tr className="border-b border-[#E5D8CE]">
                <th className="px-5 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE6]">
              {auditLogs.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#FBF7F2]">
                  <td className="px-5 py-3 font-mono font-medium text-[#241016]">{ev.action}</td>
                  <td className="px-4 py-3 text-[#4A1A26]">{ev.actor}</td>
                  <td className="px-4 py-3 text-[#5E4B50] max-w-[260px] truncate">{ev.target || '—'}</td>
                  <td className="px-5 py-3 text-right font-mono text-[#7A6369] whitespace-nowrap">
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
