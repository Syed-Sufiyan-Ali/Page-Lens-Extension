import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { playMechanicalReload, playTick } from '../lib/sound';
import { normalizeUrlInput } from '../lib/urlUtils';
import {
  AmbientField,
  EASE_EDITORIAL,
  MagneticButton,
  MaskedHeadline,
  SPRING_CRISP,
  SURVEY_STEP_VARIANTS,
} from './LensMotion';
import Logo from './Logo';

export interface SurveyLaunchOptions {
  url?: string;
  targetView?: 'simulator' | 'batch' | 'originality';
  autoRun?: boolean;
}

interface LandingPageProps {
  onStartGrading: () => void;
  onOpenOriginality: () => void;
  onLaunchFromSurvey?: (opts: SurveyLaunchOptions) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

interface SurveyAnswers {
  heardFrom: string;
  heardFromOther: string;
  discoveryStory: string;
  ageGroup: string;
  industry: string;
  organization: string;
  role: string;
  bringsYouHere: string[];
  goals: string[];
  goalNote: string;
  priorInteraction: string;
  openFeedback: string;
  targetUrl: string;
}

const INITIAL_ANSWERS: SurveyAnswers = {
  heardFrom: '',
  heardFromOther: '',
  discoveryStory: '',
  ageGroup: '',
  industry: '',
  organization: '',
  role: '',
  bringsYouHere: [],
  goals: [],
  goalNote: '',
  priorInteraction: '',
  openFeedback: '',
  targetUrl: '',
};

const HEARD_FROM_OPTIONS = [
  'Search engine (Google / Bing)',
  'Chrome Web Store',
  'Colleague or friend',
  'Developer community or social post',
  'GitHub or portfolio link',
  'Somewhere else',
];

const DISCOVERY_STARTERS = [
  'Looking for a fast website grader',
  'Found the Chrome extension',
  'Shared by a teammate',
  'Checking a portfolio or launch link',
];

const AGE_GROUPS = [
  'Under 18',
  '18 – 24',
  '25 – 34',
  '35 – 44',
  '45 – 54',
  '55 or above',
  'Prefer not to say',
];

const INDUSTRIES = [
  'Software & Web Engineering',
  'Design & Creative Agency',
  'University / Student Research',
  'SaaS / Tech Startup',
  'E-commerce & Retail',
  'Independent / Freelance',
];

const ROLES = [
  'Frontend / Full-Stack Developer',
  'UI / UX Designer',
  'Founder / Solo Builder',
  'Product Manager',
  'Student / Researcher',
  'SEO / Growth Specialist',
  'QA / Accessibility Engineer',
  'Other',
];

const BRINGS_OPTIONS = [
  'Auditing speed, UX & accessibility',
  'Checking if copy sounds AI-generated',
  'Finding real-time competitors',
  'Batch-scanning a full sitemap',
  'Trying the Chrome extension',
  'Just exploring the tool',
];

const ACHIEVE_GOALS = [
  'Ship a cleaner site before launch',
  'Boost Lighthouse & load speed',
  'Outrank competitors in my niche',
  'Fix accessibility & contrast gaps',
  'Export a client-ready audit report',
];

const PRIOR_INTERACTION_OPTIONS = [
  'First time here',
  'Used the PageLens Chrome extension',
  'Graded a site here before',
  'Followed the developers’ projects',
];

// Step 0 = Welcome, Steps 1..8 = Questions, Step 9 = Completion
const TOTAL_QUESTIONS = 8;

export function LandingPage({
  onStartGrading,
  onOpenOriginality,
  onLaunchFromSurvey,
  soundEnabled,
  onToggleSound,
}: LandingPageProps) {
  const [mode, setMode] = useState<'gateway' | 'survey'>('gateway');
  const [step, setStep] = useState<number>(0);
  const [direction, setDirection] = useState<number>(1);
  const [answers, setAnswers] = useState<SurveyAnswers>(INITIAL_ANSWERS);
  const [urlError, setUrlError] = useState<string | null>(null);

  const prefersReduced = useReducedMotion();

  const goToStep = (nextStep: number) => {
    setDirection(nextStep >= step ? 1 : -1);
    setUrlError(null);
    setStep(nextStep);
  };

  const toggleMulti = (field: 'bringsYouHere' | 'goals', value: string) => {
    playTick(soundEnabled);
    setAnswers((prev) => {
      const exists = prev[field].includes(value);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((v) => v !== value) : [...prev[field], value],
      };
    });
  };

  const handleGoStraightToWork = (overrideUrl?: string) => {
    const trimmed = (overrideUrl ?? answers.targetUrl).trim();
    let normalizedUrl: string | undefined;

    if (trimmed) {
      const norm = normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false });
      if (!norm) {
        setUrlError('Enter a valid public website URL (e.g. example.com) or leave it blank.');
        return;
      }
      normalizedUrl = norm;
    }

    playMechanicalReload(soundEnabled);

    if (onLaunchFromSurvey) {
      let targetView: 'simulator' | 'batch' | 'originality' = 'simulator';
      if (
        answers.bringsYouHere.length === 1 &&
        answers.bringsYouHere[0] === 'Batch-scanning a full sitemap'
      ) {
        targetView = 'batch';
      } else if (
        answers.bringsYouHere.length === 1 &&
        answers.bringsYouHere[0] === 'Checking if copy sounds AI-generated'
      ) {
        targetView = 'originality';
      }

      onLaunchFromSurvey({
        url: normalizedUrl,
        targetView,
        autoRun: Boolean(normalizedUrl && targetView === 'simulator'),
      });
      return;
    }

    if (
      answers.bringsYouHere.length === 1 &&
      answers.bringsYouHere[0] === 'Checking if copy sounds AI-generated'
    ) {
      onOpenOriginality();
    } else {
      onStartGrading();
    }
  };

  const progressRatio =
    step === 0 ? 0.06 : step > TOTAL_QUESTIONS ? 1 : step / TOTAL_QUESTIONS;

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#F3EDE2] text-[#241016]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 workbench-grid opacity-35" />
      <AmbientField />

      <AnimatePresence mode="wait">
        {mode === 'gateway' ? (
          /* ===================== ENTRY GATEWAY ===================== */
          <motion.div
            key="entry-gateway"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.16, ease: EASE_EDITORIAL }}
            className="relative z-10 mx-auto flex min-h-screen w-full max-w-[1320px] flex-col justify-between px-6 py-7 sm:px-10 sm:py-9"
          >
            {/* Whisper-quiet top corner bar: wordmark + SFX toggle only */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Logo size={28} className="rounded-md shadow-[0_6px_16px_-4px_rgba(82,27,41,0.38)]" />
                <span className="font-display text-lg font-semibold tracking-tight text-[#241016]">
                  PageLens
                </span>
              </div>

              <button
                type="button"
                onClick={onToggleSound}
                title="Toggle subtle interface sound"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#521B29]/15 bg-[#FFF9F0] px-3 py-1.5 text-xs font-medium text-[#5A3F47] transition-colors hover:border-[#521B29]/45 hover:text-[#241016] cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-[#521B29]" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
              </button>
            </div>

            {/* Central Dual-Portal Choice — Holographic Dimensional Entrance */}
            <div className="my-auto py-8 sm:py-12">
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: EASE_EDITORIAL }}
                className="mb-8 sm:mb-10 flex items-center justify-center gap-4 font-mono text-xs tracking-[0.04em] text-[#785B63]"
              >
                <span className="h-px w-12 bg-gradient-to-r from-transparent to-[#762B3C]/45" />
                <span>Choose your entrance</span>
                <span className="h-px w-12 bg-gradient-to-l from-transparent to-[#762B3C]/45" />
              </motion.div>

              <div className="relative mx-auto max-w-[1040px]">
                {/* Holographic optical reticle behind the dual portals */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 600 300"
                  className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[360px] w-[720px] -translate-x-1/2 -translate-y-1/2 opacity-45 hidden md:block"
                  fill="none"
                >
                  <circle cx="300" cy="150" r="142" stroke="#521B29" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="3 7" />
                  <circle cx="300" cy="150" r="104" stroke="#762B3C" strokeOpacity="0.12" strokeWidth="1" />
                  <line x1="20" y1="150" x2="580" y2="150" stroke="#521B29" strokeOpacity="0.08" strokeWidth="1" />
                </svg>

                {/* Recessed HUD plinth behind the stepped portals for foreground/background depth */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-3.5 hidden rounded-[28px] surface-recessed opacity-75 md:block"
                >
                  <span className="absolute left-3 top-3 h-3 w-3 border-l border-t border-[#521B29]/25" />
                  <span className="absolute right-3 top-3 h-3 w-3 border-r border-t border-[#521B29]/25" />
                  <span className="absolute left-3 bottom-3 h-3 w-3 border-l border-b border-[#521B29]/25" />
                  <span className="absolute right-3 bottom-3 h-3 w-3 border-r border-b border-[#521B29]/25" />
                </div>

                <div className="relative grid gap-5 sm:gap-7 md:grid-cols-2 md:items-stretch">
                  {/* Portal 01: Hop in for a Survey (Soft Cream #FFF9F0 elevated plate) */}
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalReload(soundEnabled);
                      setStep(0);
                      setDirection(1);
                      setMode('survey');
                    }}
                    className="group relative flex min-h-[270px] sm:min-h-[368px] md:-translate-y-2.5 flex-col justify-between overflow-hidden rounded-2xl surface-plate-interactive p-7 sm:p-10 text-left hover:-translate-y-1 md:hover:-translate-y-3.5 active:scale-[0.985] cursor-pointer"
                  >
                    {/* HUD corner ticks */}
                    <span aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-2.5 w-2.5 border-l border-t border-[#521B29]/30 transition-colors group-hover:border-[#521B29]" />
                    <span aria-hidden="true" className="pointer-events-none absolute right-3 bottom-3 h-2.5 w-2.5 border-r border-b border-[#521B29]/30 transition-colors group-hover:border-[#521B29]" />

                    {/* Fine optical arc filigree in top right */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 240 240"
                      className="pointer-events-none absolute -right-14 -top-14 h-64 w-64 text-[#521B29]/[0.08] transition-colors duration-300 group-hover:text-[#762B3C]/[0.15]"
                      fill="none"
                    >
                      <circle cx="120" cy="120" r="96" stroke="currentColor" strokeWidth="1" />
                      <circle cx="120" cy="120" r="68" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
                      <circle cx="120" cy="120" r="40" stroke="currentColor" strokeWidth="1" strokeDasharray="2 4" />
                    </svg>

                    <div className="relative z-10 flex items-center justify-between">
                      <span className="font-mono text-xs tabular-nums tracking-wider text-[#785B63]">
                        01 · Optional
                      </span>
                      <span className="mx-4 h-px flex-1 bg-[#DDD0C2] transition-colors duration-200 group-hover:bg-[#762B3C]/45" />
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#521B29]/25 bg-[#F3EDE2] text-[#521B29] shadow-sm transition-all duration-200 group-hover:translate-x-1 group-hover:border-[#521B29] group-hover:bg-[#521B29] group-hover:text-[#FFF9F0]">
                        <ArrowRight className="h-4 w-4" />
                      </span>
                    </div>

                    <div className="relative z-10 space-y-2.5 pt-10">
                      <h1
                        className="font-display font-semibold leading-[1.06] tracking-[-0.025em] text-[#241016]"
                        style={{ fontSize: 'clamp(1.9rem, 3.2vw, 2.75rem)' }}
                      >
                        Hop in for a Survey
                      </h1>
                      <p className="max-w-xs text-sm leading-relaxed text-[#5A3F47]">
                        Share a quick two-minute introduction.
                      </p>
                    </div>
                  </button>

                  {/* Portal 02: Go Straight to Work (Deep Burgundy #521B29 -> Crimson #762B3C command slab) */}
                  <button
                    type="button"
                    onClick={() => handleGoStraightToWork('')}
                    className="group relative flex min-h-[270px] sm:min-h-[368px] md:translate-y-2.5 flex-col justify-between overflow-hidden rounded-2xl surface-burgundy p-7 sm:p-10 text-left text-[#FFF9F0] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 md:hover:translate-y-1 hover:shadow-[inset_0_1px_0_rgba(255,249,240,0.28),0_26px_54px_-20px_rgba(52,15,25,0.68)] active:scale-[0.985] cursor-pointer"
                  >
                    {/* HUD corner ticks */}
                    <span aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-2.5 w-2.5 border-l border-t border-[#FFF9F0]/30 transition-colors group-hover:border-[#FFF9F0]/70" />
                    <span aria-hidden="true" className="pointer-events-none absolute right-3 bottom-3 h-2.5 w-2.5 border-r border-b border-[#FFF9F0]/30 transition-colors group-hover:border-[#FFF9F0]/70" />

                    {/* Fine optical arc filigree on burgundy surface */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 240 240"
                      className="pointer-events-none absolute -right-14 -top-14 h-64 w-64 text-[#FFF9F0]/[0.09] transition-colors duration-300 group-hover:text-[#FFF9F0]/[0.16]"
                      fill="none"
                    >
                      <circle cx="120" cy="120" r="96" stroke="currentColor" strokeWidth="1" />
                      <circle cx="120" cy="120" r="68" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
                      <circle cx="120" cy="120" r="40" stroke="currentColor" strokeWidth="1" strokeDasharray="2 4" />
                    </svg>

                    <div className="relative z-10 flex items-center justify-between">
                      <span className="font-mono text-xs tabular-nums tracking-wider text-[#F3EDE2]/85">
                        02 · Direct
                      </span>
                      <span className="mx-4 h-px flex-1 bg-[#FFF9F0]/22 transition-colors duration-200 group-hover:bg-[#FFF9F0]/48" />
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#FFF9F0]/30 bg-[#FFF9F0]/10 text-[#FFF9F0] transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#FFF9F0]/80 group-hover:bg-[#FFF9F0] group-hover:text-[#521B29]">
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>

                    <div className="relative z-10 space-y-2.5 pt-10">
                      <h2
                        className="font-display font-semibold leading-[1.06] tracking-[-0.025em] text-[#FFF9F0]"
                        style={{ fontSize: 'clamp(1.9rem, 3.2vw, 2.75rem)' }}
                      >
                        Go Straight to Work
                      </h2>
                      <p className="max-w-xs text-sm leading-relaxed text-[#F3EDE2]/90">
                        Enter the workspace immediately.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Quiet bottom hairline signature */}
            <div className="flex items-center justify-center font-mono text-[11px] text-[#785B63]">
              <span>Minimal Digital Entrance · PageLens</span>
            </div>
          </motion.div>
        ) : (
          /* ===================== DEDICATED SURVEY EXPERIENCE ===================== */
          <motion.div
            key="survey-experience"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.16, ease: EASE_EDITORIAL }}
            className="relative z-10 mx-auto flex min-h-screen w-full max-w-[920px] flex-col justify-between px-4 py-6 sm:px-8 sm:py-10"
          >
            {/* Top Survey Header & Progress Indicator */}
            <div className="w-full">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => {
                    playTick(soundEnabled);
                    setMode('gateway');
                  }}
                  className="inline-flex items-center gap-2 text-xs font-medium text-[#5A3F47] transition-colors hover:text-[#241016] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Entrance</span>
                </button>

                <span className="font-mono text-xs text-[#785B63]">
                  {step === 0
                    ? 'Introduction'
                    : step > TOTAL_QUESTIONS
                      ? 'Completed'
                      : `${step} / ${TOTAL_QUESTIONS}`}
                </span>

                <button
                  type="button"
                  onClick={() => handleGoStraightToWork('')}
                  className="text-xs font-semibold text-[#521B29] hover:text-[#762B3C] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                >
                  Go Straight to Work
                </button>
              </div>

              <div className="mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-[#DDD0C2]">
                <motion.div
                  className="h-full origin-left bg-gradient-to-r from-[#521B29] to-[#762B3C] will-change-transform"
                  initial={false}
                  animate={{ scaleX: progressRatio }}
                  transition={SPRING_CRISP}
                />
              </div>
            </div>

            {/* Central Single-Question Conversational Stage */}
            <div className="my-auto py-6 sm:py-10">
              <div className="relative overflow-hidden surface-plate rounded-2xl p-6 sm:p-10 md:p-12">
              {/* HUD corner markers */}
              <span aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-2.5 w-2.5 border-l border-t border-[#521B29]/25" />
              <span aria-hidden="true" className="pointer-events-none absolute right-3 top-3 h-2.5 w-2.5 border-r border-t border-[#521B29]/25" />
              <span aria-hidden="true" className="pointer-events-none absolute left-3 bottom-3 h-2.5 w-2.5 border-l border-b border-[#521B29]/25" />
              <span aria-hidden="true" className="pointer-events-none absolute right-3 bottom-3 h-2.5 w-2.5 border-r border-b border-[#521B29]/25" />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#762B3C]/45 to-transparent" />
              <AnimatePresence mode="wait" custom={direction}>
                {/* STEP 0: WELCOMING INTRO */}
                {step === 0 && (
                  <motion.div
                    key="q-intro"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl text-center space-y-6"
                  >
                    <p className="font-mono text-xs tracking-[0.04em] text-[#785B63]">
                      Welcome to PageLens
                    </p>
                    <MaskedHeadline
                      text="Glad you stopped by. Mind sharing a quick intro?"
                      className="justify-center font-display font-semibold leading-[1.08] text-[#241016]"
                      style={{ fontSize: 'clamp(2rem, 3.8vw, 3.1rem)' }}
                    />
                    <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5A3F47]">
                      Eight conversational questions—one screen at a time. Skip anything you prefer, or step right into the workspace whenever you’re ready.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                      <MagneticButton
                        type="button"
                        onClick={() => {
                          playMechanicalReload(soundEnabled);
                          goToStep(1);
                        }}
                        className="rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-7 py-3.5 text-sm font-semibold text-[#FFF9F0] shadow-[0_12px_28px_-10px_rgba(82,27,41,0.55)] hover:from-[#340F19] hover:to-[#521B29] whitespace-nowrap cursor-pointer"
                      >
                        <span>Start Survey</span>
                        <ArrowRight className="h-4 w-4" />
                      </MagneticButton>
                      <button
                        type="button"
                        onClick={() => handleGoStraightToWork('')}
                        className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-5 py-3.5 text-sm font-medium text-[#241016] transition-colors hover:border-[#521B29] whitespace-nowrap cursor-pointer"
                      >
                        Skip to Workspace
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* QUESTION 1: Where did you hear about us? (Multiple-choice single-select + optional text) */}
                {step === 1 && (
                  <motion.div
                    key="q-1"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 01</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        Where did you hear about us?
                      </h2>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {HEARD_FROM_OPTIONS.map((option) => {
                        const selected = answers.heardFrom === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              playTick(soundEnabled);
                              setAnswers((p) => ({ ...p, heardFrom: option }));
                              if (option !== 'Somewhere else') {
                                goToStep(2);
                              }
                            }}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-4 text-left text-sm font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer ${
                              selected
                                ? 'border-[#521B29] bg-[#FAF1EE] text-[#241016] shadow-[0_8px_22px_-12px_rgba(82,27,41,0.35)]'
                                : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/55'
                            }`}
                          >
                            <span>{option}</span>
                            {selected && <Check className="h-4 w-4 shrink-0 text-[#5C1025]" />}
                          </button>
                        );
                      })}
                    </div>

                    {answers.heardFrom === 'Somewhere else' && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
                      >
                        <input
                          type="text"
                          value={answers.heardFromOther}
                          onChange={(e) =>
                            setAnswers((p) => ({ ...p, heardFromOther: e.target.value }))
                          }
                          placeholder="Tell us briefly where you heard about us..."
                          className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-4 py-3 text-sm text-[#241016] placeholder-[#8E757D] focus:border-[#521B29] focus:outline-none"
                        />
                      </motion.div>
                    )}

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(0);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(2);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(2);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 2: How did you discover our website? (Short text + quick suggestions) */}
                {step === 2 && (
                  <motion.div
                    key="q-2"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 02</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        How did you discover our website?
                      </h2>
                      <p className="text-sm text-[#5E4B50]">
                        Write a quick line or tap one of the prompts below.
                      </p>
                    </div>

                    <div className="space-y-3.5">
                      <input
                        type="text"
                        value={answers.discoveryStory}
                        onChange={(e) =>
                          setAnswers((p) => ({ ...p, discoveryStory: e.target.value }))
                        }
                        placeholder="e.g. Found it while searching for a website speed & SEO audit..."
                        className="w-full rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3.5 text-sm text-[#241016] placeholder-[#9D858D] focus:border-[#5C1025] focus:outline-none"
                      />

                      <div className="grid gap-2 sm:grid-cols-2">
                        {DISCOVERY_STARTERS.map((starter) => {
                          const active = answers.discoveryStory === starter;
                          return (
                            <button
                              key={starter}
                              type="button"
                              onClick={() => {
                                playTick(soundEnabled);
                                setAnswers((p) => ({ ...p, discoveryStory: starter }));
                              }}
                              className={`rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'border-[#5C1025] bg-[#FBF2F4] text-[#241016] font-medium'
                                  : 'border-[#E5D8CE] bg-[#FFFFFF]/80 text-[#5E4B50] hover:border-[#241016] hover:text-[#241016]'
                              }`}
                            >
                              {starter}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(1);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(3);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(3);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 3: What is your age group? (Dropdown selection) */}
                {step === 3 && (
                  <motion.div
                    key="q-3"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 03</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        What is your age group?
                      </h2>
                      <p className="text-sm text-[#5E4B50]">
                        Helps us understand who uses the platform—completely optional.
                      </p>
                    </div>

                    <div className="relative">
                      <label htmlFor="survey-age-select" className="sr-only">
                        Age group
                      </label>
                      <select
                        id="survey-age-select"
                        value={answers.ageGroup}
                        onChange={(e) => {
                          playTick(soundEnabled);
                          setAnswers((p) => ({ ...p, ageGroup: e.target.value }));
                        }}
                        className="w-full appearance-none rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3.5 pr-11 text-sm font-medium text-[#241016] transition-colors focus:border-[#5C1025] focus:outline-none cursor-pointer"
                      >
                        <option value="">Select an age group…</option>
                        {AGE_GROUPS.map((age) => (
                          <option key={age} value={age}>
                            {age}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6369]" />
                    </div>

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(2);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(4);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(4);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 4: Which industry or institution? (Single-select + short text) */}
                {step === 4 && (
                  <motion.div
                    key="q-4"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 04</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        Which industry or institution do you work or study in?
                      </h2>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {INDUSTRIES.map((ind) => {
                        const selected = answers.industry === ind;
                        return (
                          <button
                            key={ind}
                            type="button"
                            onClick={() => {
                              playTick(soundEnabled);
                              setAnswers((p) => ({ ...p, industry: ind }));
                            }}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer ${
                              selected
                                ? 'border-[#521B29] bg-[#FAF1EE] text-[#241016] shadow-[0_8px_22px_-12px_rgba(82,27,41,0.35)]'
                                : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/55'
                            }`}
                          >
                            <span>{ind}</span>
                            {selected && <Check className="h-4 w-4 shrink-0 text-[#5C1025]" />}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      value={answers.organization}
                      onChange={(e) =>
                        setAnswers((p) => ({ ...p, organization: e.target.value }))
                      }
                      placeholder="Company, studio, or university name (optional)"
                      className="w-full rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3 text-sm text-[#241016] placeholder-[#9D858D] focus:border-[#5C1025] focus:outline-none"
                    />

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(3);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(5);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(5);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 5: What is your current professional role? (Dropdown) */}
                {step === 5 && (
                  <motion.div
                    key="q-5"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 05</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        What is your current professional role?
                      </h2>
                    </div>

                    <div className="relative">
                      <label htmlFor="survey-role-select" className="sr-only">
                        Professional role
                      </label>
                      <select
                        id="survey-role-select"
                        value={answers.role}
                        onChange={(e) => {
                          playTick(soundEnabled);
                          setAnswers((p) => ({ ...p, role: e.target.value }));
                        }}
                        className="w-full appearance-none rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3.5 pr-11 text-sm font-medium text-[#241016] transition-colors focus:border-[#5C1025] focus:outline-none cursor-pointer"
                      >
                        <option value="">Choose your role…</option>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6369]" />
                    </div>

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(4);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(6);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(6);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 6: What brings you to our platform? (Multi-select) */}
                {step === 6 && (
                  <motion.div
                    key="q-6"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 06</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        What brings you to our platform?
                      </h2>
                      <p className="text-sm text-[#5E4B50]">
                        Select all options that apply ({answers.bringsYouHere.length} selected).
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {BRINGS_OPTIONS.map((item) => {
                        const selected = answers.bringsYouHere.includes(item);
                        return (
                          <button
                            key={item}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleMulti('bringsYouHere', item)}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-4 text-left text-sm font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer ${
                              selected
                                ? 'border-[#521B29] bg-[#FAF1EE] text-[#241016] shadow-[0_8px_22px_-12px_rgba(82,27,41,0.35)]'
                                : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/55'
                            }`}
                          >
                            <span>{item}</span>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                                selected
                                  ? 'border-[#5C1025] bg-[#5C1025] text-[#FFFFFF]'
                                  : 'border-[#D6C2B8] bg-[#FFFFFF] text-transparent'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(5);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(7);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(7);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 7: What are you hoping to achieve? (Multi-select + optional short text) */}
                {step === 7 && (
                  <motion.div
                    key="q-7"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 07</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        What are you hoping to achieve?
                      </h2>
                      <p className="text-sm text-[#5E4B50]">
                        Pick one or more goals, or describe your own below.
                      </p>
                    </div>

                    <div className="grid gap-3">
                      {ACHIEVE_GOALS.map((goal) => {
                        const selected = answers.goals.includes(goal);
                        return (
                          <button
                            key={goal}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleMulti('goals', goal)}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer ${
                              selected
                                ? 'border-[#521B29] bg-[#FAF1EE] text-[#241016] shadow-[0_8px_22px_-12px_rgba(82,27,41,0.35)]'
                                : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/55'
                            }`}
                          >
                            <span>{goal}</span>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                                selected
                                  ? 'border-[#5C1025] bg-[#5C1025] text-[#FFFFFF]'
                                  : 'border-[#D6C2B8] bg-[#FFFFFF] text-transparent'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      value={answers.goalNote}
                      onChange={(e) => setAnswers((p) => ({ ...p, goalNote: e.target.value }))}
                      placeholder="Any specific outcome you're aiming for? (optional)"
                      className="w-full rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3 text-sm text-[#241016] placeholder-[#9D858D] focus:border-[#5C1025] focus:outline-none"
                    />

                    <SurveyNav
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(6);
                      }}
                      onSkip={() => {
                        playTick(soundEnabled);
                        goToStep(8);
                      }}
                      onNext={() => {
                        playTick(soundEnabled);
                        goToStep(8);
                      }}
                    />
                  </motion.div>
                )}

                {/* QUESTION 8: Have you interacted with our services before? (Single-select + optional open-ended) */}
                {step === 8 && (
                  <motion.div
                    key="q-8"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="mx-auto max-w-2xl space-y-7"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs text-[#7A6369]">Question 08</span>
                      <h2
                        className="font-display font-semibold leading-[1.12] text-[#241016]"
                        style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)' }}
                      >
                        Have you interacted with our services before?
                      </h2>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {PRIOR_INTERACTION_OPTIONS.map((item) => {
                        const selected = answers.priorInteraction === item;
                        return (
                          <button
                            key={item}
                            type="button"
                            onClick={() => {
                              playTick(soundEnabled);
                              setAnswers((p) => ({ ...p, priorInteraction: item }));
                            }}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer ${
                              selected
                                ? 'border-[#521B29] bg-[#FAF1EE] text-[#241016] shadow-[0_8px_22px_-12px_rgba(82,27,41,0.35)]'
                                : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/55'
                            }`}
                          >
                            <span>{item}</span>
                            {selected && <Check className="h-4 w-4 shrink-0 text-[#5C1025]" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="survey-open-feedback" className="text-xs font-medium text-[#5E4B50]">
                        Anything else you’d like to share? (Optional)
                      </label>
                      <textarea
                        id="survey-open-feedback"
                        rows={3}
                        value={answers.openFeedback}
                        onChange={(e) =>
                          setAnswers((p) => ({ ...p, openFeedback: e.target.value }))
                        }
                        placeholder="Feature ideas, expectations, or quick notes for the team..."
                        className="w-full rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-3 text-sm text-[#241016] placeholder-[#9D858D] focus:border-[#5C1025] focus:outline-none resize-none"
                      />
                    </div>

                    <SurveyNav
                      nextLabel="Complete Survey"
                      onBack={() => {
                        playTick(soundEnabled);
                        goToStep(7);
                      }}
                      onSkip={() => {
                        playMechanicalReload(soundEnabled);
                        goToStep(9);
                      }}
                      onNext={() => {
                        playMechanicalReload(soundEnabled);
                        goToStep(9);
                      }}
                    />
                  </motion.div>
                )}

                {/* STEP 9: COMPLETION SCREEN */}
                {step === 9 && (
                  <motion.form
                    key="q-complete"
                    custom={direction}
                    variants={prefersReduced ? undefined : SURVEY_STEP_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleGoStraightToWork();
                    }}
                    className="mx-auto max-w-xl text-center space-y-6"
                  >
                    <p className="font-mono text-xs font-medium text-[#059669]">
                      Survey Complete
                    </p>
                    <MaskedHeadline
                      text="Thank you. Everything is ready."
                      className="justify-center font-display font-semibold leading-[1.08] text-[#241016]"
                      style={{ fontSize: 'clamp(2rem, 3.8vw, 3rem)' }}
                    />
                    <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5A3F47]">
                      We appreciate you taking a moment to share your perspective. Drop a website URL below to start grading right away, or head straight into the workspace.
                    </p>

                    {/* Clean unboxed summary line of key answers if provided */}
                    {(answers.role || answers.industry || answers.goals.length > 0) && (
                      <div className="mx-auto flex max-w-lg flex-wrap items-center justify-center gap-x-2.5 gap-y-1 border-y border-[#DDD0C2] py-3 text-xs text-[#5A3F47]">
                        {answers.role && <span>{answers.role}</span>}
                        {answers.role && answers.industry && <span aria-hidden="true">·</span>}
                        {answers.industry && <span>{answers.industry}</span>}
                        {(answers.role || answers.industry) && answers.goals.length > 0 && (
                          <span aria-hidden="true">·</span>
                        )}
                        {answers.goals.length > 0 && (
                          <span>
                            {answers.goals.length} focus goal{answers.goals.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="space-y-2 text-left">
                      <label htmlFor="survey-final-url" className="sr-only">
                        Optional website URL
                      </label>
                      <input
                        id="survey-final-url"
                        type="text"
                        value={answers.targetUrl}
                        onChange={(e) => {
                          setAnswers((p) => ({ ...p, targetUrl: e.target.value }));
                          if (urlError) setUrlError(null);
                        }}
                        placeholder="https://yourwebsite.com (optional)"
                        className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-4 py-3.5 text-sm text-[#241016] placeholder-[#8E757D] focus:border-[#521B29] focus:outline-none"
                      />
                      {urlError && (
                        <p role="alert" className="text-xs font-medium text-[#BE123C]">
                          {urlError}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <MagneticButton
                        type="submit"
                        className="rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-7 py-3.5 text-sm font-semibold text-[#FFF9F0] shadow-[0_12px_28px_-10px_rgba(82,27,41,0.55)] hover:from-[#340F19] hover:to-[#521B29] whitespace-nowrap cursor-pointer"
                      >
                        <span>Enter Workspace</span>
                        <ArrowRight className="h-4 w-4" />
                      </MagneticButton>

                      <button
                        type="button"
                        onClick={() => {
                          playTick(soundEnabled);
                          goToStep(1);
                        }}
                        className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-5 py-3.5 text-sm font-medium text-[#241016] transition-colors hover:border-[#521B29] whitespace-nowrap cursor-pointer"
                      >
                        Edit Answers
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
              </div>
            </div>

            {/* Quiet Bottom Survey Footer */}
            <div className="flex items-center justify-between font-mono text-[11px] text-[#785B63]">
              <span>PageLens · Quick Intake</span>
              <span>All questions optional</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SurveyNav({
  onBack,
  onSkip,
  onNext,
  nextLabel = 'Continue',
}: {
  onBack: () => void;
  onSkip: () => void;
  onNext: () => void;
  nextLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DDD0C2] pt-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A3F47] transition-colors hover:text-[#241016] cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back</span>
      </button>

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onSkip}
          className="text-xs font-medium text-[#785B63] transition-colors hover:text-[#241016] cursor-pointer"
        >
          Skip
        </button>
        <MagneticButton
          type="button"
          onClick={onNext}
          className="rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-5 py-2.5 text-xs font-semibold text-[#FFF9F0] hover:from-[#340F19] hover:to-[#521B29] whitespace-nowrap cursor-pointer"
        >
          <span>{nextLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </MagneticButton>
      </div>
    </div>
  );
}
