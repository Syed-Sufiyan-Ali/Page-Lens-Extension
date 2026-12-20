import { getTrendsForUrl } from '../server/db.ts';
import { badRequest, toHttpErrorResponse } from '../server/errors.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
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
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  setExtensionCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed. Use GET /api/trends?url=...' });
    return;
  }

  try {
    const search = new URLSearchParams(
      req.url && req.url.includes('?') ? req.url.split('?')[1] : '',
    );
    const rawUrl = req.query?.url ?? search.get('url') ?? '';
    const rawVersion = req.query?.scoringVersion ?? search.get('scoringVersion') ?? SCORING_VERSION;
    const urlVal = (Array.isArray(rawUrl) ? rawUrl[0] : rawUrl).trim();
    const versionVal = (Array.isArray(rawVersion) ? rawVersion[0] : rawVersion).trim() || SCORING_VERSION;

    if (!urlVal) {
      throw badRequest('Provide a ?url= query parameter to retrieve score trends.');
    }

    const trends = await getTrendsForUrl(urlVal, versionVal);
    res.status(200).json(trends);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error('[GET /api/trends]', body.error);
    res.status(statusCode).json(body);
  }
}
