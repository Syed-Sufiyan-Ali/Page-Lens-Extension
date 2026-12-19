import { motion } from 'framer-motion';
import { ArrowUpRight, Download, Search, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { exportAuditAsMarkdown, triggerFileDownload } from '../lib/storage';
import type { AuditRecord } from '../types/audit';
import { SPRING_CRISP, toneTextClass } from './LensMotion';

type HistoryFilter = 'all' | 'strong' | 'mid' | 'critical' | 'originality';

interface HistoryViewProps {
  items: AuditRecord[];
  onOpenAudit: (item: AuditRecord) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onGoToSimulator: () => void;
  onNotify: (msg: string) => void;
}

export function HistoryView({
  items,
  onOpenAudit,
  onDeleteItem,
  onClearAll,
  onGoToSimulator,
  onNotify,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const q = query.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.targetUrl || '').toLowerCase().includes(q) ||
        item.verdictTitle.toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (filter === 'strong') return item.overallScore >= 78;
      if (filter === 'mid') return item.overallScore >= 58 && item.overallScore < 78;
      if (filter === 'critical') return item.overallScore < 58;
      if (filter === 'originality') return item.type === 'originality';
      return true;
    });
  }, [items, query, filter]);

  const filters: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'all', label: 'All Scans' },
    { id: 'strong', label: 'Strong (78+)' },
    { id: 'mid', label: 'Needs Work' },
    { id: 'critical', label: 'Critical (<58)' },
    { id: 'originality', label: 'AI Checks' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E8DDD3] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1B1918]">
            Local Audit History
          </h1>
          <p className="mt-1.5 text-sm text-[#5F5650]">
            Saved privately inside this browser with no login required ·{' '}
            <span className="font-mono tabular-nums text-[#1B1918]">{items.length}</span> scans stored
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <span className="text-xs text-[#EA580C]">Clear all scans?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                    onNotify('Cleared local history');
                  }}
                  className="rounded-md bg-[#C81E3A] px-3 py-1.5 text-xs font-semibold text-[#FAF7F4] hover:bg-[#88112F] cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-md border border-[#DECFC2] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#5F5650] hover:text-[#1B1918] cursor-pointer"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 rounded-lg border border-[#DECFC2] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5F5650] transition-colors hover:border-[#C81E3A] hover:text-[#C81E3A] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear History</span>
              </button>
            )}
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6C7B9] bg-[#FFFFFF]/70 px-6 py-16 text-center">
          <h2 className="font-display text-xl font-semibold text-[#1B1918]">
            No saved scans yet
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#5F5650]">
            Every website grade and AI originality audit you run is automatically saved right here in your browser for quick comparison and export.
          </p>
          <button
            type="button"
            onClick={onGoToSimulator}
            className="mt-5 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-[#FAF7F4] transition-colors hover:bg-[#C2410C] cursor-pointer"
          >
            Run Your First Audit
          </button>
        </div>
      ) : (
        <>
          {/* Search + Filter Controls */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#82776F]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or domain..."
                aria-label="Search audit history"
                className="w-full rounded-lg border border-[#DECFC2] bg-[#FFFFFF] py-2 pl-9 pr-3 text-sm text-[#1B1918] placeholder-[#9A8F87] focus:border-[#EA580C] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DDD3] bg-[#F3ECE5] p-0.5">
              {filters.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active ? 'text-[#FAF7F4]' : 'text-[#5F5650] hover:text-[#1B1918]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="historyFilterPill"
                        transition={SPRING_CRISP}
                        className="absolute inset-0 rounded-md bg-[#EA580C]"
                      />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Data Table */}
          <div className="overflow-x-auto rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF]">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead className="bg-[#F3ECE5]">
                <tr className="border-b border-[#E8DDD3] text-xs font-medium text-[#5F5650]">
                  <th className="px-5 py-3">Target</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3 text-right">Originality</th>
                  <th className="px-4 py-3">Scanned</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE6DD]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#82776F]">
                      No scans match your current filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[#FAF7F4]"
                    >
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => onOpenAudit(item)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-medium text-[#1B1918] group-hover:text-[#EA580C] transition-colors">
                            {item.title}
                          </div>
                          <div className="truncate text-xs text-[#82776F] max-w-[260px]">
                            {item.targetUrl || item.verdictTitle}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#5F5650]">
                        {item.type === 'full' ? 'Site Grade' : 'AI Check'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                        <span className={toneTextClass(item.overallScore)}>
                          {item.overallScore}
                        </span>
                        <span className="ml-1.5 text-xs text-[#82776F]">
                          {item.overallGrade}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        <span className={toneTextClass(item.originality.originalityScore)}>
                          {item.originality.originalityScore}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#82776F] tabular-nums whitespace-nowrap">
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
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E8DDD3] text-[#3A3430] transition-colors hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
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
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E8DDD3] text-[#3A3430] transition-colors hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            title="Delete scan"
                            aria-label={`Delete ${item.title}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E8DDD3] text-[#82776F] transition-colors hover:border-[#C81E3A] hover:text-[#C81E3A] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
