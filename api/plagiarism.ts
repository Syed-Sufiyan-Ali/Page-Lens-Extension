import { executePlagiarismPipeline } from '../server/auditPipeline.ts';
import { toHttpErrorResponse } from '../server/errors.ts';
import { enforceRateLimit, extractClientIp } from '../server/ratelimit.ts';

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
    res.status(405).json({ error: 'Method not allowed. Use POST /api/plagiarism.' });
    return;
  }

  try {
    const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
    const rl = await enforceRateLimit('plagiarism', clientIp);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const rawBody =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
    const report = await executePlagiarismPipeline(rawBody as Record<string, unknown>);
    res.status(200).json(report);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/plagiarism] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
}
