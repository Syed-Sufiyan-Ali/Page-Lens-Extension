import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { executeGradePipeline, executePlagiarismPipeline } from './server/auditPipeline.ts';
import { getTrendsForUrl, listAuditHistory } from './server/db.ts';
import { buildExtensionZipBuffer } from './server/extensionZip.ts';
import { badRequest, toHttpErrorResponse } from './server/errors.ts';
import { enforceRateLimit, extractClientIp } from './server/ratelimit.ts';
import { fetchSitemapUrls, parseSitemapXml } from './server/sitemap.ts';
import { SCORING_VERSION } from './src/types/audit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', true);
app.use(express.json({ limit: '4mb' }));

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
  res.json({ ok: true, service: 'PageLens API', scoringVersion: SCORING_VERSION });
});

app.post('/api/grade', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('grade', clientIp);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const audit = await executeGradePipeline((req.body ?? {}) as Record<string, unknown>);
    res.status(200).json(audit);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/grade] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/plagiarism', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('plagiarism', clientIp);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const report = await executePlagiarismPipeline((req.body ?? {}) as Record<string, unknown>);
    res.status(200).json(report);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/plagiarism] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/sitemap', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('sitemap', clientIp);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const body = (req.body ?? {}) as Record<string, unknown>;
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
});

app.get('/api/history', async (req, res) => {
  try {
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    const rawType = req.query.type;
    const type = rawType === 'full' || rawType === 'originality' ? rawType : 'all';
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : undefined;

    const result = await listAuditHistory({
      limit: Number.isFinite(rawLimit) ? rawLimit : 50,
      type,
      url: rawUrl || undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/history] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.get('/api/trends', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      throw badRequest('Provide a ?url= query parameter to retrieve score trends.');
    }
    const scoringVersion =
      typeof req.query.scoringVersion === 'string' && req.query.scoringVersion.trim()
        ? req.query.scoringVersion.trim()
        : SCORING_VERSION;

    const trends = await getTrendsForUrl(rawUrl, scoringVersion);
    res.status(200).json(trends);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/trends] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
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
      const { statusCode, body } = toHttpErrorResponse(err);
      console.error('[API ERROR]', req.method, req.originalUrl, body.error);
      res.status(statusCode).json(body);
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
