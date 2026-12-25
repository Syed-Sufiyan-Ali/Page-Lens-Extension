import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FileDown,
  Gauge,
  MinusCircle,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';
import type { AuditRecord, PillarId } from '../types/audit';
import { exportAuditAsPdf } from '../lib/pdfReport';
import { exportAuditAsMarkdown, triggerFileDownload } from '../lib/storage';
import { MetricBar } from './DashboardCharts';
import { SPRING_CRISP, TiltCard, toneHex, toneLabel, toneTextClass } from './LensMotion';

const PILLAR_LIST: Array<{ id: PillarId; label: string }> = [
  { id: 'uiux', label: 'UI / UX' },
  { id: 'practicality', label: 'Practicality' },
  { id: 'aesthetics', label: 'Aesthetics' },
  { id: 'performance', label: 'Performance' },
  { id: 'accessibility', label: 'Accessibility' },
];

const SOURCE_LABELS: Record<'measured' | 'estimated' | 'mixed', { text: string; cls: string }> = {
  measured: { text: 'Measured', cls: 'text-[#059669]' },
  mixed: { text: 'Measured + DOM', cls: 'text-[#B45309]' },
  estimated: { text: 'Estimated fallback', cls: 'text-[#521B29]' },
};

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
  const sourceBadge = SOURCE_LABELS[pillar.source || 'estimated'];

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

  const handleDownloadPdf = () => {
    const filename = exportAuditAsPdf(audit);
    onExportFeedback(`Downloaded ${filename}`);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD0C2] pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Detailed Pillar Audit
          </h2>
          <p className="mt-1 text-sm text-[#5A3F47]">
            {audit.title}
            {audit.targetUrl ? ` · ${audit.targetUrl}` : ''} · Rubric v{audit.scoringVersion} ·{' '}
            {new Date(audit.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenQuickFixesAiStudio}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-3.5 py-2 text-xs font-semibold text-[#FFF9F0] shadow-[0_12px_26px_-12px_rgba(82,27,41,0.55)] transition-all hover:brightness-110 whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Quick Fixes in AI Studio</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="flex items-center gap-1.5 rounded-lg bg-[#241016] px-3 py-2 text-xs font-medium text-[#FFF9F0] transition-colors hover:bg-[#521B29] whitespace-nowrap cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadMd}
            className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-xs font-medium text-[#4A2530] transition-colors hover:border-[#521B29] hover:text-[#241016] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export MD</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 text-xs font-medium text-[#4A2530] transition-colors hover:border-[#521B29] hover:text-[#241016] whitespace-nowrap cursor-pointer"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {audit.commentarySource === 'fallback' && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#D97706]/35 bg-[#FEF3C7]/75 px-4 py-3 text-xs text-[#78350F]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
          <span>
            AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.
          </span>
        </div>
      )}

      {/* Interactive 5-Pillar Selector Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {PILLAR_LIST.map((item, idx) => {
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
                <span className="text-xs font-medium text-[#5A3F47]">{item.label}</span>
                <span className={`font-mono text-xs font-semibold ${toneTextClass(p.score)}`}>
                  {p.grade}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-[#241016]">
                  {p.score === null ? 'N/A' : p.score}
                </span>
                {p.score !== null && <span className="font-mono text-xs text-[#785B63]">/100</span>}
              </div>
              <div className="mt-2.5">
                <MetricBar value={p.score} color={toneHex(p.score)} delay={idx * 0.04} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-1 text-[11px] text-[#785B63]">
                <span>{toneLabel(p.score)}</span>
                <span className="capitalize font-mono text-[10px]">{p.source || 'est.'}</span>
              </div>
            </TiltCard>
          );
        })}
      </div>

      {/* Active Pillar Evidence, Rubric Checks & Findings */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedPillar}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={SPRING_CRISP}
          className="grid gap-6 lg:grid-cols-12"
        >
          {/* Left: Summary, Calculation Note & Measured Signals */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-xl surface-plate p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-[#241016]">
                  {pillar.name}
                </h3>
                <span className={`font-mono text-xs font-medium ${sourceBadge.cls}`}>
                  {sourceBadge.text}
                </span>
              </div>
              <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${toneTextClass(pillar.score)}`}>
                {pillar.score === null ? 'N/A · Not applicable' : `${pillar.score}/100 · Grade ${pillar.grade}`}
              </div>
              <div className="mt-3">
                <MetricBar value={pillar.score} color={toneHex(pillar.score)} />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#5A3F47]">{pillar.summary}</p>
            </div>

            {pillar.calculationNote && (
              <div className="rounded-xl surface-recessed p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#241016]">
                  <Calculator className="h-3.5 w-3.5 text-[#521B29]" />
                  <span>How this score was calculated</span>
                </div>
                <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-[#5A3F47]">
                  {pillar.calculationNote}
                </p>
              </div>
            )}

            {pillar.metrics.length > 0 && (
              <div className="overflow-hidden rounded-xl surface-plate">
                <div className="border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                  Measured Signals
                </div>
                <dl className="divide-y divide-[#EAE1D3]">
                  {pillar.metrics.map((m) => (
                    <div key={m.label} className="flex items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-[#F3EDE2]/65">
                      <dt className="text-[#5A3F47]">{m.label}</dt>
                      <dd className="text-right font-mono font-medium tabular-nums text-[#241016]">
                        {m.value}
                        {m.hint && (
                          <span className="block text-[11px] font-sans font-normal text-[#785B63]">
                            {m.hint}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* Live PageSpeed Core Web Vitals card on Performance pillar */}
            {selectedPillar === 'performance' && audit.pageSpeed && (
              <div className="overflow-hidden rounded-xl surface-plate">
                <div className="flex items-center gap-2 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                  <Gauge className="h-3.5 w-3.5 text-[#521B29]" />
                  <span>
                    PageSpeed Insights ({audit.pageSpeed.source === 'pagespeed' ? 'Live' : 'Estimated Fallback'})
                  </span>
                </div>
                <div className="space-y-3 p-4 text-xs">
                  {audit.pageSpeed.mobile && (
                    <div>
                      <div className="font-semibold text-[#241016]">
                        Mobile · Score {audit.pageSpeed.mobile.performanceScore}/100
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-[#5A3F47]">
                        LCP {(audit.pageSpeed.mobile.lcpMs / 1000).toFixed(2)}s · CLS{' '}
                        {audit.pageSpeed.mobile.cls.toFixed(3)} · {audit.pageSpeed.mobile.metricType}{' '}
                        {audit.pageSpeed.mobile.inpOrTbtMs}ms · FCP{' '}
                        {(audit.pageSpeed.mobile.fcpMs / 1000).toFixed(2)}s
                      </div>
                    </div>
                  )}
                  {audit.pageSpeed.desktop && (
                    <div className="border-t border-[#EAE1D3] pt-2.5">
                      <div className="font-semibold text-[#241016]">
                        Desktop · Score {audit.pageSpeed.desktop.performanceScore}/100
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-[#5A3F47]">
                        LCP {(audit.pageSpeed.desktop.lcpMs / 1000).toFixed(2)}s · CLS{' '}
                        {audit.pageSpeed.desktop.cls.toFixed(3)} · {audit.pageSpeed.desktop.metricType}{' '}
                        {audit.pageSpeed.desktop.inpOrTbtMs}ms · FCP{' '}
                        {(audit.pageSpeed.desktop.fcpMs / 1000).toFixed(2)}s
                      </div>
                    </div>
                  )}
                  {audit.pageSpeed.note && (
                    <p className="text-[11px] text-[#785B63]">{audit.pageSpeed.note}</p>
                  )}
                </div>
              </div>
            )}

            {/* Extension viewport screenshot preview on Aesthetics */}
            {selectedPillar === 'aesthetics' && audit.renderedMetrics?.screenshotDataUrl && (
              <div className="overflow-hidden rounded-xl surface-plate">
                <div className="border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                  Captured Viewport Screenshot
                </div>
                <img
                  src={audit.renderedMetrics.screenshotDataUrl}
                  alt={`Captured viewport screenshot of ${audit.title}`}
                  className="block w-full h-auto object-cover"
                />
              </div>
            )}
          </div>

          {/* Right: Weighted Rubric Checks + axe-core violations + Commentary Findings */}
          <div className="space-y-5 lg:col-span-8">
            {pillar.checks && pillar.checks.length > 0 && (
              <div className="overflow-hidden rounded-xl surface-plate">
                <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                  <span>Deterministic Rubric Checks</span>
                  <span className="font-mono tabular-nums text-[#521B29]">{pillar.checks.length} weighted checks</span>
                </div>
                <ul className="divide-y divide-[#EAE1D3]">
                  {pillar.checks.map((check) => (
                    <li key={check.id} className="flex items-start gap-3 px-5 py-3.5 text-sm transition-colors hover:bg-[#F3EDE2]/65">
                      {check.status === 'not-applicable' ? (
                        <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#785B63]" />
                      ) : check.passed ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                      ) : check.status === 'warn' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#BE123C]" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium text-[#241016]">{check.label}</span>
                          <span className="font-mono text-xs tabular-nums text-[#5A3F47]">
                            {check.status === 'not-applicable'
                              ? 'N/A (excluded)'
                              : `${check.pointsEarned.toFixed(1)} / ${check.weight} pts`}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#785B63]">{check.evidence}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Dedicated axe-core WCAG Violations block on Accessibility */}
            {selectedPillar === 'accessibility' &&
              audit.axeViolations &&
              audit.axeViolations.length > 0 && (
                <div className="overflow-hidden rounded-xl surface-plate">
                  <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                    <span className="flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-[#BE123C]" />
                      <span>axe-core WCAG Violations</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#BE123C]">
                      {audit.axeViolations.length} rule(s)
                    </span>
                  </div>
                  <ul className="divide-y divide-[#EAE1D3]">
                    {audit.axeViolations.map((v) => (
                      <li key={v.id} className="space-y-1.5 px-5 py-4 text-xs transition-colors hover:bg-[#F3EDE2]/65">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#241016]">
                            {v.help}{' '}
                            <span className="font-mono font-normal text-[#785B63]">({v.id})</span>
                          </span>
                          <span className="font-mono uppercase text-[#BE123C]">{v.impact}</span>
                        </div>
                        <div className="font-mono text-[11px] text-[#5A3F47]">
                          WCAG: {v.wcagTags.join(', ')}
                          {v.selectors.length > 0 ? ` · Selector: ${v.selectors.slice(0, 2).join(', ')}` : ''}
                        </div>
                        <p className="text-[#4A2530]">
                          <span className="font-semibold text-[#521B29]">Fix: </span>
                          {v.fix}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            <div className="overflow-hidden rounded-xl surface-plate">
              <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#5A3F47]">
                <span>Findings & Recommended Fixes</span>
                <span className="font-mono tabular-nums text-[#521B29]">{pillar.findings.length} notes</span>
              </div>
              <ul className="divide-y divide-[#EAE1D3]">
                {pillar.findings.map((finding, idx) => (
                  <motion.li
                    key={finding.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                    className="p-5 transition-colors hover:bg-[#F3EDE2]/65"
                  >
                    <div className="flex items-start gap-3">
                      {finding.status === 'pass' && (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                      )}
                      {finding.status === 'warn' && (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                      )}
                      {finding.status === 'fail' && (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#BE123C]" />
                      )}
                      {finding.status === 'not-applicable' && (
                        <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#785B63]" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#241016]">
                            {finding.title}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              finding.status === 'pass'
                                ? 'text-[#059669]'
                                : finding.status === 'warn'
                                  ? 'text-[#B45309]'
                                  : finding.status === 'not-applicable'
                                    ? 'text-[#785B63]'
                                    : 'text-[#BE123C]'
                            }`}
                          >
                            {finding.status === 'pass'
                              ? 'Passed'
                              : finding.status === 'warn'
                                ? 'Needs polish'
                                : finding.status === 'not-applicable'
                                  ? 'Not applicable'
                                  : 'Action required'}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed text-[#5A3F47]">{finding.detail}</p>
                        <p className="text-xs leading-relaxed text-[#4A2530]">
                          <span className="font-semibold text-[#521B29]">Recommended fix: </span>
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
