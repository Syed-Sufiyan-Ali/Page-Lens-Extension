import * as cheerio from 'cheerio';
import type { SitemapParseResult } from '../src/types/audit.ts';
import { safeFetchText } from './security.ts';

const SKIP_EXTENSION_RE =
  /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|wav|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;

function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseSitemapXml(
  xml: string,
  opts: { maxUrls?: number; source?: string } = {},
): SitemapParseResult {
  const maxUrls = Math.max(1, Math.min(200, opts.maxUrls ?? 100));
  const $ = cheerio.load(xml, { xmlMode: true });

  const pageUrlSet = new Set<string>();
  const childSitemapSet = new Set<string>();

  $('sitemap > loc').each((_, el) => {
    const loc = normalizeHttpUrl($(el).text());
    if (loc) childSitemapSet.add(loc);
  });

  $('url > loc').each((_, el) => {
    const loc = normalizeHttpUrl($(el).text());
    if (loc && !SKIP_EXTENSION_RE.test(loc)) {
      pageUrlSet.add(loc);
    }
  });

  // Fallback for generic/namespaced <loc> tags if no <url> or <sitemap> parents matched
  if (pageUrlSet.size === 0 && childSitemapSet.size === 0) {
    $('loc').each((_, el) => {
      const loc = normalizeHttpUrl($(el).text());
      if (loc && !SKIP_EXTENSION_RE.test(loc)) {
        pageUrlSet.add(loc);
      }
    });
  }

  const allUrls = Array.from(pageUrlSet);
  const childSitemaps = Array.from(childSitemapSet);

  return {
    source: opts.source || 'Uploaded Sitemap',
    urls: allUrls.slice(0, maxUrls),
    totalFound: allUrls.length,
    isIndex: childSitemaps.length > 0 && allUrls.length === 0,
    childSitemaps: childSitemaps.slice(0, 10),
  };
}

export async function fetchSitemapUrls(
  rawUrl: string,
  maxUrls = 100,
): Promise<SitemapParseResult> {
  const safeMax = Math.max(1, Math.min(200, maxUrls));
  const candidate = rawUrl.trim();
  const normalizedInput = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;

  // If user pasted a bare domain root without .xml, automatically try /sitemap.xml
  let fetchTarget = normalizedInput;
  try {
    const parsed = new URL(normalizedInput);
    if ((parsed.pathname === '/' || parsed.pathname === '') && !parsed.search) {
      fetchTarget = `${parsed.origin}/sitemap.xml`;
    }
  } catch {
    throw new Error('Enter a valid sitemap URL (for example, https://example.com/sitemap.xml).');
  }

  const first = await safeFetchText(fetchTarget, {
    maxBytes: 2_500_000,
    timeoutMs: 12_000,
    accept: 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8',
    allowedContentTypes: [
      'application/xml',
      'text/xml',
      'text/plain',
      'application/rss+xml',
      'application/atom+xml',
      'application/octet-stream',
    ],
    unexpectedTypeMessage: (ct) =>
      `Expected a sitemap XML file, but the server returned "${ct}". Upload the .xml file directly instead.`,
  });

  const parsed = parseSitemapXml(first.text, { maxUrls: safeMax, source: first.finalUrl });

  if (!parsed.isIndex || parsed.childSitemaps.length === 0) {
    if (parsed.urls.length === 0) {
      throw new Error(
        'No page URLs (<loc>) were found inside that sitemap XML. Check the link or upload the file directly.',
      );
    }
    return parsed;
  }

  // Follow up to 3 child sitemaps from a <sitemapindex> safely
  const combined = new Set<string>();
  const followedChildren = parsed.childSitemaps.slice(0, 3);
  for (const childUrl of followedChildren) {
    if (combined.size >= safeMax) break;
    try {
      const childFetch = await safeFetchText(childUrl, {
        maxBytes: 2_000_000,
        timeoutMs: 10_000,
        accept: 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8',
      });
      const childParsed = parseSitemapXml(childFetch.text, { maxUrls: safeMax, source: childUrl });
      for (const u of childParsed.urls) {
        combined.add(u);
        if (combined.size >= safeMax) break;
      }
    } catch {
      // Keep going if one child sitemap fails
    }
  }

  const urls = Array.from(combined);
  if (urls.length === 0) {
    throw new Error(
      'This sitemap index referenced child sitemaps, but none returned readable page URLs.',
    );
  }

  return {
    source: first.finalUrl,
    urls: urls.slice(0, safeMax),
    totalFound: urls.length,
    isIndex: true,
    childSitemaps: parsed.childSitemaps,
  };
}
