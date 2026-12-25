import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import React, { useEffect, useRef, useState } from 'react';
import type { PillarId } from '../types/audit';
import { EASE_EDITORIAL, SPRING_CRISP } from './LensMotion';

/**
 * Holographic multi-ring Composite Score Gauge styled in Cream Ivory & Deep Burgundy.
 * Mutates the center numeric readout directly via ref for zero React re-renders at 60fps.
 */
export const CoverageScoreGauge = React.memo(function CoverageScoreGauge({
  score,
  grade,
  potentialGain,
  verdict,
}: {
  score: number | null;
  grade: string;
  potentialGain: number;
  verdict: string;
}) {
  const isNull = score === null;
  const numericScore = isNull ? 0 : Math.max(0, Math.min(100, score));
  const radius = 92;
  const strokeWidth = 13;
  const cx = 120;
  const cy = 114;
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
    progress.set(numericScore);
  }, [numericScore, progress]);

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

  const ticks = [0, 20, 40, 60, 80, 100].map((pct) => {
    const angle = Math.PI - (pct / 100) * Math.PI;
    const rOuter = radius + 16;
    const rInner = radius + 10;
    return {
      pct,
      x1: cx + Math.cos(angle) * rInner,
      y1: cy - Math.sin(angle) * rInner,
      x2: cx + Math.cos(angle) * rOuter,
      y2: cy - Math.sin(angle) * rOuter,
    };
  });

  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;
  const innerArcPath = `M ${cx - (radius - 16)} ${cy} A ${radius - 16} ${radius - 16} 0 0 1 ${cx + (radius - 16)} ${cy}`;

  return (
    <div className="relative flex flex-col items-center">
      <svg
        viewBox="0 0 240 136"
        className="w-full max-w-[268px] overflow-visible transform-gpu"
        aria-label={isNull ? 'Overall website grade N/A' : `Overall website grade ${score} out of 100, grade ${grade}`}
      >
        <defs>
          <linearGradient id="lensGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#E6B2BE" />
            <stop offset="50%" stopColor="#FFF9F0" />
            <stop offset="100%" stopColor="#F3EDE2" />
          </linearGradient>
        </defs>

        {/* Inner dashed HUD orbital arc */}
        <path
          d={innerArcPath}
          fill="none"
          stroke="rgba(255, 249, 240, 0.16)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />

        {/* Tick marks */}
        {ticks.map((t) => (
          <line
            key={t.pct}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke="rgba(255, 249, 240, 0.3)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        ))}

        {/* Track */}
        <path
          d={arcPath}
          fill="none"
          stroke="rgba(255, 249, 240, 0.14)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {/* Animated Value Arc */}
        {!isNull && (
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
        )}
      </svg>

      {/* Center Readout */}
      <div className="-mt-[68px] flex flex-col items-center text-center select-none">
        <div className="flex items-baseline gap-1.5">
          <span
            ref={numRef}
            className="font-mono text-[3rem] font-semibold leading-none tracking-tight tabular-nums text-[#FFF9F0]"
          >
            {isNull ? 'N/A' : score}
          </span>
          {!isNull && <span className="font-display text-2xl font-semibold text-[#F4CBD5]">{grade}</span>}
        </div>
        <div className="mt-1.5 text-xs font-medium text-[#F3EDE2]/90">
          {verdict}
          {!isNull && potentialGain > 0 ? ` · +${potentialGain} pts gain possible` : ''}
        </div>
      </div>
    </div>
  );
});

export interface RadarPillarAxis {
  id: PillarId;
  label: string;
  short: string;
  score: number | null;
}

/**
 * Interactive 5-axis holographic SVG Pentagon Radar plotting the 5 live website pillars.
 * Clicking any vertex selects that pillar across the Inspector and Extension Simulator.
 */
export const PillarRadarChart = React.memo(function PillarRadarChart({
  axes,
  selectedPillar,
  onSelectPillar,
}: {
  axes: RadarPillarAxis[];
  selectedPillar: PillarId;
  onSelectPillar: (id: PillarId) => void;
}) {
  const cx = 135;
  const cy = 120;
  const maxR = 74;
  const rings = [25, 50, 75, 100];

  const getPoint = (index: number, value: number | null, radiusScale = 1) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / axes.length;
    const val = value === null ? 0 : value;
    const r = (Math.max(0, Math.min(100, val)) / 100) * maxR * radiusScale;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  };

  const polygonPoints = axes
    .map((axis, idx) => {
      const pt = getPoint(idx, axis.score);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox="0 0 270 238"
      className="mx-auto w-full max-w-[290px] overflow-visible select-none"
      role="img"
      aria-label="5-pillar website score radar chart"
    >
      <defs>
        <radialGradient id="radarFillGrad" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#762B3C" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#521B29" stopOpacity="0.18" />
        </radialGradient>
      </defs>

      {/* Concentric pentagon grid rings */}
      {rings.map((ring) => {
        const ringPts = axes
          .map((_, idx) => {
            const p = getPoint(idx, ring);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={ring}
            points={ringPts}
            fill="none"
            stroke="#521B29"
            strokeOpacity={ring === 100 ? 0.2 : 0.1}
            strokeWidth="1"
            strokeDasharray={ring === 50 ? '3 3' : undefined}
          />
        );
      })}

      {/* Radial axis spokes */}
      {axes.map((axis, idx) => {
        const outer = getPoint(idx, 100);
        const isSelected = axis.id === selectedPillar;
        return (
          <line
            key={axis.id}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke={isSelected ? '#762B3C' : '#521B29'}
            strokeOpacity={isSelected ? 0.45 : 0.14}
            strokeWidth={isSelected ? 1.4 : 1}
          />
        );
      })}

      {/* Animated data polygon */}
      <motion.polygon
        points={polygonPoints}
        fill="url(#radarFillGrad)"
        stroke="#521B29"
        strokeWidth="2"
        strokeLinejoin="round"
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, ease: EASE_EDITORIAL }}
        style={{ transformOrigin: `${cx}px ${cy}px` }}
      />

      {/* Interactive pillar vertex nodes + labels */}
      {axes.map((axis, idx) => {
        const pt = getPoint(idx, axis.score);
        const labelPt = getPoint(idx, 100, 1.3);
        const active = axis.id === selectedPillar;
        return (
          <g
            key={axis.id}
            onClick={() => onSelectPillar(axis.id)}
            className="cursor-pointer group"
          >
            <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
            <circle
              cx={pt.x}
              cy={pt.y}
              r={active ? 5.5 : 3.8}
              fill={active ? '#521B29' : '#FFF9F0'}
              stroke="#521B29"
              strokeWidth="2"
            />
            <text
              x={labelPt.x}
              y={labelPt.y - 3}
              textAnchor="middle"
              className={`font-sans text-[10px] font-semibold transition-colors ${
                active ? 'fill-[#521B29]' : 'fill-[#5A3F47] group-hover:fill-[#241016]'
              }`}
            >
              {axis.short}
            </text>
            <text
              x={labelPt.x}
              y={labelPt.y + 9}
              textAnchor="middle"
              className="font-mono text-[10px] font-semibold tabular-nums fill-[#762B3C]"
            >
              {axis.score === null ? 'N/A' : axis.score}
            </text>
          </g>
        );
      })}
    </svg>
  );
});

export interface HistoryPoint {
  step: string;
  score: number | null;
  styleLabel?: string;
  note: string;
}

/**
 * Interactive SVG Area + Line Trajectory Chart styled for Cream Ivory & Deep Burgundy HUD.
 */
export const ScoreTrendChart = React.memo(function ScoreTrendChart({
  data,
  activeName,
  subtitle,
}: {
  data: HistoryPoint[];
  activeName: string;
  subtitle?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 520;
  const h = 158;
  const padX = 24;
  const padTop = 18;
  const padBottom = 26;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;

  const points = data.map((d, i) => {
    const numeric = d.score ?? 0;
    const x = padX + (data.length > 1 ? (i / (data.length - 1)) * innerW : innerW / 2);
    const y = padTop + (1 - Math.max(0, Math.min(100, numeric)) / 100) * innerH;
    return { ...d, numeric, x, y };
  });

  const linePath = points.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const prev = points[i - 1];
    const cx = (prev.x + p.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
  }, '');

  const areaPath = `${linePath} L ${points[points.length - 1].x} ${h - padBottom} L ${points[0].x} ${h - padBottom} Z`;
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];
  const delta =
    points[points.length - 1].score !== null && points[0].score !== null
      ? points[points.length - 1].numeric - points[0].numeric
      : 0;

  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold text-[#241016]">
            Score Improvement Trajectory
          </h3>
          <p className="mt-0.5 truncate text-xs text-[#5A3F47]">
            {subtitle || `${activeName} · ${delta >= 0 ? `+${delta}` : delta} pts progression`}
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono text-lg font-semibold tabular-nums leading-none text-[#521B29]">
            {activePoint.score === null ? 'N/A' : `${activePoint.score}/100`}
          </div>
          <div className="mt-1 font-mono text-[10.5px] text-[#785B63]">
            {activePoint.step}
            {activePoint.styleLabel ? ` · ${activePoint.styleLabel}` : ''}
          </div>
        </div>
      </div>

      <div className="relative mt-3">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full overflow-visible">
          <defs>
            <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#762B3C" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#521B29" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[25, 50, 75, 100].map((val) => {
            const gy = padTop + (1 - val / 100) * innerH;
            return (
              <line
                key={val}
                x1={padX}
                y1={gy}
                x2={w - padX}
                y2={gy}
                stroke="#521B29"
                strokeOpacity="0.12"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
            );
          })}

          <motion.path
            key={`area-${activeName}-${points.length}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, ease: EASE_EDITORIAL }}
            d={areaPath}
            fill="url(#scoreAreaGrad)"
          />

          <motion.path
            key={`line-${activeName}-${points.length}`}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.65, ease: EASE_EDITORIAL }}
            d={linePath}
            fill="none"
            stroke="#521B29"
            strokeWidth="2.4"
            strokeLinecap="round"
            className="will-change-[stroke-dashoffset]"
          />

          {points.map((p, i) => {
            const isSelected = activePoint.step === p.step && activePoint.score === p.score;
            return (
              <g
                key={`${p.step}-${i}`}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <circle cx={p.x} cy={p.y} r="18" fill="transparent" />
                {isSelected && (
                  <line
                    x1={p.x}
                    y1={p.y}
                    x2={p.x}
                    y2={h - padBottom}
                    stroke="#762B3C"
                    strokeOpacity="0.4"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isSelected ? 5.5 : 3.5}
                  fill={isSelected ? '#521B29' : '#FFF9F0'}
                  stroke="#762B3C"
                  strokeWidth="2"
                />
                <text
                  x={p.x}
                  y={h - 6}
                  textAnchor="middle"
                  className="fill-[#5A3F47] font-mono text-[9.5px] font-medium"
                >
                  {p.step}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="mt-1 flex items-center justify-between border-t border-[#521B29]/12 pt-2 text-[11px] text-[#5A3F47]">
          <span className="truncate pr-2">{activePoint.note}</span>
          <span className="font-mono text-[10.5px] text-[#521B29] whitespace-nowrap shrink-0">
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
  value: number | null;
  color: string;
  delay?: number;
}) {
  const clamped = value === null ? 0 : Math.max(0, Math.min(1, value / 100));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5D8C8]">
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
