import { motion } from 'framer-motion';
import { AlertTriangle, ArrowUpRight, Compass, Layers, Sparkles } from 'lucide-react';
import React, { useMemo } from 'react';
import type { StoredHistoryItem } from '../lib/storage';
import type { AuditRecord, PillarId } from '../types/audit';
import {
  CoverageScoreGauge,
  type HistoryPoint,
  PillarRadarChart,
  type RadarPillarAxis,
  ScoreTrendChart,
} from './DashboardCharts';
import { EASE_EDITORIAL, toneTextClass } from './LensMotion';

interface AnalyticsHudStageProps {
  audit: AuditRecord;
  history: StoredHistoryItem[];
  selectedPillar: PillarId;
  onSelectPillar: (id: PillarId) => void;
  onOpenOriginality: () => void;
  onOpenQuickFixes: () => void;
}

export const AnalyticsHudStage: React.FC<AnalyticsHudStageProps> = ({
  audit,
  history,
  selectedPillar,
  onSelectPillar,
  onOpenOriginality,
  onOpenQuickFixes,
}) => {
  const radarAxes: RadarPillarAxis[] = useMemo(
    () => [
      { id: 'uiux', label: 'UI / UX', short: 'UX', score: audit.pillars.uiux.score },
      { id: 'practicality', label: 'Practicality', short: 'PR', score: audit.pillars.practicality.score },
      { id: 'aesthetics', label: 'Aesthetics', short: 'AE', score: audit.pillars.aesthetics.score },
      { id: 'performance', label: 'Performance', short: 'PF', score: audit.pillars.performance.score },
      { id: 'accessibility', label: 'Accessibility', short: 'A11Y', score: audit.pillars.accessibility.score },
    ],
    [audit],
  );

  // Calculate transparent potential gain based on failing/warning check gaps (ignoring N/A checks)
  const { potentialGain, trajectoryData, trajectorySubtitle } = useMemo(() => {
    const allPillars = Object.values(audit.pillars);
    const totalChecksGap = allPillars.reduce((acc, p) => {
      if (!p.checks) return acc;
      return (
        acc +
        p.checks.reduce(
          (cAcc, c) =>
            c.status === 'not-applicable' ? cAcc : cAcc + Math.max(0, c.weight - c.pointsEarned),
          0,
        )
      );
    }, 0);
    const baseOverall = audit.overallScore ?? 0;
    const estimatedRecoverable =
      audit.overallScore === null
        ? 0
        : totalChecksGap > 0
          ? Math.min(Math.max(0, 96 - baseOverall), Math.round(totalChecksGap * 0.16))
          : Math.max(0, 92 - baseOverall);

    // Prefer real matching history scans (with same rubric version and non-null scores)
    const matchingHistory = history
      .filter((item): item is AuditRecord => {
        if (item.type !== 'full' || item.overallScore === null) return false;
        if (item.scoringVersion !== audit.scoringVersion) return false;
        if (audit.targetUrl && item.targetUrl) {
          return item.targetUrl === audit.targetUrl;
        }
        return item.title === audit.title;
      })
      .slice(0, 6)
      .reverse();

    if (matchingHistory.length >= 2) {
      const pts: HistoryPoint[] = matchingHistory.map((item, idx) => ({
        step: `Scan ${idx + 1}`,
        score: item.overallScore,
        styleLabel:
          item.originality.originalityScore !== null
            ? `Style ${item.originality.originalityScore}/100`
            : 'Style N/A',
        note: `${item.overallGrade} · ${new Date(item.createdAt).toLocaleDateString()}`,
      }));
      const delta = (pts[pts.length - 1].score ?? 0) - (pts[0].score ?? 0);
      return {
        potentialGain: estimatedRecoverable,
        trajectoryData: pts,
        trajectorySubtitle: `${matchingHistory.length} saved scans (v${audit.scoringVersion}) · ${delta >= 0 ? `+${delta}` : delta} pts net change`,
      };
    }

    // Build fix-step projection from current score + highest-leverage applicable pillars
    const applicablePillars = allPillars.filter((p) => typeof p.score === 'number');
    const sortedWeakest = [...applicablePillars].sort((a, b) => (a.score ?? 100) - (b.score ?? 100));
    const step1Gain = Math.round(estimatedRecoverable * 0.35);
    const step2Gain = Math.round(estimatedRecoverable * 0.7);
    const targetScore = audit.overallScore === null ? null : Math.min(98, baseOverall + estimatedRecoverable);
    const styleLabel =
      audit.originality.originalityScore !== null
        ? `Style ${audit.originality.originalityScore}/100`
        : 'Style N/A';

    const pts: HistoryPoint[] = [
      {
        step: 'Current',
        score: audit.overallScore,
        styleLabel,
        note: `${audit.verdictTitle}`,
      },
      {
        step: sortedWeakest[0]?.shortName || 'Fix #1',
        score: audit.overallScore === null ? null : Math.min(98, baseOverall + step1Gain),
        styleLabel,
        note: `Address ${sortedWeakest[0]?.name || 'weakest pillar'} gaps`,
      },
      {
        step: sortedWeakest[1]?.shortName || 'Fix #2',
        score: audit.overallScore === null ? null : Math.min(98, baseOverall + step2Gain),
        styleLabel,
        note: `Refine ${sortedWeakest[1]?.name || 'secondary pillar'} checks`,
      },
      {
        step: 'Target',
        score: targetScore,
        styleLabel,
        note:
          targetScore === null
            ? 'No applicable rubric checks to project'
            : `+${Math.max(0, targetScore - baseOverall)} pts projected with quick fixes`,
      },
    ];

    return {
      potentialGain: estimatedRecoverable,
      trajectoryData: pts,
      trajectorySubtitle:
        targetScore === null
          ? 'No applicable rubric checks available for projection'
          : `Fix roadmap projection · up to +${Math.max(0, targetScore - baseOverall)} pts available`,
    };
  }, [audit, history]);

  const sortedByScore = useMemo(() => {
    const valid = radarAxes.filter(
      (a): a is RadarPillarAxis & { score: number } => typeof a.score === 'number',
    );
    return (valid.length > 0 ? valid : radarAxes).sort(
      (a, b) => (b.score ?? -1) - (a.score ?? -1),
    );
  }, [radarAxes]);
  const strongest = sortedByScore[0];
  const weakest = sortedByScore[sortedByScore.length - 1];
  const activePillar = audit.pillars[selectedPillar];

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: EASE_EDITORIAL }}
      className="space-y-4"
      aria-label="Holographic Analytics HUD"
    >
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

      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        {/* Panel 1: Composite Intelligence Core (Deep Burgundy 3D Slab) */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl surface-burgundy p-6 text-[#FFF9F0] lg:col-span-4">
          {/* Technical corner HUD markers */}
          <span aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-3 w-3 border-l border-t border-[#FFF9F0]/30" />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-3 h-3 w-3 border-r border-t border-[#FFF9F0]/30" />
          <span aria-hidden="true" className="pointer-events-none absolute left-3 bottom-3 h-3 w-3 border-l border-b border-[#FFF9F0]/30" />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 bottom-3 h-3 w-3 border-r border-b border-[#FFF9F0]/30" />

          <div className="flex items-center justify-between gap-2 text-xs text-[#F3EDE2]/80">
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Layers className="h-3.5 w-3.5 text-[#F4CBD5]" />
              <span>Composite Intelligence</span>
            </span>
            <span className="font-mono text-[11px] text-[#F4CBD5]">
              v{audit.scoringVersion}
            </span>
          </div>

          <div className="my-4">
            <CoverageScoreGauge
              score={audit.overallScore}
              grade={audit.overallGrade}
              potentialGain={potentialGain}
              verdict={audit.verdictTitle}
            />
          </div>

          <div className="space-y-3 border-t border-[#FFF9F0]/15 pt-4 text-xs">
            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
              <button
                type="button"
                onClick={() => onSelectPillar(strongest.id)}
                className="rounded-lg border border-[#FFF9F0]/14 bg-[#FFF9F0]/8 px-3 py-2 text-left transition-colors hover:bg-[#FFF9F0]/14 cursor-pointer"
              >
                <div className="text-[10.5px] text-[#F3EDE2]/70">Strongest Pillar</div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="font-sans text-xs font-medium text-[#FFF9F0]">{strongest.label}</span>
                  <span className="text-[#6EE7B7] font-semibold">
                    {strongest.score === null ? 'N/A' : strongest.score}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onSelectPillar(weakest.id)}
                className="rounded-lg border border-[#FFF9F0]/14 bg-[#FFF9F0]/8 px-3 py-2 text-left transition-colors hover:bg-[#FFF9F0]/14 cursor-pointer"
              >
                <div className="text-[10.5px] text-[#F3EDE2]/70">Priority Target</div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="font-sans text-xs font-medium text-[#FFF9F0]">{weakest.label}</span>
                  <span className="text-[#FDE68A] font-semibold">
                    {weakest.score === null ? 'N/A' : weakest.score}
                  </span>
                </div>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={onOpenOriginality}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#F4CBD5] hover:text-[#FFF9F0] transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  Writing style{' '}
                  {audit.originality.originalityScore === null
                    ? 'N/A'
                    : `${audit.originality.originalityScore}/100`}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenQuickFixes}
                className="inline-flex items-center gap-1 font-semibold text-[#FFF9F0] hover:underline underline-offset-4 cursor-pointer"
              >
                <span>Quick Fixes</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Panel 2: Interactive 5-Pillar Structural Radar */}
        <div className="flex flex-col justify-between rounded-2xl surface-plate p-6 lg:col-span-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#241016]">
                5-Pillar Structural Radar
              </h3>
              <p className="mt-0.5 text-xs text-[#5A3F47]">
                Click any vertex to inspect rubric evidence
              </p>
            </div>
            <Compass className="h-4 w-4 text-[#762B3C] shrink-0" />
          </div>

          <div className="my-2">
            <PillarRadarChart
              axes={radarAxes}
              selectedPillar={selectedPillar}
              onSelectPillar={onSelectPillar}
            />
          </div>

          <div className="flex items-center justify-between border-t border-[#521B29]/12 pt-3 text-xs">
            <span className="text-[#5A3F47]">
              Active: <span className="font-semibold text-[#241016]">{activePillar.name}</span>
            </span>
            <span className={`font-mono font-semibold tabular-nums ${toneTextClass(activePillar.score)}`}>
              {activePillar.score === null
                ? 'N/A'
                : `${activePillar.score}/100 (${activePillar.grade})`}
            </span>
          </div>
        </div>

        {/* Panel 3: Score Improvement Trajectory */}
        <div className="flex flex-col justify-between rounded-2xl surface-plate p-6 lg:col-span-4">
          <ScoreTrendChart
            data={trajectoryData}
            activeName={audit.title}
            subtitle={trajectorySubtitle}
          />
        </div>
      </div>
    </motion.section>
  );
};
