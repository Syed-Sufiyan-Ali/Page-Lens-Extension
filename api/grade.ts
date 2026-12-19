import { extractPageMetrics } from '../server/analyzer.ts';
import { runWebsiteAuditWithGemini } from '../server/gemini.ts';
import { safeFetchHtml } from '../server/security.ts';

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
    res.status(405).json({ error: 'Method not allowed. Use POST /api/grade.' });
    return;
  }

  try {
    const rawBody =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
    const body = rawBody as Record<string, unknown>;
    const mode = body.mode === 'html' || body.mode === 'copy' ? body.mode : 'url';

    let html = '';
    let targetUrl: string | undefined;
    const title: string | undefined =
      typeof body.title === 'string' ? body.title.trim().slice(0, 140) : undefined;
    let fetchTimeMs = 0;
    let statusCode: number | undefined;

    if (mode === 'url') {
      const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
      if (!rawUrl) {
        res.status(400).json({ error: 'Enter a website URL to scan.' });
        return;
      }
      const fetched = await safeFetchHtml(rawUrl);
      html = fetched.html;
      targetUrl = fetched.finalUrl;
      fetchTimeMs = fetched.fetchTimeMs;
      statusCode = fetched.statusCode;
    } else if (mode === 'html') {
      const rawHtml = typeof body.html === 'string' ? body.html : '';
      if (rawHtml.trim().length < 25) {
        res.status(400).json({ error: 'Paste at least a small HTML page snippet to grade.' });
        return;
      }
      html = rawHtml.slice(0, 500_000);
      if (typeof body.url === 'string' && /^https?:\/\//i.test(body.url.trim())) {
        targetUrl = body.url.trim();
      }
    } else {
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      if (rawText.length < 40) {
        res.status(400).json({ error: 'Paste at least 40 characters of page copy to evaluate.' });
        return;
      }
      const safeTitle = (title || 'Pasted Copy Snapshot')
        .replace(/[<>&"]/g, '')
        .slice(0, 120);
      const safeParagraphs = rawText
        .slice(0, 16_000)
        .split(/\n+/)
        .map((p: string) => `<p>${p.replace(/[<>&]/g, '')}</p>`)
        .join('\n');
      html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head><body><main><h1>${safeTitle}</h1>${safeParagraphs}</main></body></html>`;
    }

    const metrics = extractPageMetrics(html, fetchTimeMs, statusCode, title || targetUrl, targetUrl);
    const audit = await runWebsiteAuditWithGemini({
      inputMode: mode,
      targetUrl,
      title,
      metrics,
      htmlSnippet: html.slice(0, 3200),
    });

    res.status(200).json(audit);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to complete website audit.';
    console.error('[POST /api/grade]', message);
    res.status(400).json({ error: message });
  }
}
