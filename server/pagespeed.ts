import type { CoreWebVitals, PageSpeedMetrics } from '../src/types/audit.ts';
import { badGateway } from './errors.ts';

interface PsiAuditItem {
  numericValue?: number;
}

interface PsiResponse {
  loadingExperience?: {
    metrics?: {
      INTERACTION_TO_NEXT_PAINT?: { percentile?: number };
      LARGEST_CONTENTFUL_PAINT_MS?: { percentile?: number };
      CUMULATIVE_LAYOUT_SHIFT_SCORE?: { percentile?: number };
      FIRST_CONTENTFUL_PAINT_MS?: { percentile?: number };
    };
  };
  lighthouseResult?: {
    categories?: {
      performance?: { score?: number | null };
    };
    audits?: {
      'largest-contentful-paint'?: PsiAuditItem;
      'cumulative-layout-shift'?: PsiAuditItem;
      'total-blocking-time'?: PsiAuditItem;
      'first-contentful-paint'?: PsiAuditItem;
      'speed-index'?: PsiAuditItem;
      'server-response-time'?: PsiAuditItem;
      'total-byte-weight'?: PsiAuditItem;
    };
  };
}

function parsePsiVitals(data: PsiResponse): CoreWebVitals | undefined {
  const lh = data.lighthouseResult;
  const rawScore = lh?.categories?.performance?.score;
  if (typeof rawScore !== 'number' || Number.isNaN(rawScore)) {
    return undefined;
  }

  const audits = lh?.audits ?? {};
  const field = data.loadingExperience?.metrics;

  const lcpMs = Math.round(
    field?.LARGEST_CONTENTFUL_PAINT_MS?.percentile ??
      audits['largest-contentful-paint']?.numericValue ??
      0,
  );

  const rawFieldCls = field?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  const cls = Number(
    (
      (typeof rawFieldCls === 'number' ? rawFieldCls / 100 : undefined) ??
      audits['cumulative-layout-shift']?.numericValue ??
      0
    ).toFixed(3),
  );

  const fieldInp = field?.INTERACTION_TO_NEXT_PAINT?.percentile;
  const hasFieldInp = typeof fieldInp === 'number' && Number.isFinite(fieldInp);
  const inpOrTbtMs = Math.round(
    hasFieldInp ? fieldInp : (audits['total-blocking-time']?.numericValue ?? 0),
  );

  const fcpMs = Math.round(
    field?.FIRST_CONTENTFUL_PAINT_MS?.percentile ??
      audits['first-contentful-paint']?.numericValue ??
      0,
  );

  const speedIndexRaw = audits['speed-index']?.numericValue;
  const ttfbRaw = audits['server-response-time']?.numericValue;
  const byteWeightRaw = audits['total-byte-weight']?.numericValue;

  return {
    performanceScore: Math.round(rawScore * 100),
    lcpMs,
    cls,
    inpOrTbtMs,
    fcpMs,
    speedIndexMs:
      typeof speedIndexRaw === 'number' && Number.isFinite(speedIndexRaw)
        ? Math.round(speedIndexRaw)
        : undefined,
    ttfbMs:
      typeof ttfbRaw === 'number' && Number.isFinite(ttfbRaw)
        ? Math.round(ttfbRaw)
        : undefined,
    totalByteWeightKb:
      typeof byteWeightRaw === 'number' && Number.isFinite(byteWeightRaw)
        ? Math.round(byteWeightRaw / 1024)
        : undefined,
    metricType: hasFieldInp ? 'INP' : 'TBT',
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchStrategy(
  targetUrl: string,
  strategy: 'mobile' | 'desktop',
  apiKey: string,
  timeoutMs = 15_000,
): Promise<CoreWebVitals> {
  const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  endpoint.searchParams.set('url', targetUrl);
  endpoint.searchParams.set('strategy', strategy);
  endpoint.searchParams.set('category', 'performance');
  endpoint.searchParams.set('key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw badGateway(
        `PageSpeed Insights (${strategy}) returned HTTP ${response.status}.`,
        'PAGESPEED_FAILURE',
      );
    }

    const payload = (await response.json()) as PsiResponse;
    const vitals = parsePsiVitals(payload);
    if (!vitals) {
      throw badGateway(
        `PageSpeed Insights (${strategy}) did not include a Lighthouse performance score.`,
        'PAGESPEED_FAILURE',
      );
    }
    return vitals;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw badGateway(
        `PageSpeed Insights (${strategy}) timed out after ${timeoutMs}ms.`,
        'PAGESPEED_TIMEOUT',
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live mobile and desktop Core Web Vitals from Google PageSpeed Insights.
 * Falls back cleanly to `source: 'estimated'` unless `strict` is enabled.
 */
export async function fetchPageSpeedMetrics(
  targetUrl: string,
  opts: { strict?: boolean; timeoutMs?: number } = {},
): Promise<PageSpeedMetrics> {
  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  if (!apiKey) {
    if (opts.strict) {
      throw badGateway(
        'PAGESPEED_API_KEY is not configured on the server.',
        'PAGESPEED_MISSING_KEY',
      );
    }
    return {
      source: 'estimated',
      note: 'Estimated from HTML size and script counts because PAGESPEED_API_KEY is not configured.',
    };
  }

  const defaultTimeoutMs = process.env.VERCEL === '1' ? 7_500 : 15_000;
  try {
    const [mobileResult, desktopResult] = await Promise.allSettled([
      fetchStrategy(targetUrl, 'mobile', apiKey, opts.timeoutMs ?? defaultTimeoutMs),
      fetchStrategy(targetUrl, 'desktop', apiKey, opts.timeoutMs ?? defaultTimeoutMs),
    ]);

    const mobile = mobileResult.status === 'fulfilled' ? mobileResult.value : undefined;
    const desktop = desktopResult.status === 'fulfilled' ? desktopResult.value : undefined;

    if (!mobile && !desktop) {
      const reason =
        mobileResult.status === 'rejected'
          ? mobileResult.reason instanceof Error
            ? mobileResult.reason.message
            : 'Unknown error'
          : 'No data returned';
      if (opts.strict) {
        throw badGateway(
          `PageSpeed Insights failed for both mobile and desktop: ${reason}`,
          'PAGESPEED_FAILURE',
        );
      }
      return {
        source: 'estimated',
        note: `Estimated from HTML metrics because PageSpeed Insights failed (${reason}).`,
      };
    }

    const partialNote =
      !mobile || !desktop
        ? `Partial PageSpeed response (${mobile ? 'mobile' : 'desktop'} only).`
        : undefined;

    return {
      source: 'pagespeed',
      mobile,
      desktop,
      note: partialNote,
    };
  } catch (err) {
    if (opts.strict) throw err;
    const reason = err instanceof Error ? err.message : 'Upstream error';
    return {
      source: 'estimated',
      note: `Estimated from HTML metrics because PageSpeed Insights failed (${reason}).`,
    };
  }
}
