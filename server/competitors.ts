import { GoogleGenAI } from '@google/genai';
import * as cheerio from 'cheerio';
import net from 'node:net';
import { normalizeUrlInput } from '../src/lib/urlUtils.ts';
import type { CompetitorSiteItem, CompetitorsResponse } from '../src/types/audit.ts';
import { AppHttpError, badGateway, badRequest } from './errors.ts';
import { redactSensitiveText } from './redact.ts';
import { assertSafeExternalUrl, isBlockedIp, safeFetchHtml } from './security.ts';

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'ref',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

const DIRECTORY_AND_SOCIAL_HOSTS = new Set([
  'g2.com',
  'capterra.com',
  'getapp.com',
  'softwareadvice.com',
  'alternativeto.net',
  'producthunt.com',
  'trustpilot.com',
  'slashdot.org',
  'sourceforge.net',
  'reddit.com',
  'youtube.com',
  'youtu.be',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'pinterest.com',
  'wikipedia.org',
  'medium.com',
  'substack.com',
  'forbes.com',
  'techcrunch.com',
  'zapier.com',
  'google.com',
  'bing.com',
]);

const SHARED_PLATFORM_SUFFIXES = [
  '.vercel.app',
  '.netlify.app',
  '.github.io',
  '.gitlab.io',
  '.pages.dev',
  '.herokuapp.com',
  '.web.app',
  '.firebaseapp.com',
  '.fly.dev',
  '.onrender.com',
  '.railway.app',
  '.blogspot.com',
  '.wordpress.com',
  '.substack.com',
  '.webflow.io',
  '.framer.website',
  '.wixsite.com',
  '.squarespace.com',
];

export interface CompetitorSearchInput {
  url: string;
  title?: string;
  description?: string;
  nicheHint?: string;
}

interface RawSearchHit {
  url: string;
  title: string;
  snippet: string;
}

interface TargetContext {
  targetUrl: string;
  targetDomain: string;
  title: string;
  description: string;
  headings: string[];
  nicheHint: string;
}

export function normalizeCompetitorDomain(rawHost: string): string {
  return rawHost.trim().toLowerCase().replace(/^www\./, '');
}

export function isSameSiteDomain(candidateHost: string, targetHost: string): boolean {
  const a = normalizeCompetitorDomain(candidateHost);
  const b = normalizeCompetitorDomain(targetHost);
  if (!a || !b) return false;
  if (a === b) return true;

  // On shared hosting suffixes (e.g. site-a.vercel.app vs site-b.vercel.app), only exact host matches are same-site.
  const isSharedHost = SHARED_PLATFORM_SUFFIXES.some((suffix) => a.endsWith(suffix) || b.endsWith(suffix));
  if (isSharedHost) {
    return a === b;
  }

  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function isDirectoryOrAggregatorHost(hostname: string): boolean {
  const clean = normalizeCompetitorDomain(hostname);
  if (!clean) return true;
  if (DIRECTORY_AND_SOCIAL_HOSTS.has(clean)) return true;
  if (/^capterra\.[a-z.]{2,}$/i.test(clean)) return true;
  for (const dir of DIRECTORY_AND_SOCIAL_HOSTS) {
    if (clean.endsWith(`.${dir}`)) return true;
  }
  return false;
}

export function isComparisonListicleResult(urlStr: string, title: string): boolean {
  const lowerUrl = urlStr.toLowerCase();
  const lowerTitle = title.toLowerCase();
  if (/\/(alternatives|competitors|compare|vs|vs-[a-z0-9-]+)\b/.test(lowerUrl)) {
    return true;
  }
  if (/^(top\s+\d+|best\s+\d*|\d+\s+best)\b.*\b(alternatives|competitors)\b/.test(lowerTitle)) {
    return true;
  }
  if (/\b(alternatives to|competitors (to|of|and alternatives))\b/.test(lowerTitle)) {
    return true;
  }
  return false;
}

export function cleanCompetitorCandidateUrl(rawUrl: string, targetDomain: string): { url: string; domain: string } | null {
  const normalized = normalizeUrlInput(rawUrl, { stripHash: true, allowLocalhost: false });
  if (!normalized) return null;

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const bareHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!bareHost || bareHost === 'localhost' || bareHost.endsWith('.localhost')) return null;
    if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return null;

    const domain = normalizeCompetitorDomain(bareHost);
    if (isSameSiteDomain(domain, targetDomain)) return null;

    // Strip tracking query params
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }

    // Prefer clean root or concise path; keep root clean without empty query
    const cleanStr = parsed.toString();
    return { url: cleanStr, domain };
  } catch {
    return null;
  }
}

function deriveBrandAndKeywords(targetDomain: string): string {
  const hostWithoutSuffix = SHARED_PLATFORM_SUFFIXES.reduce((acc, sfx) => {
    return acc.endsWith(sfx) ? acc.slice(0, -sfx.length) : acc;
  }, targetDomain);
  const firstLabel = hostWithoutSuffix.split('.')[0] || hostWithoutSuffix;
  return firstLabel.replace(/[-_]+/g, ' ').trim();
}

async function gatherTargetContext(input: CompetitorSearchInput): Promise<TargetContext> {
  const safeTarget = await assertSafeExternalUrl(input.url);
  const targetUrl = safeTarget.url.toString();
  const targetDomain = normalizeCompetitorDomain(safeTarget.url.hostname);

  let title = input.title?.trim() || '';
  let description = input.description?.trim() || '';
  const headings: string[] = [];

  if (!title || !description) {
    try {
      const fetched = await safeFetchHtml(targetUrl, 600_000, 3_500);
      const $ = cheerio.load(fetched.html);

      if (!title) {
        title =
          $('meta[property="og:title"]').attr('content')?.trim() ||
          $('title').first().text().trim() ||
          '';
      }
      if (!description) {
        description =
          $('meta[name="description"]').attr('content')?.trim() ||
          $('meta[property="og:description"]').attr('content')?.trim() ||
          '';
      }
      $('h1, h2')
        .slice(0, 5)
        .each((_, el) => {
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (text && text.length >= 3 && text.length <= 140) {
            headings.push(text);
          }
        });
    } catch {
      // Non-fatal: SPA shells, 403s, or slow targets still get live domain/niche competitor discovery
    }
  }

  return {
    targetUrl,
    targetDomain,
    title: redactSensitiveText(title).slice(0, 220),
    description: redactSensitiveText(description).slice(0, 420),
    headings: headings.map((h) => redactSensitiveText(h).slice(0, 140)),
    nicheHint: redactSensitiveText(input.nicheHint?.trim() || '').slice(0, 160),
  };
}

function stripBrandTokens(text: string, brand: string, targetDomain: string): string {
  const brandWords = brand
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3);
  const hostStem = targetDomain.split('.')[0] || '';
  const tokensToStrip = Array.from(new Set([...brandWords, hostStem].filter((t) => t.length >= 3)));
  let cleaned = text;
  for (const tok of tokensToStrip) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

function buildSearchQueries(ctx: TargetContext): string[] {
  const brand = deriveBrandAndKeywords(ctx.targetDomain);
  const rawTopic = [ctx.nicheHint, ctx.title, ctx.description].filter(Boolean).join(' ');
  const sanitized = rawTopic
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[|•—–:,.;!?()[\]{}"']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const categoryOnly = stripBrandTokens(sanitized, brand, ctx.targetDomain)
    .split(/\s+/)
    .slice(0, 8)
    .join(' ');

  const queries: string[] = [];
  if (categoryOnly && categoryOnly.length >= 6) {
    queries.push(`${categoryOnly} software OR platform OR website -alternatives -competitors`);
  }
  if (ctx.nicheHint) {
    queries.push(`${ctx.nicheHint} websites companies -alternatives -competitors`);
  } else {
    queries.push(`"websites like ${ctx.targetDomain}" OR "alternatives to ${brand}"`);
  }
  return queries.slice(0, 2);
}

async function queryExternalSearchApi(
  queries: string[],
): Promise<{ provider: 'tavily' | 'serper' | 'google-cse' | 'brave'; hits: RawSearchHit[] } | null> {
  const apiKey = process.env.SEARCH_API_KEY?.trim();
  if (!apiKey) return null;

  const providerRaw = (process.env.SEARCH_PROVIDER || 'tavily').trim().toLowerCase();
  const hits: RawSearchHit[] = [];

  for (const query of queries) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7_500);
    try {
      if (providerRaw === 'serper') {
        const res = await fetch('https://google.serper.dev/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
          body: JSON.stringify({ q: query, num: 8 }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { organic?: Array<{ link?: string; title?: string; snippet?: string }> };
          for (const item of data.organic ?? []) {
            if (item.link && item.title) {
              hits.push({ url: item.link, title: item.title, snippet: item.snippet ?? '' });
            }
          }
        }
      } else if (providerRaw === 'google' || providerRaw === 'google-cse') {
        const cx = process.env.SEARCH_ENGINE_ID?.trim();
        if (cx) {
          const u = new URL('https://www.googleapis.com/customsearch/v1');
          u.searchParams.set('key', apiKey);
          u.searchParams.set('cx', cx);
          u.searchParams.set('q', query);
          u.searchParams.set('num', '8');
          const res = await fetch(u.toString(), { signal: controller.signal });
          if (res.ok) {
            const data = (await res.json()) as { items?: Array<{ link?: string; title?: string; snippet?: string }> };
            for (const item of data.items ?? []) {
              if (item.link && item.title) {
                hits.push({ url: item.link, title: item.title, snippet: item.snippet ?? '' });
              }
            }
          }
        }
      } else if (providerRaw === 'brave') {
        const u = new URL('https://api.search.brave.com/res/v1/web/search');
        u.searchParams.set('q', query);
        u.searchParams.set('count', '8');
        const res = await fetch(u.toString(), {
          headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as {
            web?: { results?: Array<{ url?: string; title?: string; description?: string }> };
          };
          for (const item of data.web?.results ?? []) {
            if (item.url && item.title) {
              hits.push({ url: item.url, title: item.title, snippet: item.description ?? '' });
            }
          }
        }
      } else {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: 8,
            search_depth: 'basic',
            include_answer: false,
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{ url?: string; title?: string; content?: string }>;
          };
          for (const item of data.results ?? []) {
            if (item.url && item.title) {
              hits.push({ url: item.url, title: item.title, snippet: item.content ?? '' });
            }
          }
        }
      }
    } catch {
      // Ignore individual search failure so fallback/grounding can still succeed
    } finally {
      clearTimeout(timeout);
    }
  }

  const normalizedProvider =
    providerRaw === 'serper'
      ? 'serper'
      : providerRaw === 'google' || providerRaw === 'google-cse'
        ? 'google-cse'
        : providerRaw === 'brave'
          ? 'brave'
          : 'tavily';

  return { provider: normalizedProvider, hits };
}

function extractJsonObjectFromText(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() || trimmed;

  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = candidate.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(sliced) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractInteractionTextAndCitations(interaction: {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): {
  text: string;
  citations: Array<{ url: string; title?: string; domain?: string }>;
} {
  let text = typeof interaction.output_text === 'string' ? interaction.output_text : '';
  const citations: Array<{ url: string; title?: string; domain?: string }> = [];
  const seenUrls = new Set<string>();

  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          if (!text && typeof block.text === 'string') {
            text = block.text;
          }
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string' && ann.url.trim()) {
              if (!seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                let domain: string | undefined;
                try {
                  domain = normalizeCompetitorDomain(new URL(ann.url).hostname);
                } catch {
                  domain = undefined;
                }
                citations.push({
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                  domain,
                });
              }
            }
          }
        }
      }
    }
  }

  return { text, citations };
}

async function discoverWithGeminiGoogleSearch(
  ctx: TargetContext,
  externalHits: RawSearchHit[],
): Promise<{
  nicheSummary: string;
  competitors: CompetitorSiteItem[];
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppHttpError(
      503,
      'Gemini API key is not configured for live grounded competitor search.',
      'SEARCH_PROVIDER_UNCONFIGURED',
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      retryOptions: { attempts: 1 },
    },
  });

  const externalContextLines = externalHits
    .slice(0, 10)
    .map((h, i) => `${i + 1}. ${h.title} — ${h.url} — ${h.snippet.slice(0, 160)}`)
    .join('\n');

  const prompt = [
    `Use live Google Search to identify real, currently active competitor or closely similar websites for the target site below.`,
    ``,
    `Target URL: ${ctx.targetUrl}`,
    `Target Domain: ${ctx.targetDomain}`,
    ctx.title ? `Page Title: ${ctx.title}` : `Page Title: (not available — search for "${ctx.targetDomain}" to understand what this site/product/portfolio does)`,
    ctx.description ? `Meta Description: ${ctx.description}` : '',
    ctx.headings.length > 0 ? `Visible Headings: ${ctx.headings.join(' | ')}` : '',
    ctx.nicheHint ? `User Niche Focus: ${ctx.nicheHint}` : '',
    externalContextLines ? `\nInitial live search candidates:\n${externalContextLines}` : '',
    ``,
    `Rules:`,
    `1. Search the live web for ${ctx.targetDomain} and its market category, products, services, or niche.`,
    `2. Return 6 to 8 real, distinct direct competitor or similar websites (primary product/company/portfolio homepages, NOT review directories like G2/Capterra/AlternativeTo/Trustpilot/ProductHunt/Wikipedia/social profiles).`,
    `3. Exclude ${ctx.targetDomain} and its subdomains.`,
    `4. Only include real URLs you verified via Google Search.`,
    `5. Respond ONLY with a valid JSON object (no extra prose outside JSON) using this exact shape:`,
    `{`,
    `  "nicheSummary": "1 concise sentence describing what ${ctx.targetDomain} does and its competitive category",`,
    `  "competitors": [`,
    `    {`,
    `      "name": "Brand or Site Name",`,
    `      "url": "https://example.com/",`,
    `      "category": "Short 2-4 word niche tag",`,
    `      "summary": "1 concise sentence describing what this competitor site offers",`,
    `      "whySimilar": "1 concise sentence explaining why it competes with or resembles ${ctx.targetDomain}"`,
    `    }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = await (ai.interactions as any).create(
      {
        model: 'gemini-helium',
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      },
      {
        signal: controller.signal,
        retries: { strategy: 'none' },
      },
    );

    const { text, citations } = extractInteractionTextAndCitations(interaction);
    const citationDomains = new Set(citations.map((c) => c.domain).filter(Boolean) as string[]);
    const parsed = extractJsonObjectFromText(text);

    const rawCompetitors = Array.isArray(parsed?.competitors) ? parsed.competitors : [];
    const seenDomains = new Set<string>();
    const results: CompetitorSiteItem[] = [];

    for (const item of rawCompetitors) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawUrl = typeof rec.url === 'string' ? rec.url : '';
      const cleaned = cleanCompetitorCandidateUrl(rawUrl, ctx.targetDomain);
      if (!cleaned) continue;
      if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
      if (seenDomains.has(cleaned.domain)) continue;
      seenDomains.add(cleaned.domain);

      const name =
        typeof rec.name === 'string' && rec.name.trim()
          ? redactSensitiveText(rec.name.trim()).slice(0, 100)
          : cleaned.domain;
      const summary =
        typeof rec.summary === 'string' && rec.summary.trim()
          ? redactSensitiveText(rec.summary.trim()).slice(0, 260)
          : 'Active website in the same category.';
      const whySimilar =
        typeof rec.whySimilar === 'string' && rec.whySimilar.trim()
          ? redactSensitiveText(rec.whySimilar.trim()).slice(0, 240)
          : `Shares audience and positioning with ${ctx.targetDomain}.`;
      const category =
        typeof rec.category === 'string' && rec.category.trim()
          ? redactSensitiveText(rec.category.trim()).slice(0, 60)
          : undefined;

      results.push({
        name,
        url: cleaned.url,
        domain: cleaned.domain,
        summary,
        whySimilar,
        ...(category ? { category } : {}),
        source: 'google-search-grounding',
        verified: citationDomains.has(cleaned.domain) || citationDomains.size > 0,
      });

      if (results.length >= 8) break;
    }

    // Backfill from direct grounded url_citation hits if fewer than 4 structured items matched
    if (results.length < 4) {
      for (const cit of citations) {
        const cleaned = cleanCompetitorCandidateUrl(cit.url, ctx.targetDomain);
        if (!cleaned) continue;
        if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
        if (seenDomains.has(cleaned.domain)) continue;
        seenDomains.add(cleaned.domain);
        results.push({
          name: redactSensitiveText(cit.title || cleaned.domain).slice(0, 100),
          url: `https://${cleaned.domain}/`,
          domain: cleaned.domain,
          summary: 'Grounded web match surfaced via live Google Search.',
          whySimilar: `Related domain discovered while researching ${ctx.targetDomain}.`,
          source: 'google-search-grounding',
          verified: true,
        });
        if (results.length >= 6) break;
      }
    }

    const nicheSummary =
      typeof parsed?.nicheSummary === 'string' && parsed.nicheSummary.trim()
        ? redactSensitiveText(parsed.nicheSummary.trim()).slice(0, 280)
        : `Live market competitors and similar websites matched for ${ctx.targetDomain}.`;

    return {
      nicheSummary,
      competitors: results,
    };
  } catch (err) {
    if (err instanceof AppHttpError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw badGateway('Live competitor search timed out. Please try again.', 'COMPETITOR_SEARCH_TIMEOUT');
    }

    const causeObj =
      err && typeof err === 'object' && 'cause' in err ? (err as { cause?: { statusCode?: number; message?: string } }).cause : undefined;
    const statusCode =
      causeObj?.statusCode ??
      (err && typeof err === 'object' && 'statusCode' in err ? Number((err as { statusCode?: unknown }).statusCode) : undefined) ??
      (err && typeof err === 'object' && 'status' in err ? Number((err as { status?: unknown }).status) : undefined);

    if (statusCode === 429) {
      throw new AppHttpError(
        429,
        'Live Google Search quota is temporarily rate-limited. Wait ~30 seconds or configure SEARCH_API_KEY (Tavily/Serper/Brave) on the server.',
        'COMPETITOR_QUOTA_EXCEEDED',
      );
    }

    throw badGateway(
      err instanceof Error ? err.message : 'Unable to complete live competitor search.',
      'COMPETITOR_SEARCH_FAILED',
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function findCompetitorsForUrl(input: CompetitorSearchInput): Promise<CompetitorsResponse> {
  if (!input.url || !input.url.trim()) {
    throw badRequest('Enter a website URL to find real-time competitors.');
  }

  const ctx = await gatherTargetContext(input);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasSearchApi = Boolean(process.env.SEARCH_API_KEY?.trim());

  if (!hasGemini && !hasSearchApi) {
    throw new AppHttpError(
      503,
      'Real-time competitor discovery requires GEMINI_API_KEY or SEARCH_API_KEY configured on the server.',
      'SEARCH_PROVIDER_UNCONFIGURED',
    );
  }

  const queries = buildSearchQueries(ctx);
  const searchResult = hasSearchApi ? await queryExternalSearchApi(queries) : null;
  const externalHits = searchResult?.hits ?? [];

  if (hasGemini) {
    try {
      const grounded = await discoverWithGeminiGoogleSearch(ctx, externalHits);
      if (grounded.competitors.length > 0 || externalHits.length === 0) {
        return {
          targetUrl: ctx.targetUrl,
          targetDomain: ctx.targetDomain,
          ...(ctx.title ? { targetTitle: ctx.title } : {}),
          nicheSummary: grounded.nicheSummary,
          provider: searchResult ? 'hybrid' : 'gemini-google-search',
          fetchedAt: new Date().toISOString(),
          competitors: grounded.competitors,
        };
      }
    } catch (geminiErr) {
      // If we already have real hits from SEARCH_API_KEY, fall back to them instead of failing!
      if (externalHits.length === 0) {
        throw geminiErr;
      }
    }
  }

  // Fallback when only SEARCH_API_KEY is configured (or Gemini failed despite search hits)
  const seenDomains = new Set<string>();
  const directHits: CompetitorSiteItem[] = [];
  const listicleFallbackHits: CompetitorSiteItem[] = [];

  for (const hit of externalHits) {
    const cleaned = cleanCompetitorCandidateUrl(hit.url, ctx.targetDomain);
    if (!cleaned) continue;
    if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
    if (seenDomains.has(cleaned.domain)) continue;
    seenDomains.add(cleaned.domain);

    const candidate: CompetitorSiteItem = {
      name: redactSensitiveText(hit.title || cleaned.domain).slice(0, 100),
      url: cleaned.url,
      domain: cleaned.domain,
      summary: redactSensitiveText(hit.snippet || 'Active website found in live search results.').slice(0, 260),
      whySimilar: `Matched live web search for ${ctx.nicheHint || ctx.title || ctx.targetDomain}.`,
      source: 'search-api',
      verified: true,
    };

    if (isComparisonListicleResult(cleaned.url, hit.title)) {
      listicleFallbackHits.push(candidate);
    } else {
      directHits.push(candidate);
    }
    if (directHits.length >= 8) break;
  }

  const finalHits = directHits.length > 0 ? directHits : listicleFallbackHits.slice(0, 6);

  return {
    targetUrl: ctx.targetUrl,
    targetDomain: ctx.targetDomain,
    ...(ctx.title ? { targetTitle: ctx.title } : {}),
    nicheSummary: `Live search competitor matches for ${ctx.targetDomain}.`,
    provider: searchResult?.provider ?? 'tavily',
    fetchedAt: new Date().toISOString(),
    competitors: finalHits,
  };
}
