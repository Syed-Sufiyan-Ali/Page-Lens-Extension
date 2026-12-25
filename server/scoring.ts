import type {
  AxeViolation,
  ExtractedPageMetrics,
  PageSpeedMetrics,
  PillarCheck,
  PillarId,
  RenderedStyleMetrics,
} from '../src/types/audit.ts';
import { SCORING_VERSION, scoreToGrade } from '../src/types/audit.ts';
import { TAP_TARGET_APPROXIMATION_NOTE, TAP_TARGET_MIN_CSS_PX } from './tapTargets.ts';

export interface DeterministicPillarScore {
  id: PillarId;
  name: string;
  shortName: string;
  score: number | null;
  grade: ReturnType<typeof scoreToGrade>;
  checks: PillarCheck[];
  calculationNote: string;
  source: 'measured' | 'estimated' | 'mixed';
}

export interface DeterministicScoreBundle {
  scoringVersion: string;
  overallScore: number | null;
  overallGrade: ReturnType<typeof scoreToGrade>;
  pillars: Record<PillarId, DeterministicPillarScore>;
  originalityScore: number | null;
}

function clamp(n: number, min = 0, max = 100): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function ratioCheck(params: {
  id: string;
  label: string;
  weight: number;
  ratio: number; // 0..1
  evidence: string;
  warnThreshold?: number;
}): PillarCheck {
  const safeRatio = Number.isFinite(params.ratio) ? params.ratio : 0;
  const r = Math.max(0, Math.min(1, safeRatio));
  const pointsEarned = Number((r * params.weight).toFixed(2));
  const warnAt = params.warnThreshold ?? 0.6;
  const status = r >= 0.99 ? 'pass' : r >= warnAt ? 'warn' : 'fail';
  return {
    id: params.id,
    label: params.label,
    weight: params.weight,
    passed: status === 'pass',
    status,
    evidence: params.evidence,
    pointsEarned,
  };
}

function notApplicableCheck(params: {
  id: string;
  label: string;
  weight: number;
  evidence: string;
}): PillarCheck {
  return {
    id: params.id,
    label: params.label,
    weight: 0,
    passed: false,
    status: 'not-applicable',
    evidence: params.evidence,
    pointsEarned: 0,
  };
}

function finalizePillar(
  id: PillarId,
  name: string,
  shortName: string,
  checks: PillarCheck[],
  source: 'measured' | 'estimated' | 'mixed',
  extraNote?: string,
): DeterministicPillarScore {
  const applicable = checks.filter((c) => c.status !== 'not-applicable');
  const excluded = checks.filter((c) => c.status === 'not-applicable');
  const totalWeight = applicable.reduce((sum, c) => sum + c.weight, 0);
  const earned = applicable.reduce((sum, c) => sum + c.pointsEarned, 0);
  const score = totalWeight > 0 ? clamp((earned / totalWeight) * 100) : null;

  const breakdown = applicable
    .map((c) => `${c.id}:${c.pointsEarned.toFixed(1)}/${c.weight}`)
    .join(', ');
  const excludedNote = excluded.length
    ? ` Excluded N/A [${excluded.map((c) => c.id).join(', ')}].`
    : '';
  const calculationNote =
    score === null
      ? `v${SCORING_VERSION} weighted rubric (${source}): no applicable checks — pillar marked N/A.${excludedNote}${extraNote ? ` ${extraNote}` : ''}`
      : `v${SCORING_VERSION} weighted rubric (${source}): sum(${earned.toFixed(1)}) / ${totalWeight} × 100 = ${score}. ` +
        `Checks [${breakdown}].${excludedNote}${extraNote ? ` ${extraNote}` : ''}`;

  return {
    id,
    name,
    shortName,
    score,
    grade: scoreToGrade(score),
    checks,
    calculationNote,
    source,
  };
}

function scoreUiUx(
  m: ExtractedPageMetrics,
  rendered?: RenderedStyleMetrics,
): DeterministicPillarScore {
  const checks: PillarCheck[] = [];

  // 1. Mobile viewport meta (20 pts)
  checks.push(
    ratioCheck({
      id: 'viewport-meta',
      label: 'Mobile viewport meta configured',
      weight: 20,
      ratio: m.hasViewport ? 1 : 0,
      evidence: m.hasViewport ? 'Found <meta name="viewport">.' : 'Missing <meta name="viewport"> tag.',
    }),
  );

  // 2. Single primary H1 & heading structure (20 pts)
  if (m.headingCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'single-h1',
        label: 'Exactly one primary H1 heading',
        weight: 20,
        evidence: 'No heading elements found on page (not applicable).',
      }),
    );
  } else {
    const h1Ratio = m.h1Count === 1 ? 1 : m.h1Count > 1 ? 0.55 : 0;
    checks.push(
      ratioCheck({
        id: 'single-h1',
        label: 'Exactly one primary H1 heading',
        weight: 20,
        ratio: h1Ratio,
        evidence: `Detected ${m.h1Count} H1 tag(s) across ${m.headingCount} total headings.`,
      }),
    );
  }

  // 3. Semantic navigation landmarks (15 pts)
  const navLandmarks = ['header', 'nav', 'main', 'footer'].filter((tag) =>
    m.landmarks.includes(tag),
  );
  checks.push(
    ratioCheck({
      id: 'semantic-landmarks',
      label: 'Semantic page landmarks (header, nav, main, footer)',
      weight: 15,
      ratio: Math.min(1, navLandmarks.length / 3),
      evidence: navLandmarks.length
        ? `Present landmarks: ${navLandmarks.join(', ')}.`
        : 'No header/nav/main/footer landmarks found.',
    }),
  );

  // 4. Interactive controls have accessible text (20 pts)
  if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'labeled-controls',
        label: 'Links and buttons have clear labels',
        weight: 20,
        evidence: 'No links or buttons detected on page (not applicable).',
      }),
    );
  } else {
    const interactiveTotal = m.linkCount + m.buttonCount;
    const emptyRatio = m.emptyInteractiveCount / interactiveTotal;
    checks.push(
      ratioCheck({
        id: 'labeled-controls',
        label: 'Links and buttons have clear labels',
        weight: 20,
        ratio: Math.max(0, 1 - emptyRatio * 2),
        evidence: `${m.emptyInteractiveCount} unlabeled control(s) out of ${m.linkCount} links and ${m.buttonCount} buttons.`,
      }),
    );
  }

  // 5. Readable content density (10 pts)
  const wordRatio =
    m.wordCount >= 120 ? 1 : m.wordCount >= 40 ? 0.7 : m.wordCount >= 15 ? 0.4 : 0;
  checks.push(
    ratioCheck({
      id: 'content-density',
      label: 'Substantive visible copy for user orientation',
      weight: 10,
      ratio: wordRatio,
      evidence: `${m.wordCount} visible word(s) extracted.`,
    }),
  );

  // 6. Tap-target sizing (15 pts — WCAG 2.2 AA 2.5.8 automated approx. if rendered, else skip link proxy)
  if (rendered) {
    const threshold = rendered.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX;
    if (rendered.totalTapTargets === 0) {
      checks.push(
        notApplicableCheck({
          id: 'tap-targets',
          label: `Interactive tap targets meet ≥${threshold}×${threshold} CSS px (automated approx.)`,
          weight: 15,
          evidence: `No visible interactive tap targets detected (not applicable). ${TAP_TARGET_APPROXIMATION_NOTE}`,
        }),
      );
    } else {
      const validTargets = Math.max(0, rendered.totalTapTargets - rendered.smallTapTargets);
      const inlineEx = rendered.exemptInlineTapTargets ?? 0;
      const spacingEx = rendered.exemptSpacingTapTargets ?? 0;
      const exemptParts: string[] = [];
      if (inlineEx > 0) exemptParts.push(`${inlineEx} inline text`);
      if (spacingEx > 0) exemptParts.push(`${spacingEx} spaced ≥${threshold}px`);
      const exemptText = exemptParts.length
        ? ` (exempted under SC 2.5.8: ${exemptParts.join(', ')})`
        : '';
      checks.push(
        ratioCheck({
          id: 'tap-targets',
          label: `Interactive tap targets meet ≥${threshold}×${threshold} CSS px (automated approx.)`,
          weight: 15,
          ratio: validTargets / rendered.totalTapTargets,
          evidence: `${rendered.smallTapTargets} of ${rendered.totalTapTargets} measured tap targets were under ${threshold}×${threshold} CSS px without an inline/spacing exception${exemptText}. ${TAP_TARGET_APPROXIMATION_NOTE}`,
        }),
      );
    }
  } else if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'skip-link',
        label: 'Keyboard skip navigation link available',
        weight: 15,
        evidence: 'No interactive links or buttons present to test skip navigation (not applicable).',
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'skip-link',
        label: 'Keyboard skip navigation link available',
        weight: 15,
        ratio: m.hasSkipLink ? 1 : m.landmarks.includes('main') ? 0.65 : 0.25,
        evidence: m.hasSkipLink
          ? 'Skip-to-content link present.'
          : 'No skip link detected (extension/rendered scan also checks 24×24 CSS px tap targets).',
      }),
    );
  }

  return finalizePillar(
    'uiux',
    'UI / UX Clarity',
    'UI/UX',
    checks,
    rendered ? 'measured' : 'mixed',
    rendered
      ? 'Includes automated 24×24 CSS px tap-target approximation (WCAG 2.2 AA SC 2.5.8).'
      : 'Estimated without rendered tap-target geometry.',
  );
}

function scorePracticality(m: ExtractedPageMetrics): DeterministicPillarScore {
  const checks: PillarCheck[] = [];

  // 1. Page title quality (20 pts)
  const titleLen = m.title.trim().length;
  const titleRatio =
    titleLen >= 18 && titleLen <= 70 ? 1 : titleLen >= 8 && titleLen <= 90 ? 0.7 : titleLen > 0 ? 0.4 : 0;
  checks.push(
    ratioCheck({
      id: 'page-title',
      label: 'Descriptive <title> (18–70 characters)',
      weight: 20,
      ratio: titleRatio,
      evidence: `Title length is ${titleLen} character(s): "${m.title.slice(0, 60)}".`,
    }),
  );

  // 2. Meta description length (25 pts)
  const descLen = m.metaDescription.trim().length;
  const descRatio =
    descLen >= 90 && descLen <= 170 ? 1 : descLen >= 40 && descLen <= 210 ? 0.7 : descLen > 0 ? 0.45 : 0;
  checks.push(
    ratioCheck({
      id: 'meta-description',
      label: 'Search meta description present (90–170 chars)',
      weight: 25,
      ratio: descRatio,
      evidence: descLen > 0 ? `Meta description is ${descLen} characters.` : 'Missing <meta name="description">.',
    }),
  );

  // 3. Canonical URL (15 pts)
  checks.push(
    ratioCheck({
      id: 'canonical-url',
      label: 'Canonical URL defined',
      weight: 15,
      ratio: m.hasCanonical ? 1 : 0,
      evidence: m.hasCanonical ? 'Found <link rel="canonical">.' : 'Missing <link rel="canonical"> tag.',
    }),
  );

  // 4. OpenGraph social preview metadata (15 pts)
  checks.push(
    ratioCheck({
      id: 'open-graph',
      label: 'OpenGraph preview tags configured',
      weight: 15,
      ratio: m.hasOpenGraph ? 1 : 0,
      evidence: m.hasOpenGraph ? 'Found og:title / og:description metadata.' : 'Missing OpenGraph social preview metadata.',
    }),
  );

  // 5. Actionable links/buttons present (15 pts)
  const actionCount = m.linkCount + m.buttonCount;
  checks.push(
    ratioCheck({
      id: 'actionable-elements',
      label: 'Clear navigation or action elements',
      weight: 15,
      ratio: actionCount >= 3 ? 1 : actionCount >= 1 ? 0.65 : 0,
      evidence: `Found ${m.buttonCount} button(s) and ${m.linkCount} link(s).`,
    }),
  );

  // 6. Clean form labeling if forms exist (10 pts)
  if (m.formInputs === 0) {
    checks.push(
      notApplicableCheck({
        id: 'form-usability',
        label: 'Form fields properly labeled for users',
        weight: 10,
        evidence: 'No text/select form inputs present (not applicable).',
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'form-usability',
        label: 'Form fields properly labeled for users',
        weight: 10,
        ratio: Math.max(0, 1 - m.inputsMissingLabel / m.formInputs),
        evidence: `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form input(s) have labels.`,
      }),
    );
  }

  return finalizePillar('practicality', 'Practicality', 'Practicality', checks, 'measured');
}

function scoreAesthetics(
  m: ExtractedPageMetrics,
  rendered?: RenderedStyleMetrics,
): DeterministicPillarScore {
  const checks: PillarCheck[] = [];

  // 1. Heading hierarchy cleanliness (20 pts)
  if (m.headingCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'heading-hierarchy',
        label: 'Sequential heading hierarchy without level skips',
        weight: 20,
        evidence: 'No heading elements found on page (not applicable).',
      }),
    );
  } else {
    const skipRatio = m.headingSkips === 0 ? 1 : m.headingSkips === 1 ? 0.6 : Math.max(0, 1 - m.headingSkips * 0.3);
    checks.push(
      ratioCheck({
        id: 'heading-hierarchy',
        label: 'Sequential heading hierarchy without level skips',
        weight: 20,
        ratio: skipRatio,
        evidence: `${m.headingSkips} skipped heading level jump(s) across ${m.headingCount} headings.`,
      }),
    );
  }

  // 2. DOM nesting restraint (15 pts)
  if (m.maxDomDepth <= 0) {
    checks.push(
      notApplicableCheck({
        id: 'dom-nesting',
        label: 'Restrained DOM nesting depth (≤16 levels ideal)',
        weight: 15,
        evidence: 'No DOM element hierarchy detected (not applicable).',
      }),
    );
  } else {
    const depthRatio = m.maxDomDepth <= 16 ? 1 : m.maxDomDepth <= 24 ? 0.72 : m.maxDomDepth <= 34 ? 0.45 : 0.2;
    checks.push(
      ratioCheck({
        id: 'dom-nesting',
        label: 'Restrained DOM nesting depth (≤16 levels ideal)',
        weight: 15,
        ratio: depthRatio,
        evidence: `Maximum DOM nesting depth is ${m.maxDomDepth} levels.`,
      }),
    );
  }

  if (rendered) {
    // 3. Font family discipline (20 pts — 1 to 3 families)
    const fontCount = rendered.fontFamilies.length;
    if (fontCount === 0) {
      checks.push(
        notApplicableCheck({
          id: 'font-discipline',
          label: 'Restrained font pairing (1–3 families)',
          weight: 20,
          evidence: 'No computed font families sampled (not applicable).',
        }),
      );
    } else {
      const fontRatio = fontCount >= 1 && fontCount <= 3 ? 1 : fontCount === 4 ? 0.65 : 0.3;
      checks.push(
        ratioCheck({
          id: 'font-discipline',
          label: 'Restrained font pairing (1–3 families)',
          weight: 20,
          ratio: fontRatio,
          evidence: `${fontCount} computed font family/families detected: ${rendered.fontFamilies.slice(0, 4).join(', ')}.`,
        }),
      );
    }

    // 4. Palette restraint (15 pts — 2 to 10 distinct colors)
    if (rendered.paletteHexCount === 0) {
      checks.push(
        notApplicableCheck({
          id: 'color-palette',
          label: 'Cohesive colour palette count (≤10 distinct tones)',
          weight: 15,
          evidence: 'No visible colour palette values sampled (not applicable).',
        }),
      );
    } else {
      const paletteRatio =
        rendered.paletteHexCount >= 2 && rendered.paletteHexCount <= 10
          ? 1
          : rendered.paletteHexCount <= 14
            ? 0.7
            : 0.35;
      checks.push(
        ratioCheck({
          id: 'color-palette',
          label: 'Cohesive colour palette count (≤10 distinct tones)',
          weight: 15,
          ratio: paletteRatio,
          evidence: `${rendered.paletteHexCount} distinct colour values sampled from rendered elements.`,
        }),
      );
    }

    // 5. Spacing scale consistency (15 pts)
    if (rendered.spacingValuesPx.length === 0 && typeof rendered.spacingOnGridRatio !== 'number') {
      checks.push(
        notApplicableCheck({
          id: 'spacing-consistency',
          label: 'Consistent 4px/8px spacing rhythm',
          weight: 15,
          evidence: 'No computed element spacing values sampled (not applicable).',
        }),
      );
    } else {
      const gridRatio = rendered.spacingOnGridRatio ?? 0.65;
      checks.push(
        ratioCheck({
          id: 'spacing-consistency',
          label: 'Consistent 4px/8px spacing rhythm',
          weight: 15,
          ratio: gridRatio,
          evidence: `${Math.round(gridRatio * 100)}% of sampled spacing values align to a 4px rhythm.`,
        }),
      );
    }

    // 6. Body font legibility + text contrast (15 pts)
    if (
      rendered.bodyFontSizePx == null &&
      rendered.fontFamilies.length === 0 &&
      rendered.lowContrastNodes === 0
    ) {
      checks.push(
        notApplicableCheck({
          id: 'type-legibility-contrast',
          label: 'Readable body font size & computed text contrast',
          weight: 15,
          evidence: 'No rendered body text nodes sampled (not applicable).',
        }),
      );
    } else {
      const bodySize = rendered.bodyFontSizePx ?? 16;
      const sizeOk = bodySize >= 14 && bodySize <= 20 ? 1 : bodySize >= 12 ? 0.65 : 0.3;
      const contrastPenalty = Math.min(0.7, rendered.lowContrastNodes * 0.1);
      checks.push(
        ratioCheck({
          id: 'type-legibility-contrast',
          label: 'Readable body font size & computed text contrast',
          weight: 15,
          ratio: Math.max(0, sizeOk - contrastPenalty),
          evidence: `Body size ${bodySize}px; ${rendered.lowContrastNodes} low-contrast text node(s) detected${rendered.minContrastRatio ? ` (min ${rendered.minContrastRatio}:1)` : ''}.`,
        }),
      );
    }

    return finalizePillar(
      'aesthetics',
      'Aesthetics',
      'Aesthetics',
      checks,
      'measured',
      'Computed directly from rendered CSS styles captured by the extension.',
    );
  }

  // Fallback when only raw HTML is available (no extension renderedMetrics)
  checks.push(
    ratioCheck({
      id: 'stylesheet-structure',
      label: 'External stylesheets instead of excessive inline <style> blocks',
      weight: 25,
      ratio: m.inlineStyleBlocks <= 2 ? 1 : m.inlineStyleBlocks <= 5 ? 0.65 : 0.35,
      evidence: `${m.stylesheetCount} external stylesheet(s) and ${m.inlineStyleBlocks} inline <style> block(s). (Use extension for computed fonts, palette & spacing.)`,
    }),
  );

  checks.push(
    ratioCheck({
      id: 'visual-media',
      label: 'Media usage balanced with copy',
      weight: 20,
      ratio: m.imageCount > 0 || m.wordCount >= 80 ? 0.85 : 0.45,
      evidence: `${m.imageCount} image element(s) and ${m.wordCount} word(s).`,
    }),
  );

  if (m.wordCount < 30) {
    checks.push(
      notApplicableCheck({
        id: 'template-cliche-check',
        label: 'Copy avoids repetitive stock phrase density',
        weight: 20,
        evidence: `Only ${m.wordCount} visible word(s) present (under 30 words — not applicable).`,
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'template-cliche-check',
        label: 'Copy avoids repetitive stock phrase density',
        weight: 20,
        ratio: m.clicheHits.length === 0 ? 1 : m.clicheHits.length <= 2 ? 0.65 : 0.25,
        evidence: m.clicheHits.length
          ? `${m.clicheHits.length} stock phrase(s): ${m.clicheHits.slice(0, 4).join(', ')}.`
          : 'No stock template phrases matched.',
      }),
    );
  }

  return finalizePillar(
    'aesthetics',
    'Aesthetics',
    'Aesthetics',
    checks,
    'estimated',
    'Estimated from HTML structure only — run via the Chrome extension for computed styles, palette, spacing, and screenshot analysis.',
  );
}

function scorePerformance(
  m: ExtractedPageMetrics,
  pageSpeed?: PageSpeedMetrics,
): DeterministicPillarScore {
  const checks: PillarCheck[] = [];

  if (pageSpeed && pageSpeed.source === 'pagespeed' && (pageSpeed.mobile || pageSpeed.desktop)) {
    const mobile = pageSpeed.mobile;
    const desktop = pageSpeed.desktop;

    if (mobile) {
      checks.push(
        ratioCheck({
          id: 'psi-mobile-score',
          label: 'Lighthouse Mobile Performance score',
          weight: 35,
          ratio: mobile.performanceScore / 100,
          evidence: `PageSpeed mobile score: ${mobile.performanceScore}/100.`,
        }),
      );
      checks.push(
        ratioCheck({
          id: 'cwv-lcp-mobile',
          label: 'Largest Contentful Paint (LCP ≤ 2.5s ideal)',
          weight: 25,
          ratio: mobile.lcpMs <= 2500 ? 1 : mobile.lcpMs <= 4000 ? 0.6 : Math.max(0.1, 1 - (mobile.lcpMs - 2500) / 5000),
          evidence: `Mobile LCP: ${(mobile.lcpMs / 1000).toFixed(2)}s.`,
        }),
      );
      checks.push(
        ratioCheck({
          id: 'cwv-cls-mobile',
          label: 'Cumulative Layout Shift (CLS ≤ 0.1 ideal)',
          weight: 15,
          ratio: mobile.cls <= 0.1 ? 1 : mobile.cls <= 0.25 ? 0.6 : 0.2,
          evidence: `Mobile CLS: ${mobile.cls.toFixed(3)}.`,
        }),
      );
      checks.push(
        ratioCheck({
          id: 'cwv-inp-tbt-mobile',
          label: `${mobile.metricType} responsiveness`,
          weight: 10,
          ratio:
            mobile.metricType === 'INP'
              ? mobile.inpOrTbtMs <= 200
                ? 1
                : mobile.inpOrTbtMs <= 500
                  ? 0.6
                  : 0.2
              : mobile.inpOrTbtMs <= 200
                ? 1
                : mobile.inpOrTbtMs <= 600
                  ? 0.6
                  : 0.2,
          evidence: `Mobile ${mobile.metricType}: ${Math.round(mobile.inpOrTbtMs)}ms (FCP ${(mobile.fcpMs / 1000).toFixed(2)}s).`,
        }),
      );
    }

    if (desktop) {
      checks.push(
        ratioCheck({
          id: 'psi-desktop-score',
          label: 'Lighthouse Desktop Performance score',
          weight: mobile ? 15 : 100,
          ratio: desktop.performanceScore / 100,
          evidence: `PageSpeed desktop score: ${desktop.performanceScore}/100 (LCP ${(desktop.lcpMs / 1000).toFixed(2)}s, CLS ${desktop.cls.toFixed(3)}).`,
        }),
      );
    }

    return finalizePillar(
      'performance',
      'Performance',
      'Performance',
      checks,
      'measured',
      'Powered by live Google PageSpeed Insights (Lighthouse) metrics.',
    );
  }

  // Fallback: explicitly marked ESTIMATED from HTML-size & script metrics
  const kb = m.htmlBytes / 1024;
  checks.push(
    ratioCheck({
      id: 'est-html-weight',
      label: 'HTML document weight (estimated, ≤60 KB ideal)',
      weight: 25,
      ratio: kb <= 60 ? 1 : kb <= 140 ? 0.72 : kb <= 260 ? 0.45 : 0.2,
      evidence: `HTML payload is ${kb.toFixed(1)} KB (estimated fallback — PageSpeed API unavailable).`,
    }),
  );

  checks.push(
    ratioCheck({
      id: 'est-dom-size',
      label: 'DOM node count (estimated, ≤800 ideal)',
      weight: 25,
      ratio: m.domNodes <= 800 ? 1 : m.domNodes <= 1500 ? 0.7 : m.domNodes <= 2500 ? 0.45 : 0.2,
      evidence: `${m.domNodes} DOM nodes detected.`,
    }),
  );

  checks.push(
    ratioCheck({
      id: 'est-external-scripts',
      label: 'External script count (estimated, ≤5 ideal)',
      weight: 25,
      ratio:
        m.externalScripts <= 5
          ? 1
          : m.externalScripts <= 10
            ? 0.65
            : m.externalScripts <= 18
              ? 0.35
              : 0.15,
      evidence: `${m.externalScripts} external script(s) (${m.scriptCount} total <script> tags).`,
    }),
  );

  if (m.imageCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'est-lazy-images',
        label: 'Image lazy-loading coverage (estimated)',
        weight: 15,
        evidence: 'No <img> elements found (not applicable).',
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'est-lazy-images',
        label: 'Image lazy-loading coverage (estimated)',
        weight: 15,
        ratio:
          m.imageCount <= 2
            ? 1
            : Math.min(1, m.imagesLazyLoaded / Math.max(1, m.imageCount - 1)),
        evidence:
          m.imageCount <= 2
            ? `${m.imageCount} image tag(s) present (hero images should load eagerly).`
            : `${m.imagesLazyLoaded}/${m.imageCount} images use loading="lazy" (first image kept eager for LCP).`,
      }),
    );
  }

  checks.push(
    ratioCheck({
      id: 'est-ttfb',
      label: 'Initial HTML fetch response time (estimated)',
      weight: 10,
      ratio:
        m.fetchTimeMs === 0
          ? 0.8
          : m.fetchTimeMs <= 400
            ? 1
            : m.fetchTimeMs <= 1000
              ? 0.7
              : m.fetchTimeMs <= 2500
                ? 0.45
                : 0.2,
      evidence: m.fetchTimeMs > 0 ? `Server fetched HTML in ${m.fetchTimeMs}ms.` : 'Local snapshot (no network fetch timing).',
    }),
  );

  return finalizePillar(
    'performance',
    'Performance',
    'Performance',
    checks,
    'estimated',
    pageSpeed?.note || 'Estimated from HTML size and script counts because PageSpeed Insights data was unavailable.',
  );
}

function scoreAccessibility(
  m: ExtractedPageMetrics,
  axeViolations?: AxeViolation[],
  rendered?: RenderedStyleMetrics,
): DeterministicPillarScore {
  const checks: PillarCheck[] = [];

  // 1. HTML lang attribute (15 pts)
  checks.push(
    ratioCheck({
      id: 'html-lang',
      label: 'Document <html lang> attribute set',
      weight: 15,
      ratio: m.lang ? 1 : 0,
      evidence: m.lang ? `html lang="${m.lang}".` : 'Missing lang attribute on <html>.',
    }),
  );

  // 2. Image alt attributes (20 pts)
  if (m.imageCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'image-alt',
        label: 'Images provide alt attributes',
        weight: 20,
        evidence: 'No <img> elements found (not applicable).',
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'image-alt',
        label: 'Images provide alt attributes',
        weight: 20,
        ratio: Math.max(0, 1 - m.imagesMissingAlt / m.imageCount),
        evidence: `${m.imageCount - m.imagesMissingAlt}/${m.imageCount} images include an alt attribute.`,
      }),
    );
  }

  // 3. Form labels (15 pts)
  if (m.formInputs === 0) {
    checks.push(
      notApplicableCheck({
        id: 'input-labels',
        label: 'Form controls have associated labels',
        weight: 15,
        evidence: 'No form controls detected (not applicable).',
      }),
    );
  } else {
    checks.push(
      ratioCheck({
        id: 'input-labels',
        label: 'Form controls have associated labels',
        weight: 15,
        ratio: Math.max(0, 1 - m.inputsMissingLabel / m.formInputs),
        evidence: `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form controls labeled.`,
      }),
    );
  }

  // 4. axe-core violations & contrast checks (35 pts when axe ran, else fallback checks)
  const hasAxe = Array.isArray(axeViolations);
  if (hasAxe) {
    const impactPenalty: Record<string, number> = {
      critical: 12,
      serious: 8,
      moderate: 4,
      minor: 2,
    };
    const totalPenalty = axeViolations.reduce(
      (sum, v) => sum + (impactPenalty[v.impact] ?? 4),
      0,
    );
    const axeRatio = Math.max(0, 1 - totalPenalty / 35);
    checks.push(
      ratioCheck({
        id: 'axe-core-violations',
        label: 'axe-core WCAG rule audit (incl. contrast where rendered)',
        weight: 35,
        ratio: axeRatio,
        evidence:
          axeViolations.length === 0
            ? '0 axe-core violations detected.'
            : `${axeViolations.length} axe-core rule violation(s): ${axeViolations
                .slice(0, 4)
                .map((v) => `${v.id} (${v.impact})`)
                .join(', ')}.`,
      }),
    );
  } else {
    if (m.headingCount === 0) {
      checks.push(
        notApplicableCheck({
          id: 'a11y-heading-order',
          label: 'Sequential heading order',
          weight: 20,
          evidence: 'No headings detected (not applicable).',
        }),
      );
    } else {
      const skipRatio = m.headingSkips === 0 ? 1 : Math.max(0, 1 - m.headingSkips * 0.35);
      checks.push(
        ratioCheck({
          id: 'a11y-heading-order',
          label: 'Sequential heading order',
          weight: 20,
          ratio: skipRatio,
          evidence: `${m.headingSkips} heading level skip(s).`,
        }),
      );
    }
    checks.push(
      ratioCheck({
        id: 'a11y-aria-landmarks',
        label: 'Semantic landmarks / ARIA roles present',
        weight: 15,
        ratio: m.landmarks.length >= 2 || m.ariaAttributeCount >= 3 ? 1 : m.landmarks.length === 1 ? 0.6 : 0.2,
        evidence: `${m.landmarks.length} landmark(s) and ${m.ariaAttributeCount} ARIA/role attribute(s).`,
      }),
    );
  }

  // 5. Contrast check (15 pts — rendered contrast if extension sent it, else interactive labels)
  if (rendered) {
    const ratio = Math.max(0, 1 - rendered.lowContrastNodes * 0.2);
    checks.push(
      ratioCheck({
        id: 'color-contrast',
        label: 'Rendered text colour contrast check',
        weight: 15,
        ratio,
        evidence: `${rendered.lowContrastNodes} element(s) fell below WCAG contrast guidance${rendered.minContrastRatio ? ` (lowest ${rendered.minContrastRatio}:1)` : ''}.`,
      }),
    );
  } else if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: 'interactive-names',
        label: 'Interactive elements expose accessible names',
        weight: 15,
        evidence: 'No links or buttons detected on page (not applicable).',
      }),
    );
  } else {
    const interactiveTotal = m.linkCount + m.buttonCount;
    const labelOkRatio = Math.max(0, 1 - (m.emptyInteractiveCount / interactiveTotal) * 2.5);
    checks.push(
      ratioCheck({
        id: 'interactive-names',
        label: 'Interactive elements expose accessible names',
        weight: 15,
        ratio: labelOkRatio,
        evidence: `${m.emptyInteractiveCount} empty link/button element(s) without accessible names.`,
      }),
    );
  }

  return finalizePillar(
    'accessibility',
    'Accessibility',
    'Accessibility',
    checks,
    hasAxe ? 'measured' : 'mixed',
    hasAxe
      ? 'Scored with axe-core WCAG violation checks.'
      : 'Use the Chrome extension for full rendered colour-contrast checks.',
  );
}

/**
 * Deterministic writing style & overlap heuristic (never delegated to an LLM score).
 * Combines MATTR-100 vocabulary variety, sentence variety, stock phrases,
 * repeated 3-grams, and optional web-search passage overlap.
 * Returns originalityScore: null when fewer than 30 words are supplied.
 */
export function computeDeterministicOriginalityScore(params: {
  wordCount: number;
  burstinessRatio: number;
  mattrLexicalDiversity: number;
  clicheCount: number;
  repeatedPhraseCount: number;
  maxWebSimilarityPct?: number;
}): { originalityScore: number | null } {
  const {
    wordCount,
    burstinessRatio,
    mattrLexicalDiversity,
    clicheCount,
    repeatedPhraseCount,
    maxWebSimilarityPct = 0,
  } = params;

  if (wordCount < 30) {
    return { originalityScore: null };
  }

  // Baseline starts at 88 for varied, distinctive prose and applies documented deductions/bonuses
  let score = 88;

  // Low sentence variety (< 45) indicates uniform cadence
  if (burstinessRatio < 30) score -= 18;
  else if (burstinessRatio < 45) score -= 10;
  else if (burstinessRatio >= 62) score += 5;

  // Length-normalised MATTR-100 vocabulary variety
  if (mattrLexicalDiversity < 45) score -= 16;
  else if (mattrLexicalDiversity < 55) score -= 8;
  else if (mattrLexicalDiversity >= 68) score += 4;

  // Stock phrases (refined list without false-positive common words)
  score -= Math.min(32, clicheCount * 8);

  // Repeated 3-gram phrases
  score -= Math.min(18, repeatedPhraseCount * 4);

  // Real web-search passage overlap penalty
  if (maxWebSimilarityPct >= 70) score -= 35;
  else if (maxWebSimilarityPct >= 45) score -= 22;
  else if (maxWebSimilarityPct >= 25) score -= 10;

  const originalityScore = clamp(score, 5, 99);
  return { originalityScore };
}

export function computeAllDeterministicScores(params: {
  metrics: ExtractedPageMetrics;
  pageSpeed?: PageSpeedMetrics;
  axeViolations?: AxeViolation[];
  renderedMetrics?: RenderedStyleMetrics;
  maxWebSimilarityPct?: number;
}): DeterministicScoreBundle {
  const { metrics, pageSpeed, axeViolations, renderedMetrics, maxWebSimilarityPct } = params;

  const uiux = scoreUiUx(metrics, renderedMetrics);
  const practicality = scorePracticality(metrics);
  const aesthetics = scoreAesthetics(metrics, renderedMetrics);
  const performance = scorePerformance(metrics, pageSpeed);
  const accessibility = scoreAccessibility(metrics, axeViolations, renderedMetrics);

  // Equal weighting across applicable core pillars (excluding N/A pillars)
  const applicablePillars = [uiux, practicality, aesthetics, performance, accessibility].filter(
    (p): p is DeterministicPillarScore & { score: number } => typeof p.score === 'number',
  );
  const overallScore =
    applicablePillars.length > 0
      ? clamp(
          applicablePillars.reduce((sum, p) => sum + p.score, 0) / applicablePillars.length,
        )
      : null;

  const { originalityScore } = computeDeterministicOriginalityScore({
    wordCount: metrics.wordCount,
    burstinessRatio: metrics.burstinessRatio,
    mattrLexicalDiversity: metrics.lexicalDiversity,
    clicheCount: metrics.clicheHits.length,
    repeatedPhraseCount: metrics.repeatedPhrases.length,
    maxWebSimilarityPct,
  });

  return {
    scoringVersion: SCORING_VERSION,
    overallScore,
    overallGrade: scoreToGrade(overallScore),
    pillars: {
      uiux,
      practicality,
      aesthetics,
      performance,
      accessibility,
    },
    originalityScore,
  };
}
