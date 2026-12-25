import { describe, expect, it } from 'vitest';
import { extractPageMetrics } from '../server/analyzer.ts';
import { runAxeOnHtml } from '../server/axe.ts';
import { fetchPageSpeedMetrics } from '../server/pagespeed.ts';
import { computeAllDeterministicScores } from '../server/scoring.ts';
import { safeFetchHtml } from '../server/security.ts';

/**
 * 5 reference URLs used to benchmark PageLens scoring against Lighthouse (PageSpeed Insights)
 * and axe-core. Run live comparison with:
 *   PAGESPEED_API_KEY=... RUN_LIVE_VALIDATION=1 npm run test:live
 */
export const REFERENCE_URLS = [
  'https://example.com',
  'https://developer.mozilla.org/en-US/',
  'https://web.dev/',
  'https://www.wikipedia.org/',
  'https://httpbin.org/html',
] as const;

const runLive = process.env.RUN_LIVE_VALIDATION === '1';

describe('Reference URL validation (max 10-point delta vs Lighthouse & axe-core)', () => {
  it('defines 5 canonical reference URLs', () => {
    expect(REFERENCE_URLS).toHaveLength(5);
  });

  it('validates structural axe-core score parity on local reference fixtures', async () => {
    const html = `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>Reference Validation Fixture Page</title>
        <meta name="description" content="Clean semantic fixture document used to verify axe-core parity in automated tests with zero violations." />
      </head>
      <body>
        <header><nav><a href="#main">Skip to main content</a></nav></header>
        <main id="main">
          <h1>Reference Document</h1>
          <p>Substantive visible paragraph copy confirming deterministic accessibility scoring against axe-core.</p>
          <img src="https://example.com/sample.png" alt="Sample diagram" loading="lazy" />
        </main>
        <footer><p>Fixture footer</p></footer>
      </body>
      </html>`;

    const metrics = extractPageMetrics(html, 120, 200, 'Fixture', 'https://example.com');
    const axeViolations = await runAxeOnHtml(html);
    const bundle = computeAllDeterministicScores({ metrics, axeViolations });

    // Reference axe score with 0 violations = 100
    const axeReferenceScore = Math.max(0, 100 - axeViolations.length * 10);
    expect(bundle.pillars.accessibility.score).not.toBeNull();
    expect(Math.abs((bundle.pillars.accessibility.score ?? 0) - axeReferenceScore)).toBeLessThanOrEqual(10);
  });

  describe.skipIf(!runLive)('Live Lighthouse & axe-core comparison (5 reference URLs)', () => {
    for (const url of REFERENCE_URLS) {
      it(
        `scores within 10 points of Lighthouse & axe-core for ${url}`,
        async () => {
          const fetched = await safeFetchHtml(url);
          const metrics = extractPageMetrics(
            fetched.html,
            fetched.fetchTimeMs,
            fetched.statusCode,
            url,
            fetched.finalUrl,
          );
          const [pageSpeed, axeViolations] = await Promise.all([
            fetchPageSpeedMetrics(fetched.finalUrl, { strict: true }),
            runAxeOnHtml(fetched.html),
          ]);

          const bundle = computeAllDeterministicScores({
            metrics,
            pageSpeed,
            axeViolations,
          });

          const lhPerf =
            pageSpeed.mobile?.performanceScore ?? pageSpeed.desktop?.performanceScore ?? 0;
          const perfDelta = Math.abs((bundle.pillars.performance.score ?? 0) - lhPerf);
          expect(
            perfDelta,
            `${url} performance delta ${perfDelta} exceeded 10 pts (PageLens=${bundle.pillars.performance.score}, Lighthouse=${lhPerf})`,
          ).toBeLessThanOrEqual(10);

          const axeReference = Math.max(
            0,
            100 -
              axeViolations.reduce((sum, v) => {
                const map: Record<string, number> = {
                  critical: 12,
                  serious: 8,
                  moderate: 4,
                  minor: 2,
                };
                return sum + (map[v.impact] ?? 4);
              }, 0),
          );
          const a11yDelta = Math.abs((bundle.pillars.accessibility.score ?? 0) - axeReference);
          expect(
            a11yDelta,
            `${url} accessibility delta ${a11yDelta} exceeded 10 pts (PageLens=${bundle.pillars.accessibility.score}, axe=${axeReference})`,
          ).toBeLessThanOrEqual(10);
        },
        45_000,
      );
    }
  });
});
