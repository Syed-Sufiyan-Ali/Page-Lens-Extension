import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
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
    x: direction >= 0 ? 22 : -22,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.24, ease: EASE_EDITORIAL },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -22 : 22,
    transition: { duration: 0.18, ease: EASE_EDITORIAL },
  }),
};

export function toneHex(score: number): string {
  const tone = scoreTone(score);
  if (tone === 'emerald') return '#059669';
  if (tone === 'amber') return '#D97706';
  return '#DC2626';
}

export function toneTextClass(score: number): string {
  const tone = scoreTone(score);
  if (tone === 'emerald') return 'text-[#059669]';
  if (tone === 'amber') return 'text-[#B45309]';
  return 'text-[#DC2626]';
}

export function toneBarClass(score: number): string {
  const tone = scoreTone(score);
  if (tone === 'emerald') return 'bg-[#059669]';
  if (tone === 'amber') return 'bg-[#D97706]';
  return 'bg-[#DC2626]';
}

export function toneLabel(score: number): string {
  if (score >= 86) return 'Strong';
  if (score >= 72) return 'Solid';
  if (score >= 58) return 'Needs polish';
  return 'Critical';
}

/**
 * Hairline scroll-progress indicator pinned along the bottom edge of the top bar.
 * Binds directly to GPU-composited scaleX with zero React re-renders.
 */
export const ScrollProgressRule = React.memo(function ScrollProgressRule() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 36,
    restDelta: 0.005,
  });

  return (
    <motion.div
      style={{ scaleX, transformOrigin: '0% 50%' }}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] will-change-transform bg-gradient-to-r from-[#3B0A16] via-[#6E162D] to-[#9E2A47]"
    />
  );
});

/**
 * Masked editorial word-by-word headline reveal rising cleanly on GPU transform/opacity only.
 */
export const MaskedHeadline = React.memo(function MaskedHeadline({
  text,
  className = '',
  style,
  delay = 0.04,
  as = 'h1',
}: {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  delay?: number;
  as?: 'h1' | 'h2';
}) {
  const prefersReduced = useReducedMotion();
  const words = text.split(' ');
  const MotionTag = as === 'h1' ? motion.h1 : motion.h2;

  return (
    <MotionTag
      className={`flex flex-wrap gap-x-[0.26em] ${className}`}
      style={style}
      initial={prefersReduced ? { opacity: 1 } : 'hidden'}
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.04,
            delayChildren: delay,
          },
        },
      }}
    >
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`} className="inline-block overflow-hidden pb-[0.08em]">
          <motion.span
            className="inline-block will-change-transform transform-gpu"
            variants={{
              hidden: { y: '106%', opacity: 0 },
              visible: {
                y: '0%',
                opacity: 1,
                transition: { duration: 0.56, ease: EASE_EDITORIAL },
              },
            }}
          >
            {word}
          </motion.span>
        </span>
      ))}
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
    <motion.span style={{ opacity }} className="inline-block mr-[0.26em] will-change-[opacity]">
      {word}
    </motion.span>
  );
});

/**
 * Scroll-linked editorial manifesto statement where each word illuminates purely on compositor opacity.
 */
export const ScrollRevealStatement = React.memo(function ScrollRevealStatement({
  text,
}: {
  text: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start 86%', 'end 44%'],
  });
  const words = text.split(' ');

  if (prefersReduced) {
    return (
      <div className="py-6">
        <p className="font-display text-2xl font-medium leading-[1.32] text-[#241217] sm:text-3xl lg:text-[2.25rem]">
          {text}
        </p>
      </div>
    );
  }

  return (
    <div ref={ref} className="py-6">
      <p className="font-display text-2xl font-medium leading-[1.32] text-[#241217] sm:text-3xl lg:text-[2.25rem] max-w-4xl">
        {words.map((word, idx) => {
          const start = idx / words.length;
          const end = Math.min(1, start + 1.35 / words.length);
          return (
            <ScrubWord key={`${word}-${idx}`} word={word} progress={scrollYProgress} range={[start, end]} />
          );
        })}
      </p>
    </div>
  );
});

/**
 * Interactive SVG optical aperture emblem styled in Crimson Burgundy & Cream Ivory.
 * Caches its bounding center and batches pointer reads via requestAnimationFrame for zero layout thrash.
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
  const ref = useRef<SVGSVGElement | null>(null);
  const centerRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const irisX = useMotionValue(0);
  const irisY = useMotionValue(0);
  const sx = useSpring(irisX, { stiffness: 300, damping: 24, restDelta: 0.05 });
  const sy = useSpring(irisY, { stiffness: 300, damping: 24, restDelta: 0.05 });
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (prefersReduced || window.matchMedia('(pointer: coarse)').matches) return;

    const measure = () => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      centerRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };

    measure();
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('scroll', measure, { passive: true });

    const flush = () => {
      rafRef.current = null;
      const p = lastPointerRef.current;
      const c = centerRef.current;
      if (!p || !c) return;
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const dist = Math.hypot(dx, dy) || 1;
      const mag = Math.min(2.6, dist / 90);
      irisX.set((dx / dist) * mag);
      irisY.set((dy / dist) * mag);
    };

    const onMove = (e: MouseEvent) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(flush);
      }
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
      window.removeEventListener('mousemove', onMove);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [irisX, irisY, prefersReduced]);

  const tileFill = variant === 'inverted' ? '#3B0A16' : '#4A0C1C';
  const tileBorder = variant === 'inverted' ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.28)';

  return (
    <motion.svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0 will-change-transform transform-gpu"
      whileHover={{ rotate: 60 }}
      animate={spinning ? { rotate: 360 } : { rotate: 0 }}
      transition={
        spinning
          ? { repeat: Infinity, duration: 2.2, ease: 'linear' }
          : { type: 'spring', stiffness: 220, damping: 20 }
      }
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
      <motion.g style={{ x: sx, y: sy }} className="will-change-transform">
        <circle cx="32" cy="32" r="5.5" fill="#F97316" />
      </motion.g>
    </motion.svg>
  );
});

interface MagneticButtonProps extends HTMLMotionProps<'button'> {
  strength?: number;
  children: React.ReactNode;
}

/**
 * Tactile magnetic button with cached rect measurement and GPU-only transform spring pull.
 */
export function MagneticButton({
  strength = 0.18,
  className = '',
  children,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const rectRef = useRef<{ cx: number; cy: number } | null>(null);
  const isCoarseRef = useRef(false);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, SPRING_MAGNET);
  const sy = useSpring(my, SPRING_MAGNET);

  return (
    <motion.button
      ref={ref}
      style={{ x: sx, y: sy }}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.96 }}
      transition={SPRING_CRISP}
      className={`group relative overflow-hidden will-change-transform transform-gpu ${className}`}
      onMouseEnter={(e) => {
        isCoarseRef.current = window.matchMedia('(pointer: coarse)').matches;
        if (!isCoarseRef.current && ref.current) {
          const r = ref.current.getBoundingClientRect();
          rectRef.current = { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
        }
        onMouseEnter?.(e);
      }}
      onMouseMove={(e) => {
        if (!isCoarseRef.current && rectRef.current) {
          mx.set((e.clientX - rectRef.current.cx) * strength);
          my.set((e.clientY - rectRef.current.cy) * strength);
        }
        onMouseMove?.(e);
      }}
      onMouseLeave={(e) => {
        rectRef.current = null;
        mx.set(0);
        my.set(0);
        onMouseLeave?.(e);
      }}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/18 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full"
      />
      <span className="relative z-10 flex items-center justify-center gap-2">{children}</span>
    </motion.button>
  );
}

/**
 * Refined Cream Ivory card with cached tilt rect and GPU-composited hover sheen (zero gradient repaints).
 */
export function TiltCard({
  className = '',
  children,
  onClick,
  selected = false,
  delay = 0,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const isCoarseRef = useRef(false);

  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const sheenX = useMotionValue(0);
  const sheenY = useMotionValue(0);
  const sheenOpacity = useMotionValue(0);

  const srx = useSpring(rx, { stiffness: 260, damping: 26, restDelta: 0.05 });
  const sry = useSpring(ry, { stiffness: 260, damping: 26, restDelta: 0.05 });
  const prefersReduced = useReducedMotion();

  const handleEnter = () => {
    isCoarseRef.current = Boolean(prefersReduced || window.matchMedia('(pointer: coarse)').matches);
    if (!isCoarseRef.current && ref.current) {
      rectRef.current = ref.current.getBoundingClientRect();
      sheenOpacity.set(1);
    }
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isCoarseRef.current || !rectRef.current) return;
    const rect = rectRef.current;
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const px = lx / (rect.width || 1);
    const py = ly / (rect.height || 1);
    sheenX.set(lx - 140);
    sheenY.set(ly - 140);
    rx.set((0.5 - py) * 4.5);
    ry.set((px - 0.5) * 4.5);
  };

  const handleLeave = () => {
    rectRef.current = null;
    rx.set(0);
    ry.set(0);
    sheenOpacity.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onClick={onClick}
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      initial={prefersReduced ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-50px' }}
      transition={{ duration: 0.48, delay, ease: EASE_EDITORIAL }}
      style={{
        rotateX: srx,
        rotateY: sry,
        transformPerspective: 950,
      }}
      whileHover={prefersReduced ? undefined : { y: -3 }}
      whileTap={onClick ? { scale: 0.985 } : undefined}
      className={`relative overflow-hidden rounded-xl border will-change-transform transform-gpu transition-[border-color,box-shadow,background-color] duration-200 ${
        selected
          ? 'border-[#5C1025] bg-[#FFFBF7] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_32px_-16px_rgba(92,16,37,0.34)]'
          : 'border-[#E2D4C9] bg-[#FFFFFF] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_26px_-20px_rgba(36,16,22,0.18)] hover:border-[#C7B0A5] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_18px_36px_-20px_rgba(59,10,22,0.22)]'
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      <motion.div
        aria-hidden="true"
        style={{ x: sheenX, y: sheenY, opacity: sheenOpacity }}
        className="pointer-events-none absolute top-0 left-0 h-[280px] w-[280px] rounded-full will-change-transform transition-opacity duration-200"
        initial={false}
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(110,22,45, 0.12) 0%, transparent 68%)',
          }}
        />
      </motion.div>
      <div className="relative z-10">{children}</div>
    </motion.div>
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
  score: number;
  label: string;
  grade?: string;
  size?: number;
  strokeWidth?: number;
  delay?: number;
  subtitle?: string;
  active?: boolean;
}) {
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
      progress.set(Math.max(0, Math.min(100, score)));
    }, delay * 1000);
    return () => window.clearTimeout(t);
  }, [score, delay, progress]);

  useEffect(() => {
    let lastShown = -1;
    const unsub = smooth.on('change', (v) => {
      const next = Math.round(v);
      if (next !== lastShown && numRef.current) {
        lastShown = next;
        numRef.current.textContent = String(next);
      }
    });
    return () => unsub();
  }, [smooth]);

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 transform-gpu"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E8DCD3"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            style={{
              strokeDashoffset: dashOffset,
              willChange: 'stroke-dashoffset',
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            ref={numRef}
            className="font-mono font-semibold tabular-nums leading-none text-[#241016]"
            style={{
              fontSize: size >= 110 ? 30 : size >= 80 ? 20 : 15,
            }}
          >
            {Math.round(score)}
          </span>
          {grade && (
            <span className="mt-0.5 text-[11px] font-semibold tracking-wide" style={{ color }}>
              {grade}
            </span>
          )}
        </div>
      </div>
      <div className="text-center leading-tight">
        <div className={`text-xs font-medium ${active ? 'text-[#3B0A16] font-semibold' : 'text-[#3F2930]'}`}>
          {label}
        </div>
        {subtitle && <div className="mt-0.5 text-[11px] text-[#7A6369]">{subtitle}</div>}
      </div>
    </div>
  );
});

/**
 * Lightweight GPU-composited scroll entrance for landing sections (transform + opacity only).
 */
export function RevealBlock({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-48px' }}
      transition={{ duration: 0.42, delay, ease: EASE_EDITORIAL }}
      className={`will-change-transform transform-gpu ${className}`}
    >
      {children}
    </motion.div>
  );
}

/**
 * Subtle GPU-only ambient lighting drift & fine architectural crosshairs.
 * Strictly stays inside existing cream/burgundy/amber tones at 4-6% opacity.
 */
export const AmbientField = React.memo(function AmbientField() {
  const prefersReduced = useReducedMotion();

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Subtle architectural frame datum lines */}
      <div className="absolute inset-x-6 top-20 bottom-20 hidden sm:block border-y border-[#E5D8CE]/55" />
      <div className="absolute inset-y-8 left-1/2 hidden md:block w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-[#E5D8CE]/60 to-transparent" />

      {/* Warm optical ambient wash — GPU transform only */}
      <motion.div
        initial={false}
        animate={
          prefersReduced
            ? undefined
            : {
                x: [-18, 22, -18],
                y: [-10, 14, -10],
              }
        }
        transition={
          prefersReduced
            ? undefined
            : { duration: 22, repeat: Infinity, ease: 'easeInOut' }
        }
        className="absolute -left-24 -top-24 h-[480px] w-[480px] rounded-full will-change-transform transform-gpu"
        style={{
          background:
            'radial-gradient(circle, rgba(92, 16, 37, 0.06) 0%, rgba(92, 16, 37, 0.02) 45%, transparent 72%)',
        }}
      />
      <motion.div
        initial={false}
        animate={
          prefersReduced
            ? undefined
            : {
                x: [16, -20, 16],
                y: [12, -14, 12],
              }
        }
        transition={
          prefersReduced
            ? undefined
            : { duration: 26, repeat: Infinity, ease: 'easeInOut' }
        }
        className="absolute -bottom-28 -right-20 h-[520px] w-[520px] rounded-full will-change-transform transform-gpu"
        style={{
          background:
            'radial-gradient(circle, rgba(180, 83, 9, 0.055) 0%, rgba(92, 16, 37, 0.025) 48%, transparent 74%)',
        }}
      />
    </div>
  );
});

