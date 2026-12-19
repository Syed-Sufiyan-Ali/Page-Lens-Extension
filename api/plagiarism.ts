import { analyzeTextSignals } from '../server/analyzer.ts';
import { runPlagiarismAuditWithGemini } from '../server/gemini.ts';

interface ApiRequest {
  method?: string;
  body?: unknown;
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
    const rawBody =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
    const body = rawBody as Record<string, unknown>;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length < 40) {
      res.status(400).json({ error: 'Paste at least 40 characters of text to analyze.' });
      return;
    }

    const stats = analyzeTextSignals(text);
    const report = await runPlagiarismAuditWithGemini({
      text: text.slice(0, 16_000),
      sourceLabel: typeof body.sourceLabel === 'string' ? body.sourceLabel.slice(0, 120) : undefined,
      sourceUrl:
        typeof body.sourceUrl === 'string' && /^https?:\/\//i.test(body.sourceUrl.trim())
          ? body.sourceUrl.trim()
          : undefined,
      stats,
    });

    res.status(200).json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to complete originality check.';
    console.error('[POST /api/plagiarism]', message);
    res.status(400).json({ error: message });
  }
}
