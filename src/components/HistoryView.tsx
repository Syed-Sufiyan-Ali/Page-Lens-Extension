import { motion } from 'framer-motion';
import { ArrowUpRight, Download, Info, RefreshCw, Search, ShieldCheck, Trash2, TrendingUp } from 'lucide-react';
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
import { ScoreTrendChart } from './DashboardCharts';
import { SPRING_CRISP, toneTextClass } from './LensMotion';

type HistoryFilter = 'all' | 'strong' | 'mid' | 'critical' | 'originality';

interface HistoryViewProps {
  items: StoredHistoryItem[];
  storageBackend?: 'supabase' | 'memory' | 'offline';
  retentionDays?: number;
  session?: OrgSessionInfo | null;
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

  const distinctVersions = useMemo(() => {
    const versions = new Set<string>();
    for (const item of items) {
      if (item.scoringVersion) versions.add(item.scoringVersion);
    }
    return Array.from(versions);
  }, [items]);

  const hasLegacyOrMixedVersions = useMemo(
    () =>
      distinctVersions.some((v) => v !== SCORING_VERSION) ||
      distinctVersions.length > 1,
    [distinctVersions],
  );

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
      if (filter === 'strong')
        return item.type === 'full' && item.overallScore !== null && item.overallScore >= 78;
      if (filter === 'mid')
        return (
          item.type === 'full' &&
          item.overallScore !== null &&
          item.overallScore >= 58 &&
          item.overallScore < 78
        );
      if (filter === 'critical')
        return item.type === 'full' && item.overallScore !== null && item.overallScore < 58;
      return true;
    });
  }, [items, query, filter]);

  const filters: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'all', label: 'All Scans' },
    { id: 'strong', label: 'Strong (78+)' },
    { id: 'mid', label: 'Needs Work' },
    { id: 'critical', label: 'Critical (<58)' },
    { id: 'originality', label: 'Writing Style Only' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD0C2] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#241016]">
            Audit History &amp; Trends
          </h1>
          <p className="mt-1.5 text-sm text-[#5A3F47]">
            Rubric v{SCORING_VERSION} ·{' '}
            <span className="font-mono font-semibold tabular-nums text-[#521B29]">{items.length}</span> record(s)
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
            <div className="flex items-center gap-1 rounded-lg surface-recessed p-1">
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'history'
                    ? 'bg-gradient-to-r from-[#521B29] to-[#762B3C] text-[#FFF9F0] shadow-sm'
                    : 'text-[#5A3F47] hover:text-[#241016]'
                }`}
              >
                Scans &amp; Trends
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('audit-log')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'audit-log'
                    ? 'bg-gradient-to-r from-[#521B29] to-[#762B3C] text-[#FFF9F0] shadow-sm'
                    : 'text-[#5A3F47] hover:text-[#241016]'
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
              className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-xs font-medium text-[#241016] transition-colors hover:border-[#521B29] hover:text-[#521B29] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${runningRetention ? 'animate-spin' : ''}`} />
              <span>{runningRetention ? 'Cleaning...' : 'Run Retention Cleanup'}</span>
            </button>
          )}

          {items.length > 0 && (
            <>
              {confirmClear ? (
                <>
                  <span className="text-xs font-medium text-[#BE123C]">Clear local history?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                      onNotify('Cleared local history');
                    }}
                    className="rounded-md bg-[#BE123C] px-3 py-1.5 text-xs font-semibold text-[#FFF9F0] transition-colors hover:bg-[#9F1239] cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs text-[#5A3F47] transition-colors hover:border-[#521B29] cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-xs font-medium text-[#5A3F47] transition-colors hover:border-[#BE123C] hover:text-[#BE123C] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Local</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {activeTab === 'audit-log' && session ? (
        <section className="relative overflow-x-auto rounded-2xl surface-plate">
          <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#241016]">
              <ShieldCheck className="h-4 w-4 text-[#059669]" />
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
              className="font-mono text-xs font-medium text-[#521B29] transition-colors hover:text-[#762B3C] cursor-pointer"
            >
              Refresh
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
                  <th className="px-5 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Actor</th>
                  <th className="px-4 py-2.5 font-semibold">Target</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD0C2]/70">
                {auditLogs.map((ev) => (
                  <tr key={ev.id} className="transition-colors hover:bg-[#FAF1EE]/65">
                    <td className="px-5 py-3 font-mono font-medium text-[#521B29]">{ev.action}</td>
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
      ) : (
        <>

      {/* Rubric version compatibility & comparison notice */}
      {hasLegacyOrMixedVersions && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#521B29]/20 bg-[#FFF9F0] px-4 py-3 text-xs text-[#4A2530]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
          <span>
            <strong className="font-semibold text-[#241016]">Rubric version note:</strong> Your saved history includes scans from earlier rubric version(s) ({distinctVersions.map((v) => `v${v}`).join(', ')}). Rubric <span className="font-mono font-semibold">v{SCORING_VERSION}</span> excludes non-applicable checks instead of giving partial credit, measures tap targets at 24×24 CSS px (WCAG 2.2 AA SC 2.5.8), and reports writing style signals. Score trends compare only matching rubric versions.
          </span>
        </div>
      )}

      {/* Trends panel scoped to scoringVersion */}
      {trendUrls.length > 0 && (
        <section className="relative rounded-2xl surface-plate p-5 sm:p-6 space-y-5">
          <span className="pointer-events-none absolute top-2.5 left-2.5 h-3 w-3 border-t border-l border-[#521B29]/25" />
          <span className="pointer-events-none absolute bottom-2.5 right-2.5 h-3 w-3 border-b border-r border-[#521B29]/25" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#762B3C]" />
              <h2 className="font-display text-sm font-semibold text-[#241016]">
                URL Score Trends (scoringVersion v{SCORING_VERSION} only)
              </h2>
            </div>
            <select
              value={selectedTrendUrl}
              onChange={(e) => setSelectedTrendUrl(e.target.value)}
              aria-label="Select URL for trend analytics"
              className="max-w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 font-mono text-xs text-[#241016] focus:border-[#521B29] focus:outline-none"
            >
              {trendUrls.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          {loadingTrends ? (
            <p className="text-xs text-[#785B63]">Loading trends for {selectedTrendUrl}...</p>
          ) : trends && trends.scanCount > 0 ? (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Interactive Score Trajectory */}
              <div className="rounded-xl surface-recessed p-4 lg:col-span-5">
                <ScoreTrendChart
                  data={trends.scans.slice(-12).map((pt, idx) => ({
                    step: `#${idx + 1}`,
                    score: pt.overallScore,
                    styleLabel:
                      pt.originalityScore === null ? 'Style N/A' : `Style ${pt.originalityScore}%`,
                    note: `${new Date(pt.createdAt).toLocaleString()} · Grade ${pt.overallGrade}`,
                  }))}
                  activeName={selectedTrendUrl}
                  subtitle={`${trends.scanCount} scan(s) · Delta ${formatDelta(trends.deltas.overall)} pts`}
                />
              </div>

              {/* Per-pillar deltas */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:col-span-4 content-start">
                {PILLAR_LABELS.map((p) => {
                  const d = trends.deltas[p.id];
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                    >
                      <div className="text-[11px] font-medium text-[#785B63]">{p.label}</div>
                      <div
                        className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                          d === null
                            ? 'text-[#785B63]'
                            : d > 0
                              ? 'text-[#059669]'
                              : d < 0
                                ? 'text-[#BE123C]'
                                : 'text-[#241016]'
                        }`}
                      >
                        {formatDelta(d)} pts
                      </div>
                    </div>
                  );
                })}
                <div className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                  <div className="text-[11px] font-medium text-[#785B63]">Writing style</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#521B29]">
                    {formatDelta(trends.deltas.originality)}%
                  </div>
                </div>
              </div>

              {/* Top recurring failing checks */}
              <div className="rounded-xl surface-recessed p-4 lg:col-span-3">
                <div className="font-display text-xs font-semibold text-[#241016]">
                  Top Recurring Failures
                </div>
                {trends.topRecurringFailures.length === 0 ? (
                  <p className="mt-2 text-xs text-[#785B63]">No failing checks recorded yet.</p>
                ) : (
                  <ul className="mt-2.5 space-y-2 text-xs">
                    {trends.topRecurringFailures.slice(0, 4).map((f) => (
                      <li key={`${f.pillarId}:${f.checkId}`} className="flex justify-between gap-2">
                        <span className="truncate text-[#4A2530]" title={f.label}>
                          {f.label}
                        </span>
                        <span className="font-mono font-semibold shrink-0 text-[#BE123C]">
                          {f.failCount}×
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#785B63]">
              Run at least one full v{SCORING_VERSION} scan against this URL to populate trend deltas.
            </p>
          )}
        </section>
      )}

      {items.length === 0 ? (
        <div className="relative flex flex-col items-center justify-center rounded-2xl surface-plate border-dashed px-6 py-16 text-center">
          <span className="pointer-events-none absolute top-3 left-3 h-3 w-3 border-t border-l border-[#521B29]/25" />
          <span className="pointer-events-none absolute bottom-3 right-3 h-3 w-3 border-b border-r border-[#521B29]/25" />
          <h2 className="font-display text-xl font-semibold text-[#241016]">
            No saved scans yet
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#5A3F47]">
            Every full website grade and originality-only check you run (via the web app or Chrome extension) merges here automatically.
          </p>
          <button
            type="button"
            onClick={onGoToSimulator}
            className="mt-5 rounded-lg bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] px-5 py-2.5 text-sm font-semibold text-[#FFF9F0] shadow-[0_10px_24px_-10px_rgba(82,27,41,0.7)] transition-opacity hover:opacity-95 cursor-pointer"
          >
            Run Your First Audit
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#785B63]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or domain..."
                aria-label="Search audit history"
                className="w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] py-2 pl-9 pr-3 text-sm text-[#241016] placeholder-[#785B63] focus:border-[#521B29] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg surface-recessed p-1">
              {filters.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active ? 'text-[#FFF9F0]' : 'text-[#5A3F47] hover:text-[#241016]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="historyFilterPill"
                        transition={SPRING_CRISP}
                        className="absolute inset-0 rounded-md bg-gradient-to-r from-[#521B29] to-[#762B3C] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl surface-plate">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="bg-[#EAE1D3]/80">
                <tr className="border-b border-[#DDD0C2] text-xs font-semibold text-[#5A3F47]">
                  <th className="px-5 py-3">Target</th>
                  <th className="px-4 py-3">Type / Source</th>
                  <th className="px-4 py-3 text-right">Site Score</th>
                  <th className="px-4 py-3 text-right">Style Score</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Scanned</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD0C2]/70">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#785B63]">
                      No scans match your current filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => {
                    const isFull = item.type === 'full';
                    const subtitle = isFull ? item.verdictTitle : item.originality.verdict;
                    return (
                      <tr key={item.id} className="transition-colors hover:bg-[#FAF1EE]/65">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => onOpenAudit(item)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-medium text-[#241016] group-hover:text-[#521B29] transition-colors">
                              {item.title}
                            </div>
                            <div className="truncate text-xs text-[#785B63] max-w-[260px]">
                              {item.targetUrl || subtitle}
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#5A3F47]">
                          {isFull ? 'Site Grade' : 'Writing Style'}
                          {item.source === 'extension' ? ' · Ext' : ''}
                          {item.source === 'batch' ? ' · Batch' : ''}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                          {isFull ? (
                            item.overallScore === null ? (
                              <span className="text-xs text-[#785B63]">N/A</span>
                            ) : (
                              <>
                                <span className={toneTextClass(item.overallScore)}>
                                  {item.overallScore}
                                </span>
                                <span className="ml-1.5 text-xs text-[#785B63]">
                                  {item.overallGrade}
                                </span>
                              </>
                            )
                          ) : (
                            <span className="text-xs font-normal text-[#785B63]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          <span className={toneTextClass(item.originality.originalityScore)}>
                            {item.originality.originalityScore === null
                              ? 'N/A'
                              : `${item.originality.originalityScore}%`}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#785B63]">
                          v{item.scoringVersion}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#785B63] tabular-nums whitespace-nowrap">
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
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#DDD0C2] bg-[#FFF9F0] text-[#521B29] transition-colors hover:border-[#521B29] cursor-pointer"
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
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#DDD0C2] bg-[#FFF9F0] text-[#521B29] transition-colors hover:border-[#521B29] cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.id)}
                              title="Delete scan"
                              aria-label={`Delete ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#DDD0C2] bg-[#FFF9F0] text-[#785B63] transition-colors hover:border-[#BE123C] hover:text-[#BE123C] cursor-pointer"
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
