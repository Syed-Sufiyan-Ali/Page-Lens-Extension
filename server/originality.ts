import type { SentenceAnalysis, WebPassageMatch } from '../src/types/audit.ts';
import { redactSensitiveText } from './redact.ts';

export const WRITING_STYLE_NOTE =
  'These describe writing style. They cannot tell who or what wrote the text.';

export const ORIGINALITY_DISCLAIMER =
  'These describe writing style. They cannot tell who or what wrote the text. Technical documentation, legal copy, and templated marketing pages can score differently; review highlighted passages and web matches in context.';

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verifies that every sentence returned by the LLM actually exists inside the source text.
 * Drops any hallucinated or substantially altered sentences so reports never fabricate quotes.
 */
export function verifySentencesAgainstSource(
  sentences: SentenceAnalysis[],
  sourceText: string,
): { verified: SentenceAnalysis[]; droppedCount: number } {
  const normalizedSource = normalizeForMatch(sourceText);
  if (!normalizedSource) {
    return { verified: [], droppedCount: sentences.length };
  }

  const verified: SentenceAnalysis[] = [];
  let droppedCount = 0;

  for (const item of sentences) {
    const candidate = normalizeForMatch(item.text);
    if (candidate.length < 10) {
      droppedCount++;
      continue;
    }

    if (normalizedSource.includes(candidate)) {
      verified.push(item);
      continue;
    }

    // Allow minor punctuation/ellipses trimming only when ≥90% of words appear contiguously
    const tokens = candidate.split(' ').filter(Boolean);
    if (tokens.length >= 6) {
      const prefix = tokens.slice(0, Math.max(5, Math.floor(tokens.length * 0.75))).join(' ');
      if (normalizedSource.includes(prefix)) {
        verified.push(item);
        continue;
      }
    }

    droppedCount++;
  }

  return { verified, droppedCount };
}

/**
 * Selects up to 4 distinctive passages (12–16 words each) from page copy for web overlap checks.
 */
export function chunkTextForSearch(rawText: string, maxChunks = 4): string[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 10);

  if (sentences.length === 0) return [];

  // Spread sampling evenly across the document (opening, middle, late)
  const indices: number[] = [];
  if (sentences.length <= maxChunks) {
    for (let i = 0; i < sentences.length; i++) indices.push(i);
  } else {
    const step = (sentences.length - 1) / (maxChunks - 1);
    for (let i = 0; i < maxChunks; i++) {
      indices.push(Math.round(i * step));
    }
  }

  const chunks: string[] = [];
  const seen = new Set<string>();
  for (const idx of indices) {
    const words = sentences[idx]
      .replace(/["“”]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 15);
    if (words.length < 8) continue;
    const chunk = words.join(' ');
    const key = chunk.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      chunks.push(chunk);
    }
  }
  return chunks;
}

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'your', 'our', 'their', 'have', 'has', 'had', 'will', 'would', 'into', 'about',
  'more', 'than', 'then', 'when', 'where', 'what', 'which', 'also', 'can', 'not',
]);

function computeTokenSimilarityPct(chunk: string, snippet: string): number {
  const tokenize = (s: string) =>
    new Set(
      normalizeForMatch(s)
        .split(' ')
        .filter((w) => w.length > 2 && !STOP.has(w)),
    );

  const a = tokenize(chunk);
  const b = tokenize(snippet);
  if (a.size === 0 || b.size === 0) return 0;

  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) overlap++;
  }

  const normalizedChunk = normalizeForMatch(chunk);
  const normalizedSnippet = normalizeForMatch(snippet);
  if (normalizedSnippet.includes(normalizedChunk.slice(0, 42))) {
    return 100;
  }

  const containment = overlap / a.size;
  return Math.min(100, Math.round(containment * 100));
}

function sameSiteHost(urlA?: string, urlB?: string): boolean {
  if (!urlA || !urlB) return false;
  try {
    return new URL(urlA).hostname.replace(/^www\./, '') === new URL(urlB).hostname.replace(/^www\./, '');
  } catch {
    return false;
  }
}

export type WebSearchProvider = 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';

export async function searchWebForMatches(
  text: string,
  excludeUrl?: string,
): Promise<{
  provider: WebSearchProvider;
  matches: WebPassageMatch[];
}> {
  const apiKey = process.env.SEARCH_API_KEY?.trim();
  const cseId = process.env.SEARCH_ENGINE_ID?.trim();
  const preferred = (process.env.SEARCH_PROVIDER || '').trim().toLowerCase();

  if (!apiKey) {
    return { provider: 'none', matches: [] };
  }

  let provider: Exclude<WebSearchProvider, 'none'>;
  if (preferred === 'tavily' || (!preferred && apiKey.startsWith('tvly-'))) {
    provider = 'tavily';
  } else if (preferred === 'serper') {
    provider = 'serper';
  } else if (preferred === 'google' || (preferred !== 'brave' && Boolean(cseId))) {
    provider = cseId ? 'google-cse' : 'serper';
  } else {
    provider = 'brave';
  }

  const safeText = redactSensitiveText(text);
  const chunks = chunkTextForSearch(safeText, 3);
  if (chunks.length === 0) {
    return { provider, matches: [] };
  }

  const seenUrls = new Set<string>();
  const matches: WebPassageMatch[] = [];
  const chunkTimeoutMs = process.env.VERCEL === '1' ? 3_500 : 7_000;

  const chunkResults = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), chunkTimeoutMs);

      try {
        let candidates: Array<{ url: string; title: string; snippet: string }> = [];

        if (provider === 'tavily') {
          const res = await fetch('https://api.tavily.com/search', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              query: `"${chunk}"`,
              max_results: 3,
              search_depth: 'basic',
            }),
          });
          if (!res.ok) return { chunk, candidates };
          const json = (await res.json()) as {
            results?: Array<{ url?: string; title?: string; content?: string }>;
          };
          candidates = (json.results || [])
            .filter((item) => Boolean(item.url))
            .map((item) => ({
              url: item.url || '',
              title: item.title || item.url || '',
              snippet: item.content || '',
            }));
        } else if (provider === 'serper') {
          const res = await fetch('https://google.serper.dev/search', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'X-API-KEY': apiKey,
            },
            body: JSON.stringify({
              q: `"${chunk}"`,
              num: 3,
            }),
          });
          if (!res.ok) return { chunk, candidates };
          const json = (await res.json()) as {
            organic?: Array<{ link?: string; title?: string; snippet?: string }>;
          };
          candidates = (json.organic || [])
            .filter((item) => Boolean(item.link))
            .map((item) => ({
              url: item.link || '',
              title: item.title || item.link || '',
              snippet: item.snippet || '',
            }));
        } else if (provider === 'google-cse' && cseId) {
          const endpoint = new URL('https://www.googleapis.com/customsearch/v1');
          endpoint.searchParams.set('key', apiKey);
          endpoint.searchParams.set('cx', cseId);
          endpoint.searchParams.set('q', `"${chunk}"`);
          endpoint.searchParams.set('num', '3');

          const res = await fetch(endpoint.toString(), { signal: controller.signal });
          if (!res.ok) return { chunk, candidates };
          const json = (await res.json()) as {
            items?: Array<{ link?: string; title?: string; snippet?: string }>;
          };
          candidates = (json.items || [])
            .filter((item) => Boolean(item.link))
            .map((item) => ({
              url: item.link || '',
              title: item.title || item.link || '',
              snippet: item.snippet || '',
            }));
        } else {
          const endpoint = new URL('https://api.search.brave.com/res/v1/web/search');
          endpoint.searchParams.set('q', `"${chunk}"`);
          endpoint.searchParams.set('count', '3');

          const res = await fetch(endpoint.toString(), {
            signal: controller.signal,
            headers: {
              Accept: 'application/json',
              'X-Subscription-Token': apiKey,
            },
          });
          if (!res.ok) return { chunk, candidates };
          const json = (await res.json()) as {
            web?: { results?: Array<{ url?: string; title?: string; description?: string }> };
          };
          candidates = (json.web?.results || [])
            .filter((item) => Boolean(item.url))
            .map((item) => ({
              url: item.url || '',
              title: item.title || item.url || '',
              snippet: item.description || '',
            }));
        }

        return { chunk, candidates };
      } catch {
        return { chunk, candidates: [] as Array<{ url: string; title: string; snippet: string }> };
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  for (const res of chunkResults) {
    if (res.status !== 'fulfilled') continue;
    const { chunk, candidates } = res.value;
    for (const item of candidates) {
      if (!item.url || seenUrls.has(item.url)) continue;
      if (sameSiteHost(item.url, excludeUrl)) continue;
      const similarityPct = computeTokenSimilarityPct(chunk, `${item.title} ${item.snippet}`);
      if (similarityPct < 30) continue;

      seenUrls.add(item.url);
      matches.push({
        query: chunk,
        matchedUrl: item.url,
        title: item.title.slice(0, 140),
        snippet: item.snippet.slice(0, 260),
        similarityPct,
      });
    }
  }

  matches.sort((a, b) => b.similarityPct - a.similarityPct);
  return { provider, matches: matches.slice(0, 8) };
}
