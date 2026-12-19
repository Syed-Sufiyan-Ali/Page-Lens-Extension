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
    summary: 'Warm voice, clear hierarchy, and complete alt tags across every image.',
    gaps: [
      { title: 'Compress hero JPEG for faster mobile paint', gain: '+4 pts', pillar: 'Performance' },
      { title: 'Add explicit shipping window below fold CTA', gain: '+3 pts', pillar: 'Practicality' },
      { title: 'Tighten footer contrast on muted links', gain: '+2 pts', pillar: 'Accessibility' },
    ],
    pillars: [
      { id: 'uiux', label: 'UI / UX', score: 91, grade: 'A', status: 'Strong', detail: 'Clear primary CTA and balanced visual rhythm.' },
      { id: 'practicality', label: 'Practicality', score: 86, grade: 'A−', status: 'Strong', detail: 'Roast schedule and pricing easy to scan.' },
      { id: 'aesthetics', label: 'Aesthetics', score: 89, grade: 'A−', status: 'Strong', detail: 'Cohesive editorial serif and warm palette.' },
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
    aiVerdict: 'Mostly Human',
    clicheCount: 1,
    summary: 'Sharp technical docs, but missing image alt text and skipped heading levels hurt reach.',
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
    aiVerdict: 'Likely AI',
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
    label: 'Original (AI-flagged)',
    tone: 'crimson' as const,
    text: 'In today’s fast-paced digital landscape, SynergyFlow AI seamlessly unlocks the power of next-generation synergy to elevate your workflow.',
    note: '4 stock buzzwords · Low burstiness · Likely AI',
  },
  {
    label: 'PageLens Human Rewrite',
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
        y: [0, 6, -2, 0],
        scale: [1, 0.994, 1.002, 1],
        transition: { duration: 0.32, ease: EASE_EDITORIAL },
      });
    }
    const next = targetIdx !== undefined ? targetIdx : (siteIdx + 1) % DASHBOARDS.length;
    window.setTimeout(() => {
      setSiteIdx(next);
    }, 90);
    window.setTimeout(() => {
      setIsReloading(false);
    }, 340);
  };

  return (
    <div className="w-full bg-gradient-to-b from-[#FFF6EE] via-[#FAF7F4] to-[#F5EDE5]">
      {/* TOP INTRO & ACTION BAR */}
      <section className="mx-auto max-w-[1380px] px-5 pt-10 pb-6 sm:px-8 lg:pt-12">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#C2410C]">
              Manifest V3 Chrome Extension · Five-Pillar Website Grader
            </p>
            <MaskedHeadline
              text="Is your website really ready to ship?"
              className="mt-2 font-display font-semibold leading-[1.06] tracking-[-0.025em] text-[#1B1918]"
              style={{ fontSize: 'clamp(2.25rem, 4.4vw, 3.6rem)' }}
              delay={0.03}
            />
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#5F5650] sm:text-base">
              See your full site coverage across UI/UX, practicality, aesthetics, performance, accessibility, and AI-written copy in one warm, clear dashboard docked beside any Chrome tab.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <MagneticButton
              type="button"
              onClick={() => {
                playMechanicalReload(soundEnabled);
                onStartGrading();
              }}
              className="rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F97316] px-6 py-3.5 text-sm font-semibold text-[#FFFFFF] shadow-[0_14px_30px_-12px_rgba(234,88,12,0.55)] transition-all hover:brightness-105 whitespace-nowrap cursor-pointer"
            >
              <span>Grade Your Website</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </MagneticButton>

            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onOpenInstall();
              }}
              className="flex items-center gap-2 rounded-xl border border-[#E6D7CA] bg-[#FFFFFF] px-4 py-3.5 text-sm font-semibold text-[#1B1918] transition-colors hover:border-[#EA580C] hover:text-[#C2410C] whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Extension ZIP</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              title="Toggle mechanical reload sound effects"
              className="flex items-center gap-1.5 rounded-xl border border-[#E6D7CA] bg-[#FFFFFF] px-3.5 py-3.5 text-xs font-semibold text-[#5F5650] transition-colors hover:border-[#EA580C] hover:text-[#C2410C] whitespace-nowrap cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-[#EA580C]" /> : <VolumeX className="h-4 w-4" />}
              <span>{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
            </button>
          </div>
        </div>

        {/* Sample Site Switcher Toolbar */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-1 shadow-[0_4px_16px_-10px_rgba(27,25,24,0.08)]">
            {DASHBOARDS.map((d, idx) => {
              const selected = idx === siteIdx;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => switchSite(idx)}
                  className={`relative rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    selected ? 'text-[#FFFFFF]' : 'text-[#5F5650] hover:text-[#1B1918]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="dashboardSiteTab"
                      transition={SPRING_CRISP}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-[#C2410C] to-[#F97316]"
                    />
                  )}
                  <span className="relative z-10">{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline font-mono text-xs text-[#82776F]">
              {active.domain}
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => switchSite()}
              className="flex items-center gap-1.5 rounded-lg border border-[#E6D7CA] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#C2410C] transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED] whitespace-nowrap cursor-pointer"
            >
              <motion.span
                animate={isReloading ? { rotate: -360 } : { rotate: 0 }}
                transition={{ duration: 0.34, ease: EASE_EDITORIAL }}
                className="flex items-center"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </motion.span>
              <span>Reload Sample</span>
            </motion.button>
          </div>
        </div>
      </section>

      {/* SIGNATURE WARM ORANGE GRADIENT BENTO COVERAGE DASHBOARD */}
      <section className="mx-auto max-w-[1380px] px-5 pb-14 sm:px-8">
        <motion.div
          animate={deckControls}
          className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-stretch will-change-transform transform-gpu"
        >
          {/* LEFT COLUMN: Warm Sunset Orange Gradient Score Gauge Card */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br from-[#B4340A] via-[#EA580C] to-[#F59E0B] p-6 text-[#FFFFFF] shadow-[0_28px_64px_-22px_rgba(234,88,12,0.5)] sm:p-7">
            {/* Soft warm ambient top-right radial glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(255,237,213,0.34) 0%, transparent 70%)',
              }}
            />

            <div className="relative z-10">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-[#FFF7ED]">Website Score</span>
                <span className="font-mono text-xs text-[#FFEDD5]">{active.domain}</span>
              </div>

              <div className="mt-5">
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
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                  className="mt-5 text-center text-xs leading-relaxed text-[#FFF3E8]"
                >
                  {active.summary}
                </motion.p>
              </AnimatePresence>
            </div>

            {/* Attention Needed List */}
            <div className="relative z-10 mt-7 border-t border-white/22 pt-5">
              <div className="flex items-baseline justify-between text-xs font-semibold text-[#FFF7ED]">
                <span>Gaps requiring attention</span>
                <span className="font-mono text-[#FFEDD5]">{active.gaps.length} found</span>
              </div>

              <div className="mt-3 space-y-2">
                {active.gaps.map((gap) => (
                  <button
                    key={gap.title}
                    type="button"
                    onClick={() => {
                      playTick(soundEnabled);
                      onStartGrading();
                    }}
                    className="flex w-full items-start justify-between gap-3 rounded-2xl bg-black/14 px-3.5 py-3 text-left transition-colors hover:bg-black/22 cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {gap.severe ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFFBEB]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFEDD5]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-snug text-[#FFFFFF]">
                          {gap.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#FFE8D2]">{gap.pillar}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#FFFBEB] whitespace-nowrap shrink-0">
                      {gap.gain}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: 5 Pillar Tiles + Score Trend Chart + Originality Card */}
          <div className="flex flex-col gap-5">
            {/* Top Bento Strip: 5 Pillar Coverage Tiles */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-5">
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
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#EA580C] bg-gradient-to-b from-[#FFF7ED] to-[#FFFFFF] shadow-[0_14px_30px_-18px_rgba(234,88,12,0.34)]'
                        : 'border-[#E8DDD3] bg-[#FFFFFF] hover:border-[#D6C7B9]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-xs font-semibold text-[#1B1918] truncate">
                        {pillar.label}
                      </span>
                      <span className={`font-mono text-xs font-semibold ${toneTextClass(pillar.score)}`}>
                        {pillar.grade}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between gap-1 mb-2">
                        <span className="font-mono text-2xl font-semibold tabular-nums leading-none text-[#1B1918]">
                          {pillar.score}
                        </span>
                        <span className="text-[11px] text-[#82776F]">{pillar.status}</span>
                      </div>
                      <MetricBar value={pillar.score} color={color} delay={idx * 0.04} />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Pillar Detail Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F3D8BE] bg-gradient-to-r from-[#FFF7ED] to-[#FFFFFF] px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#3A3430]">
                <span className="font-semibold text-[#C2410C]">{selectedPillar.label}</span>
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
                Inspect live in Grader
              </button>
            </div>

            {/* Bottom Split: Score Trend Chart + Warm Peach AI Originality Card */}
            <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_270px]">
              <div className="rounded-3xl border border-[#E8DDD3] bg-[#FFFFFF] p-6">
                <ScoreTrendChart data={active.history} activeName={active.name} />
              </div>

              <div className="flex flex-col justify-between rounded-3xl border border-[#F4D8BD] bg-gradient-to-br from-[#FFF4E8] via-[#FFFFFF] to-[#FFF8F1] p-6">
                <div>
                  <div className="text-xs font-semibold text-[#C2410C]">AI Originality</div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span
                      className={`font-mono text-4xl font-semibold tabular-nums leading-none ${toneTextClass(
                        active.originality,
                      )}`}
                    >
                      {active.originality}%
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[#1B1918]">
                    {active.aiVerdict}
                  </div>
                  <div className="mt-3">
                    <MetricBar
                      value={active.originality}
                      color={toneHex(active.originality)}
                      delay={0.1}
                    />
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#5F5650]">
                    {active.clicheCount === 0
                      ? 'Zero stock buzzwords flagged across headline and body copy.'
                      : `${active.clicheCount} repetitive AI-style phrase${
                          active.clicheCount === 1 ? '' : 's'
                        } flagged for human rewrite.`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTick(soundEnabled);
                    onOpenOriginality();
                  }}
                  className="mt-5 flex w-full items-center justify-between rounded-xl bg-gradient-to-r from-[#1B1918] to-[#3A2920] px-4 py-3 text-xs font-semibold text-[#FFFFFF] transition-opacity hover:opacity-92 cursor-pointer"
                >
                  <span>Check Your Copy</span>
                  <ArrowUpRight className="h-4 w-4 text-[#FDBA74]" />
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* SUPPORTING EDITORIAL BANDS */}
      <section className="mx-auto max-w-[1380px] space-y-6 px-5 pb-16 sm:px-8">
        {/* Before & After AI Redline Band */}
        <div className="grid gap-6 rounded-3xl border border-[#E8DDD3] bg-[#FFFFFF] p-6 sm:p-8 lg:grid-cols-[340px_1fr] lg:items-center">
          <div className="space-y-3">
            <span className="text-xs font-semibold text-[#C2410C]">01 · AI Copy Originality</span>
            <h2 className="font-display text-2xl font-semibold text-[#1B1918] sm:text-3xl">
              Spot robotic phrasing before readers do
            </h2>
            <p className="text-sm leading-relaxed text-[#5F5650]">
              Measures sentence rhythm, lexical variety, and stock templates—then rewrites weak lines in a grounded human voice.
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
                className={`flex flex-col justify-between rounded-2xl border p-5 ${
                  card.tone === 'crimson'
                    ? 'border-[#F5CFC3] bg-gradient-to-br from-[#FFF4F0] to-[#FFFFFF]'
                    : 'border-[#C6E4D1] bg-gradient-to-br from-[#F2FBF5] to-[#FFFFFF]'
                }`}
              >
                <div>
                  <div
                    className={`text-xs font-semibold ${
                      card.tone === 'crimson' ? 'text-[#C2410C]' : 'text-[#15803D]'
                    }`}
                  >
                    {card.label}
                  </div>
                  <p
                    className={`mt-2.5 font-display text-base leading-snug sm:text-lg ${
                      card.tone === 'crimson'
                        ? 'text-[#6D2812] line-through decoration-[#EA580C]/50'
                        : 'text-[#144326]'
                    }`}
                  >
                    “{card.text}”
                  </p>
                </div>
                <p className="mt-4 border-t border-black/8 pt-2.5 text-xs text-[#5F5650]">
                  {card.note}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Popup vs Side Panel Interactive Showcase */}
        <div className="grid gap-6 rounded-3xl border border-[#E8DDD3] bg-[#FFFFFF] p-6 sm:p-8 lg:grid-cols-[340px_1fr] lg:items-center">
          <div className="space-y-4">
            <span className="text-xs font-semibold text-[#C2410C]">02 · Chrome Extension</span>
            <h2 className="font-display text-2xl font-semibold text-[#1B1918] sm:text-3xl">
              Docked side panel or quick 400px popup
            </h2>
            <p className="text-sm leading-relaxed text-[#5F5650]">
              Switch seamlessly between a compact toolbar popup and a persistent side panel while iterating on your live site.
            </p>

            <div className="inline-flex rounded-xl border border-[#E8DDD3] bg-[#FAF4EE] p-1">
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  setExtViewMode('sidepanel');
                }}
                className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  extViewMode === 'sidepanel' ? 'text-[#FFFFFF]' : 'text-[#5F5650]'
                }`}
              >
                {extViewMode === 'sidepanel' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-lg bg-gradient-to-r from-[#C2410C] to-[#F97316]"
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
                className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  extViewMode === 'popup' ? 'text-[#FFFFFF]' : 'text-[#5F5650]'
                }`}
              >
                {extViewMode === 'popup' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-lg bg-gradient-to-r from-[#C2410C] to-[#F97316]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Square className="h-3.5 w-3.5" />
                  Popup
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#EFE2D5] bg-gradient-to-br from-[#FFF4E8] to-[#F8F1EA] p-4 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-stretch min-h-[220px]">
              <div className="overflow-hidden rounded-xl border border-[#E8DDD3] bg-[#FFFFFF]">
                <img
                  src={SAMPLE_SITES[1].heroImage}
                  alt="Workspace preview docked beside PageLens"
                  referrerPolicy="no-referrer"
                  className="h-36 w-full object-cover sm:h-full"
                />
              </div>

              <motion.div
                style={{ transformOrigin: '100% 50%' }}
                animate={{
                  scaleX: extViewMode === 'popup' ? 0.88 : 1,
                  scaleY: extViewMode === 'popup' ? 0.94 : 1,
                  y: extViewMode === 'popup' ? -6 : 0,
                }}
                transition={SPRING_CRISP}
                className="flex w-full sm:w-[260px] flex-col overflow-hidden rounded-xl border border-[#EA580C]/40 bg-[#FFFFFF] shadow-[0_18px_36px_-18px_rgba(234,88,12,0.34)] will-change-transform transform-gpu"
              >
                <div className="flex items-center justify-between bg-gradient-to-r from-[#C2410C] to-[#F97316] px-3.5 py-2.5 text-[#FFFFFF]">
                  <span className="font-display text-xs font-semibold">PageLens</span>
                  <span className="font-mono text-[10px] text-[#FFEDD5]">
                    {extViewMode === 'popup' ? '400px Popup' : 'Docked'}
                  </span>
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-4 text-xs">
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium text-[#5F5650]">Overall Score</span>
                    <span className="font-mono text-2xl font-semibold text-[#15803D]">88</span>
                  </div>
                  <div className="space-y-1.5 border-t border-[#EFE6DD] pt-2.5 text-[#3A3430]">
                    <div className="flex justify-between"><span>UI / UX</span><span className="font-mono">91</span></div>
                    <div className="flex justify-between"><span>Performance</span><span className="font-mono">82</span></div>
                    <div className="flex justify-between"><span>Accessibility</span><span className="font-mono">94</span></div>
                  </div>
                  <div className="rounded-lg bg-gradient-to-r from-[#C2410C] to-[#EA580C] px-3 py-2 text-center font-semibold text-[#FFFFFF]">
                    92% Original Copy
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </div>

        {/* 3-Column Capabilities Strip */}
        <div className="grid gap-5 md:grid-cols-3">
          {[
            { num: '03', title: 'Measured DOM Checks', desc: 'Payload weight, heading skips, missing alt text, unlabeled inputs, script counts, and mobile viewport meta.' },
            { num: '04', title: 'Private Local History', desc: 'Every scan stays in your browser with search, grade filters, Markdown/JSON export, and no login required.' },
            { num: '05', title: 'Store-Ready Packaging', desc: 'Download both the full documentation kit and a clean runtime-only ZIP for Chrome Web Store publishing.' },
          ].map((item) => (
            <div key={item.num} className="rounded-3xl border border-[#E8DDD3] bg-[#FFFFFF] p-6 space-y-2">
              <span className="font-mono text-xs font-semibold text-[#EA580C]">{item.num}</span>
              <h3 className="font-display text-xl font-semibold text-[#1B1918]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[#5F5650]">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Warm Sunset Gradient Closing Banner */}
        <div className="relative flex flex-col items-start justify-between gap-6 overflow-hidden rounded-3xl bg-gradient-to-r from-[#B4340A] via-[#EA580C] to-[#F59E0B] p-8 text-[#FFFFFF] shadow-[0_24px_60px_-24px_rgba(234,88,12,0.5)] md:flex-row md:items-center sm:p-10">
          <div className="relative z-10 max-w-xl space-y-2">
            <h2 className="font-display text-3xl font-semibold text-[#FFFFFF]">
              Ready to grade your own site?
            </h2>
            <p className="text-sm leading-relaxed text-[#FFF3E8]">
              Paste any live URL, HTML snapshot, or draft copy and hear the mechanical chamber lock in your scores.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
            <MagneticButton
              type="button"
              onClick={() => {
                playMechanicalReload(soundEnabled);
                onStartGrading();
              }}
              className="rounded-xl bg-[#FFFFFF] px-7 py-3.5 text-sm font-bold text-[#C2410C] shadow-[0_10px_24px_-10px_rgba(124,45,18,0.4)] transition-colors hover:bg-[#FFF7ED] whitespace-nowrap cursor-pointer"
            >
              <span>Grade Your Website</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </MagneticButton>
            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onDownloadZip(true);
              }}
              className="rounded-xl border border-white/45 px-5 py-3.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-white/15 whitespace-nowrap cursor-pointer"
            >
              Store Upload ZIP
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
