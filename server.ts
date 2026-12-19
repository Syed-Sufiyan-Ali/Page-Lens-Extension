import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { analyzeTextSignals, extractPageMetrics } from './server/analyzer.ts';
import { buildExtensionZipBuffer } from './server/extensionZip.ts';
import { runPlagiarismAuditWithGemini, runWebsiteAuditWithGemini } from './server/gemini.ts';
import { safeFetchHtml } from './server/security.ts';
import { fetchSitemapUrls, parseSitemapXml } from './server/sitemap.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', true);
app.use(express.json({ limit: '2.5mb' }));

// Allow installed Chrome extension origins to call the grader endpoints
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('chrome-extension://')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'PageLens API' });
});

app.post('/api/grade', async (req, res) => {
  try {
    const body = req.body ?? {};
    const mode = body.mode === 'html' || body.mode === 'copy' ? body.mode : 'url';

    let html = '';
    let targetUrl: string | undefined;
    let title: string | undefined =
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

    res.json(audit);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to complete website audit.';
    console.error('[POST /api/grade]', message);
    res.status(400).json({ error: message });
  }
});

app.post('/api/plagiarism', async (req, res) => {
  try {
    const body = req.body ?? {};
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

    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to complete originality check.';
    console.error('[POST /api/plagiarism]', message);
    res.status(400).json({ error: message });
  }
});

app.post('/api/sitemap', async (req, res) => {
  try {
    const body = req.body ?? {};
    const maxUrls =
      typeof body.maxUrls === 'number' && Number.isFinite(body.maxUrls)
        ? body.maxUrls
        : 100;

    if (typeof body.xml === 'string' && body.xml.trim().length > 0) {
      const result = parseSitemapXml(body.xml.slice(0, 2_500_000), {
        maxUrls,
        source: typeof body.source === 'string' ? body.source.slice(0, 140) : 'Uploaded Sitemap',
      });
      res.json(result);
      return;
    }

    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) {
      res.status(400).json({ error: 'Enter a sitemap URL or upload a sitemap.xml file.' });
      return;
    }

    const result = await fetchSitemapUrls(url, maxUrls);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to parse sitemap XML.';
    console.error('[POST /api/sitemap]', message);
    res.status(400).json({ error: message });
  }
});

app.get('/api/extension/zip', async (req, res) => {
  try {
    const storeOnly = req.query.store === '1' || req.query.store === 'true';
    const envAppUrl = process.env.APP_URL?.trim();
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const derivedOrigin =
      envAppUrl && /^https?:\/\//i.test(envAppUrl) ? envAppUrl : `${proto}://${host}`;

    const zipBuffer = await buildExtensionZipBuffer(derivedOrigin, storeOnly);
    const filename = storeOnly ? 'pagelens-webstore.zip' : 'pagelens-extension.zip';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not build Chrome extension ZIP.';
    console.error('[GET /api/extension/zip]', message);
    res.status(500).json({ error: message });
  }
});

// Ensure unknown /api/* routes and Express errors always return JSON (never HTML)
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error.';
      console.error('[API ERROR]', req.method, req.originalUrl, msg);
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  },
);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PageLens server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PageLens server:', err);
  process.exit(1);
});
