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
  PanelRight,
  Puzzle,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { SAMPLE_SITES } from '../data/samples';
import { CHROME_WEBSTORE_URL } from '../lib/extensionLink';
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

const EXTENSION_SCREENSHOTS = [
  {
    id: 'quick-check',
    tab: 'Quick Check',
    title: 'Check any page in one click',
    caption: 'Speed, memory, Google listing, SEO, safety, and accessibility in plain English—no sign-in.',
    src: '/assets/aistudio/screenshot-1-1280x800_17cdc0b7.png',
    alt: 'PageLens Chrome extension Quick Check showing Speed 95, Listing 80, SEO 94, Access 77, Safety 46, and Fix these first priorities',
  },
  {
    id: 'google-test',
    tab: 'Google Test',
    title: 'A real Google speed test',
    caption: 'Lighthouse scores for phone or computer, paired with Google’s ranked "fix these first" advice.',
    src: '/assets/aistudio/screenshot-2-1280x800_cf655f44.png',
    alt: 'PageLens Chrome extension Google Test showing Lighthouse Speed, Accessibility, Best Practice, and SEO scores',
  },
  {
    id: 'similar-sites',
    tab: 'Similar Sites',
    title: 'Find websites like yours',
    caption: 'Discover related sites and take a quick look at their title, copy, and share tags.',
    src: '/assets/aistudio/screenshot-3-1280x800_8daeeedb.png',
    alt: 'PageLens Chrome extension Similar Sites tab listing related websites with Open and Quick look buttons',
  },
  {
    id: 'rivals',
    tab: 'Rivals',
    title: 'Compare with your rivals',
    caption: 'Pick up to 4 rivals and compare speed, page size, SEO, words, and structured data side by side.',
    src: '/assets/aistudio/screenshot-4-1280x800_3e5f3080.png',
    alt: 'PageLens Chrome extension Rivals tab comparing up to 4 websites with green best-in-row highlights',
  },
  {
    id: 'report',
    tab: 'Full Report',
    title: 'Download one full report',
    caption: 'Save everything as a PDF or standalone web page to share with your team or client.',
    src: '/assets/aistudio/screenshot-5-1280x800_1b94f39f.png',
    alt: 'PageLens downloadable PDF and HTML full report showing scores, Fix these first list, and loading timings',
  },
];

export function LandingPage({
  onStartGrading,
  onOpenOriginality,
  soundEnabled,
  onToggleSound,
}: LandingPageProps) {
  const [siteIdx, setSiteIdx] = useState(0);
  const [selectedPillarId, setSelectedPillarId] = useState('uiux');
  const [isReloading, setIsReloading] = useState(false);
  const [extViewMode, setExtViewMode] = useState<'sidepanel' | 'popup'>('sidepanel');
  const [activeShotIdx, setActiveShotIdx] = useState(0);
  const prefersReduced = useReducedMotion();
  const deckControls = useAnimationControls();
  const activeShot = EXTENSION_SCREENSHOTS[activeShotIdx];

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
    <div className="w-full bg-[#FBF7F2]">
      {/* Editorial Hero Header */}
      <section className="mx-auto max-w-[1380px] px-5 pt-10 pb-6 sm:px-8 lg:pt-14">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between border-b border-[#E5D8CE] pb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#5E4B50]">
              Page Insights &amp; Website Analytics · Easy English · No sign-in · Made by Atif Ubed
            </p>
            <MaskedHeadline
              text="Know what’s broken before you ship."
              className="mt-2.5 font-display font-semibold leading-[1.06] tracking-[-0.025em] text-[#241016]"
              style={{ fontSize: 'clamp(2.25rem, 4.3vw, 3.65rem)' }}
              delay={0.02}
            />
            <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-[#5E4B50] sm:text-base">
              See in plain English how fast any site loads, how much memory it uses, whether Google can list it, and what to fix first—plus Google Lighthouse tests, similar sites, rivals, and AI originality checks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <MagneticButton
              type="button"
              onClick={() => {
                playMechanicalReload(soundEnabled);
                onStartGrading();
              }}
              className="rounded-lg bg-[#5C1025] px-5 py-3 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#3B0A16] whitespace-nowrap cursor-pointer"
            >
              <span>Grade a Website</span>
              <ArrowRight className="h-4 w-4" />
            </MagneticButton>

            <a
              href={CHROME_WEBSTORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => playTick(soundEnabled)}
              className="flex items-center gap-2 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3 text-sm font-medium text-[#241016] transition-colors hover:border-[#241016] whitespace-nowrap cursor-pointer"
            >
              <Puzzle className="h-4 w-4 text-[#5C1025]" />
              <span>Add Extension</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#7A6369]" />
            </a>

            <button
              type="button"
              onClick={onToggleSound}
              title="Toggle mechanical reload sound effects"
              className="flex items-center gap-1.5 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-3 text-xs font-medium text-[#5E4B50] transition-colors hover:border-[#241016] hover:text-[#241016] whitespace-nowrap cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-[#5C1025]" /> : <VolumeX className="h-4 w-4" />}
              <span>{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
            </button>
          </div>
        </div>

        {/* Interactive Sample Audit Switcher */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#E5D8CE] bg-[#F3ECE2] p-0.5">
            {DASHBOARDS.map((d, idx) => {
              const selected = idx === siteIdx;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => switchSite(idx)}
                  className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    selected ? 'text-[#FFFFFF]' : 'text-[#5E4B50] hover:text-[#241016]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="dashboardSiteTab"
                      transition={SPRING_CRISP}
                      className="absolute inset-0 rounded-md bg-[#241016]"
                    />
                  )}
                  <span className="relative z-10">{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline font-mono text-xs text-[#7A6369]">
              {active.domain}
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => switchSite()}
              className="flex items-center gap-1.5 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#241016] transition-colors hover:border-[#241016] whitespace-nowrap cursor-pointer"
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
          {/* Left Column: Deep Burgundy Score Instrument Panel matching the extension */}
          <div className="flex flex-col justify-between rounded-xl border border-[#61182B] bg-gradient-to-b from-[#4A0C1C] to-[#2B0610] p-6 text-[#FBF7F2]">
            <div>
              <div className="flex items-baseline justify-between gap-2 border-b border-[#FFFFFF]/15 pb-3">
                <span className="text-xs font-medium text-[#EBD8DD]">Composite score</span>
                <span className="font-mono text-[11px] text-[#C5A8B0]">{active.domain}</span>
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
                  className="mt-5 text-center text-xs leading-relaxed text-[#C5A8B0]"
                >
                  {active.summary}
                </motion.p>
              </AnimatePresence>
            </div>

            <div className="mt-6 border-t border-[#4A1A26] pt-4">
              <div className="flex items-baseline justify-between text-xs font-medium text-[#E7E5E4]">
                <span>Open issues</span>
                <span className="font-mono text-[11px] text-[#C5A8B0]">{active.gaps.length} flagged</span>
              </div>

              <div className="mt-2.5 divide-y divide-[#4E1D2A]">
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
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E899AA]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7A6369]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-snug text-[#F5F5F4]">
                          {gap.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#7A6369]">{gap.pillar}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-medium text-[#F3C4CE] whitespace-nowrap shrink-0">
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
                        ? 'border-[#241016] bg-[#FFFFFF]'
                        : 'border-[#E5D8CE] bg-[#FFFFFF] hover:border-[#CCB7AE]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-xs font-medium text-[#241016] truncate">
                        {pillar.label}
                      </span>
                      <span className={`font-mono text-xs font-semibold ${toneTextClass(pillar.score)}`}>
                        {pillar.grade}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between gap-1 mb-2">
                        <span className="font-mono text-2xl font-semibold tabular-nums leading-none text-[#241016]">
                          {pillar.score}
                        </span>
                        <span className="text-[11px] text-[#7A6369]">{pillar.status}</span>
                      </div>
                      <MetricBar value={pillar.score} color={color} delay={idx * 0.04} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5D8CE] bg-[#F3ECE2] px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#3F2930]">
                <span className="font-semibold text-[#241016]">{selectedPillar.label}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedPillar.detail}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  onStartGrading();
                }}
                className="font-semibold text-[#3B0A16] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
              >
                Open in Grader
              </button>
            </div>

            <div className="grid flex-1 gap-4 xl:grid-cols-[minmax(0,1fr)_270px]">
              <div className="rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5 sm:p-6">
                <ScoreTrendChart data={active.history} activeName={active.name} />
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5 sm:p-6">
                <div>
                  <div className="text-xs font-medium text-[#5E4B50]">Originality score</div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span
                      className={`font-mono text-4xl font-semibold tabular-nums leading-none ${toneTextClass(
                        active.originality,
                      )}`}
                    >
                      {active.originality}%
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[#241016]">
                    {active.aiVerdict}
                  </div>
                  <div className="mt-3">
                    <MetricBar
                      value={active.originality}
                      color={toneHex(active.originality)}
                      delay={0.08}
                    />
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#5E4B50]">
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
                  className="mt-5 flex w-full items-center justify-between rounded-lg bg-[#241016] px-4 py-2.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] cursor-pointer"
                >
                  <span>Check your copy</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#F3C4CE]" />
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Extension Screenshot Showcase matching PageLens 2.2.0 */}
      <section className="mx-auto max-w-[1380px] px-5 pb-16 sm:px-8">
        <div className="overflow-hidden rounded-2xl border border-[#61182B] bg-gradient-to-br from-[#3B0A16] via-[#4A0C1C] to-[#6B152B] text-[#FBF7F2]">
          <div className="border-b border-[#FFFFFF]/12 bg-[#2A0710]">
            <img
              src="/assets/aistudio/marquee-1400x560_c7ed7f3a.png"
              alt="PageLens — Page insights in easy English: Speed, SEO, Google listing, safety, accessibility, a real Google speed test, similar sites and rivals"
              className="aspect-[5/2] w-full object-cover"
            />
          </div>

          <div className="p-6 sm:p-8 lg:p-10">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <div className="font-mono text-xs uppercase tracking-wider text-[#F3C4CE]">
                PageLens 2.2.0 Chrome Extension
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#FBF7F2] sm:text-3xl">
                {activeShot.title}
              </h2>
              <p className="text-sm leading-relaxed text-[#EBD8DD]">
                {activeShot.caption}
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#FFFFFF]/15 bg-[#2A0710]/60 p-1">
              {EXTENSION_SCREENSHOTS.map((shot, idx) => {
                const selected = idx === activeShotIdx;
                return (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={() => {
                      playTick(soundEnabled);
                      setActiveShotIdx(idx);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? 'bg-[#FBF7F2] text-[#3B0A16]'
                        : 'text-[#EBD8DD] hover:text-[#FFFFFF]'
                    }`}
                  >
                    {shot.tab}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 overflow-hidden rounded-xl border border-[#FFFFFF]/20 bg-[#2A0710] shadow-[0_24px_60px_-24px_rgba(20,4,8,0.65)]">
            <AnimatePresence mode="wait">
              <motion.img
                key={activeShot.id}
                src={activeShot.src}
                alt={activeShot.alt}
                initial={{ opacity: 0.25, scale: 0.992 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0.25, scale: 0.992 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="aspect-[16/10] w-full object-cover"
              />
            </AnimatePresence>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {EXTENSION_SCREENSHOTS.map((shot, idx) => {
              const selected = idx === activeShotIdx;
              return (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => {
                    playTick(soundEnabled);
                    setActiveShotIdx(idx);
                  }}
                  className={`group overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-[#FBF7F2] ring-1 ring-[#FBF7F2]/60'
                      : 'border-[#FFFFFF]/20 opacity-75 hover:opacity-100 hover:border-[#FFFFFF]/50'
                  }`}
                >
                  <img
                    src={shot.src}
                    alt={`${shot.tab} thumbnail`}
                    className="aspect-[16/10] w-full object-cover"
                  />
                  <div className="bg-[#2A0710] px-2.5 py-1.5 text-[11px] font-medium text-[#FBF7F2] truncate">
                    {shot.tab}
                  </div>
                </button>
              );
            })}
          </div>
          </div>
        </div>
      </section>

      {/* Editorial Breakdown Sections separated by crisp hairlines */}
      <section className="mx-auto max-w-[1380px] px-5 pb-20 sm:px-8">
        {/* 01 · Copy Originality Comparison */}
        <div className="grid gap-8 border-t border-[#E5D8CE] py-14 lg:grid-cols-[340px_1fr] lg:items-start">
          <div className="space-y-3">
            <span className="font-mono text-xs text-[#7A6369]">01. Copy check</span>
            <h2 className="font-display text-2xl font-semibold text-[#241016] sm:text-3xl">
              Spot filler phrasing before readers do
            </h2>
            <p className="text-sm leading-relaxed text-[#5E4B50]">
              Scores sentence length variation, lexical range, and overused templates—then proposes grounded rewrites line by line.
            </p>
            <button
              type="button"
              onClick={() => {
                playTick(soundEnabled);
                onOpenOriginality();
              }}
              className="pt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[#3B0A16] hover:underline underline-offset-4 cursor-pointer"
            >
              <span>Open Originality Checker</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {REDLINE_COMPARE.map((card) => (
              <div
                key={card.label}
                className="flex flex-col justify-between rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-6"
              >
                <div>
                  <div
                    className={`text-xs font-semibold ${
                      card.tone === 'crimson' ? 'text-[#BE123C]' : 'text-[#059669]'
                    }`}
                  >
                    {card.label}
                  </div>
                  <p
                    className={`mt-3 font-display text-base leading-snug sm:text-lg ${
                      card.tone === 'crimson'
                        ? 'text-[#5E4B50] line-through decoration-[#BE123C]/50'
                        : 'text-[#241016]'
                    }`}
                  >
                    “{card.text}”
                  </p>
                </div>
                <p className="mt-5 border-t border-[#EBE0D6] pt-3 text-xs text-[#7A6369]">
                  {card.note}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 02 · Chrome Extension Layout */}
        <div className="grid gap-8 border-t border-[#E5D8CE] py-14 lg:grid-cols-[340px_1fr] lg:items-center">
          <div className="space-y-4">
            <span className="font-mono text-xs text-[#7A6369]">02. Chrome extension</span>
            <h2 className="font-display text-2xl font-semibold text-[#241016] sm:text-3xl">
              Side panel or quick popup
            </h2>
            <p className="text-sm leading-relaxed text-[#5E4B50]">
              Keep the grader docked alongside your active tab while you edit, or pop open the compact 400px view for a spot check.
            </p>

            <div className="inline-flex rounded-lg border border-[#E5D8CE] bg-[#F3ECE2] p-0.5">
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  setExtViewMode('sidepanel');
                }}
                className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  extViewMode === 'sidepanel' ? 'text-[#FFFFFF]' : 'text-[#5E4B50]'
                }`}
              >
                {extViewMode === 'sidepanel' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#241016]"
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
                  extViewMode === 'popup' ? 'text-[#FFFFFF]' : 'text-[#5E4B50]'
                }`}
              >
                {extViewMode === 'popup' && (
                  <motion.span
                    layoutId="landingExtToggle"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#241016]"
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
            <div className="overflow-hidden rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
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
              className="flex w-full sm:w-[252px] flex-col overflow-hidden rounded-xl border border-[#241016] bg-[#FFFFFF] will-change-transform transform-gpu"
            >
              <div className="flex items-center justify-between bg-[#241016] px-3.5 py-2.5 text-[#FBF7F2]">
                <span className="font-display text-xs font-semibold">PageLens</span>
                <span className="font-mono text-[10px] text-[#C5A8B0]">
                  {extViewMode === 'popup' ? '400px' : 'Docked'}
                </span>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-3 p-4 text-xs">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium text-[#5E4B50]">Overall</span>
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#059669]">88</span>
                </div>
                <div className="space-y-1.5 border-t border-[#EBE0D6] pt-2.5 text-[#3F2930]">
                  <div className="flex justify-between"><span>UI / UX</span><span className="font-mono tabular-nums">91</span></div>
                  <div className="flex justify-between"><span>Performance</span><span className="font-mono tabular-nums">82</span></div>
                  <div className="flex justify-between"><span>Accessibility</span><span className="font-mono tabular-nums">94</span></div>
                </div>
                <div className="rounded-md bg-[#F3ECE2] px-3 py-2 text-center font-medium text-[#241016]">
                  92% original copy
                </div>
              </div>
            </motion.div>
          </div>
        </div>

        {/* 03–05 · Hairline Capabilities Row (no redundant card wrappers) */}
        <div className="grid gap-8 border-t border-[#E5D8CE] py-14 md:grid-cols-3">
          {[
            { num: '03', title: 'Quick Check in Chrome', desc: 'Load time, memory (RAM), Google listing (robots.txt, sitemap, noindex, canonical), SEO basics, accessibility, HTTPS & headers, images, outside scripts, phone layout, reading level, and broken links.' },
            { num: '04', title: 'Google Test, Similar & Rivals', desc: 'Run real Google Lighthouse scores for phone or computer, discover similar sites, and compare up to 4 rivals side by side with plain-English fix lists.' },
            { num: '05', title: 'Private history & PDF reports', desc: 'Save your last 60 results on your computer and export one full PDF or web-page report. No ads, no selling data, no account.' },
          ].map((item) => (
            <div key={item.num} className="space-y-2">
              <span className="font-mono text-xs text-[#7A6369]">{item.num}</span>
              <h3 className="font-display text-xl font-semibold text-[#241016]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[#5E4B50]">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Quiet Editorial Closing Band */}
        <div className="flex flex-col items-start justify-between gap-6 border-t border-[#E5D8CE] pt-14 md:flex-row md:items-center">
          <div className="max-w-xl space-y-1.5">
            <h2 className="font-display text-3xl font-semibold text-[#241016]">
              Run a real audit on your site
            </h2>
            <p className="text-sm leading-relaxed text-[#5E4B50]">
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
              className="rounded-lg bg-[#5C1025] px-6 py-3 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#3B0A16] whitespace-nowrap cursor-pointer"
            >
              <span>Grade a Website</span>
              <ArrowRight className="h-4 w-4" />
            </MagneticButton>
            <a
              href={CHROME_WEBSTORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => playTick(soundEnabled)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-5 py-3 text-sm font-medium text-[#241016] transition-colors hover:border-[#241016] whitespace-nowrap cursor-pointer"
            >
              <Puzzle className="h-4 w-4 text-[#5C1025]" />
              <span>Add Extension</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#7A6369]" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
