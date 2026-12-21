import { motion } from 'framer-motion';
import { ArrowUpRight, Download, Lock, RefreshCw, Search, ShieldCheck, Trash2, TrendingUp } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { OrgSessionInfo } from '../lib/auth';
import {
  exportAuditAsMarkdown,
  fetchAuditLogs,
  fetchTrendsForUrl,
  triggerFileDownload,
  triggerRetentionCleanup,
} from '../lib/storage';
import type { ClientAuditLogEntry, StoredHistoryItem } from '../lib/storage';
import type { PillarId, TrendsResponse } from '../types/audit';
import { SCORING_VERSION } from '../types/audit';
import { SPRING_CRISP, toneTextClass } from './LensMotion';

type HistoryFilter = 'all' | 'strong' | 'mid' | 'critical' | 'originality';

interface HistoryViewProps {
  items: StoredHistoryItem[];
  storageBackend?: 'supabase' | 'memory' | 'offline';
  retentionDays?: number;
  session?: OrgSessionInfo | null;
  setupRequired?: boolean;
  onOpenAuth?: () => void;
  onRefreshHistory?: () => void;
  onOpenAudit: (item: StoredHistoryItem) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onGoToSimulator: () => void;
  onNotify: (msg: string) => void;
}

const PILLAR_LABELS: Array<{ id: PillarId; label: string }> = [
  { id: 'uiux', label: 'UI/UX' },
  { id: 'practicality', label: 'Practicality' },
  { id: 'aesthetics', label: 'Aesthetics' },
  { id: 'performance', label: 'Performance' },
  { id: 'accessibility', label: 'Accessibility' },
];

function formatDelta(val: number | null): string {
  if (val === null) return '—';
  if (val > 0) return `+${val}`;
  return `${val}`;
}

export function HistoryView({
  items,
  storageBackend = 'offline',
  retentionDays = 90,
  session = null,
  setupRequired = false,
  onOpenAuth,
  onRefreshHistory,
  onOpenAudit,
  onDeleteItem,
  onClearAll,
  onGoToSimulator,
  onNotify,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [activeTab, setActiveTab] = useState<'history' | 'audit-log'>('history');
  const [auditLogs, setAuditLogs] = useState<ClientAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [runningRetention, setRunningRetention] = useState(false);

  const trendUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const item of items) {
      if (item.type === 'full' && item.targetUrl && item.scoringVersion === SCORING_VERSION) {
        urls.add(item.targetUrl);
      }
    }
    return Array.from(urls);
  }, [items]);

  const [selectedTrendUrl, setSelectedTrendUrl] = useState<string>('');
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [loadingTrends, setLoadingTrends] = useState(false);

  useEffect(() => {
    if (!selectedTrendUrl && trendUrls.length > 0) {
      setSelectedTrendUrl(trendUrls[0]);
    }
  }, [trendUrls, selectedTrendUrl]);

  useEffect(() => {
    if (!selectedTrendUrl || !session) {
      setTrends(null);
      return;
    }
    let cancelled = false;
    setLoadingTrends(true);
    fetchTrendsForUrl(selectedTrendUrl, SCORING_VERSION).then((data) => {
      if (!cancelled) {
        setTrends(data);
        setLoadingTrends(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTrendUrl, session]);

  useEffect(() => {
    if (activeTab !== 'audit-log' || !session) return;
    let cancelled = false;
    setLoadingLogs(true);
    fetchAuditLogs(60).then(({ items: logItems }) => {
      if (!cancelled) {
        setAuditLogs(logItems);
        setLoadingLogs(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, session]);

  const handleRetentionPurge = async () => {
    setRunningRetention(true);
    try {
      const result = await triggerRetentionCleanup(retentionDays);
      onNotify(
        `Retention check complete — ${result.deletedCount} expired record(s) removed (>${result.retentionDays} days).`,
      );
      onRefreshHistory?.();
      if (activeTab === 'audit-log') {
        const refreshed = await fetchAuditLogs(60);
        setAuditLogs(refreshed.items);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Retention cleanup failed.');
    } finally {
      setRunningRetention(false);
    }
  };

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const q = query.trim().toLowerCase();
      const subtitle =
        item.type === 'full' ? item.verdictTitle : item.originality.verdict;
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.targetUrl || '').toLowerCase().includes(q) ||
        subtitle.toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (filter === 'originality') return item.type === 'originality';
      if (filter === 'strong') return item.type === 'full' && item.overallScore >= 78;
      if (filter === 'mid')
        return item.type === 'full' && item.overallScore >= 58 && item.overallScore < 78;
      if (filter === 'critical') return item.type === 'full' && item.overallScore < 58;
      return true;
    });
  }, [items, query, filter]);

  const filters: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'all', label: 'All Scans' },
    { id: 'strong', label: 'Strong (78+)' },
    { id: 'mid', label: 'Needs Work' },
    { id: 'critical', label: 'Critical (<58)' },
    { id: 'originality', label: 'Originality Only' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5D8CE] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#241016]">
            Audit History & Trends
          </h1>
          <p className="mt-1.5 text-sm text-[#5E4B50]">
            Rubric v{SCORING_VERSION} ·{' '}
            <span className="font-mono tabular-nums text-[#241016]">{items.length}</span> record(s)
            {storageBackend === 'supabase'
              ? ` · Org ${session?.orgId || ''} (Supabase)`
              : storageBackend === 'memory'
                ? ` · Org ${session?.orgId || ''} (server memory)`
                : ' · Local browser cache'}
            {session ? ` · Retention ${retentionDays}d` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session && (
            <div className="flex items-center gap-1 rounded-lg border border-[#E5D8CE] bg-[#F3ECE2] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  activeTab === 'history' ? 'bg-[#241016] text-[#FFFFFF]' : 'text-[#5E4B50]'
                }`}
              >
                Scans &amp; Trends
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('audit-log')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  activeTab === 'audit-log' ? 'bg-[#241016] text-[#FFFFFF]' : 'text-[#5E4B50]'
                }`}
              >
                Audit Log
              </button>
            </div>
          )}

          {session?.role === 'admin' && (
            <button
              type="button"
              onClick={handleRetentionPurge}
              disabled={runningRetention}
              className="flex items-center gap-1.5 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#241016] transition-colors hover:border-[#241016] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${runningRetention ? 'animate-spin' : ''}`} />
              <span>{runningRetention ? 'Cleaning...' : 'Run Retention Cleanup'}</span>
            </button>
          )}

          {items.length > 0 && (
            <>
              {confirmClear ? (
                <>
                  <span className="text-xs text-[#B42318]">Clear local history?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                      onNotify('Cleared local history');
                    }}
                    className="rounded-md bg-[#B42318] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-md border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#5E4B50] cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5E4B50] transition-colors hover:border-[#B42318] hover:text-[#B42318] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Local</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Organization sign-in prompt when not signed in */}
      {!session && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#F0D6BE] bg-[#FFF9F2] px-5 py-4">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#5C1025]" />
            <div>
              <div className="text-sm font-semibold text-[#241016]">
                {setupRequired
                  ? 'Initialize your organization workspace'
                  : 'Sign in to sync organization history, trends & audit logs'}
              </div>
              <p className="mt-0.5 text-xs text-[#5E4B50]">
                {setupRequired
                  ? 'Create the first admin account once to lock server history, trend deltas, and retention cleanup behind per-org access control.'
                  : 'Server history and trends are protected per organization. Without signing in, scans stay only in this browser.'}
              </p>
            </div>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-[#241016] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#4A1A26] whitespace-nowrap cursor-pointer"
            >
              {setupRequired ? 'Set Up Admin' : 'Sign In'}
            </button>
          )}
        </section>
      )}

      {activeTab === 'audit-log' && session ? (
        <section className="overflow-x-auto rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
          <div className="flex items-center justify-between border-b border-[#E5D8CE] px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#241016]">
              <ShieldCheck className="h-4 w-4 text-[#1A6A4A]" />
              <span>Organization Audit Log ({session.orgId})</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setLoadingLogs(true);
                fetchAuditLogs(60).then(({ items: logItems }) => {
                  setAuditLogs(logItems);
                  setLoadingLogs(false);
                });
              }}
              className="text-xs font-medium text-[#5E4B50] hover:text-[#241016] cursor-pointer"
            >
              Refresh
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
      ) : (
        <>

      {/* Trends panel scoped to scoringVersion */}
      {trendUrls.length > 0 && (
        <section className="rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#5C1025]" />
              <h2 className="text-sm font-semibold text-[#241016]">
                URL Score Trends (scoringVersion v{SCORING_VERSION} only)
              </h2>
            </div>
            <select
              value={selectedTrendUrl}
              onChange={(e) => setSelectedTrendUrl(e.target.value)}
              aria-label="Select URL for trend analytics"
              className="max-w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-1.5 font-mono text-xs text-[#241016] focus:border-[#241016] focus:outline-none"
            >
              {trendUrls.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          {loadingTrends ? (
            <p className="text-xs text-[#7A6369]">Loading trends for {selectedTrendUrl}...</p>
          ) : trends && trends.scanCount > 0 ? (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Score timeline bars */}
              <div className="space-y-3 lg:col-span-5">
                <div className="flex items-baseline justify-between text-xs text-[#5E4B50]">
                  <span>Overall score across {trends.scanCount} scan(s)</span>
                  <span className="font-mono font-semibold text-[#241016]">
                    Delta: {formatDelta(trends.deltas.overall)}
                  </span>
                </div>
                <div className="flex h-24 items-end gap-2 rounded-lg border border-[#E5D8CE] bg-[#FBF7F2] p-3">
                  {trends.scans.slice(-12).map((pt) => (
                    <div key={pt.auditId} className="flex flex-1 flex-col items-center gap-1">
                      <span className="font-mono text-[10px] text-[#5E4B50]">
                        {pt.overallScore}
                      </span>
                      <div
                        className="w-full rounded-t bg-[#241016]"
                        style={{ height: `${Math.max(8, Math.round(pt.overallScore * 0.56))}px` }}
                        title={`${new Date(pt.createdAt).toLocaleString()} — ${pt.overallScore}/100`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Per-pillar deltas */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:col-span-4">
                {PILLAR_LABELS.map((p) => {
                  const d = trends.deltas[p.id];
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg border border-[#E5D8CE] bg-[#FBF7F2] px-3 py-2.5"
                    >
                      <div className="text-[11px] text-[#7A6369]">{p.label}</div>
                      <div
                        className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                          d === null
                            ? 'text-[#7A6369]'
                            : d > 0
                              ? 'text-[#059669]'
                              : d < 0
                                ? 'text-[#B42318]'
                                : 'text-[#241016]'
                        }`}
                      >
                        {formatDelta(d)} pts
                      </div>
                    </div>
                  );
                })}
                <div className="rounded-lg border border-[#E5D8CE] bg-[#FBF7F2] px-3 py-2.5">
                  <div className="text-[11px] text-[#7A6369]">Originality</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#241016]">
                    {formatDelta(trends.deltas.originality)}%
                  </div>
                </div>
              </div>

              {/* Top recurring failing checks */}
              <div className="rounded-lg border border-[#E5D8CE] bg-[#FBF7F2] p-3 lg:col-span-3">
                <div className="text-xs font-semibold text-[#241016]">Top Recurring Failures</div>
                {trends.topRecurringFailures.length === 0 ? (
                  <p className="mt-2 text-xs text-[#7A6369]">No failing checks recorded yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {trends.topRecurringFailures.slice(0, 4).map((f) => (
                      <li key={`${f.pillarId}:${f.checkId}`} className="flex justify-between gap-2">
                        <span className="truncate text-[#4A1A26]" title={f.label}>
                          {f.label}
                        </span>
                        <span className="font-mono shrink-0 text-[#B42318]">{f.failCount}×</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#7A6369]">
              Run at least one full v{SCORING_VERSION} scan against this URL to populate trend deltas.
            </p>
          )}
        </section>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D6C2B8] bg-[#FFFFFF] px-6 py-16 text-center">
          <h2 className="font-display text-xl font-semibold text-[#241016]">
            No saved scans yet
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#5E4B50]">
            Every full website grade and originality-only check you run (via the web app or Chrome extension) merges here automatically.
          </p>
          <button
            type="button"
            onClick={onGoToSimulator}
            className="mt-5 rounded-lg bg-[#241016] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] cursor-pointer"
          >
            Run Your First Audit
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6369]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or domain..."
                aria-label="Search audit history"
                className="w-full rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] py-2 pl-9 pr-3 text-sm text-[#241016] placeholder-[#948E86] focus:border-[#241016] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E5D8CE] bg-[#F3ECE2] p-0.5">
              {filters.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active ? 'text-[#FFFFFF]' : 'text-[#5E4B50] hover:text-[#241016]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="historyFilterPill"
                        transition={SPRING_CRISP}
                        className="absolute inset-0 rounded-md bg-[#241016]"
                      />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="bg-[#F3ECE2]">
                <tr className="border-b border-[#E5D8CE] text-xs font-medium text-[#5E4B50]">
                  <th className="px-5 py-3">Target</th>
                  <th className="px-4 py-3">Type / Source</th>
                  <th className="px-4 py-3 text-right">Site Score</th>
                  <th className="px-4 py-3 text-right">Originality</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Scanned</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#7A6369]">
                      No scans match your current filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => {
                    const isFull = item.type === 'full';
                    const subtitle = isFull ? item.verdictTitle : item.originality.verdict;
                    return (
                      <tr key={item.id} className="transition-colors hover:bg-[#FBF7F2]">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => onOpenAudit(item)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-medium text-[#241016] group-hover:text-[#5C1025] transition-colors">
                              {item.title}
                            </div>
                            <div className="truncate text-xs text-[#7A6369] max-w-[260px]">
                              {item.targetUrl || subtitle}
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#5E4B50]">
                          {isFull ? 'Site Grade' : 'Originality Only'}
                          {item.source === 'extension' ? ' · Ext' : ''}
                          {item.source === 'batch' ? ' · Batch' : ''}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                          {isFull ? (
                            <>
                              <span className={toneTextClass(item.overallScore)}>
                                {item.overallScore}
                              </span>
                              <span className="ml-1.5 text-xs text-[#7A6369]">
                                {item.overallGrade}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs font-normal text-[#7A6369]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          <span className={toneTextClass(item.originality.originalityScore)}>
                            {item.originality.originalityScore}%
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#7A6369]">
                          v{item.scoringVersion}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#7A6369] tabular-nums whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenAudit(item)}
                              title="Reopen report"
                              aria-label={`Reopen ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5D8CE] text-[#4A1A26] transition-colors hover:border-[#241016] cursor-pointer"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const slug =
                                  item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) ||
                                  'pagelens';
                                triggerFileDownload(
                                  `${slug}.md`,
                                  exportAuditAsMarkdown(item),
                                  'text/markdown;charset=utf-8',
                                );
                                onNotify('Exported Markdown report');
                              }}
                              title="Download Markdown report"
                              aria-label={`Export ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5D8CE] text-[#4A1A26] transition-colors hover:border-[#241016] cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.id)}
                              title="Delete scan"
                              aria-label={`Delete ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5D8CE] text-[#7A6369] transition-colors hover:border-[#B42318] hover:text-[#B42318] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
        </>
      )}
    </div>
  );
}
