import * as cheerio from 'cheerio';
import type {
  DiagnosticCheckItem,
  ExtractedPageMetrics,
  MemoryBreakdownSegment,
  MemoryConsumptionReport,
  PageSpeedMetrics,
  RenderedStyleMetrics,
  RenderingQualityReport,
  RenderingSpeedReport,
  RenderingTimelineStage,
  TechnicalDiagnostics,
} from '../src/types/audit.ts';
import { scoreToGrade } from '../src/types/audit.ts';
import { runPassiveSecurityAudit } from './securityAudit.ts';

function clamp(n: number, min = 0, max = 100): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function roundMb(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0.01;
  return Number(Math.max(0.01, bytes / (1024 * 1024)).toFixed(2));
}

function inspectExtraDomSignals(html: string) {
  const $ = cheerio.load(html);

  const imgs = $('img');
  let imagesWithDimensions = 0;
  let imagesWithSrcset = 0;
  let declaredImagePixels = 0;
  imgs.each((_, el) => {
    const w = Number($(el).attr('width'));
    const h = Number($(el).attr('height'));
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
      imagesWithDimensions++;
      declaredImagePixels += Math.min(w, 2400) * Math.min(h, 2400);
    }
    if ($(el).attr('srcset')) imagesWithSrcset++;
  });

  const pictureElements = $('picture').length;
  const inlineSvgs = $('svg').length;
  const canvasCount = $('canvas').length;
  const iframeCount = $('iframe').length;
  const videoCount = $('video').length;
  const fontPreloads = $('link[rel="preload" i][as="font" i]').length;
  const hasColorSchemeMeta =
    $('meta[name="color-scheme" i]').length > 0 || /color-scheme\s*:/i.test(html);

  let inlineStyleBytes = 0;
  $('style').each((_, el) => {
    inlineStyleBytes += Buffer.byteLength($(el).html() || '', 'utf8');
  });
  let inlineScriptBytes = 0;
  $('script:not([src])').each((_, el) => {
    inlineScriptBytes += Buffer.byteLength($(el).html() || '', 'utf8');
  });

  // Count distinct CSS custom properties declared in inline styles
  const customPropMatches = new Set(
    (html.match(/--[a-z][a-z0-9-]{2,32}\s*:/gi) || []).map((s) => s.toLowerCase()),
  );

  // Render-blocking scripts in <head> without defer/async/module
  let renderBlockingScripts = 0;
  $('head script[src]').each((_, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    const hasAsync = $(el).attr('async') !== undefined;
    const hasDefer = $(el).attr('defer') !== undefined;
    if (!hasAsync && !hasDefer && type !== 'module') {
      renderBlockingScripts++;
    }
  });

  // Render-blocking stylesheets in <head> (excluding print-only)
  let renderBlockingStyles = 0;
  $('head link[rel~="stylesheet" i]').each((_, el) => {
    const media = ($(el).attr('media') || '').toLowerCase().trim();
    if (media !== 'print') renderBlockingStyles++;
  });

  return {
    totalImages: imgs.length,
    imagesWithDimensions,
    imagesWithSrcset,
    declaredImagePixels,
    pictureElements,
    inlineSvgs,
    canvasCount,
    iframeCount,
    videoCount,
    fontPreloads,
    hasColorSchemeMeta,
    inlineStyleBytes,
    inlineScriptBytes,
    cssCustomPropsCount: customPropMatches.size,
    renderBlockingScripts,
    renderBlockingStyles,
  };
}

function buildRenderingSpeedReport(
  metrics: ExtractedPageMetrics,
  extra: ReturnType<typeof inspectExtraDomSignals>,
  pageSpeed?: PageSpeedMetrics,
  rendered?: RenderedStyleMetrics,
): RenderingSpeedReport {
  const psi = pageSpeed?.source === 'pagespeed' ? (pageSpeed.mobile ?? pageSpeed.desktop) : undefined;
  const rt = rendered?.runtimeTiming;

  const hasMeasuredPsi = Boolean(psi);
  const hasMeasuredRuntime = Boolean(rt && (rt.fcpMs || rt.lcpMs || rt.fpsEstimate));
  const source: RenderingSpeedReport['source'] =
    hasMeasuredPsi && hasMeasuredRuntime
      ? 'measured'
      : hasMeasuredPsi || hasMeasuredRuntime
        ? 'mixed'
        : 'estimated';

  const htmlKb = metrics.htmlBytes / 1024;
  const estTtfb = metrics.fetchTimeMs > 0 ? metrics.fetchTimeMs : Math.round(110 + htmlKb * 0.9);
  const estFcp = Math.round(estTtfb + extra.renderBlockingScripts * 190 + extra.renderBlockingStyles * 120 + htmlKb * 2.1);
  const estLcp = Math.round(estFcp + 280 + Math.min(1800, metrics.imageCount * 85 + metrics.domNodes * 0.45));
  const estTbt = Math.round(extra.renderBlockingScripts * 65 + Math.max(0, metrics.externalScripts - 2) * 28 + extra.inlineScriptBytes / 1200);
  const unmeasuredImages = Math.max(0, extra.totalImages - extra.imagesWithDimensions);
  const estCls = Number(Math.min(0.45, unmeasuredImages * 0.035).toFixed(3));

  const ttfbMs = Math.round(rt?.ttfbMs ?? psi?.ttfbMs ?? estTtfb);
  const fcpMs = Math.round(rt?.fcpMs ?? psi?.fcpMs ?? estFcp);
  const lcpMs = Math.round(rt?.lcpMs ?? psi?.lcpMs ?? estLcp);
  const speedIndexMs = psi?.speedIndexMs;
  const inpOrTbtMs = Math.round(psi?.inpOrTbtMs ?? rt?.longTaskTotalMs ?? estTbt);
  const metricType: 'INP' | 'TBT' = psi?.metricType ?? 'TBT';
  const cls = Number((rt?.cls ?? psi?.cls ?? estCls).toFixed(3));

  const longTaskCount = rt?.longTaskCount ?? (estTbt > 250 ? Math.max(1, Math.round(estTbt / 180)) : 0);
  const longTaskTotalMs = Math.round(rt?.longTaskTotalMs ?? (longTaskCount > 0 ? inpOrTbtMs : 0));

  const timeline: RenderingTimelineStage[] = [
    {
      label: 'TTFB (First Byte)',
      ms: ttfbMs,
      source: rt?.ttfbMs || psi?.ttfbMs || metrics.fetchTimeMs > 0 ? 'measured' : 'estimated',
      note: 'Server response + initial network arrival.',
    },
    {
      label: 'First Contentful Paint',
      ms: fcpMs,
      source: rt?.fcpMs || psi?.fcpMs ? 'measured' : 'estimated',
      note: 'First text or image rendered on screen.',
    },
    {
      label: 'Largest Contentful Paint',
      ms: lcpMs,
      source: rt?.lcpMs || psi?.lcpMs ? 'measured' : 'estimated',
      note: 'Main hero element finished painting.',
    },
  ];
  if (typeof speedIndexMs === 'number') {
    timeline.push({
      label: 'Speed Index',
      ms: speedIndexMs,
      source: 'measured',
      note: 'Visual completeness progression from Lighthouse.',
    });
  }
  if (rt?.domContentLoadedMs) {
    timeline.push({
      label: 'DOMContentLoaded',
      ms: Math.round(rt.domContentLoadedMs),
      source: 'measured',
      note: 'Initial HTML parsed and deferred scripts executed.',
    });
  }
  if (rt?.loadEventMs) {
    timeline.push({
      label: 'Full Load Event',
      ms: Math.round(rt.loadEventMs),
      source: 'measured',
      note: 'All stylesheets, images, and frames finished loading.',
    });
  }

  const checks: DiagnosticCheckItem[] = [
    {
      id: 'speed-lcp',
      label: 'Largest Contentful Paint (LCP)',
      status: lcpMs <= 2500 ? 'pass' : lcpMs <= 4000 ? 'warn' : 'fail',
      value: `${(lcpMs / 1000).toFixed(2)}s`,
      target: '≤ 2.50s',
      detail: hasMeasuredPsi || rt?.lcpMs ? 'Measured from live telemetry.' : 'Estimated from blocking tags & image count.',
    },
    {
      id: 'speed-fcp',
      label: 'First Contentful Paint (FCP)',
      status: fcpMs <= 1800 ? 'pass' : fcpMs <= 3000 ? 'warn' : 'fail',
      value: `${(fcpMs / 1000).toFixed(2)}s`,
      target: '≤ 1.80s',
      detail: hasMeasuredPsi || rt?.fcpMs ? 'Measured paint timing.' : 'Estimated from HTML size & head resources.',
    },
    {
      id: 'speed-blocking',
      label: 'Render-Blocking Head Assets',
      status:
        extra.renderBlockingScripts === 0 && extra.renderBlockingStyles <= 2
          ? 'pass'
          : extra.renderBlockingScripts <= 2
            ? 'warn'
            : 'fail',
      value: `${extra.renderBlockingScripts} JS · ${extra.renderBlockingStyles} CSS`,
      target: '0 JS · ≤ 2 CSS',
      detail: 'Synchronous <script> tags in <head> pause HTML parsing and first paint.',
    },
    {
      id: 'speed-responsiveness',
      label: `Main-Thread Blocking (${metricType})`,
      status:
        inpOrTbtMs <= 200 ? 'pass' : inpOrTbtMs <= 600 ? 'warn' : 'fail',
      value: `${inpOrTbtMs}ms`,
      target: '≤ 200ms',
      detail: psi ? 'Measured by PageSpeed Insights.' : 'Estimated from script footprint.',
    },
    {
      id: 'speed-cls',
      label: 'Cumulative Layout Shift (CLS)',
      status: cls <= 0.1 ? 'pass' : cls <= 0.25 ? 'warn' : 'fail',
      value: cls.toFixed(3),
      target: '≤ 0.100',
      detail: rt?.cls !== undefined || psi ? 'Measured layout stability.' : 'Estimated from images missing width/height.',
    },
  ];

  if (rt?.fpsEstimate !== undefined) {
    checks.push({
      id: 'speed-fps',
      label: 'Live Frame Rate (Extension Sample)',
      status: rt.fpsEstimate >= 55 ? 'pass' : rt.fpsEstimate >= 40 ? 'warn' : 'fail',
      value: `${Math.round(rt.fpsEstimate)} fps`,
      target: '≥ 55 fps',
      detail: `Average frame ${rt.avgFrameMs?.toFixed(1) ?? '—'}ms · p95 ${rt.p95FrameMs?.toFixed(1) ?? '—'}ms · ${rt.droppedFrames ?? 0} dropped frame(s).`,
    });
  }

  const bottlenecks: string[] = [];
  if (extra.renderBlockingScripts > 0) {
    bottlenecks.push(
      `${extra.renderBlockingScripts} synchronous <script> tag(s) in <head> delay initial paint — add defer or type="module".`,
    );
  }
  if (extra.renderBlockingStyles > 3) {
    bottlenecks.push(
      `${extra.renderBlockingStyles} blocking stylesheets in <head> — inline critical CSS and defer non-essential stylesheets.`,
    );
  }
  if (lcpMs > 2500) {
    bottlenecks.push(
      `LCP (${(lcpMs / 1000).toFixed(2)}s) exceeds 2.5s — preload the hero image/font and compress large media.`,
    );
  }
  if (metrics.domNodes > 1200) {
    bottlenecks.push(
      `Large DOM tree (${metrics.domNodes} nodes) increases style recalculation and paint cost.`,
    );
  }
  if (inpOrTbtMs > 200) {
    bottlenecks.push(
      `${metricType} (${inpOrTbtMs}ms) indicates main-thread contention — split heavy JavaScript bundles and defer analytics.`,
    );
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push('No major rendering-speed bottlenecks detected in the captured profile.');
  }

  let score: number;
  if (psi) {
    score = clamp(psi.performanceScore);
  } else {
    const lcpPts = lcpMs <= 2000 ? 30 : lcpMs <= 2500 ? 26 : lcpMs <= 4000 ? 17 : 8;
    const fcpPts = fcpMs <= 1400 ? 20 : fcpMs <= 1800 ? 17 : fcpMs <= 3000 ? 11 : 5;
    const tbtPts = inpOrTbtMs <= 150 ? 20 : inpOrTbtMs <= 300 ? 14 : inpOrTbtMs <= 600 ? 8 : 3;
    const blockPts =
      extra.renderBlockingScripts === 0
        ? 15
        : extra.renderBlockingScripts === 1
          ? 10
          : extra.renderBlockingScripts === 2
            ? 6
            : 2;
    const clsPts = cls <= 0.05 ? 15 : cls <= 0.1 ? 12 : cls <= 0.25 ? 7 : 2;
    score = clamp(lcpPts + fcpPts + tbtPts + blockPts + clsPts);
  }

  const summary =
    source === 'estimated'
      ? `Estimated rendering speed score ${score}/100 (LCP ~${(lcpMs / 1000).toFixed(2)}s, ${extra.renderBlockingScripts} blocking head scripts). Add PAGESPEED_API_KEY or run the Chrome extension for live paint & FPS timings.`
      : `Measured rendering speed score ${score}/100 (LCP ${(lcpMs / 1000).toFixed(2)}s, FCP ${(fcpMs / 1000).toFixed(2)}s, ${metricType} ${inpOrTbtMs}ms).`;

  return {
    score,
    grade: scoreToGrade(score),
    source,
    summary,
    ttfbMs,
    fcpMs,
    lcpMs,
    speedIndexMs,
    inpOrTbtMs,
    metricType,
    cls,
    fpsEstimate: rt?.fpsEstimate,
    avgFrameMs: rt?.avgFrameMs,
    p95FrameMs: rt?.p95FrameMs,
    droppedFrames: rt?.droppedFrames,
    longTaskCount,
    longTaskTotalMs,
    renderBlockingScripts: extra.renderBlockingScripts,
    renderBlockingStyles: extra.renderBlockingStyles,
    frameSamplesMs: rt?.frameSamplesMs ?? [],
    timeline,
    bottlenecks,
    checks,
  };
}

function buildRenderingQualityReport(
  metrics: ExtractedPageMetrics,
  extra: ReturnType<typeof inspectExtraDomSignals>,
  pageSpeed?: PageSpeedMetrics,
  rendered?: RenderedStyleMetrics,
): RenderingQualityReport {
  const source: RenderingQualityReport['source'] = rendered
    ? 'measured'
    : pageSpeed?.source === 'pagespeed'
      ? 'mixed'
      : 'estimated';

  const tapThreshold = rendered?.tapTargetThresholdPx ?? 24;
  const imgDimRatio =
    extra.totalImages > 0 ? extra.imagesWithDimensions / extra.totalImages : 0;
  const srcsetRatio =
    extra.totalImages > 0
      ? (extra.imagesWithSrcset + extra.pictureElements) / extra.totalImages
      : 0;
  const lazyRatio =
    extra.totalImages > 2
      ? Math.min(1, metrics.imagesLazyLoaded / Math.max(1, extra.totalImages - 1))
      : 1;

  const checks: DiagnosticCheckItem[] = [
    extra.totalImages === 0
      ? {
          id: 'rq-img-dimensions',
          label: 'Intrinsic Image Dimensions (Reflow Guard)',
          status: 'not-applicable',
          value: 'N/A',
          target: '100% explicit width/height',
          detail: 'No <img> elements found on page (not applicable).',
        }
      : {
          id: 'rq-img-dimensions',
          label: 'Intrinsic Image Dimensions (Reflow Guard)',
          status: imgDimRatio >= 0.9 ? 'pass' : imgDimRatio >= 0.5 ? 'warn' : 'fail',
          value: `${extra.imagesWithDimensions}/${extra.totalImages} sized`,
          target: '100% explicit width/height',
          detail: 'Reserves layout space before images download, preventing visual jumps.',
        },
    extra.totalImages === 0
      ? {
          id: 'rq-responsive-media',
          label: 'Responsive / High-DPI Media (srcset / picture)',
          status: 'not-applicable',
          value: 'N/A',
          target: '≥ 60% responsive assets',
          detail: 'No <img> elements found on page (not applicable).',
        }
      : {
          id: 'rq-responsive-media',
          label: 'Responsive / High-DPI Media (srcset / picture)',
          status: srcsetRatio >= 0.6 ? 'pass' : srcsetRatio >= 0.25 ? 'warn' : 'fail',
          value: `${extra.imagesWithSrcset} srcset · ${extra.pictureElements} <picture>`,
          target: '≥ 60% responsive assets',
          detail: 'Delivers sharp images at Retina/HiDPI without sending oversized bytes to mobile.',
        },
    {
      id: 'rq-viewport',
      label: 'Responsive Viewport Scaling',
      status: metrics.hasViewport ? 'pass' : 'fail',
      value: metrics.hasViewport ? 'Configured' : 'Missing',
      target: 'width=device-width, initial-scale=1',
      detail: 'Prevents zoomed-out desktop layout rendering on mobile viewports.',
    },
    metrics.headingCount === 0
      ? {
          id: 'rq-typography',
          label: 'Typography Scale & Webfont Preloading',
          status: 'not-applicable',
          value: 'N/A',
          target: '1 H1 · 0 hierarchy skips',
          detail: 'No headings detected on page (not applicable).',
        }
      : {
          id: 'rq-typography',
          label: 'Typography Scale & Webfont Preloading',
          status:
            metrics.h1Count === 1 && metrics.headingSkips === 0
              ? 'pass'
              : metrics.headingSkips <= 1
                ? 'warn'
                : 'fail',
          value: `${metrics.h1Count} H1 · ${metrics.headingSkips} skip(s) · ${extra.fontPreloads} preload`,
          target: '1 H1 · 0 hierarchy skips',
          detail: rendered
            ? `${rendered.fontFamilies.length} font family/families sampled (body ${rendered.bodyFontSizePx ?? 16}px).`
            : 'Consistent heading hierarchy reduces visual scanning friction.',
        },
    {
      id: 'rq-contrast',
      label: 'Text Contrast & Color Discipline',
      status: rendered
        ? rendered.lowContrastNodes === 0
          ? 'pass'
          : rendered.lowContrastNodes <= 4
            ? 'warn'
            : 'fail'
        : 'warn',
      value: rendered
        ? `${rendered.lowContrastNodes} low-contrast · min ${rendered.minContrastRatio?.toFixed(2) ?? '—'}:1`
        : 'Needs extension capture',
      target: '≥ 4.5:1 body · 0 violations',
      detail: rendered
        ? `${rendered.paletteHexCount} distinct palette tones sampled across visible elements.`
        : 'Use the Chrome extension to measure computed foreground/background contrast ratios.',
    },
    rendered
      ? rendered.totalTapTargets === 0
        ? {
            id: 'rq-tap-targets',
            label: `Interactive Target Sizing (≥${tapThreshold}×${tapThreshold} CSS px approx.)`,
            status: 'not-applicable',
            value: 'N/A',
            target: `≥${tapThreshold}×${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
            detail: 'No visible interactive tap targets found (not applicable). Automated approximation, not a full compliance result.',
          }
        : {
            id: 'rq-tap-targets',
            label: `Interactive Target Sizing (≥${tapThreshold}×${tapThreshold} CSS px approx.)`,
            status:
              rendered.smallTapTargets / rendered.totalTapTargets <= 0.1
                ? 'pass'
                : rendered.smallTapTargets / rendered.totalTapTargets <= 0.25
                  ? 'warn'
                  : 'fail',
            value: `${rendered.smallTapTargets}/${rendered.totalTapTargets} under ${tapThreshold}px`,
            target: `≥${tapThreshold}×${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
            detail:
              'Automated WCAG 2.2 AA SC 2.5.8 approximation with inline-text and 24px spacing exceptions — not a full compliance result.',
          }
      : {
          id: 'rq-tap-targets',
          label: `Interactive Target Sizing (≥${tapThreshold}×${tapThreshold} CSS px approx.)`,
          status: 'warn',
          value: 'Needs extension capture',
          target: `≥${tapThreshold}×${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
          detail: 'Automated approximation of WCAG 2.2 AA SC 2.5.8 requires rendered layout geometry.',
        },
  ];

  // Weighted score (only applicable items enter numerator and denominator)
  let earned = 0;
  let total = 0;
  const add = (weight: number, ratio: number) => {
    total += weight;
    earned += weight * Math.max(0, Math.min(1, ratio));
  };
  if (extra.totalImages > 0) {
    add(20, imgDimRatio);
    add(15, Math.max(0.3, srcsetRatio));
    if (extra.totalImages > 2) {
      add(10, lazyRatio);
    }
  }
  add(15, metrics.hasViewport ? 1 : 0);
  if (metrics.headingCount > 0) {
    add(15, metrics.h1Count === 1 ? (metrics.headingSkips === 0 ? 1 : 0.7) : 0.4);
  }
  if (rendered) {
    add(
      15,
      rendered.lowContrastNodes === 0 ? 1 : rendered.lowContrastNodes <= 4 ? 0.65 : 0.25,
    );
    if (rendered.totalTapTargets > 0) {
      add(10, 1 - rendered.smallTapTargets / rendered.totalTapTargets);
    }
  } else {
    add(10, extra.cssCustomPropsCount >= 4 ? 0.85 : 0.65);
    add(15, extra.hasColorSchemeMeta ? 0.9 : 0.72);
  }

  const score = total > 0 ? clamp((earned / total) * 100) : 0;
  const summary =
    source === 'measured'
      ? `Visual rendering quality scored ${score}/100 from computed styles, contrast sampling, image geometry, and 24×24 CSS px tap-target approximations.`
      : `Structural rendering quality scored ${score}/100 from applicable image dimensions, responsive media hints, typography hierarchy, and viewport tags. Capture via Chrome extension for computed contrast & palette scoring.`;

  return {
    score,
    grade: scoreToGrade(score) as 'A' | 'B' | 'C' | 'D' | 'F',
    source,
    summary,
    checks,
    assetStats: {
      totalImages: extra.totalImages,
      imagesWithDimensions: extra.imagesWithDimensions,
      imagesWithSrcset: extra.imagesWithSrcset,
      pictureElements: extra.pictureElements,
      lazyImages: metrics.imagesLazyLoaded,
      inlineSvgs: extra.inlineSvgs,
      fontPreloads: extra.fontPreloads,
      cssCustomPropsCount: extra.cssCustomPropsCount,
      hasColorSchemeMeta: extra.hasColorSchemeMeta,
      paletteCount: rendered?.paletteHexCount,
      fontFamilyCount: rendered?.fontFamilies.length,
      minContrastRatio: rendered?.minContrastRatio,
      lowContrastNodes: rendered?.lowContrastNodes,
      smallTapTargets: rendered?.smallTapTargets,
      totalTapTargets: rendered?.totalTapTargets,
    },
  };
}

function buildMemoryConsumptionReport(
  metrics: ExtractedPageMetrics,
  extra: ReturnType<typeof inspectExtraDomSignals>,
  pageSpeed?: PageSpeedMetrics,
  rendered?: RenderedStyleMetrics,
): MemoryConsumptionReport {
  const mem = rendered?.memoryTelemetry;
  const hasRealHeap = Boolean(mem?.source === 'chromium-performance-memory' && typeof mem.usedJsHeapMb === 'number');

  // Deterministic memory footprint model (bytes) — clearly labeled when estimated
  const domBytes = metrics.domNodes * 1850 + metrics.maxDomDepth * 800;
  const psiTotalKb = pageSpeed?.mobile?.totalByteWeightKb ?? pageSpeed?.desktop?.totalByteWeightKb;
  const scriptBytes =
    extra.inlineScriptBytes * 6 +
    metrics.externalScripts * (psiTotalKb ? Math.min(2_500_000, (psiTotalKb * 1024) / Math.max(2, metrics.externalScripts) * 1.9) : 950_000) +
    650_000;
  const styleBytes =
    extra.inlineStyleBytes * 4 +
    metrics.stylesheetCount * 220_000 +
    (mem?.styleRuleCount ?? 0) * 180;
  const unmeasuredImages = Math.max(0, extra.totalImages - extra.imagesWithDimensions);
  const imageBitmapBytes =
    extra.declaredImagePixels * 4 +
    unmeasuredImages * 640 * 480 * 4 +
    extra.inlineSvgs * 14_000;
  const embedBytes =
    extra.canvasCount * 4_500_000 +
    extra.iframeCount * 14_000_000 +
    extra.videoCount * 12_000_000;

  const totalEstimatedBytes = domBytes + scriptBytes + styleBytes + imageBitmapBytes + embedBytes;
  const estimatedTotalMb = Number(roundMb(totalEstimatedBytes).toFixed(1));

  const segments: Array<{
    id: MemoryBreakdownSegment['id'];
    label: string;
    bytes: number;
    detail: string;
  }> = [
    {
      id: 'dom',
      label: 'DOM Tree & Layout',
      bytes: domBytes,
      detail: `${metrics.domNodes} nodes (max depth ${metrics.maxDomDepth})`,
    },
    {
      id: 'scripts',
      label: 'JavaScript Runtime',
      bytes: scriptBytes,
      detail: `${metrics.externalScripts} external + ${(extra.inlineScriptBytes / 1024).toFixed(1)} KB inline scripts`,
    },
    {
      id: 'styles',
      label: 'CSSOM & Stylesheets',
      bytes: styleBytes,
      detail: `${metrics.stylesheetCount} stylesheet(s) + ${(extra.inlineStyleBytes / 1024).toFixed(1)} KB inline CSS`,
    },
    {
      id: 'media',
      label: 'Decoded Images & SVGs',
      bytes: imageBitmapBytes,
      detail: `${extra.totalImages} image(s) · ${extra.inlineSvgs} inline SVG(s)`,
    },
    {
      id: 'embeds',
      label: 'Canvas, Video & Iframes',
      bytes: embedBytes,
      detail: `${extra.canvasCount} canvas · ${extra.videoCount} video · ${extra.iframeCount} iframe(s)`,
    },
  ];

  const breakdown: MemoryBreakdownSegment[] = segments.map((s) => ({
    id: s.id,
    label: s.label,
    mb: roundMb(s.bytes),
    sharePct: Math.round((s.bytes / Math.max(1, totalEstimatedBytes)) * 100),
    detail: s.detail,
  }));

  const effectiveMb = hasRealHeap && mem?.usedJsHeapMb ? mem.usedJsHeapMb : estimatedTotalMb;
  const pressureLevel: MemoryConsumptionReport['pressureLevel'] =
    effectiveMb <= 35
      ? 'Low'
      : effectiveMb <= 75
        ? 'Moderate'
        : effectiveMb <= 140
          ? 'High'
          : 'Critical';

  const heavyDrivers: string[] = [];
  if (extra.iframeCount > 0) {
    heavyDrivers.push(`${extra.iframeCount} embedded <iframe> context(s) allocate separate browsing processes.`);
  }
  if (extra.canvasCount > 0) {
    heavyDrivers.push(`${extra.canvasCount} <canvas> element(s) consume GPU/CPU bitmap backing memory.`);
  }
  if (extra.totalImages >= 12) {
    heavyDrivers.push(`${extra.totalImages} images can expand significantly in RAM once decoded as RGBA bitmaps.`);
  }
  if (metrics.domNodes > 1000) {
    heavyDrivers.push(`DOM tree contains ${metrics.domNodes} nodes (depth ${metrics.maxDomDepth}), raising layout memory.`);
  }
  if (metrics.externalScripts > 10) {
    heavyDrivers.push(`${metrics.externalScripts} external scripts enlarge parsed bytecode and JS heap pressure.`);
  }
  if (heavyDrivers.length === 0) {
    heavyDrivers.push('Lightweight DOM, media, and script footprint with no heavy memory outliers.');
  }

  const recommendations: string[] = [];
  if (extra.totalImages > 4 && metrics.imagesLazyLoaded < extra.totalImages - 2) {
    recommendations.push('Add loading="lazy" and decoding="async" to below-the-fold images.');
  }
  if (extra.iframeCount > 0) {
    recommendations.push('Lazy-load third-party iframes using loading="lazy" or click-to-load facades.');
  }
  if (metrics.domNodes > 1000) {
    recommendations.push('Virtualize long feeds/tables and flatten deeply nested wrapper divs.');
  }
  if (metrics.externalScripts > 8) {
    recommendations.push('Audit third-party scripts and code-split route bundles to trim JS heap usage.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Current page keeps DOM and decoded asset memory lean across desktop and mobile devices.');
  }

  const score =
    effectiveMb <= 20
      ? 96
      : effectiveMb <= 35
        ? 88
        : effectiveMb <= 60
          ? 76
          : effectiveMb <= 95
            ? 62
            : effectiveMb <= 140
              ? 48
              : 32;

  const summary = hasRealHeap && mem?.usedJsHeapMb
    ? `Measured Chromium JS heap: ${mem.usedJsHeapMb.toFixed(1)} MB used (${mem.totalJsHeapMb?.toFixed(1) ?? '—'} MB allocated), plus ${estimatedTotalMb.toFixed(1)} MB estimated total DOM & media footprint (${pressureLevel} pressure).`
    : `Estimated total page memory footprint: ${estimatedTotalMb.toFixed(1)} MB (${pressureLevel} pressure) modeled from ${metrics.domNodes} DOM nodes, ${extra.totalImages} images, and ${metrics.externalScripts} external scripts. Run the Chrome extension for live Chromium JS heap telemetry.`;

  return {
    score,
    grade: scoreToGrade(score),
    pressureLevel,
    source: hasRealHeap ? 'measured-heap' : 'estimated-footprint',
    summary,
    usedJsHeapMb: mem?.usedJsHeapMb,
    totalJsHeapMb: mem?.totalJsHeapMb,
    jsHeapLimitMb: mem?.jsHeapLimitMb,
    estimatedTotalMb,
    domNodes: metrics.domNodes,
    maxDomDepth: metrics.maxDomDepth,
    breakdown,
    heavyDrivers,
    recommendations,
  };
}

export function buildTechnicalDiagnostics(params: {
  html: string;
  inputMode: 'url' | 'html' | 'copy';
  targetUrl?: string;
  metrics: ExtractedPageMetrics;
  pageSpeed?: PageSpeedMetrics;
  renderedMetrics?: RenderedStyleMetrics;
  responseHeaders?: Record<string, string>;
  setCookies?: string[];
}): TechnicalDiagnostics {
  const extra = inspectExtraDomSignals(params.html);

  return {
    computedAt: new Date().toISOString(),
    renderingSpeed: buildRenderingSpeedReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics,
    ),
    renderingQuality: buildRenderingQualityReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics,
    ),
    memory: buildMemoryConsumptionReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics,
    ),
    security: runPassiveSecurityAudit({
      html: params.html,
      targetUrl: params.targetUrl,
      responseHeaders: params.responseHeaders,
      setCookies: params.setCookies,
      inputMode: params.inputMode,
    }),
  };
}
