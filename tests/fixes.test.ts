import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { extractPageMetrics } from '../server/analyzer.ts';
import { executeGradePipeline } from '../server/auditPipeline.ts';
import { buildTechnicalDiagnostics } from '../server/diagnostics.ts';
import { AppHttpError } from '../server/errors.ts';
import { buildExtensionZipBuffer } from '../server/extensionZip.ts';
import {
  buildWritingStyleSignals,
  runPlagiarismAuditWithGemini,
  runWebsiteAuditWithGemini,
} from '../server/gemini.ts';
import {
  computeAllDeterministicScores,
  computeDeterministicOriginalityScore,
} from '../server/scoring.ts';
import { evaluateTapTargets, TAP_TARGET_APPROXIMATION_NOTE, TAP_TARGET_MIN_CSS_PX } from '../server/tapTargets.ts';
import { renderPageWithBrowser } from '../server/renderer.ts';
import { exportAuditAsMarkdown } from '../src/lib/storage.ts';
import type { AuditRecord, ExtractedPageMetrics, RenderedStyleMetrics } from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

function makeRenderedMetrics(overrides: Partial<RenderedStyleMetrics> = {}): RenderedStyleMetrics {
  return {
    fontFamilies: ['Inter'],
    fontSizesPx: [16, 32],
    bodyFontSizePx: 16,
    paletteHexCount: 4,
    paletteSample: ['#141312', '#FFFFFF'],
    spacingValuesPx: [8, 16, 24],
    spacingOnGridRatio: 1,
    smallTapTargets: 0,
    totalTapTargets: 6,
    lowContrastNodes: 0,
    minContrastRatio: 7.5,
    viewportWidth: 1280,
    viewportHeight: 800,
    ...overrides,
  };
}

function makeMetrics(overrides: Partial<ExtractedPageMetrics> = {}): ExtractedPageMetrics {
  return {
    title: 'Test Page',
    metaDescription: 'A test description for automated scoring checks across PageLens.',
    lang: 'en',
    hasViewport: true,
    hasCanonical: true,
    hasOpenGraph: true,
    htmlBytes: 4200,
    wordCount: 120,
    domNodes: 80,
    maxDomDepth: 6,
    scriptCount: 1,
    externalScripts: 1,
    stylesheetCount: 1,
    inlineStyleBlocks: 0,
    imageCount: 2,
    imagesMissingAlt: 0,
    imagesLazyLoaded: 2,
    h1Count: 1,
    headingCount: 3,
    headingSkips: 0,
    landmarks: ['header', 'main', 'footer'],
    formInputs: 1,
    inputsMissingLabel: 0,
    linkCount: 4,
    buttonCount: 2,
    emptyInteractiveCount: 0,
    hasSkipLink: true,
    ariaAttributeCount: 4,
    meaningfulElementCount: 9,
    avgSentenceLength: 14,
    burstinessRatio: 60,
    lexicalDiversity: 72,
    lexicalDiversityMethod: 'MATTR-100',
    clicheHits: [],
    repeatedPhrases: [],
    headingsSample: ['H1: Test Page'],
    extractedText: 'Clean test content.',
    fetchTimeMs: 120,
    statusCode: 200,
    isSpaShell: false,
    ...overrides,
  };
}

describe('1. Refuse near-empty pages (INSUFFICIENT_CONTENT) while keeping NEEDS_RENDERING', () => {
  it('rejects a blank or post-render near-empty page with 422 INSUFFICIENT_CONTENT', async () => {
    const blankHtml = '<!doctype html><html><head><title>Blank</title></head><body><div></div></body></html>';

    // Rendered page that is still empty should be rejected with INSUFFICIENT_CONTENT (never score 0)
    await expect(
      executeGradePipeline({
        mode: 'html',
        html: blankHtml,
        url: 'https://example.com/blank',
        renderedMetrics: makeRenderedMetrics({ totalTapTargets: 0 }),
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AppHttpError &&
        err.statusCode === 422 &&
        err.code === 'INSUFFICIENT_CONTENT'
      );
    });
  });

  it('keeps existing NEEDS_RENDERING behavior for unrendered SPA shells', async () => {
    const spaShellHtml =
      '<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script src="/assets/index.js"></script></body></html>';

    await expect(
      executeGradePipeline({
        mode: 'html',
        html: spaShellHtml,
        url: 'https://example.com/app',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AppHttpError &&
        err.statusCode === 422 &&
        err.code === 'NEEDS_RENDERING'
      );
    });

    expect(typeof renderPageWithBrowser).toBe('function');
  });
});

describe('2. Not-applicable checks and N/A pillars', () => {
  it('marks image and form checks as not-applicable and excludes them from weights when none exist', () => {
    const html = `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>Editorial Essay Without Images Or Forms</title>
        <meta name="description" content="Text-focused architectural essay with headings and semantic navigation links but zero images and zero form controls." />
      </head>
      <body>
        <header><nav><a href="#main">Skip to content</a><a href="/archive">Archive</a></nav></header>
        <main id="main">
          <h1>Why Semantic Markup Survives Redesigns</h1>
          <h2>Readable typography comes first</h2>
          <p>Carefully structured prose guides readers through complex technical choices without relying on bloated scripts, ornamental carousels, or interactive banners. Clear hierarchy helps assistive software scan sections predictably across mobile and desktop screens alike.</p>
        </main>
        <footer><p>Published in Portland.</p></footer>
      </body>
      </html>`;

    const metrics = extractPageMetrics(html, 90, 200, 'Essay', 'https://example.com/essay');
    expect(metrics.imageCount).toBe(0);
    expect(metrics.formInputs).toBe(0);

    const bundle = computeAllDeterministicScores({ metrics });

    const formCheck = bundle.pillars.practicality.checks.find((c) => c.id === 'form-usability');
    const lazyCheck = bundle.pillars.performance.checks.find((c) => c.id === 'est-lazy-images');
    const altCheck = bundle.pillars.accessibility.checks.find((c) => c.id === 'image-alt');
    const inputCheck = bundle.pillars.accessibility.checks.find((c) => c.id === 'input-labels');

    for (const chk of [formCheck, lazyCheck, altCheck, inputCheck]) {
      expect(chk?.status).toBe('not-applicable');
      expect(chk?.pointsEarned).toBe(0);
      expect(chk?.weight).toBe(0);
    }

    // Check pillar score is computed strictly from applicable checks
    for (const pillar of Object.values(bundle.pillars)) {
      const applicable = pillar.checks.filter((c) => c.status !== 'not-applicable');
      if (applicable.length === 0) {
        expect(pillar.score).toBeNull();
        expect(pillar.grade).toBe('N/A');
      } else {
        const totalW = applicable.reduce((s, c) => s + c.weight, 0);
        const earned = applicable.reduce((s, c) => s + c.pointsEarned, 0);
        expect(pillar.score).toBe(Math.round((earned / totalW) * 100));
      }
    }

    const diag = buildTechnicalDiagnostics({
      html,
      inputMode: 'html',
      metrics,
    });
    const imgDimCheck = diag.renderingQuality.checks.find((c) => c.id === 'rq-img-dimensions');
    expect(imgDimCheck?.status).toBe('not-applicable');
  });

  it('returns N/A for a whole pillar with zero applicable checks and excludes it from overall average', () => {
    const metrics = makeMetrics({
      wordCount: 15,
      domNodes: 0,
      maxDomDepth: 0,
      h1Count: 0,
      headingCount: 0,
      headingSkips: 0,
      imageCount: 0,
      formInputs: 0,
      linkCount: 0,
      buttonCount: 0,
      emptyInteractiveCount: 0,
      ariaAttributeCount: 0,
      landmarks: [],
      meaningfulElementCount: 0,
    });

    const bundle = computeAllDeterministicScores({
      metrics,
      renderedMetrics: makeRenderedMetrics({
        fontFamilies: [],
        fontSizesPx: [],
        bodyFontSizePx: undefined,
        paletteHexCount: 0,
        paletteSample: [],
        spacingValuesPx: [],
        spacingOnGridRatio: undefined,
        lowContrastNodes: 0,
        totalTapTargets: 0,
      }),
    });

    expect(bundle.pillars.aesthetics.score).toBeNull();
    expect(bundle.pillars.aesthetics.grade).toBe('N/A');

    const nonNullPillars = Object.values(bundle.pillars)
      .map((p) => p.score)
      .filter((s): s is number => s !== null);
    const expectedOverall = Math.round(
      nonNullPillars.reduce((a, b) => a + b, 0) / nonNullPillars.length,
    );
    expect(bundle.overallScore).toBe(expectedOverall);
  });
});

describe('3. Image-only landing page', () => {
  it('accepts >= 3 images with < 30 words, scores images, marks text/heading/form checks N/A, and returns no writing-style score', async () => {
    const imageOnlyHtml = `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>Visual Gallery</title>
        <meta name="description" content="Curated photography showcase." />
      </head>
      <body>
        <main>
          <img src="/one.jpg" alt="Sunset over basalt cliffs" width="1200" height="800" />
          <img src="/two.jpg" alt="Cedar cabin in morning fog" width="1200" height="800" loading="lazy" />
          <img src="/three.jpg" alt="Tidal pools at low tide" width="1200" height="800" loading="lazy" />
        </main>
      </body>
      </html>`;

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const audit = await executeGradePipeline({
        mode: 'html',
        html: imageOnlyHtml,
        url: 'https://gallery.example.com/',
      });

      expect(audit.overallScore).not.toBeNull();
      expect(audit.pillars.accessibility.checks.find((c) => c.id === 'image-alt')?.status).toBe('pass');
      expect(audit.pillars.practicality.checks.find((c) => c.id === 'form-usability')?.status).toBe('not-applicable');
      expect(audit.pillars.aesthetics.checks.find((c) => c.id === 'heading-hierarchy')?.status).toBe('not-applicable');
      expect(audit.pillars.aesthetics.checks.find((c) => c.id === 'template-cliche-check')?.status).toBe('not-applicable');
      expect(audit.originality.originalityScore).toBeNull();
      expect(audit.originality.verdict).toBe('Insufficient Text');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});

describe('4. Short text writing style signals', () => {
  it('returns originalityScore: null (not 50) when text has fewer than 30 words and includes scope note', async () => {
    const det = computeDeterministicOriginalityScore({
      wordCount: 12,
      burstinessRatio: 40,
      mattrLexicalDiversity: 90,
      clicheCount: 0,
      repeatedPhraseCount: 0,
      maxWebSimilarityPct: 0,
    });
    expect(det.originalityScore).toBeNull();

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const report = await runPlagiarismAuditWithGemini({
        text: 'Short landing headline and concise product tagline for our release today.',
        stats: {
          wordCount: 11,
          avgSentenceLength: 11,
          burstinessRatio: 45,
          lexicalDiversity: 90,
          lexicalDiversityMethod: 'MATTR-100',
          clicheHits: [],
          repeatedPhrases: [],
          sentences: ['Short landing headline and concise product tagline for our release today.'],
        },
      });
      expect(report.originalityScore).toBeNull();
      expect(report.verdict).toBe('Insufficient Text');
      expect(report.writingStyleNote).toBe(
        'These describe writing style. They cannot tell who or what wrote the text.',
      );
      expect('aiProbability' in report).toBe(false);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});

describe('5. Tap targets (WCAG 2.2 AA SC 2.5.8 — 24x24 CSS px & exceptions)', () => {
  it('measures against 24x24 CSS px and respects inline-in-text and spacing exceptions', async () => {
    expect(TAP_TARGET_MIN_CSS_PX).toBe(24);

    const summary = evaluateTapTargets([
      // 1. Standard 32x28 button -> passes (>= 24x24)
      { left: 10, top: 10, right: 42, bottom: 38, width: 32, height: 28, isInlineInText: false },
      // 2. Small 16x16 inline link inside prose -> exempt by inline exception
      { left: 100, top: 10, right: 116, bottom: 26, width: 16, height: 16, isInlineInText: true },
      // 3. Isolated 18x18 icon button centered at (300, 100), >24px from everything -> exempt by spacing
      { left: 291, top: 91, right: 309, bottom: 109, width: 18, height: 18, isInlineInText: false },
      // 4 & 5. Two crowded 18x18 buttons right next to each other (centers 20px apart) -> both fail
      { left: 10, top: 200, right: 28, bottom: 218, width: 18, height: 18, isInlineInText: false },
      { left: 30, top: 200, right: 48, bottom: 218, width: 18, height: 18, isInlineInText: false },
    ]);

    expect(summary.totalTapTargets).toBe(5);
    expect(summary.exemptInlineTapTargets).toBe(1);
    expect(summary.exemptSpacingTapTargets).toBe(1);
    expect(summary.smallTapTargets).toBe(2);

    const metrics = makeMetrics();
    const rendered = makeRenderedMetrics({
      smallTapTargets: summary.smallTapTargets,
      totalTapTargets: summary.totalTapTargets,
      exemptInlineTapTargets: summary.exemptInlineTapTargets,
      exemptSpacingTapTargets: summary.exemptSpacingTapTargets,
      tapTargetThresholdPx: TAP_TARGET_MIN_CSS_PX,
    });
    const bundle = computeAllDeterministicScores({ metrics, renderedMetrics: rendered });
    const tapCheck = bundle.pillars.uiux.checks.find((c) => c.id === 'tap-targets');
    expect(tapCheck?.evidence).toContain('24×24 CSS px');
    expect(tapCheck?.evidence.toLowerCase()).toContain('automated approximation');

    const diag = buildTechnicalDiagnostics({
      html: '<html><body><button>Go</button></body></html>',
      inputMode: 'html',
      metrics,
      renderedMetrics: rendered,
    });
    const rqTap = diag.renderingQuality.checks.find((c) => c.id === 'rq-tap-targets');
    expect(rqTap?.target).toContain('24×24 CSS px');
    expect(TAP_TARGET_APPROXIMATION_NOTE.toLowerCase()).toContain('automated approximation');

    // Extension zip also uses 24x24 CSS px collector and automated-approximation notice
    const zipBuf = await buildExtensionZipBuffer('https://pagelens.example.com');
    const loaded = await JSZip.loadAsync(zipBuf);
    const contentJs = await loaded.file('content.js')?.async('string');
    const panelJs = await loaded.file('panel.js')?.async('string');
    expect(contentJs).toContain('isInlineInText');
    expect(contentJs).toContain('const minSizePx = 24');
    expect(contentJs).toContain('evaluateTapTargets24');
    expect(panelJs?.toLowerCase()).toContain('automated approximation');
  });
});

describe('6. Gemini fallback notice & legacy report compatibility', () => {
  it('sets commentarySource: fallback when Gemini is unavailable while keeping deterministic scores and writing style signals', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const html = `<!doctype html><html lang="en"><head><title>Resilient Fallback Test</title><meta name="description" content="Verifies fallback commentary flag." /></head><body><main><h1>Fallback Notice Verification</h1><p>Independent coffee roasters weigh every green lot before charging the drum. By mid-morning the cooling tray smells of toasted hazelnut and bitter cocoa across the concrete floor. Customers ask for origin cards so we print roast dates directly beside farm elevation notes.</p><img src="/lot.jpg" alt="Roasted coffee lot" /></main></body></html>`;
      const metrics = extractPageMetrics(html, 100, 200, 'Fallback', 'https://example.com/fallback');
      const audit = await runWebsiteAuditWithGemini({
        inputMode: 'html',
        targetUrl: 'https://example.com/fallback',
        metrics,
        htmlSnippet: html,
      });

      expect(audit.commentarySource).toBe('fallback');
      expect(audit.originality.commentarySource).toBe('fallback');
      expect(audit.scoringVersion).toBe(SCORING_VERSION);
      expect(audit.overallScore).not.toBeNull();
      expect(audit.originality.writingStyleNote).toBe(
        'These describe writing style. They cannot tell who or what wrote the text.',
      );

      const styleSignals = buildWritingStyleSignals({
        wordCount: 55,
        burstinessRatio: 68,
        lexicalDiversity: 74,
        clicheHits: [],
        repeatedPhrases: [],
        webMatches: [],
      });
      const labels = styleSignals.map((s) => s.label);
      expect(labels).toEqual([
        'Sentence variety',
        'Vocabulary variety',
        'Stock phrases',
        'Repeated phrases',
        'Web overlap',
      ]);

      const md = exportAuditAsMarkdown(audit);
      expect(md).toContain(
        'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.',
      );
      expect(md).toContain('These describe writing style. They cannot tell who or what wrote the text.');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('opens legacy v2.0.0 saved reports (with aiProbability and old verdicts) without errors', () => {
    const legacyAudit: AuditRecord = {
      id: 'legacy-1',
      type: 'full',
      scoringVersion: '2.0.0',
      createdAt: '2026-01-01T00:00:00.000Z',
      inputMode: 'url',
      targetUrl: 'https://legacy.example.com/',
      title: 'Legacy Audit',
      overallScore: 84,
      overallGrade: 'B+',
      verdictTitle: 'Solid Foundation',
      executiveSummary: 'Legacy report saved under v2.0.0.',
      pillars: {
        uiux: {
          id: 'uiux',
          name: 'UI / UX Clarity',
          shortName: 'UI/UX',
          score: 84,
          grade: 'B+',
          summary: 'Good.',
          checks: [],
          calculationNote: 'Legacy',
          source: 'estimated',
          metrics: [],
          findings: [],
        },
        practicality: {
          id: 'practicality',
          name: 'Practicality & SEO',
          shortName: 'Practical',
          score: 84,
          grade: 'B+',
          summary: 'Good.',
          checks: [],
          calculationNote: 'Legacy',
          source: 'estimated',
          metrics: [],
          findings: [],
        },
        aesthetics: {
          id: 'aesthetics',
          name: 'Visual Aesthetics',
          shortName: 'Aesthetics',
          score: 84,
          grade: 'B+',
          summary: 'Good.',
          checks: [],
          calculationNote: 'Legacy',
          source: 'estimated',
          metrics: [],
          findings: [],
        },
        performance: {
          id: 'performance',
          name: 'Performance',
          shortName: 'Perf',
          score: 84,
          grade: 'B+',
          summary: 'Good.',
          checks: [],
          calculationNote: 'Legacy',
          source: 'estimated',
          metrics: [],
          findings: [],
        },
        accessibility: {
          id: 'accessibility',
          name: 'Accessibility',
          shortName: 'A11y',
          score: 84,
          grade: 'B+',
          summary: 'Good.',
          checks: [],
          calculationNote: 'Legacy',
          source: 'estimated',
          metrics: [],
          findings: [],
        },
      },
      originality: {
        id: 'orig-legacy-1',
        createdAt: '2026-01-01T00:00:00.000Z',
        sourceLabel: 'Legacy Audit',
        wordCount: 150,
        originalityScore: 86,
        aiProbability: 14,
        verdict: 'Likely Human',
        summary: 'Natural phrasing.',
        burstinessScore: 72,
        lexicalDiversity: 70,
        lexicalDiversityMethod: 'MATTR-100',
        repeatedPhraseCount: 0,
        clicheHits: [],
        webMatches: [],
        searchProvider: 'none',
        droppedUnverifiedSentences: 0,
        disclaimer: 'Legacy heuristic.',
        signals: [],
        sentences: [],
        rawTextPreview: 'Legacy text.',
      },
      quickWins: ['Add lazy loading'],
    };

    const md = exportAuditAsMarkdown(legacyAudit);
    expect(md).toContain('Legacy Audit');
    expect(md).toContain('84/100 (B+)');
  });
});
