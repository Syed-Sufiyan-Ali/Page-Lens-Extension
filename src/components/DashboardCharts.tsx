import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import React, { useEffect, useRef, useState } from 'react';
import { EASE_EDITORIAL, SPRING_CRISP } from './LensMotion';

/**
 * Semi-circular warm glowing Coverage-style Score Gauge.
 * Mutates the center numeric readout directly via ref for zero React re-renders at 60fps.
 */
export const CoverageScoreGauge = React.memo(function CoverageScoreGauge({
  score,
  grade,
  potentialGain,
  verdict,
}: {
  score: number;
  grade: string;
  potentialGain: number;
  verdict: string;
}) {
  const radius = 92;
  const strokeWidth = 14;
  const cx = 120;
  const cy = 112;
  // Semi-circle arc (180deg) from left (28,112) to right (212,112)
  const semiCircumference = Math.PI * radius;

  const progress = useMotionValue(0);
  const smooth = useSpring(progress, {
    stiffness: 115,
    damping: 20,
    mass: 0.9,
    restDelta: 0.2,
  });
  const dashOffset = useTransform(
    smooth,
    (v) => semiCircumference * (1 - Math.max(0, Math.min(100, v)) / 100),
  );
  const numRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    progress.set(Math.max(0, Math.min(100, score)));
  }, [score, progress]);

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

  // Subtle radial tick marks around the semi-circle
  const ticks = [0, 25, 50, 75, 100].map((pct) => {
    const angle = Math.PI - (pct / 100) * Math.PI;
    const rOuter = radius + 14;
    const rInner = radius + 9;
    return {
      pct,
      x1: cx + Math.cos(angle) * rInner,
      y1: cy - Math.sin(angle) * rInner,
      x2: cx + Math.cos(angle) * rOuter,
      y2: cy - Math.sin(angle) * rOuter,
    };
  });

  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;

  return (
    <div className="relative flex flex-col items-center">
      <svg
        viewBox="0 0 240 132"
        className="w-full max-w-[260px] overflow-visible transform-gpu"
        aria-label={`Overall website grade ${score} out of 100, grade ${grade}`}
      >
        <defs>
          <linearGradient id="lensGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFF7ED" />
            <stop offset="55%" stopColor="#FFEDD5" />
            <stop offset="100%" stopColor="#FFFFFF" />
          </linearGradient>
        </defs>

        {/* Tick marks */}
        {ticks.map((t) => (
          <line
            key={t.pct}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke="rgba(255,245,238,0.28)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        ))}

        {/* Track */}
        <path
          d={arcPath}
          fill="none"
          stroke="rgba(255,245,238,0.18)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {/* Animated Value Arc */}
        <motion.path
          d={arcPath}
          fill="none"
          stroke="url(#lensGaugeGrad)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={semiCircumference}
          style={{
            strokeDashoffset: dashOffset,
            willChange: 'stroke-dashoffset',
          }}
        />
      </svg>

      {/* Center Readout overlaid cleanly */}
      <div className="-mt-[68px] flex flex-col items-center text-center select-none">
        <div className="flex items-baseline gap-1.5">
          <span
            ref={numRef}
            className="font-mono text-[3.1rem] font-semibold leading-none tracking-tight tabular-nums text-[#FFFFFF]"
          >
            {score}
          </span>
          <span className="font-display text-2xl font-semibold text-[#FFEDD5]">{grade}</span>
        </div>
        <div className="mt-1.5 text-xs font-medium text-[#FFF3E8]">
          {verdict}
          {potentialGain > 0 ? ` · +${potentialGain} pts available` : ''}
        </div>
      </div>
    </div>
  );
});

export interface HistoryPoint {
  step: string;
  score: number;
  aiRisk: number;
  note: string;
}

/**
 * Interactive SVG Area Chart modeled after Nixtio's warm premium-history chart.
 * Smooth GPU-composited hover highlight & zero layout reflows.
 */
export const ScoreTrendChart = React.memo(function ScoreTrendChart({
  data,
  activeName,
}: {
  data: HistoryPoint[];
  activeName: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 520;
  const h = 156;
  const padX = 22;
  const padTop = 18;
  const padBottom = 26;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;

  const points = data.map((d, i) => {
    const x = padX + (data.length > 1 ? (i / (data.length - 1)) * innerW : innerW / 2);
    const y = padTop + (1 - Math.max(0, Math.min(100, d.score)) / 100) * innerH;
    return { ...d, x, y };
  });

  // Build smooth cubic Bezier path
  const linePath = points.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const prev = points[i - 1];
    const cx = (prev.x + p.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
  }, '');

  const areaPath = `${linePath} L ${points[points.length - 1].x} ${h - padBottom} L ${points[0].x} ${h - padBottom} Z`;
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];
  const delta = points[points.length - 1].score - points[0].score;

  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold text-[#1B1918]">
            Score Improvement Trajectory
          </h3>
          <p className="mt-0.5 text-xs text-[#5F5650]">
            {activeName} · {delta >= 0 ? `+${delta}` : delta} pts from initial scan to launch-ready
          </p>
        </div>

        <div className="text-right">
          <div className="font-mono text-xl font-semibold tabular-nums leading-none text-[#C2410C]">
            {activePoint.score}/100
          </div>
          <div className="mt-1 text-[11px] text-[#5F5650]">
            {activePoint.step} · {activePoint.aiRisk}% AI risk
          </div>
        </div>
      </div>

      <div className="relative mt-4">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full overflow-visible">
          <defs>
            <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F97316" stopOpacity="0.34" />
              <stop offset="55%" stopColor="#FB923C" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#FDBA74" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="scoreLineGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#C2410C" />
              <stop offset="50%" stopColor="#EA580C" />
              <stop offset="100%" stopColor="#F59E0B" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal grid hairlines */}
          {[25, 50, 75, 100].map((val) => {
            const gy = padTop + (1 - val / 100) * innerH;
            return (
              <line
                key={val}
                x1={padX}
                y1={gy}
                x2={w - padX}
                y2={gy}
                stroke="#EAE0D2"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
            );
          })}

          {/* Filled area */}
          <motion.path
            key={`area-${activeName}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.45, ease: EASE_EDITORIAL }}
            d={areaPath}
            fill="url(#scoreAreaGrad)"
          />

          {/* Trend curve */}
          <motion.path
            key={`line-${activeName}`}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.65, ease: EASE_EDITORIAL }}
            d={linePath}
            fill="none"
            stroke="url(#scoreLineGrad)"
            strokeWidth="2.75"
            strokeLinecap="round"
            className="will-change-[stroke-dashoffset]"
          />

          {/* Interactive nodes */}
          {points.map((p, i) => {
            const isSelected = activePoint.step === p.step;
            return (
              <g
                key={p.step}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {/* Larger invisible hit target */}
                <circle cx={p.x} cy={p.y} r="18" fill="transparent" />
                {isSelected && (
                  <line
                    x1={p.x}
                    y1={p.y}
                    x2={p.x}
                    y2={h - padBottom}
                    stroke="#EA580C"
                    strokeOpacity="0.28"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isSelected ? 5.5 : 3.5}
                  fill={isSelected ? '#EA580C' : '#FFFFFF'}
                  stroke="#EA580C"
                  strokeWidth="2"
                />
                <text
                  x={p.x}
                  y={h - 6}
                  textAnchor="middle"
                  className="fill-[#5F5650] text-[10px] font-medium"
                >
                  {p.step}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="mt-1 flex items-center justify-between border-t border-[#EFE6DD] pt-2.5 text-xs text-[#5F5650]">
          <span>{activePoint.note}</span>
          <span className="font-mono text-[11px] text-[#C2410C] whitespace-nowrap">
            Hover points to inspect
          </span>
        </div>
      </div>
    </div>
  );
});

/**
 * Pure GPU-composited horizontal progress bar using scaleX (zero width layout reflow).
 */
export const MetricBar = React.memo(function MetricBar({
  value,
  color,
  delay = 0,
}: {
  value: number;
  color: string;
  delay?: number;
}) {
  const clamped = Math.max(0, Math.min(1, value / 100));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFE5D8]">
      <motion.div
        initial={{ scaleX: 0 }}
        animate={{ scaleX: clamped }}
        transition={{ ...SPRING_CRISP, delay }}
        style={{ transformOrigin: '0% 50%', backgroundColor: color }}
        className="h-full w-full rounded-full will-change-transform transform-gpu"
      />
    </div>
  );
});
