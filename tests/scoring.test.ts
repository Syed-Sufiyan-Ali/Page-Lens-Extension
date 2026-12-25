import { describe, expect, it } from 'vitest';
import {
  computeAllDeterministicScores,
  computeDeterministicOriginalityScore,
} from '../server/scoring.ts';
import type {
  AxeViolation,
  ExtractedPageMetrics,
  PageSpeedMetrics,
  RenderedStyleMetrics,
} from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

function baseMetrics(overrides: Partial<ExtractedPageMetrics> = {}): ExtractedPageMetrics {
  return {
    title: 'Precision Coffee Roasters — Small-Batch Beans',
    metaDescription:
      'Small-batch single-origin coffee roasted every Tuesday in Portland with transparent farm pricing and same-day dispatch.',
    lang: 'en',
    hasViewport: true,
    hasCanonical: true,
    hasOpenGraph: true,
    htmlBytes: 28_000,
    wordCount: 280,
    domNodes: 320,
    maxDomDepth: 10,
    scriptCount: 3,
    externalScripts: 2,
    stylesheetCount: 1,
    inlineStyleBlocks: 0,
    imageCount: 4,
    imagesMissingAlt: 0,
    imagesLazyLoaded: 4,
    h1Count: 1,
    headingCount: 8,
    headingSkips: 0,
    landmarks: ['header', 'nav', 'main', 'footer'],
    formInputs: 2,
    inputsMissingLabel: 0,
    linkCount: 10,
    buttonCount: 4,
    emptyInteractiveCount: 0,
    hasSkipLink: true,
    ariaAttributeCount: 8,
    avgSentenceLength: 14.2,
    burstinessRatio: 64,
    lexicalDiversity: 71,
    lexicalDiversityMethod: 'MATTR-100',
    clicheHits: [],
    repeatedPhrases: [],
    headingsSample: ['H1: Small-batch coffee roasted every Tuesday'],
    extractedText: 'Small-batch coffee roasted every Tuesday in Portland.',
    fetchTimeMs: 240,
    statusCode: 200,
    isSpaShell: false,
    ...overrides,
  };
}

describe('server/scoring deterministic rubric', () => {
  it('produces identical scores and attaches SCORING_VERSION on repeated runs', () => {
    const metrics = baseMetrics();
    const first = computeAllDeterministicScores({ metrics });
    const second = computeAllDeterministicScores({ metrics });

    expect(first.scoringVersion).toBe(SCORING_VERSION);
    expect(first).toEqual(second);
    expect(first.overallScore).toBeGreaterThanOrEqual(85);

    const expectedOverall = Math.round(
      ((first.pillars.uiux.score ?? 0) +
        (first.pillars.practicality.score ?? 0) +
        (first.pillars.aesthetics.score ?? 0) +
        (first.pillars.performance.score ?? 0) +
        (first.pillars.accessibility.score ?? 0)) /
        5,
    );
    expect(first.overallScore).toBe(expectedOverall);
  });

  it('weights every applicable pillar check consistently with its reported score', () => {
    const bundle = computeAllDeterministicScores({ metrics: baseMetrics() });
    for (const pillar of Object.values(bundle.pillars)) {
      const applicable = pillar.checks.filter((c) => c.status !== 'not-applicable');
      const totalWeight = applicable.reduce((s, c) => s + c.weight, 0);
      const earned = applicable.reduce((s, c) => s + c.pointsEarned, 0);
      expect(totalWeight).toBeGreaterThan(0);
      expect(pillar.score).toBe(Math.round((earned / totalWeight) * 100));
      expect(pillar.calculationNote).toContain(`v${SCORING_VERSION}`);
    }
  });

  it('labels performance as estimated when PageSpeed API is unavailable', () => {
    const bundle = computeAllDeterministicScores({
      metrics: baseMetrics(),
      pageSpeed: { source: 'estimated', note: 'No API key' },
    });
    expect(bundle.pillars.performance.source).toBe('estimated');
    expect(bundle.pillars.performance.calculationNote).toContain('estimated');
  });

  it('uses live PageSpeed metrics and marks performance as measured when supplied', () => {
    const pageSpeed: PageSpeedMetrics = {
      source: 'pagespeed',
      mobile: {
        performanceScore: 92,
        lcpMs: 1800,
        cls: 0.02,
        inpOrTbtMs: 90,
        fcpMs: 1100,
        metricType: 'INP',
        fetchedAt: new Date().toISOString(),
      },
      desktop: {
        performanceScore: 97,
        lcpMs: 950,
        cls: 0.01,
        inpOrTbtMs: 40,
        fcpMs: 600,
        metricType: 'INP',
        fetchedAt: new Date().toISOString(),
      },
    };
    const bundle = computeAllDeterministicScores({ metrics: baseMetrics(), pageSpeed });
    expect(bundle.pillars.performance.source).toBe('measured');
    expect(bundle.pillars.performance.score).toBeGreaterThanOrEqual(90);
    expect(bundle.pillars.performance.checks.some((c) => c.id === 'cwv-lcp-mobile')).toBe(true);
  });

  it('penalizes accessibility deterministically when axe-core reports violations', () => {
    const clean = computeAllDeterministicScores({ metrics: baseMetrics(), axeViolations: [] });
    const violations: AxeViolation[] = [
      {
        id: 'image-alt',
        impact: 'critical',
        wcagTags: ['wcag2a', 'wcag111'],
        description: 'Images must have alternate text',
        help: 'Add alt text',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
        selectors: ['img.hero'],
        fix: 'Add descriptive alt attribute.',
      },
      {
        id: 'label',
        impact: 'serious',
        wcagTags: ['wcag2a', 'wcag412'],
        description: 'Form elements must have labels',
        help: 'Add label',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/label',
        selectors: ['#email'],
        fix: 'Associate a <label> with the input.',
      },
    ];
    const penalized = computeAllDeterministicScores({
      metrics: baseMetrics(),
      axeViolations: violations,
    });
    expect(penalized.pillars.accessibility.source).toBe('measured');
    expect(penalized.pillars.accessibility.score).not.toBeNull();
    expect(clean.pillars.accessibility.score).not.toBeNull();
    expect(penalized.pillars.accessibility.score!).toBeLessThan(clean.pillars.accessibility.score!);
  });

  it('uses extension renderedMetrics for Aesthetics and UI/UX tap targets', () => {
    const rendered: RenderedStyleMetrics = {
      fontFamilies: ['Inter', 'Newsreader'],
      fontSizesPx: [14, 16, 20, 32],
      bodyFontSizePx: 16,
      paletteHexCount: 6,
      paletteSample: ['#141312', '#F8F7F4', '#EA580C'],
      spacingValuesPx: [8, 12, 16, 24],
      spacingOnGridRatio: 1,
      smallTapTargets: 0,
      totalTapTargets: 12,
      lowContrastNodes: 0,
      minContrastRatio: 7.4,
      viewportWidth: 1440,
      viewportHeight: 900,
    };

    const bundle = computeAllDeterministicScores({
      metrics: baseMetrics(),
      renderedMetrics: rendered,
    });

    expect(bundle.pillars.aesthetics.source).toBe('measured');
    expect(bundle.pillars.uiux.source).toBe('measured');
    expect(bundle.pillars.aesthetics.checks.some((c) => c.id === 'font-discipline')).toBe(true);
    expect(bundle.pillars.uiux.checks.some((c) => c.id === 'tap-targets')).toBe(true);
  });

  it('deducts originality deterministically for web overlap and low burstiness', () => {
    const clean = computeDeterministicOriginalityScore({
      wordCount: 250,
      burstinessRatio: 65,
      mattrLexicalDiversity: 70,
      clicheCount: 0,
      repeatedPhraseCount: 0,
      maxWebSimilarityPct: 0,
    });
    const flagged = computeDeterministicOriginalityScore({
      wordCount: 250,
      burstinessRatio: 25,
      mattrLexicalDiversity: 40,
      clicheCount: 3,
      repeatedPhraseCount: 3,
      maxWebSimilarityPct: 75,
    });

    expect(clean.originalityScore).not.toBeNull();
    expect(flagged.originalityScore).not.toBeNull();
    expect(clean.originalityScore!).toBeGreaterThan(80);
    expect(flagged.originalityScore!).toBeLessThan(35);
    expect('aiProbability' in clean).toBe(false);
  });
});
