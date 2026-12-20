import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileDown,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { AuditRecord, FindingStatus, SecuritySeverity } from '../types/audit';
import { SPRING_CRISP, toneLabel, toneTextClass } from './LensMotion';

type DiagnosticTab = 'speed' | 'quality' | 'memory' | 'security';

interface LiveTabSample {
  capturedAt: string;
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  droppedFrames: number;
  frameSamplesMs: number[];
  usedJsHeapMb?: number;
  totalJsHeapMb?: number;
  jsHeapLimitMb?: number;
  domNodes: number;
  fcpMs?: number;
  ttfbMs?: number;
}

interface DiagnosticsPanelProps {
  audit: AuditRecord;
  onExportPdf: () => void;
  onRescanNeeded?: () => void;
}

const STATUS_STYLE: Record<FindingStatus | 'not-observed', { label: string; cls: string }> = {
  pass: { label: 'Pass', cls: 'text-[#15803D]' },
  warn: { label: 'Watch', cls: 'text-[#9A5A13]' },
  fail: { label: 'Issue', cls: 'text-[#B42318]' },
  'not-observed': { label: 'Not observed', cls: 'text-[#78716C]' },
};

const SEVERITY_STYLE: Record<SecuritySeverity, { label: string; cls: string }> = {
  critical: { label: 'Critical', cls: 'text-[#B42318] font-semibold' },
  high: { label: 'High', cls: 'text-[#B42318] font-semibold' },
  medium: { label: 'Medium', cls: 'text-[#9A5A13] font-semibold' },
  low: { label: 'Low', cls: 'text-[#57534E] font-medium' },
  info: { label: 'Info', cls: 'text-[#78716C]' },
};

const MEMORY_BAR_COLORS: Record<string, string> = {
  dom: '#141312',
  scripts: '#EA580C',
  styles: '#B45309',
  media: '#15803D',
  embeds: '#B42318',
};

function FrameSparkline({ samples }: { samples: number[] }) {
  if (samples.length < 2) return null;
  const maxVal = Math.max(34, ...samples);
  const width = 280;
  const height = 56;
  const stepX = width / Math.max(1, samples.length - 1);
  const pts = samples
    .map((v, i) => `${(i * stepX).toFixed(1)},${(height - (v / maxVal) * (height - 8) - 4).toFixed(1)}`)
    .join(' ');
  const targetY = (height - (16.7 / maxVal) * (height - 8) - 4).toFixed(1);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-14 w-full overflow-visible"
      role="img"
      aria-label="Frame timing sparkline in milliseconds"
    >
      <line
        x1={0}
        x2={width}
        y1={targetY}
        y2={targetY}
        stroke="#15803D"
        strokeWidth="1"
        strokeDasharray="3 3"
        opacity="0.55"
      />
      <polyline
        fill="none"
        stroke="#EA580C"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
      <text x={width} y={Number(targetY) - 3} textAnchor="end" fontSize="9" fill="#15803D">
        16.7ms (60fps)
      </text>
    </svg>
  );
}

export function DiagnosticsPanel({
  audit,
  onExportPdf,
  onRescanNeeded,
}: DiagnosticsPanelProps) {
  const [activeTab, setActiveTab] = useState<DiagnosticTab>('speed');
  const [liveSample, setLiveSample] = useState<LiveTabSample | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const runLiveBrowserProbe = () => {
    if (isProbing) return;
    setIsProbing(true);
    const deltas: number[] = [];
    let last = performance.now();
    const start = last;

    const tick = (now: number) => {
      const d = now - last;
      if (d > 0 && d < 300) deltas.push(Number(d.toFixed(1)));
      last = now;
      if (now - start < 750 && deltas.length < 48) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const avgFrameMs = deltas.length
        ? Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1))
        : 16.7;
      const sorted = [...deltas].sort((a, b) => a - b);
      const p95FrameMs = sorted.length
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
        : avgFrameMs;
      const fps = Math.min(144, Math.round(1000 / Math.max(1, avgFrameMs)));
      const droppedFrames = deltas.filter((ms) => ms > 24).length;

      const perfWithMem = performance as Performance & {
        memory?: {
          usedJSHeapSize: number;
          totalJSHeapSize: number;
          jsHeapSizeLimit: number;
        };
      };
      const toMb = (b: number) => Number((b / (1024 * 1024)).toFixed(1));
      const nav = performance.getEntriesByType?.('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const fcpEntry = performance
        .getEntriesByType?.('paint')
        .find((p) => p.name === 'first-contentful-paint');

      setLiveSample({
        capturedAt: new Date().toLocaleTimeString(),
        fps,
        avgFrameMs,
        p95FrameMs,
        droppedFrames,
        frameSamplesMs: deltas,
        usedJsHeapMb: perfWithMem.memory ? toMb(perfWithMem.memory.usedJSHeapSize) : undefined,
        totalJsHeapMb: perfWithMem.memory ? toMb(perfWithMem.memory.totalJSHeapSize) : undefined,
        jsHeapLimitMb: perfWithMem.memory ? toMb(perfWithMem.memory.jsHeapSizeLimit) : undefined,
        domNodes: document.querySelectorAll('*').length,
        fcpMs: fcpEntry ? Math.round(fcpEntry.startTime) : undefined,
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : undefined,
      });
      setIsProbing(false);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const diag = audit.diagnostics;

  if (!diag) {
    return (
      <section className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#141312]">
              Rendering Speed, RAM &amp; Security Diagnostics
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              This saved audit was created before diagnostics were added. Re-scan the page to generate real-time rendering speed, rendering quality, RAM footprint, and passive security header checks.
            </p>
          </div>
          {onRescanNeeded && (
            <button
              type="button"
              onClick={onRescanNeeded}
              className="flex items-center gap-1.5 rounded-lg bg-[#141312] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#292524] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-scan Page</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const tabs: Array<{
    id: DiagnosticTab;
    label: string;
    scoreText: string;
    sub: string;
    icon: React.ReactNode;
    scoreNum: number;
  }> = [
    {
      id: 'speed',
      label: 'Rendering Speed',
      scoreText: `${diag.renderingSpeed.score}/100`,
      sub: `LCP ${(diag.renderingSpeed.lcpMs / 1000).toFixed(2)}s · ${diag.renderingSpeed.source}`,
      icon: <Gauge className="h-4 w-4 text-[#57534E]" />,
      scoreNum: diag.renderingSpeed.score,
    },
    {
      id: 'quality',
      label: 'Rendering Quality',
      scoreText: `${diag.renderingQuality.score}/100`,
      sub: `Grade ${diag.renderingQuality.grade} · ${diag.renderingQuality.source}`,
      icon: <Sparkles className="h-4 w-4 text-[#57534E]" />,
      scoreNum: diag.renderingQuality.score,
    },
    {
      id: 'memory',
      label: 'RAM Consumption',
      scoreText: diag.memory.usedJsHeapMb
        ? `${diag.memory.usedJsHeapMb.toFixed(1)} MB`
        : `~${diag.memory.estimatedTotalMb.toFixed(1)} MB`,
      sub: `${diag.memory.pressureLevel} pressure · ${
        diag.memory.source === 'measured-heap' ? 'measured' : 'estimated'
      }`,
      icon: <Cpu className="h-4 w-4 text-[#57534E]" />,
      scoreNum: diag.memory.score,
    },
    {
      id: 'security',
      label: 'Security & Threats',
      scoreText: `${diag.security.score}/100`,
      sub: `${diag.security.riskLevel} risk · ${
        diag.security.counts.critical + diag.security.counts.high
      } high/crit`,
      icon: <ShieldCheck className="h-4 w-4 text-[#57534E]" />,
      scoreNum: diag.security.score,
    },
  ];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E2DD] pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#141312]">
            Runtime, Memory &amp; Security Diagnostics
          </h2>
          <p className="mt-1 text-sm text-[#57534E]">
            Rendering speed, visual quality, RAM footprint, and passive defensive vulnerability checks ·{' '}
            {new Date(diag.computedAt).toLocaleTimeString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={runLiveBrowserProbe}
            disabled={isProbing}
            className="flex items-center gap-1.5 rounded-lg border border-[#D6D3CC] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#141312] transition-colors hover:border-[#141312] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5 text-[#EA580C]" />
            <span>{isProbing ? 'Sampling FPS...' : 'Probe This Tab'}</span>
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            className="flex items-center gap-1.5 rounded-lg bg-[#141312] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#292524] whitespace-nowrap cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>Export PDF Report</span>
          </button>
        </div>
      </div>

      {/* 4-Domain Diagnostic Switcher */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                active
                  ? 'border-[#141312] bg-[#FFFFFF]'
                  : 'border-[#E4E2DD] bg-[#F1EFEA]/60 hover:bg-[#FFFFFF]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#57534E]">{tab.label}</span>
                {tab.icon}
              </div>
              <div
                className={`mt-2 font-mono text-xl font-semibold tabular-nums ${toneTextClass(
                  tab.scoreNum,
                )}`}
              >
                {tab.scoreText}
              </div>
              <div className="mt-1 text-[11px] text-[#78716C]">{tab.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Optional Live Browser Tab Probe readout (clearly labeled as current tab) */}
      {liveSample && (
        <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-[#141312]">
                Live Browser Tab Probe
              </span>
              <span className="ml-2 text-xs text-[#78716C]">
                Measures this open PageLens tab at {liveSample.capturedAt}
              </span>
            </div>
            <span className="font-mono text-xs tabular-nums text-[#57534E]">
              {liveSample.fps} fps · avg {liveSample.avgFrameMs}ms · p95 {liveSample.p95FrameMs}ms ·{' '}
              {liveSample.droppedFrames} dropped frame(s)
            </span>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
            <FrameSparkline samples={liveSample.frameSamplesMs} />
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[#78716C]">JS Heap Used</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#141312]">
                  {liveSample.usedJsHeapMb !== undefined
                    ? `${liveSample.usedJsHeapMb} MB`
                    : 'Chrome only'}
                </div>
              </div>
              <div>
                <div className="text-[#78716C]">JS Heap Limit</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#141312]">
                  {liveSample.jsHeapLimitMb !== undefined
                    ? `${liveSample.jsHeapLimitMb} MB`
                    : 'Unavailable'}
                </div>
              </div>
              <div>
                <div className="text-[#78716C]">Live DOM Nodes</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#141312]">
                  {liveSample.domNodes}
                </div>
              </div>
              <div>
                <div className="text-[#78716C]">Tab FCP / TTFB</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#141312]">
                  {liveSample.fcpMs !== undefined ? `${liveSample.fcpMs}ms` : '—'} /{' '}
                  {liveSample.ttfbMs !== undefined ? `${liveSample.ttfbMs}ms` : '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Content */}
      <AnimatePresence mode="wait">
        {activeTab === 'speed' && (
          <motion.div
            key="diag-speed"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_CRISP}
            className="grid gap-6 lg:grid-cols-12"
          >
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg font-semibold text-[#141312]">
                    Rendering Timeline
                  </h3>
                  <span className="text-xs text-[#78716C]">
                    {diag.renderingSpeed.source}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                  {diag.renderingSpeed.summary}
                </p>

                <div className="mt-5 space-y-3.5">
                  {diag.renderingSpeed.timeline.map((stage) => {
                    const maxMs = Math.max(
                      1000,
                      ...diag.renderingSpeed.timeline.map((s) => s.ms),
                    );
                    const pct = Math.min(100, Math.max(4, (stage.ms / maxMs) * 100));
                    return (
                      <div key={stage.label} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-[#141312]">{stage.label}</span>
                          <span className="font-mono tabular-nums text-[#57534E]">
                            {stage.ms >= 1000
                              ? `${(stage.ms / 1000).toFixed(2)}s`
                              : `${stage.ms}ms`}{' '}
                            · {stage.source}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE6]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                stage.ms <= 1800
                                  ? '#15803D'
                                  : stage.ms <= 3000
                                    ? '#B45309'
                                    : '#B42318',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {diag.renderingSpeed.frameSamplesMs.length > 1 && (
                <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                  <div className="text-xs font-semibold text-[#141312]">
                    Extension Frame Time Sample ({diag.renderingSpeed.fpsEstimate ?? '—'} fps)
                  </div>
                  <div className="mt-3">
                    <FrameSparkline samples={diag.renderingSpeed.frameSamplesMs} />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-5 lg:col-span-7">
              <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF]">
                <div className="border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                  Speed Benchmarks &amp; Blocking Checks
                </div>
                <div className="divide-y divide-[#EFECE6]">
                  {diag.renderingSpeed.checks.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[#141312]">{c.label}</div>
                        <div className="mt-0.5 text-xs text-[#78716C]">{c.detail}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-semibold tabular-nums text-[#141312]">
                          {c.value}
                        </div>
                        <div className={`text-[11px] font-medium ${STATUS_STYLE[c.status].cls}`}>
                          {STATUS_STYLE[c.status].label} · Target {c.target}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <h4 className="text-xs font-semibold text-[#141312]">
                  Detected Rendering Bottlenecks
                </h4>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.renderingSpeed.bottlenecks.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#EA580C]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </motion.div>
        )}

        {activeTab === 'quality' && (
          <motion.div
            key="diag-quality"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_CRISP}
            className="grid gap-6 lg:grid-cols-12"
          >
            <div className="space-y-4 lg:col-span-4">
              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <h3 className="font-display text-lg font-semibold text-[#141312]">
                  Visual Quality Index
                </h3>
                <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${toneTextClass(diag.renderingQuality.score)}`}>
                  {diag.renderingQuality.score}/100 · {diag.renderingQuality.grade}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.renderingQuality.summary}
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF]">
                <div className="border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                  Asset &amp; Style Geometry
                </div>
                <dl className="divide-y divide-[#EFECE6] text-xs">
                  <div className="flex justify-between px-5 py-2.5">
                    <dt className="text-[#57534E]">Images with width/height</dt>
                    <dd className="font-mono tabular-nums text-[#141312]">
                      {diag.renderingQuality.assetStats.imagesWithDimensions}/
                      {diag.renderingQuality.assetStats.totalImages}
                    </dd>
                  </div>
                  <div className="flex justify-between px-5 py-2.5">
                    <dt className="text-[#57534E]">Responsive srcset / picture</dt>
                    <dd className="font-mono tabular-nums text-[#141312]">
                      {diag.renderingQuality.assetStats.imagesWithSrcset} /{' '}
                      {diag.renderingQuality.assetStats.pictureElements}
                    </dd>
                  </div>
                  <div className="flex justify-between px-5 py-2.5">
                    <dt className="text-[#57534E]">Inline SVGs / Lazy images</dt>
                    <dd className="font-mono tabular-nums text-[#141312]">
                      {diag.renderingQuality.assetStats.inlineSvgs} /{' '}
                      {diag.renderingQuality.assetStats.lazyImages}
                    </dd>
                  </div>
                  <div className="flex justify-between px-5 py-2.5">
                    <dt className="text-[#57534E]">Font preloads / CSS vars</dt>
                    <dd className="font-mono tabular-nums text-[#141312]">
                      {diag.renderingQuality.assetStats.fontPreloads} /{' '}
                      {diag.renderingQuality.assetStats.cssCustomPropsCount}
                    </dd>
                  </div>
                  <div className="flex justify-between px-5 py-2.5">
                    <dt className="text-[#57534E]">color-scheme declared</dt>
                    <dd className="font-mono text-[#141312]">
                      {diag.renderingQuality.assetStats.hasColorSchemeMeta ? 'Yes' : 'No'}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] lg:col-span-8">
              <div className="border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                Rendering Quality Checks
              </div>
              <div className="divide-y divide-[#EFECE6]">
                {diag.renderingQuality.checks.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-start gap-3 px-5 py-4 text-sm"
                  >
                    {c.status === 'pass' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                    ) : c.status === 'warn' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5A13]" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium text-[#141312]">{c.label}</span>
                        <span className="font-mono text-xs tabular-nums text-[#57534E]">
                          {c.value}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#78716C]">
                        {c.detail} Target: {c.target}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {activeTab === 'memory' && (
          <motion.div
            key="diag-memory"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_CRISP}
            className="grid gap-6 lg:grid-cols-12"
          >
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg font-semibold text-[#141312]">
                    RAM Pressure Profile
                  </h3>
                  <span className={`text-xs font-semibold ${toneTextClass(diag.memory.score)}`}>
                    {diag.memory.pressureLevel} · {toneLabel(diag.memory.score)}
                  </span>
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#141312]">
                  {diag.memory.usedJsHeapMb !== undefined
                    ? `${diag.memory.usedJsHeapMb.toFixed(1)} MB heap`
                    : `~${diag.memory.estimatedTotalMb.toFixed(1)} MB est.`}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.memory.summary}
                </p>

                {/* Stacked Memory Allocation Bar */}
                <div className="mt-5 flex h-3 w-full overflow-hidden rounded-full bg-[#EFECE6]">
                  {diag.memory.breakdown.map((seg) =>
                    seg.sharePct > 0 ? (
                      <div
                        key={seg.id}
                        title={`${seg.label}: ${seg.mb.toFixed(2)} MB (${seg.sharePct}%)`}
                        style={{
                          width: `${Math.max(2, seg.sharePct)}%`,
                          backgroundColor: MEMORY_BAR_COLORS[seg.id] || '#57534E',
                        }}
                      />
                    ) : null,
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#57534E]">
                  {diag.memory.breakdown.map((seg) => (
                    <span key={seg.id} className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-sm"
                        style={{ backgroundColor: MEMORY_BAR_COLORS[seg.id] || '#57534E' }}
                      />
                      <span>
                        {seg.label} ({seg.sharePct}%)
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <h4 className="text-xs font-semibold text-[#141312]">
                  Recommendations to Lower RAM
                </h4>
                <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.memory.recommendations.map((rec) => (
                    <li key={rec} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#15803D]" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-5 lg:col-span-7">
              <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF]">
                <div className="border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                  Estimated Memory Breakdown by Subsystem
                </div>
                <div className="divide-y divide-[#EFECE6]">
                  {diag.memory.breakdown.map((seg) => (
                    <div
                      key={seg.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[#141312]">{seg.label}</div>
                        <div className="mt-0.5 text-xs text-[#78716C]">{seg.detail}</div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-xs font-semibold text-[#141312]">
                          {seg.mb.toFixed(2)} MB
                        </div>
                        <div className="text-[11px] text-[#78716C]">{seg.sharePct}% share</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <h4 className="text-xs font-semibold text-[#141312]">Primary Memory Drivers</h4>
                <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.memory.heavyDrivers.map((d) => (
                    <li key={d} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#EA580C]" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </motion.div>
        )}

        {activeTab === 'security' && (
          <motion.div
            key="diag-security"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_CRISP}
            className="grid gap-6 lg:grid-cols-12"
          >
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg font-semibold text-[#141312]">
                    Security Posture
                  </h3>
                  <span className={`text-xs font-semibold ${toneTextClass(diag.security.score)}`}>
                    {diag.security.riskLevel} Risk
                  </span>
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#141312]">
                  {diag.security.score}/100 · {diag.security.grade}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                  {diag.security.summary}
                </p>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#57534E]">
                  <span className="text-[#B42318]">
                    {diag.security.counts.critical} critical
                  </span>
                  <span className="text-[#B42318]">{diag.security.counts.high} high</span>
                  <span className="text-[#9A5A13]">{diag.security.counts.medium} medium</span>
                  <span>{diag.security.counts.low} low</span>
                  <span className="text-[#78716C]">{diag.security.counts.info} info</span>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF]">
                <div className="border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                  HTTP Security Headers ({diag.security.source})
                </div>
                <ul className="divide-y divide-[#EFECE6] text-xs">
                  {diag.security.headers.map((h) => (
                    <li key={h.name} className="space-y-1 px-5 py-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-[#141312]">{h.name}</span>
                        <span className={`shrink-0 font-medium ${STATUS_STYLE[h.status].cls}`}>
                          {STATUS_STYLE[h.status].label}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[11px] text-[#78716C]">
                        {h.value}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E4E2DD] bg-[#FFFFFF] lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#E4E2DD] bg-[#F1EFEA] px-5 py-3 text-xs font-medium text-[#57534E]">
                <span>Passive Vulnerability &amp; Risk Signals</span>
                <span className="font-mono tabular-nums">
                  {diag.security.vulnerabilities.length} finding(s)
                </span>
              </div>
              {diag.security.vulnerabilities.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#57534E]">
                  <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-[#15803D]" />
                  No passive security issues or risky HTML patterns detected in this snapshot.
                </div>
              ) : (
                <ul className="divide-y divide-[#EFECE6]">
                  {diag.security.vulnerabilities.map((v) => (
                    <li key={v.id} className="space-y-1.5 px-5 py-4 text-xs">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-[#141312]">{v.title}</span>
                        <span className={SEVERITY_STYLE[v.severity].cls}>
                          {SEVERITY_STYLE[v.severity].label}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#78716C]">
                        {v.category} · {v.reference}
                      </div>
                      <p className="text-[#57534E]">{v.evidence}</p>
                      <p className="text-[#292524]">
                        <span className="font-semibold text-[#EA580C]">Remediation: </span>
                        {v.fix}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="border-t border-[#EFECE6] bg-[#F8F7F4] px-5 py-3 text-[11px] text-[#78716C]">
                Passive defensive inspection only — checks HTTP response headers, cookie flag presence (values never stored), SRI attributes, mixed content, risky DOM sinks, and static script version hints. No active probing or exploitation is performed.
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
