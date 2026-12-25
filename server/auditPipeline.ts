import { normalizeUrlInput } from '../src/lib/urlUtils.ts';
import type {
  AuditRecord,
  AxeViolation,
  InputMode,
  NeedsRenderingResponse,
  OriginalityOnlyRecord,
  OriginalityReport,
  RenderedStyleMetrics,
} from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';
import { analyzeTextSignals, extractPageMetrics } from './analyzer.ts';
import type { AuthSession } from './auth.ts';
import { mergeAxeViolations, runAxeOnHtml } from './axe.ts';
import { recordAuditEvent, saveAuditRecord } from './db.ts';
import { buildTechnicalDiagnostics } from './diagnostics.ts';
import { unprocessableEntity } from './errors.ts';
import { runPlagiarismAuditWithGemini, runWebsiteAuditWithGemini } from './gemini.ts';
import { searchWebForMatches } from './originality.ts';
import { fetchPageSpeedMetrics } from './pagespeed.ts';
import { redactSensitiveHtml, redactSensitiveText, redactUrlSecrets } from './redact.ts';
import { safeFetchHtml } from './security.ts';
import { gradeRequestSchema, parseOrThrow, plagiarismRequestSchema } from './validation.ts';

function sanitizeNumber(value: unknown, min = 0, max = 100_000): number | undefined {
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, n));
}

function sanitizeAxeViolations(raw: unknown): AxeViolation[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .slice(0, 30)
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' ? item.id.slice(0, 80) : 'axe-rule',
      impact: typeof item.impact === 'string' ? item.impact.slice(0, 24) : 'moderate',
      wcagTags: Array.isArray(item.wcagTags)
        ? item.wcagTags.map((t) => String(t).slice(0, 40)).slice(0, 6)
        : ['wcag-general'],
      description: typeof item.description === 'string' ? redactSensitiveText(item.description.slice(0, 400)) : '',
      help: typeof item.help === 'string' ? redactSensitiveText(item.help.slice(0, 200)) : 'Accessibility rule issue',
      helpUrl:
        typeof item.helpUrl === 'string' && /^https?:\/\//i.test(item.helpUrl)
          ? item.helpUrl.slice(0, 300)
          : 'https://dequeuniversity.com/rules/axe/',
      selectors: Array.isArray(item.selectors)
        ? item.selectors.map((s) => String(s).slice(0, 140)).slice(0, 6)
        : [],
      fix: typeof item.fix === 'string' ? redactSensitiveText(item.fix.slice(0, 300)) : 'Inspect element and remediate rule.',
    }));
}

export function sanitizeRenderedMetrics(raw: unknown): RenderedStyleMetrics | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;

  const fontFamilies = Array.isArray(obj.fontFamilies)
    ? Array.from(
        new Set(
          obj.fontFamilies
            .map((f) => String(f).trim().slice(0, 80))
            .filter(Boolean),
        ),
      ).slice(0, 20)
    : [];

  const fontSizesPx = Array.isArray(obj.fontSizesPx)
    ? obj.fontSizesPx
        .map((n) => sanitizeNumber(n, 4, 240))
        .filter((n): n is number => typeof n === 'number')
        .slice(0, 30)
    : [];

  const paletteSample = Array.isArray(obj.paletteSample)
    ? obj.paletteSample
        .map((c) => String(c).trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const spacingValuesPx = Array.isArray(obj.spacingValuesPx)
    ? obj.spacingValuesPx
        .map((n) => sanitizeNumber(n, 0, 400))
        .filter((n): n is number => typeof n === 'number')
        .slice(0, 40)
    : [];

  let screenshotDataUrl: string | undefined;
  if (
    typeof obj.screenshotDataUrl === 'string' &&
    /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(obj.screenshotDataUrl.trim()) &&
    obj.screenshotDataUrl.length <= 1_400_000
  ) {
    screenshotDataUrl = obj.screenshotDataUrl.trim();
  }

  const rawRt =
    obj.runtimeTiming && typeof obj.runtimeTiming === 'object'
      ? (obj.runtimeTiming as Record<string, unknown>)
      : undefined;
  const runtimeTiming = rawRt
    ? {
        ttfbMs: sanitizeNumber(rawRt.ttfbMs, 0, 120_000),
        domInteractiveMs: sanitizeNumber(rawRt.domInteractiveMs, 0, 120_000),
        domContentLoadedMs: sanitizeNumber(rawRt.domContentLoadedMs, 0, 120_000),
        loadEventMs: sanitizeNumber(rawRt.loadEventMs, 0, 120_000),
        firstPaintMs: sanitizeNumber(rawRt.firstPaintMs, 0, 120_000),
        fcpMs: sanitizeNumber(rawRt.fcpMs, 0, 120_000),
        lcpMs: sanitizeNumber(rawRt.lcpMs, 0, 120_000),
        cls: sanitizeNumber(rawRt.cls, 0, 10),
        fpsEstimate: sanitizeNumber(rawRt.fpsEstimate, 1, 240),
        avgFrameMs: sanitizeNumber(rawRt.avgFrameMs, 1, 1000),
        p95FrameMs: sanitizeNumber(rawRt.p95FrameMs, 1, 2000),
        droppedFrames: sanitizeNumber(rawRt.droppedFrames, 0, 1000),
        longTaskCount: sanitizeNumber(rawRt.longTaskCount, 0, 1000),
        longTaskTotalMs: sanitizeNumber(rawRt.longTaskTotalMs, 0, 120_000),
        transferSizeKb: sanitizeNumber(rawRt.transferSizeKb, 0, 200_000),
        frameSamplesMs: Array.isArray(rawRt.frameSamplesMs)
          ? rawRt.frameSamplesMs
              .map((n) => sanitizeNumber(n, 0, 1000))
              .filter((n): n is number => typeof n === 'number')
              .slice(0, 60)
          : undefined,
      }
    : undefined;

  const rawMem =
    obj.memoryTelemetry && typeof obj.memoryTelemetry === 'object'
      ? (obj.memoryTelemetry as Record<string, unknown>)
      : undefined;
  const memoryTelemetry = rawMem
    ? {
        usedJsHeapMb: sanitizeNumber(rawMem.usedJsHeapMb, 0, 16_384),
        totalJsHeapMb: sanitizeNumber(rawMem.totalJsHeapMb, 0, 16_384),
        jsHeapLimitMb: sanitizeNumber(rawMem.jsHeapLimitMb, 0, 32_768),
        styleRuleCount: sanitizeNumber(rawMem.styleRuleCount, 0, 200_000),
        decodedImageCount: sanitizeNumber(rawMem.decodedImageCount, 0, 5000),
        canvasCount: sanitizeNumber(rawMem.canvasCount, 0, 500),
        iframeCount: sanitizeNumber(rawMem.iframeCount, 0, 500),
        svgCount: sanitizeNumber(rawMem.svgCount, 0, 5000),
        source:
          rawMem.source === 'chromium-performance-memory'
            ? ('chromium-performance-memory' as const)
            : ('dom-only' as const),
      }
    : undefined;

  return {
    fontFamilies,
    fontSizesPx,
    bodyFontSizePx: sanitizeNumber(obj.bodyFontSizePx, 8, 64),
    paletteHexCount: Math.round(sanitizeNumber(obj.paletteHexCount, 0, 500) ?? paletteSample.length),
    paletteSample,
    spacingValuesPx,
    spacingOnGridRatio: sanitizeNumber(obj.spacingOnGridRatio, 0, 1),
    smallTapTargets: Math.round(sanitizeNumber(obj.smallTapTargets, 0, 2000) ?? 0),
    totalTapTargets: Math.round(sanitizeNumber(obj.totalTapTargets, 0, 2000) ?? 0),
    exemptInlineTapTargets:
      obj.exemptInlineTapTargets !== undefined
        ? Math.round(sanitizeNumber(obj.exemptInlineTapTargets, 0, 2000) ?? 0)
        : undefined,
    exemptSpacingTapTargets:
      obj.exemptSpacingTapTargets !== undefined
        ? Math.round(sanitizeNumber(obj.exemptSpacingTapTargets, 0, 2000) ?? 0)
        : undefined,
    tapTargetThresholdPx:
      obj.tapTargetThresholdPx !== undefined
        ? Math.round(sanitizeNumber(obj.tapTargetThresholdPx, 12, 64) ?? 24)
        : undefined,
    lowContrastNodes: Math.round(sanitizeNumber(obj.lowContrastNodes, 0, 2000) ?? 0),
    minContrastRatio: sanitizeNumber(obj.minContrastRatio, 1, 21),
    viewportWidth: Math.round(sanitizeNumber(obj.viewportWidth, 200, 7680) ?? 1280),
    viewportHeight: sanitizeNumber(obj.viewportHeight, 200, 4320),
    screenshotDataUrl,
    axeViolations: sanitizeAxeViolations(obj.axeViolations),
    runtimeTiming,
    memoryTelemetry,
  };
}

export async function executeGradePipeline(
  rawBody: Record<string, unknown>,
  session?: AuthSession | null,
): Promise<AuditRecord> {
  const pipelineStartedAt = Date.now();
  const body = parseOrThrow(gradeRequestSchema, rawBody);
  const mode: InputMode = body.mode;
  const source: 'web' | 'extension' | 'batch' = body.source ?? 'web';

  let html = '';
  let targetUrl: string | undefined;
  const title: string | undefined = body.title ? redactSensitiveText(body.title.slice(0, 140)) : undefined;
  let fetchTimeMs = 0;
  let statusCode: number | undefined;
  let responseHeaders: Record<string, string> | undefined;
  let setCookies: string[] | undefined;
  const renderedMetrics = sanitizeRenderedMetrics(body.renderedMetrics);

  if (mode === 'url') {
    const rawUrl = body.url || '';
    try {
      const fetched = await safeFetchHtml(rawUrl);
      html = redactSensitiveHtml(fetched.html);
      targetUrl = redactUrlSecrets(fetched.finalUrl);
      fetchTimeMs = fetched.fetchTimeMs;
      statusCode = fetched.statusCode;
      responseHeaders = fetched.responseHeaders;
      setCookies = fetched.setCookies;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch the provided URL.';
      const canRender = /HTTP 401|HTTP 403|HTTP 406|HTTP 429|took too long/i.test(msg);
      throw unprocessableEntity(
        msg,
        'URL_FETCH_FAILED',
        canRender ? { canRender: true, url: rawUrl } : undefined,
      );
    }
  } else if (mode === 'html') {
    html = redactSensitiveHtml((body.html || '').slice(0, 500_000));
    const normalizedBodyUrl = body.url ? normalizeUrlInput(body.url) : null;
    if (normalizedBodyUrl) {
      targetUrl = redactUrlSecrets(normalizedBodyUrl);
    }
  } else {
    const safeRawText = redactSensitiveText((body.text || '').trim());
    const safeTitle = (title || 'Pasted Copy Snapshot')
      .replace(/[<>&"]/g, '')
      .slice(0, 120);
    const safeParagraphs = safeRawText
      .slice(0, 16_000)
      .split(/\n+/)
      .map((p: string) => `<p>${p.replace(/[<>&]/g, '')}</p>`)
      .join('\n');
    html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head><body><main><h1>${safeTitle}</h1>${safeParagraphs}</main></body></html>`;
  }

  const metrics = extractPageMetrics(html, fetchTimeMs, statusCode, title || targetUrl, targetUrl);
  // Ensure extracted text sent to AI / search providers is scrubbed of secrets and PII
  const safeExtractedText = redactSensitiveText(metrics.extractedText);
  const safeMetrics = { ...metrics, extractedText: safeExtractedText };

  if (safeMetrics.isSpaShell && !renderedMetrics) {
    const payload: NeedsRenderingResponse & { canRender: boolean } = {
      status: 'needs-rendering',
      canRender: true,
      url: targetUrl,
      title: safeMetrics.title,
      wordCount: safeMetrics.wordCount,
      scoringVersion: SCORING_VERSION,
      message:
        'This URL returned a client-rendered app shell with under 15 visible words.',
      recommendation:
        'Grant permission to run a headless browser render, or use the PageLens Chrome Extension / Paste Rendered HTML.',
    };
    throw unprocessableEntity(payload.message, 'NEEDS_RENDERING', payload as unknown as Record<string, unknown>);
  }

  const meaningfulCount =
    safeMetrics.meaningfulElementCount ??
    safeMetrics.imageCount + safeMetrics.linkCount + safeMetrics.buttonCount + safeMetrics.formInputs;
  if (safeMetrics.wordCount < 30 && meaningfulCount < 3) {
    throw unprocessableEntity(
      `This page does not have enough content to grade (${safeMetrics.wordCount} visible word(s) and ${meaningfulCount} meaningful element(s); at least 30 visible words or 3 images, links, buttons, or form fields are required).`,
      'INSUFFICIENT_CONTENT',
      {
        status: 'insufficient-content',
        url: targetUrl,
        wordCount: safeMetrics.wordCount,
        meaningfulElementCount: meaningfulCount,
        scoringVersion: SCORING_VERSION,
      },
    );
  }

  const [pageSpeed, serverAxeViolations, webSearch] = await Promise.all([
    targetUrl && mode !== 'copy'
      ? fetchPageSpeedMetrics(targetUrl)
      : Promise.resolve({
          source: 'estimated' as const,
          note: 'Local HTML/copy snapshot — no public URL provided for PageSpeed Insights.',
        }),
    runAxeOnHtml(html, { includeColorContrast: false }),
    safeMetrics.wordCount >= 25
      ? searchWebForMatches(safeExtractedText, targetUrl)
      : Promise.resolve({ provider: 'none' as const, matches: [] }),
  ]);

  const axeViolations = mergeAxeViolations(serverAxeViolations, renderedMetrics?.axeViolations);

  // Reserve total pipeline headroom well under Vercel's 30s function timeout
  const totalBudgetMs = process.env.VERCEL === '1' ? 21_500 : 23_000;
  const remainingMs = totalBudgetMs - (Date.now() - pipelineStartedAt);
  const geminiTimeoutMs = Math.max(4_500, Math.min(12_000, remainingMs));

  const audit = await runWebsiteAuditWithGemini({
    inputMode: mode,
    targetUrl,
    title,
    metrics: safeMetrics,
    htmlSnippet: redactSensitiveHtml(html.slice(0, 4_500)),
    pageSpeed,
    axeViolations,
    renderedMetrics,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider,
    source,
    geminiTimeoutMs,
  });

  const diagnostics = buildTechnicalDiagnostics({
    html,
    inputMode: mode,
    targetUrl,
    metrics: safeMetrics,
    pageSpeed,
    renderedMetrics,
    responseHeaders,
    setCookies,
  });

  audit.diagnostics = diagnostics;

  // Persist to organization storage & audit log ONLY for authenticated org sessions.
  // Anonymous preview scans are returned directly and never written into any org's DB history.
  if (session) {
    await saveAuditRecord(audit, session.orgId);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.email,
      action: 'audit.created',
      target: targetUrl || audit.title,
      metadata: {
        auditId: audit.id,
        mode,
        source,
        overallScore: audit.overallScore,
      },
    });
  }

  return audit;
}

export async function executePlagiarismPipeline(
  rawBody: Record<string, unknown>,
  session?: AuthSession | null,
): Promise<OriginalityReport> {
  const pipelineStartedAt = Date.now();
  const body = parseOrThrow(plagiarismRequestSchema, rawBody);
  const redactedText = redactSensitiveText(body.text);
  const sourceLabel = body.sourceLabel ? redactSensitiveText(body.sourceLabel.slice(0, 120)) : undefined;
  const normalizedSourceUrl = body.sourceUrl ? normalizeUrlInput(body.sourceUrl) : null;
  const sourceUrl = normalizedSourceUrl ? redactUrlSecrets(normalizedSourceUrl) : undefined;
  const source: 'web' | 'extension' = body.source === 'extension' ? 'extension' : 'web';

  const stats = analyzeTextSignals(redactedText);
  const webSearch =
    stats.wordCount >= 20
      ? await searchWebForMatches(redactedText, sourceUrl)
      : { provider: 'none' as const, matches: [] };

  const totalBudgetMs = process.env.VERCEL === '1' ? 21_500 : 23_000;
  const remainingMs = totalBudgetMs - (Date.now() - pipelineStartedAt);
  const geminiTimeoutMs = Math.max(4_500, Math.min(12_000, remainingMs));

  const report = await runPlagiarismAuditWithGemini({
    text: redactedText.slice(0, 16_000),
    sourceLabel,
    sourceUrl,
    stats,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider,
    geminiTimeoutMs,
  });

  if (session) {
    const record: OriginalityOnlyRecord = {
      id: report.id,
      type: 'originality',
      scoringVersion: SCORING_VERSION,
      createdAt: report.createdAt,
      targetUrl: report.sourceUrl,
      title: report.sourceLabel,
      originality: report,
      source,
    };
    await saveAuditRecord(record, session.orgId);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.email,
      action: 'originality.created',
      target: sourceUrl || sourceLabel || 'copy-check',
      metadata: {
        reportId: report.id,
        source,
        originalityScore: report.originalityScore,
      },
    });
  }

  return report;
}
