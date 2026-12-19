import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
} from 'lucide-react';
import React from 'react';
import type { AuditRecord, PillarId } from '../types/audit';
import { exportAuditAsMarkdown, triggerFileDownload } from '../lib/storage';
import { SPRING_CRISP, TiltCard, toneLabel, toneTextClass } from './LensMotion';

const PILLAR_LIST: Array<{ id: PillarId; label: string }> = [
  { id: 'uiux', label: 'UI / UX' },
  { id: 'practicality', label: 'Practicality' },
  { id: 'aesthetics', label: 'Aesthetics' },
  { id: 'performance', label: 'Performance' },
  { id: 'accessibility', label: 'Accessibility' },
];

interface PillarInspectorProps {
  audit: AuditRecord;
  selectedPillar: PillarId;
  onSelectPillar: (id: PillarId) => void;
  onExportFeedback: (msg: string) => void;
  onOpenQuickFixesAiStudio: () => void;
}

export function PillarInspector({
  audit,
  selectedPillar,
  onSelectPillar,
  onExportFeedback,
  onOpenQuickFixesAiStudio,
}: PillarInspectorProps) {
  const pillar = audit.pillars[selectedPillar];

  const handleDownloadMd = () => {
    const slug = audit.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'pagelens';
    triggerFileDownload(`${slug}-audit.md`, exportAuditAsMarkdown(audit), 'text/markdown;charset=utf-8');
    onExportFeedback('Downloaded Markdown report');
  };

  const handleDownloadJson = () => {
    const slug = audit.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'pagelens';
    triggerFileDownload(`${slug}-audit.json`, JSON.stringify(audit, null, 2), 'application/json');
    onExportFeedback('Downloaded JSON report');
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E8DDD3] pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1B1918]">
            Detailed Pillar Audit
          </h2>
          <p className="mt-1 text-sm text-[#5F5650]">
            {audit.title}
            {audit.targetUrl ? ` · ${audit.targetUrl}` : ''} ·{' '}
            {new Date(audit.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenQuickFixesAiStudio}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#C2410C] to-[#EA580C] px-3 py-2 text-xs font-semibold text-[#FAF7F4] transition-opacity hover:opacity-95 whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Quick Fixes in AI Studio</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadMd}
            className="flex items-center gap-1.5 rounded-lg border border-[#DECFC2] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#3A3430] transition-colors hover:border-[#EA580C] hover:text-[#EA580C] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export MD</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="flex items-center gap-1.5 rounded-lg border border-[#DECFC2] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#3A3430] transition-colors hover:border-[#EA580C] hover:text-[#EA580C] whitespace-nowrap cursor-pointer"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Interactive 5-Pillar Selector Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {PILLAR_LIST.map((item) => {
          const p = audit.pillars[item.id];
          const active = selectedPillar === item.id;
          return (
            <TiltCard
              key={item.id}
              selected={active}
              onClick={() => onSelectPillar(item.id)}
              className="p-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-[#5F5650]">{item.label}</span>
                <span className={`text-xs font-semibold ${toneTextClass(p.score)}`}>
                  {p.grade}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-[#1B1918]">
                  {p.score}
                </span>
                <span className="font-mono text-xs text-[#82776F]">/100</span>
              </div>
              <div className="mt-1 text-xs text-[#82776F]">{toneLabel(p.score)}</div>
            </TiltCard>
          );
        })}
      </div>

      {/* Active Pillar Evidence & Findings */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedPillar}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={SPRING_CRISP}
          className="grid gap-6 lg:grid-cols-12"
        >
          {/* Left: Summary & Measured Metrics */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-[#1B1918]">
                  {pillar.name}
                </h3>
                <span className={`font-mono text-sm font-semibold tabular-nums ${toneTextClass(pillar.score)}`}>
                  {pillar.score} · {pillar.grade}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#5F5650]">{pillar.summary}</p>
            </div>

            {pillar.metrics.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-[#E8DDD3] bg-[#FFFFFF]">
                <div className="border-b border-[#E8DDD3] bg-[#F3ECE5] px-5 py-3 text-xs font-medium text-[#5F5650]">
                  Measured Signals
                </div>
                <dl className="divide-y divide-[#EFE6DD]">
                  {pillar.metrics.map((m) => (
                    <div key={m.label} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <dt className="text-[#5F5650]">{m.label}</dt>
                      <dd className="text-right font-mono font-medium tabular-nums text-[#1B1918]">
                        {m.value}
                        {m.hint && (
                          <span className="block text-[11px] font-sans font-normal text-[#82776F]">
                            {m.hint}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          {/* Right: Concrete Findings Checklist */}
          <div className="lg:col-span-8">
            <div className="overflow-hidden rounded-xl border border-[#E8DDD3] bg-[#FFFFFF]">
              <div className="flex items-center justify-between border-b border-[#E8DDD3] bg-[#F3ECE5] px-5 py-3 text-xs font-medium text-[#5F5650]">
                <span>Audit Checks & Actionable Fixes</span>
                <span className="font-mono tabular-nums">{pillar.findings.length} checks</span>
              </div>
              <ul className="divide-y divide-[#EFE6DD]">
                {pillar.findings.map((finding, idx) => (
                  <motion.li
                    key={finding.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.045 }}
                    className="p-5 transition-colors hover:bg-[#FAF7F4]"
                  >
                    <div className="flex items-start gap-3">
                      {finding.status === 'pass' && (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                      {finding.status === 'warn' && (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" />
                      )}
                      {finding.status === 'fail' && (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E3A]" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#1B1918]">
                            {finding.title}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              finding.status === 'pass'
                                ? 'text-[#15803D]'
                                : finding.status === 'warn'
                                ? 'text-[#C2410C]'
                                : 'text-[#C81E3A]'
                            }`}
                          >
                            {finding.status === 'pass'
                              ? 'Passed'
                              : finding.status === 'warn'
                              ? 'Needs polish'
                              : 'Action required'}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed text-[#5F5650]">{finding.detail}</p>
                        <p className="text-xs leading-relaxed text-[#3A3430]">
                          <span className="font-semibold text-[#EA580C]">Recommended fix: </span>
                          {finding.fix}
                        </p>
                      </div>
                    </div>
                  </motion.li>
                ))}
              </ul>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
