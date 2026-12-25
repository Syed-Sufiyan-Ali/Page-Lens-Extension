import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type HTMLMotionProps,
  type MotionValue,
} from 'framer-motion';
import React, { useEffect, useRef } from 'react';
import { scoreTone } from '../types/audit';

export const SPRING_CRISP = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.6, restDelta: 0.004 };
export const SPRING_MAGNET = { stiffness: 320, damping: 24, mass: 0.32, restDelta: 0.01 };
export const SPRING_DIAL = { type: 'spring' as const, stiffness: 145, damping: 22, mass: 0.85, restDelta: 0.15 };
export const EASE_EDITORIAL: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const SURVEY_STEP_VARIANTS = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? 16 : -16,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.18, ease: EASE_EDITORIAL },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -16 : 16,
    transition: { duration: 0.14, ease: EASE_EDITORIAL },
  }),
};

export function toneHex(score: number | null): string {
  const tone = scoreTone(score);
  if (tone === 'neutral') return '#8C7A7F';
  if (tone === 'emerald') return '#059669';
  if (tone === 'amber') return '#D97706';
  return '#DC2626';
}

export function toneTextClass(score: number | null): string {
  const tone = scoreTone(score);
  if (tone === 'neutral') return 'text-[#785B63]';
  if (tone === 'emerald') return 'text-[#059669]';
  if (tone === 'amber') return 'text-[#B45309]';
  return 'text-[#DC2626]';
}

export function toneBarClass(score: number | null): string {
  const tone = scoreTone(score);
  if (tone === 'neutral') return 'bg-[#B5A39B]';
  if (tone === 'emerald') return 'bg-[#059669]';
  if (tone === 'amber') return 'bg-[#D97706]';
  return 'bg-[#DC2626]';
}

export function toneLabel(score: number | null): string {
  if (score === null) return 'Not applicable';
  if (score >= 86) return 'Strong';
  if (score >= 72) return 'Solid';
  if (score >= 58) return 'Needs polish';
  return 'Critical';
}

/**
 * Lightweight hairline scroll-progress indicator pinned along the bottom edge of the top bar.
 * Updates DOM scaleX directly inside a single passive scroll listener with zero React re-renders.
 */
export const ScrollProgressRule = React.memo(function ScrollProgressRule() {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId: number | null = null;
    const update = () => {
      rafId = null;
      if (!barRef.current) return;
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      const ratio = Math.max(0, Math.min(1, window.scrollY / max));
      barRef.current.style.transform = `scaleX(${ratio})`;
    };
    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={barRef}
      style={{ transform: 'scaleX(0)', transformOrigin: '0% 50%' }}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-[#521B29] via-[#762B3C] to-[#B45309]"
    />
  );
});

/**
 * Crisp editorial headline reveal using a single compositor transform/opacity transition.
 */
export const MaskedHeadline = React.memo(function MaskedHeadline({
  text,
  className = '',
  style,
  delay = 0.02,
  as = 'h1',
}: {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  delay?: number;
  as?: 'h1' | 'h2';
}) {
  const prefersReduced = useReducedMotion();
  const MotionTag = as === 'h1' ? motion.h1 : motion.h2;

  return (
    <MotionTag
      className={className}
      style={style}
      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay, ease: EASE_EDITORIAL }}
    >
      {text}
    </MotionTag>
  );
});

const ScrubWord = React.memo(function ScrubWord({
  word,
  progress,
  range,
}: {
  word: string;
  progress: MotionValue<number>;
  range: [number, number];
}) {
  const opacity = useTransform(progress, range, [0.24, 1]);
  return (
    <motion.span style={{ opacity }} className="inline-block mr-[0.26em]">
      {word}
    </motion.span>
  );
});

/**
 * Static editorial manifesto statement (kept exported for compatibility).
 */
export const ScrollRevealStatement = React.memo(function ScrollRevealStatement({
  text,
}: {
  text: string;
}) {
  return (
    <div className="py-6">
      <p className="font-display text-2xl font-medium leading-[1.32] text-[#241217] sm:text-3xl lg:text-[2.25rem] max-w-4xl">
        {text}
      </p>
    </div>
  );
});

// Keep ScrubWord referenced cleanly if ever needed internally
void ScrubWord;

/**
 * Lightweight SVG optical aperture emblem styled in Crimson Burgundy & Cream Ivory.
 * Zero global mousemove/scroll listeners.
 */
export const ApertureMark = React.memo(function ApertureMark({
  size = 28,
  spinning = false,
  variant = 'light',
}: {
  size?: number;
  spinning?: boolean;
  variant?: 'light' | 'inverted';
}) {
  const tileFill = variant === 'inverted' ? '#3B0A16' : '#4A0C1C';
  const tileBorder = variant === 'inverted' ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.28)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 transition-transform duration-300 ${
        spinning ? 'animate-spin' : 'hover:rotate-45'
      }`}
    >
      <rect width="64" height="64" rx="16" fill={tileFill} />
      <rect x="2" y="2" width="60" height="60" rx="14" stroke={tileBorder} strokeWidth="2" />
      <circle cx="32" cy="32" r="20" stroke="#FFFFFF" strokeWidth="3.2" />
      <g stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round">
        <line x1="32" y1="12.5" x2="24.5" y2="27" />
        <line x1="49" y1="22" x2="32.5" y2="24.5" />
        <line x1="49" y1="42" x2="39.5" y2="28" />
        <line x1="32" y1="51.5" x2="39.5" y2="37" />
        <line x1="15" y1="42" x2="31.5" y2="39.5" />
        <line x1="15" y1="22" x2="24.5" y2="36" />
      </g>
      <circle cx="32" cy="32" r="5.5" fill="#F97316" />
    </svg>
  );
});

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
  children: React.ReactNode;
}

/**
 * Tactile CSS-accelerated CTA button with zero per-mousemove JS overhead.
 */
export function MagneticButton({
  strength: _strength,
  className = '',
  children,
  ...rest
}: MagneticButtonProps) {
  return (
    <button
      className={`group relative overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] ${className}`}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full"
      />
      <span className="relative z-10 flex items-center justify-center gap-2">{children}</span>
    </button>
  );
}

/**
 * Crisp Soft Cream card with subtle CSS elevation and corner markers (zero backdrop-blur or 3D tilt layers).
 */
export function TiltCard({
  className = '',
  children,
  onClick,
  selected = false,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
  delay?: number;
}) {
  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden rounded-xl border transition-[border-color,box-shadow,transform] duration-150 ${
        selected
          ? 'border-[#521B29] bg-[#FFF9F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_14px_28px_-14px_rgba(82,27,41,0.34)]'
          : 'border-[#521B29]/15 bg-[#FFF9F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_20px_-16px_rgba(52,15,25,0.18)] hover:-translate-y-0.5 hover:border-[#762B3C]/45 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_14px_28px_-16px_rgba(82,27,41,0.24)]'
      } ${onClick ? 'cursor-pointer active:scale-[0.985]' : ''} ${className}`}
    >
      {/* Precision HUD corner hairline markers */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-1.5 top-1.5 h-2 w-2 border-l border-t transition-colors duration-150 ${
          selected ? 'border-[#521B29]/55' : 'border-[#521B29]/20'
        }`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-1.5 bottom-1.5 h-2 w-2 border-r border-b transition-colors duration-150 ${
          selected ? 'border-[#521B29]/55' : 'border-[#521B29]/20'
        }`}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

/**
 * Spring-animated radial grade dial with ZERO React re-renders during animation.
 * Mutates the numeric readout directly via ref and skips expensive SVG filter repaints.
 */
export const LuminousDial = React.memo(function LuminousDial({
  score,
  label,
  grade,
  size = 86,
  strokeWidth = 6,
  delay = 0,
  subtitle,
  active = false,
}: {
  score: number | null;
  label: string;
  grade?: string;
  size?: number;
  strokeWidth?: number;
  delay?: number;
  subtitle?: string;
  active?: boolean;
}) {
  const isNull = score === null;
  const numericScore = isNull ? 0 : Math.max(0, Math.min(100, score));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const color = toneHex(score);

  const progress = useMotionValue(0);
  const smooth = useSpring(progress, SPRING_DIAL);
  const dashOffset = useTransform(
    smooth,
    (v) => circumference * (1 - Math.max(0, Math.min(100, v)) / 100),
  );
  const numRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      progress.set(numericScore);
    }, delay * 1000);
    return () => window.clearTimeout(t);
  }, [numericScore, delay, progress]);

  useEffect(() => {
    if (isNull) {
      if (numRef.current) numRef.current.textContent = 'N/A';
      return;
    }
    let lastShown = -1;
    const unsub = smooth.on('change', (v) => {
      const next = Math.round(v);
      if (next !== lastShown && numRef.current) {
        lastShown = next;
        numRef.current.textContent = String(next);
      }
    });
    return () => unsub();
  }, [smooth, isNull]);

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 overflow-visible"
        >
          {/* Outer optical reticle hairline */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius + strokeWidth * 0.65}
            fill="none"
            stroke="rgba(82, 27, 41, 0.14)"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E5D8C8"
            strokeWidth={strokeWidth}
          />
          {!isNull && (
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              style={{ strokeDashoffset: dashOffset }}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            ref={numRef}
            className="font-mono font-semibold tabular-nums leading-none text-[#241016]"
            style={{
              fontSize: isNull ? (size >= 110 ? 22 : 14) : size >= 110 ? 30 : size >= 80 ? 20 : 15,
            }}
          >
            {isNull ? 'N/A' : Math.round(numericScore)}
          </span>
          {grade && !isNull && (
            <span className="mt-0.5 text-[11px] font-semibold tracking-wide" style={{ color }}>
              {grade}
            </span>
          )}
        </div>
      </div>
      <div className="text-center leading-tight">
        <div className={`text-xs font-medium ${active ? 'text-[#521B29] font-semibold' : 'text-[#4A2530]'}`}>
          {label}
        </div>
        {subtitle && <div className="mt-0.5 text-[11px] text-[#785B63]">{subtitle}</div>}
      </div>
    </div>
  );
});

/**
 * Lightweight section container without IntersectionObserver scroll-jank.
 */
export function RevealBlock({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return <div className={className}>{children}</div>;
}

/**
 * Smooth GPU-composited spring number counter for telemetry metrics.
 */
export const AnimatedNumber = React.memo(function AnimatedNumber({
  value,
  suffix = '',
  className = '',
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const numRef = useRef<HTMLSpanElement | null>(null);
  const mv = useMotionValue(0);
  const smooth = useSpring(mv, SPRING_DIAL);

  useEffect(() => {
    mv.set(value);
  }, [value, mv]);

  useEffect(() => {
    let prev = -1;
    const unsub = smooth.on('change', (v) => {
      const next = Math.round(v);
      if (next !== prev && numRef.current) {
        prev = next;
        numRef.current.textContent = `${next}${suffix}`;
      }
    });
    return () => unsub();
  }, [smooth, suffix]);

  return (
    <span ref={numRef} className={`font-mono tabular-nums ${className}`}>
      {Math.round(value)}
      {suffix}
    </span>
  );
});

const HUD_PARTICLES = [
  { x: 12, y: 18, r: 2.2 },
  { x: 24, y: 74, r: 1.8 },
  { x: 38, y: 28, r: 2.4 },
  { x: 52, y: 84, r: 1.6 },
  { x: 66, y: 16, r: 2.0 },
  { x: 78, y: 66, r: 2.4 },
  { x: 88, y: 26, r: 1.8 },
  { x: 92, y: 82, r: 2.0 },
];

/**
 * Static ambient HUD backdrop: subtle constellation nodes, architectural coordinate frame,
 * and Cream Ivory / Deep Burgundy ambient radial washes with zero idle animation loops.
 */
export const AmbientField = React.memo(function AmbientField() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Subtle architectural coordinate frame */}
      <div className="absolute inset-x-6 top-20 bottom-20 hidden sm:block border-y border-[#521B29]/10" />
      <div className="absolute inset-y-8 left-1/2 hidden md:block w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-[#521B29]/12 to-transparent" />

      {/* Technical HUD grid matrix + constellation nodes */}
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.42]"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
      >
        <line x1="12" y1="18" x2="38" y2="28" stroke="#521B29" strokeOpacity="0.08" strokeWidth="0.15" />
        <line x1="38" y1="28" x2="66" y2="16" stroke="#762B3C" strokeOpacity="0.08" strokeWidth="0.15" />
        <line x1="66" y1="16" x2="88" y2="26" stroke="#521B29" strokeOpacity="0.08" strokeWidth="0.15" />
        <line x1="24" y1="74" x2="52" y2="84" stroke="#521B29" strokeOpacity="0.07" strokeWidth="0.15" />
        <line x1="52" y1="84" x2="78" y2="66" stroke="#762B3C" strokeOpacity="0.07" strokeWidth="0.15" />
        {HUD_PARTICLES.map((p, idx) => (
          <circle
            key={idx}
            cx={p.x}
            cy={p.y}
            r={p.r * 0.16}
            fill={idx % 2 === 0 ? '#521B29' : '#762B3C'}
            fillOpacity="0.32"
          />
        ))}
      </svg>

      {/* Static Deep Burgundy & Crimson ambient radial illumination */}
      <div
        className="absolute -left-24 -top-24 h-[520px] w-[520px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(82, 27, 41, 0.08) 0%, rgba(118, 43, 60, 0.025) 48%, transparent 74%)',
        }}
      />
      <div
        className="absolute -bottom-28 -right-20 h-[560px] w-[560px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(118, 43, 60, 0.075) 0%, rgba(82, 27, 41, 0.025) 48%, transparent 74%)',
        }}
      />
    </div>
  );
});


