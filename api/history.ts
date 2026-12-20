import { listAuditHistory } from '../server/db.ts';
import { toHttpErrorResponse } from '../server/errors.ts';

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
    res.status(405).json({ error: 'Method not allowed. Use GET /api/history.' });
    return;
  }

  try {
    const search = new URLSearchParams(
      req.url && req.url.includes('?') ? req.url.split('?')[1] : '',
    );
    const rawLimit = req.query?.limit ?? search.get('limit') ?? undefined;
    const rawType = req.query?.type ?? search.get('type') ?? undefined;
    const rawUrl = req.query?.url ?? search.get('url') ?? undefined;

    const limit = rawLimit ? Number(Array.isArray(rawLimit) ? rawLimit[0] : rawLimit) : 50;
    const typeVal = Array.isArray(rawType) ? rawType[0] : rawType;
    const urlVal = Array.isArray(rawUrl) ? rawUrl[0] : rawUrl;
    const type = typeVal === 'full' || typeVal === 'originality' ? typeVal : 'all';

    const result = await listAuditHistory({
      limit: Number.isFinite(limit) ? limit : 50,
      type,
      url: urlVal || undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error('[GET /api/history]', body.error);
    res.status(statusCode).json(body);
  }
}
