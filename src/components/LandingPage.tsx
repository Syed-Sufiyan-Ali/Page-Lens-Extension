import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useReducedMotion,
} from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  PanelRight,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { SAMPLE_SITES } from '../data/samples';
import { playMechanicalReload, playTick } from '../lib/sound';
import {
  CoverageScoreGauge,
  MetricBar,
  ScoreTrendChart,
  type HistoryPoint,
} from './DashboardCharts';
import {
  EASE_EDITORIAL,
  MagneticButton,
  MaskedHeadline,
  SPRING_CRISP,
  toneHex,
  toneTextClass,
} from './LensMotion';

interface LandingPageProps {
  onStartGrading: () => void;
  onOpenOriginality: () => void;
  onOpenInstall: () => void;
  onDownloadZip: (storeOnly?: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

interface PillarSummary {
  id: string;
  label: string;
  score: number;
  grade: string;
  status: string;
  detail: string;
}

interface SampleDashboard {
  id: string;
  name: string;
  domain: string;
  overall: number;
  grade: string;
  potentialGain: number;
  verdict: string;
  originality: number;
  aiVerdict: string;
  clicheCount: number;
  summary: string;
  gaps: Array<{ title: string; gain: string; pillar: string; severe?: boolean }>;
  pillars: PillarSummary[];
  history: HistoryPoint[];
}

const DASHBOARDS: SampleDashboard[] = [
  {
    id: 'roast-and-grain',
    name: 'Roast & Grain',
    domain: 'roastandgrain.coffee',
    overall: 88,
    grade: 'A−',
    potentialGain: 9,
    verdict: 'Launch ready',
    originality: 92,
    aiVerdict: 'Likely Human',
    clicheCount: 0,
    summary: 'Clear hierarchy, specific copy, and complete alt tags across every image.',
    gaps: [
      { title: 'Compress hero JPEG for faster mobile paint', gain: '+4 pts', pillar: 'Performance' },
      { title: 'Add explicit shipping window below fold CTA', gain: '+3 pts', pillar: 'Practicality' },
      { title: 'Tighten footer contrast on muted links', gain: '+2 pts', pillar: 'Accessibility' },
    ],
    pillars: [
      { id: 'uiux', label: 'UI / UX', score: 91, grade: 'A', status: 'Strong', detail: 'Clear primary CTA and balanced visual rhythm.' },
      { id: 'practicality', label: 'Practicality', score: 86, grade: 'A−', status: 'Strong', detail: 'Roast schedule and pricing easy to scan.' },
      { id: 'aesthetics', label: 'Aesthetics', score: 89, grade: 'A−', status: 'Strong', detail: 'Cohesive editorial typography and contrast.' },
      { id: 'performance', label: 'Performance', score: 82, grade: 'B+', status: 'Minor gap', detail: 'Hero asset can shed ~180 KB.' },
      { id: 'accessibility', label: 'Accessibility', score: 94, grade: 'A', status: 'Strong', detail: 'Labels, landmarks, and alt text pass.' },
    ],
    history: [
      { step: 'Draft', score: 68, aiRisk: 34, note: 'Initial mockup with unoptimized hero imagery' },
      { step: 'Copy', score: 75, aiRisk: 18, note: 'Replaced generic coffee taglines with roast notes' },
      { step: 'Layout', score: 81, aiRisk: 12, note: 'Balanced section spacing and CTA clarity' },
      { step: 'A11y', score: 85, aiRisk: 9, note: 'Added form labels and focus outlines' },
      { step: 'Current', score: 88, aiRisk: 8, note: '92% human originality and clean semantics' },
    ],
  },
  {
    id: 'kestrel-dev',
    name: 'Kestrel Docs',
    domain: 'kestreldev.tools',
    overall: 74,
    grade: 'B−',
    potentialGain: 18,
    verdict: 'Needs polish',
    originality: 84,
    aiVerdict: 'Possible Light Assistance',
    clicheCount: 1,
    summary: 'Sharp technical docs, but missing diagram alt text and skipped headings hurt reach.',
    gaps: [
      { title: 'Add descriptive alt text to 3 diagram images', gain: '+8 pts', pillar: 'Accessibility', severe: true },
      { title: 'Fix heading jump from H1 directly to H4', gain: '+5 pts', pillar: 'Accessibility' },
      { title: 'Defer non-critical docs search bundle', gain: '+5 pts', pillar: 'Performance' },
    ],
    pillars: [
      { id: 'uiux', label: 'UI / UX', score: 79, grade: 'B', status: 'Solid', detail: 'Clean sidebar docs flow; denser hero intro.' },
      { id: 'practicality', label: 'Practicality', score: 81, grade: 'B+', status: 'Strong', detail: 'API snippets copy in one click.' },
      { id: 'aesthetics', label: 'Aesthetics', score: 77, grade: 'B', status: 'Solid', detail: 'Crisp layout; slightly flat visual contrast.' },
      { id: 'performance', label: 'Performance', score: 69, grade: 'C+', status: 'Needs fix', detail: 'Extra blocking script in document head.' },
      { id: 'accessibility', label: 'Accessibility', score: 62, grade: 'C−', status: 'Gap found', detail: 'Missing alt text and heading skip detected.' },
    ],
    history: [
      { step: 'Draft', score: 54, aiRisk: 42, note: 'Raw API dump with auto-generated intro copy' },
      { step: 'Docs', score: 61, aiRisk: 31, note: 'Added quickstart examples and code tabs' },
      { step: 'Nav', score: 67, aiRisk: 22, note: 'Rebuilt navigation hierarchy' },
      { step: 'Voice', score: 71, aiRisk: 17, note: 'Tightened developer release descriptions' },
      { step: 'Current', score: 74, aiRisk: 16, note: 'Ready for alt-text & heading pass' },
    ],
  },
  {
    id: 'synergyflow-ai',
    name: 'SynergyFlow AI',
    domain: 'synergyflow-demo.example',
    overall: 46,
    grade: 'F',
    potentialGain: 42,
    verdict: 'Major gaps',
    originality: 28,
    aiVerdict: 'Likely AI-Generated',
    clicheCount: 6,
    summary: 'Heavy stock buzzwords, duplicate H1 tags, unlabeled inputs, and bloated script tags.',
    gaps: [
      { title: 'Rewrite 4 boilerplate AI buzzword paragraphs', gain: '+18 pts', pillar: 'Originality', severe: true },
      { title: 'Label signup inputs & remove duplicate H1', gain: '+14 pts', pillar: 'Accessibility', severe: true },
      { title: 'Trim 7 render-blocking script payloads', gain: '+10 pts', pillar: 'Performance', severe: true },
    ],
    pillars: [
      { id: 'uiux', label: 'UI / UX', score: 48, grade: 'F', status: 'Critical', detail: 'Competing CTAs confuse first-time visitors.' },
      { id: 'practicality', label: 'Practicality', score: 51, grade: 'D', status: 'Weak', detail: 'Vague value prop with no concrete proof.' },
      { id: 'aesthetics', label: 'Aesthetics', score: 53, grade: 'D', status: 'Weak', detail: 'Generic template spacing and clashing contrast.' },
      { id: 'performance', label: 'Performance', score: 42, grade: 'F', status: 'Critical', detail: 'Bloated inline scripts slow initial load.' },
      { id: 'accessibility', label: 'Accessibility', score: 34, grade: 'F', status: 'Critical', detail: 'Unlabeled inputs, no viewport meta, dup H1.' },
    ],
    history: [
      { step: 'Draft', score: 38, aiRisk: 86, note: 'Unedited AI landing copy with empty meta tags' },
      { step: 'Hero', score: 41, aiRisk: 81, note: 'Adjusted hero headline wrapping only' },
      { step: 'Colors', score: 43, aiRisk: 78, note: 'Swapped accent palette without fixing contrast' },
      { step: 'Scripts', score: 44, aiRisk: 75, note: 'Removed one tracking snippet' },
      { step: 'Current', score: 46, aiRisk: 72, note: 'Needs human copy rewrite and A11y overhaul' },
    ],
  },
];

const REDLINE_COMPARE = [
  {
    label: 'Flagged draft',
    tone: 'crimson' as const,
    text: 'In today’s fast-paced digital landscape, SynergyFlow AI seamlessly unlocks the power of next-generation synergy to elevate your workflow.',
    note: '4 stock buzzwords · Low burstiness · Likely AI',
  },
  {
    label: 'Suggested rewrite',
    tone: 'emerald' as const,
    text: 'We roast small batches every Tuesday behind the old timber warehouse and ship bags within forty-eight hours—no warehouse stock, no fake countdowns.',
    note: 'Concrete specifics · Varied rhythm · 94% Original',
  },
];

export function LandingPage({
  onStartGrading,
  onOpenOriginality,
  onOpenInstall,
  onDownloadZip,
  soundEnabled,
  onToggleSound,
}: LandingPageProps) {
  const [siteIdx, setSiteIdx] = useState(0);
  const [selectedPillarId, setSelectedPillarId] = useState('uiux');
  const [isReloading, setIsReloading] = useState(false);
  const [extViewMode, setExtViewMode] = useState<'sidepanel' | 'popup'>('sidepanel');
  const prefersReduced = useReducedMotion();
  const deckControls = useAnimationControls();

  const active = DASHBOARDS[siteIdx];
  const selectedPillar = active.pillars.find((p) => p.id === selectedPillarId) || active.pillars[0];

  const switchSite = (targetIdx?: number) => {
    playMechanicalReload(soundEnabled);
    setIsReloading(true);
    if (!prefersReduced) {
      deckControls.start({
        y: [0, 5, 0],
        scale: [1, 0.996, 1],
        transition: { duration: 0.28, ease: EASE_EDITORIAL },
      });
    }
    const next = targetIdx !== undefined ? targetIdx : (siteIdx + 1) % DASHBOARDS.length;
    window.setTimeout(() => {
      setSiteIdx(next);
    }, 80);
    window.setTimeout(() => {
      setIsReloading(false);
    }, 300);
  };

  return (
    <div className="w-full bg-[#F8F7F4]">
      {/* Editorial Hero Header */}
      <section className="mx-auto max-w-[1380px] px-5 pt-10 pb-6 sm:px-8 lg:pt-14">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between border-b border-[#E4E2DD] pb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#57534E]">
              Website Grader · Batch Sitemap Audit · AI Originality Check
            </p>
            <MaskedHeadline
              text="Know what’s broken before you ship."
              className="mt-2.5 font-display font-semibold leading-[1.06] tracking-[-0.025em] text-[#141312]"
              style={{ fontSize: 'clamp(2.25rem, 4.3vw, 3.65rem)' }}
              delay={0.02}
            />
            <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-[#57534E] sm:text-base">
              Audit any live URL, HTML snapshot, or sitemap.xml across UI/UX, practicality, aesthetics, performance, accessibility, and copy originality—inside your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <MagneticButton
              type="button"
              onClick={() => {
                playMechanicalReload(soundEnabled);
                onStartGrading();
              }}
              className="rounded-lg bg-[#EA580C] px-5 py-3 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#C2410C] whitespace-nowrap cursor-pointer"
            >
              <span>Grade a Website</span>
              <ArrowRight className="h-4 w-4" />
            </MagneticButton>

            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onOpenInstall();
              }}
              className="flex items-center gap-2 rounded-lg border border-[#D6D3CC] bg-[#FFFFFF] px-4 py-3 text-sm font-medium text-[#141312] transition-colors hover:border-[#141312] whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Extension ZIP</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              title="Toggle mechanical reload sound effects"
              className="flex items-center gap-1.5 rounded-lg border border-[#D6D3CC] bg-[#FFFFFF] px-3 py-3 text-xs font-medium text-[#57534E] transition-colors hover:border-[#141312] hover:text-[#141312] whitespace-nowrap cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-[#EA580C]" /> : <VolumeX className="h-4 w-4" />}
              <span>{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
            </button>
          </div>
        </div>

        {/* Interactive Sample Audit Switcher */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#E4E2DD] bg-[#F1EFEA] p-0.5">
            {DASHBOARDS.map((d, idx) => {
              const selected = idx === siteIdx;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => switchSite(idx)}
                  className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    selected ? 'text-[#FFFFFF]' : 'text-[#57534E] hover:text-[#141312]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="dashboardSiteTab"
                      transition={SPRING_CRISP}
                      className="absolute inset-0 rounded-md bg-[#141312]"
                    />
                  )}
                  <span className="relative z-10">{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline font-mono text-xs text-[#78716C]">
              {active.domain}
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => switchSite()}
              className="flex items-center gap-1.5 rounded-lg border border-[#D6D3CC] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#141312] transition-colors hover:border-[#141312] whitespace-nowrap cursor-pointer"
            >
              <motion.span
                animate={isReloading ? { rotate: -360 } : { rotate: 0 }}
                transition={{ duration: 0.3, ease: EASE_EDITORIAL }}
                className="flex items-center"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </motion.span>
              <span>Next sample</span>
            </motion.button>
          </div>
        </div>
      </section>

      {/* Primary Audit Preview Workbench */}
      <section className="mx-auto max-w-[1380px] px-5 pb-16 sm:px-8">
        <motion.div
          animate={deckControls}
          className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-stretch will-change-transform transform-gpu"
        >
          {/* Left Column: Matte Charcoal Score Instrument Panel */}
          <div className="flex flex-col justify-between rounded-xl border border-[#292524] bg-[#141312] p-6 text-[#F8F7F4]">
            <div>
              <div className="flex items-baseline justify-between gap-2 border-b border-[#292524] pb-3">
                <span className="text-xs font-medium text-[#D6D3CE]">Composite score</span>
                <span className="font-mono text-[11px] text-[#A8A29E]">{active.domain}</span>
              </div>

              <div className="mt-6">
                <CoverageScoreGauge
                  score={active.overall}
                  grade={active.grade}
                  potentialGain={active.potentialGain}
                  verdict={active.verdict}
                />
              </div>

              <AnimatePresence mode="wait">
                <motion.p
                  key={active.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_EDITORIAL }}
                  className="mt-5 text-center text-xs leading-relaxed text-[#A8A29E]"
                >
                  {active.summary}
                </motion.p>
              </AnimatePresence>
            </div>

            <div className="mt-6 border-t border-[#292524] pt-4">
              <div className="flex items-baseline justify-between text-xs font-medium text-[#E7E5E4]">
                <span>Open issues</span>
                <span className="font-mono text-[11px] text-[#A8A29E]">{active.gaps.length} flagged</span>
              </div>

              <div className="mt-2.5 divide-y divide-[#242220]">
                {active.gaps.map((gap) => (
                  <button
                    key={gap.title}
                    type="button"
                    onClick={() => {
                      playTick(soundEnabled);
                      onStartGrading();
                    }}
                    className="flex w-full items-start justify-between gap-3 py-2.5 text-left transition-opacity hover:opacity-80 cursor-pointer"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      {gap.severe ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FB923C]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#78716C]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-snug text-[#F5F5F4]">
                          {gap.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#78716C]">{gap.pillar}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-medium text-[#FDBA74] whitespace-nowrap shrink-0">
                      {gap.gain}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Flat Architectural Pillar Grid + Trend + Originality */}
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {active.pillars.map((pillar, idx) => {
                const isSelected = pillar.id === selectedPillar.id;
                const color = toneHex(pillar.score);
                return (
                  <button
                    key={pillar.id}
                    type="button"
                    onClick={() => {
                      playTick(soundEnabled);
                      setSelectedPillarId(pillar.id);
                    }}
                    className={`flex flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#141312] bg-[#FFFFFF]'
                        : 'border-[#E4E2DD] bg-[#FFFFFF] hover:border-[#CCC8BF]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-xs font-medium text-[#141312] truncate">
                        {pillar.label}
                      </span>
                      <span className={`font-mono text-xs font-semibold ${toneTextClass(pillar.score)}`}>
                        {pillar.grade}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between gap-1 mb-2">
                        <span className="font-mono text-2xl font-semibold tabular-nums leading-none text-[#141312]">
                          {pillar.score}
                        </span>
                        <span className="text-[11px] text-[#78716C]">{pillar.status}</span>
                      </div>
                      <MetricBar value={pillar.score} color={color} delay={idx * 0.04} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E2DD] bg-[#F1EFEA] px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#44403C]">
                <span className="font-semibold text-[#141312]">{selectedPillar.label}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedPillar.detail}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  onStartGrading();
                }}
                className="font-semibold text-[#C2410C] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
              >
                Open in Grader
              </button>
            </div>

            <div className="grid flex-1 gap-4 xl:grid-cols-[minmax(0,1fr)_270px]">
              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5 sm:p-6">
                <ScoreTrendChart data={active.history} activeName={active.name} />
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5 sm:p-6">
                <div>
                  <div className="text-xs font-medium text-[#57534E]">Originality score</div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span
                      className={`font-mono text-4xl font-semibold tabular-nums leading-none ${toneTextClass(
                        active.originality,
                      )}`}
                    >
                      {active.originality}%
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[#141312]">
                    {active.aiVerdict}
                  </div>
                  <div className="mt-3">
                    <MetricBar
                      value={active.originality}
                      color={toneHex(active.originality)}
                      delay={0.08}
                    />
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#57534E]">
                    {active.clicheCount === 0
                      ? 'No stock buzzwords flagged in headline or body copy.'
                      : `${active.clicheCount} repetitive phrase${
                          active.clicheCount === 1 ? '' : 's'
                        } flagged for rewrite.`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTick(soundEnabled);
                    onOpenOriginality();
                  }}
                  className="mt-5 flex w-full items-center justify-between rounded-lg bg-[#141312] px-4 py-2.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#292524] cursor-pointer"
                >
                  <span>Check your copy</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#FDBA74]" />
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Editorial Breakdown Sections separated by crisp hairlines */}
      <section className="mx-auto max-w-[1380px] px-5 pb-20 sm:px-8">
        {/* 01 · Copy Originality Comparison */}
        <div className="grid gap-8 border-t border-[#E4E2DD] py-14 lg:grid-cols-[340px_1fr] lg:items-start">
          <div className="space-y-3">
            <span className="font-mono text-xs text-[#78716C]">01. Copy check</span>
            <h2 className="font-display text-2xl font-semibold text-[#141312] sm:text-3xl">
              Spot filler phrasing before readers do
            </h2>
            <p className="text-sm leading-relaxed text-[#57534E]">
              Scores sentence length variation, lexical range, and overused templates—then proposes grounded rewrites line by line.
            </p>
            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onOpenOriginality();
              }}
              className="pt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[#C2410C] hover:underline underline-offset-4 cursor-pointer"
            >
              <span>Open Originality Checker</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {REDLINE_COMPARE.map((card) => (
              <div
                key={card.label}
                className="flex flex-col justify-between rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-6"
              >
                <div>
                  <div
                    className={`text-xs font-semibold ${
                      card.tone === 'crimson' ? 'text-[#BE123C]' : 'text-[#15803D]'
                    }`}
                  >
                    {card.label}
                  </div>
                  <p
                    className={`mt-3 font-display text-base leading-snug sm:text-lg ${
                      card.tone === 'crimson'
                        ? 'text-[#57534E] line-through decoration-[#BE123C]/50'
                        : 'text-[#141312]'
                    }`}
                  >
                    “{card.text}”
                  </p>
                </div>
                <p className="mt-5 border-t border-[#ECEAE4] pt-3 text-xs text-[#78716C]">
                  {card.note}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 02 · Chrome Extension Layout */}
        <div className="grid gap-8 border-t border-[#E4E2DD] py-14 lg:grid-cols-[340px_1fr] lg:items-center">
          <div className="space-y-4">
            <span className="font-mono text-xs text-[#78716C]">02. Chrome extension</span>
            <h2 className="font-display text-2xl font-semibold text-[#141312] sm:text-3xl">
              Side panel or quick popup
            </h2>
            <p className="text-sm leading-relaxed text-[#57534E]">
              Keep the grader docked alongside your active tab while you edit, or pop open the compact 400px view for a spot check.
            </p>

            <div className="inline-flex rounded-lg border border-[#E4E2DD] bg-[#F1EFEA] p-0.5">
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  setExtViewMode('sidepanel');
                }}
                className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  extViewMode === 'sidepanel' ? 'text-[#FFFFFF]' : 'text-[#57534E]'
                }`}
              >
                {extViewMode === 'sidepanel' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#141312]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <PanelRight className="h-3.5 w-3.5" />
                  Side Panel
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  setExtViewMode('popup');
                }}
                className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  extViewMode === 'popup' ? 'text-[#FFFFFF]' : 'text-[#57534E]'
                }`}
              >
                {extViewMode === 'popup' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#141312]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Square className="h-3.5 w-3.5" />
                  Popup
                </span>
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-stretch min-h-[230px]">
            <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF]">
              <img
                src={SAMPLE_SITES[1].heroImage}
                alt="Sample documentation page open beside the PageLens Chrome extension"
                referrerPolicy="no-referrer"
                className="h-40 w-full object-cover sm:h-full"
              />
            </div>

            <motion.div
              style={{ transformOrigin: '100% 50%' }}
              animate={{
                scaleX: extViewMode === 'popup' ? 0.9 : 1,
                scaleY: extViewMode === 'popup' ? 0.95 : 1,
                y: extViewMode === 'popup' ? -4 : 0,
              }}
              transition={SPRING_CRISP}
              className="flex w-full sm:w-[252px] flex-col overflow-hidden rounded-xl border border-[#141312] bg-[#FFFFFF] will-change-transform transform-gpu"
            >
              <div className="flex items-center justify-between bg-[#141312] px-3.5 py-2.5 text-[#F8F7F4]">
                <span className="font-display text-xs font-semibold">PageLens</span>
                <span className="font-mono text-[10px] text-[#A8A29E]">
                  {extViewMode === 'popup' ? '400px' : 'Docked'}
                </span>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-3 p-4 text-xs">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium text-[#57534E]">Overall</span>
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#15803D]">88</span>
                </div>
                <div className="space-y-1.5 border-t border-[#ECEAE4] pt-2.5 text-[#44403C]">
                  <div className="flex justify-between"><span>UI / UX</span><span className="font-mono tabular-nums">91</span></div>
                  <div className="flex justify-between"><span>Performance</span><span className="font-mono tabular-nums">82</span></div>
                  <div className="flex justify-between"><span>Accessibility</span><span className="font-mono tabular-nums">94</span></div>
                </div>
                <div className="rounded-md bg-[#F1EFEA] px-3 py-2 text-center font-medium text-[#141312]">
                  92% original copy
                </div>
              </div>
            </motion.div>
          </div>
        </div>

        {/* 03–05 · Hairline Capabilities Row (no redundant card wrappers) */}
        <div className="grid gap-8 border-t border-[#E4E2DD] py-14 md:grid-cols-3">
          {[
            { num: '03', title: 'Measured DOM checks', desc: 'Payload size, heading order, missing alt text, unlabeled inputs, script count, and viewport metadata.' },
            { num: '04', title: 'Local-only history', desc: 'Every scan and batch run stays in your browser with search, grade filters, and CSV, JSON, or Markdown export.' },
            { num: '05', title: 'Store-ready extension', desc: 'Download both the full documentation kit and a clean runtime ZIP ready for Chrome Web Store review.' },
          ].map((item) => (
            <div key={item.num} className="space-y-2">
              <span className="font-mono text-xs text-[#78716C]">{item.num}</span>
              <h3 className="font-display text-xl font-semibold text-[#141312]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[#57534E]">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Quiet Editorial Closing Band */}
        <div className="flex flex-col items-start justify-between gap-6 border-t border-[#E4E2DD] pt-14 md:flex-row md:items-center">
          <div className="max-w-xl space-y-1.5">
            <h2 className="font-display text-3xl font-semibold text-[#141312]">
              Run a real audit on your site
            </h2>
            <p className="text-sm leading-relaxed text-[#57534E]">
              Paste a live URL, upload a sitemap.xml in Batch mode, or inspect raw HTML.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <MagneticButton
              type="button"
              onClick={() => {
                playMechanicalReload(soundEnabled);
                onStartGrading();
              }}
              className="rounded-lg bg-[#EA580C] px-6 py-3 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#C2410C] whitespace-nowrap cursor-pointer"
            >
              <span>Grade a Website</span>
              <ArrowRight className="h-4 w-4" />
            </MagneticButton>
            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onDownloadZip(true);
              }}
              className="rounded-lg border border-[#D6D3CC] bg-[#FFFFFF] px-5 py-3 text-sm font-medium text-[#141312] transition-colors hover:border-[#141312] whitespace-nowrap cursor-pointer"
            >
              Store Upload ZIP
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
