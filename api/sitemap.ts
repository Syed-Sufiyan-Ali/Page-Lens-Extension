import { badRequest, toHttpErrorResponse } from '../server/errors.ts';
import { enforceRateLimit, extractClientIp } from '../server/ratelimit.ts';
import { fetchSitemapUrls, parseSitemapXml } from '../server/sitemap.ts';

interface ApiRequest {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

function setExtensionCors(req: ApiRequest, res: ApiResponse) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('chrome-extension://')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  setExtensionCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST /api/sitemap.' });
    return;
  }

  try {
    const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
    const rl = await enforceRateLimit('sitemap', clientIp);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const rawBody =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
    const body = rawBody as Record<string, unknown>;
    const maxUrls =
      typeof body.maxUrls === 'number' && Number.isFinite(body.maxUrls)
        ? body.maxUrls
        : 100;

    if (typeof body.xml === 'string' && body.xml.trim().length > 0) {
      const result = parseSitemapXml(body.xml.slice(0, 2_500_000), {
        maxUrls,
        source: typeof body.source === 'string' ? body.source.slice(0, 140) : 'Uploaded Sitemap',
      });
      res.status(200).json(result);
      return;
    }

    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) {
      throw badRequest('Enter a sitemap URL or upload a sitemap.xml file.');
    }

    const result = await fetchSitemapUrls(url, maxUrls);
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/sitemap] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
}
