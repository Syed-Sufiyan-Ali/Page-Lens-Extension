import * as cheerio from 'cheerio';
import { normalizeUrlInput, parseNormalizedUrl } from '../src/lib/urlUtils.ts';
import type { SitemapParseResult } from '../src/types/audit.ts';
import { safeFetchText } from './security.ts';

const SKIP_EXTENSION_RE =
  /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|wav|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;

const SITEMAP_ACCEPT = 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8';
const SITEMAP_CONTENT_TYPES = [
  'application/xml',
  'text/xml',
  'text/plain',
  'application/rss+xml',
  'application/atom+xml',
  'application/octet-stream',
];

function normalizeHttpUrl(raw: string): string | null {
  return normalizeUrlInput(raw, { stripHash: true, allowLocalhost: true });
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

async function discoverSitemapsFromRobots(origin: string): Promise<string[]> {
  try {
    const robots = await safeFetchText(`${origin}/robots.txt`, {
      maxBytes: 256_000,
      timeoutMs: 6_000,
      accept: 'text/plain,*/*;q=0.8',
      allowedContentTypes: ['text/plain', 'application/octet-stream'],
    });
    const found: string[] = [];
    for (const line of robots.text.split(/\r?\n/)) {
      const match = /^\s*Sitemap:\s*(\S+)/i.exec(line);
      if (match?.[1]) {
        const clean = normalizeHttpUrl(match[1]);
        if (clean) found.push(clean);
      }
    }
    return Array.from(new Set(found)).slice(0, 4);
  } catch {
    return [];
  }
}

export async function fetchSitemapUrls(
  rawUrl: string,
  maxUrls = 100,
): Promise<SitemapParseResult> {
  const safeMax = Math.max(1, Math.min(200, maxUrls));
  const parsedInput = parseNormalizedUrl(rawUrl, { stripHash: true, allowLocalhost: true });
  if (!parsedInput) {
    throw new Error('Enter a valid sitemap URL (for example, https://example.com/sitemap.xml).');
  }

  const parsed = parsedInput.url;
  const isBareRoot = (parsed.pathname === '/' || parsed.pathname === '') && !parsed.search;

  const candidates: string[] = isBareRoot
    ? [
        `${parsed.origin}/sitemap.xml`,
        `${parsed.origin}/sitemap_index.xml`,
        `${parsed.origin}/wp-sitemap.xml`,
      ]
    : [parsedInput.normalized];

  let firstFetch: Awaited<ReturnType<typeof safeFetchText>> | null = null;
  let lastError: unknown;

  for (const candidateUrl of candidates) {
    try {
      const fetched = await safeFetchText(candidateUrl, {
        maxBytes: 2_500_000,
        timeoutMs: 10_000,
        accept: SITEMAP_ACCEPT,
        allowedContentTypes: SITEMAP_CONTENT_TYPES,
        unexpectedTypeMessage: (ct) =>
          `Expected a sitemap XML file, but the server returned "${ct}". Upload the .xml file directly instead.`,
      });
      firstFetch = fetched;
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!firstFetch && isBareRoot) {
    const robotsSitemaps = await discoverSitemapsFromRobots(parsed.origin);
    for (const robotSitemapUrl of robotsSitemaps) {
      if (candidates.includes(robotSitemapUrl)) continue;
      try {
        const fetched = await safeFetchText(robotSitemapUrl, {
          maxBytes: 2_500_000,
          timeoutMs: 10_000,
          accept: SITEMAP_ACCEPT,
          allowedContentTypes: SITEMAP_CONTENT_TYPES,
        });
        firstFetch = fetched;
        break;
      } catch (err) {
        lastError = err;
      }
    }
  }

  if (!firstFetch) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Could not find a readable sitemap XML file at that address.');
  }

  const parsedSitemap = parseSitemapXml(firstFetch.text, {
    maxUrls: safeMax,
    source: firstFetch.finalUrl,
  });

  if (!parsedSitemap.isIndex || parsedSitemap.childSitemaps.length === 0) {
    if (parsedSitemap.urls.length === 0) {
      throw new Error(
        'No page URLs (<loc>) were found inside that sitemap XML. Check the link or upload the file directly.',
      );
    }
    return parsedSitemap;
  }

  // Follow up to 3 child sitemaps from a <sitemapindex> safely
  const combined = new Set<string>();
  const followedChildren = parsedSitemap.childSitemaps.slice(0, 3);
  for (const childUrl of followedChildren) {
    if (combined.size >= safeMax) break;
    try {
      const childFetch = await safeFetchText(childUrl, {
        maxBytes: 2_000_000,
        timeoutMs: 10_000,
        accept: SITEMAP_ACCEPT,
        allowedContentTypes: SITEMAP_CONTENT_TYPES,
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
    source: firstFetch.finalUrl,
    urls: urls.slice(0, safeMax),
    totalFound: urls.length,
    isIndex: true,
    childSitemaps: parsedSitemap.childSitemaps,
  };
}
