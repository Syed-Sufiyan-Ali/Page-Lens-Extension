import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { executeGradePipeline, executePlagiarismPipeline } from './server/auditPipeline.ts';
import {
  getAuthStatus,
  getSessionFromRequest,
  loginWithCredentials,
  registerOrgMember,
  requireAdminSession,
  requireAuthSession,
  revokeSession,
  setupInitialOrgAdmin,
} from './server/auth.ts';
import {
  getStorageBackendName,
  getTrendsForUrl,
  listAuditHistory,
  listAuditLogs,
  purgeExpiredAudits,
  recordAuditEvent,
} from './server/db.ts';
import { toHttpErrorResponse } from './server/errors.ts';
import { buildExtensionZipBuffer } from './server/extensionZip.ts';
import { findCompetitorsForUrl } from './server/competitors.ts';
import { applyCorsHeaders, applySecurityHeaders, isHttpsRequest } from './server/headers.ts';
import { enforceRateLimit, extractClientIp } from './server/ratelimit.ts';
import { renderPageWithBrowser } from './server/renderer.ts';
import { captureWebsiteScreenshots } from './server/screenshots.ts';
import { fetchSitemapUrls, parseSitemapXml } from './server/sitemap.ts';
import {
  assertValidCronSecret,
  confirmSubscriptionByToken,
  createOrRenewSubscription,
  runScheduledReportsCron,
  unsubscribeByToken,
} from './server/subscriptions.ts';
import {
  auditLogQuerySchema,
  authLoginSchema,
  authRegisterSchema,
  authSetupSchema,
  competitorsRequestSchema,
  historyQuerySchema,
  parseOrThrow,
  renderRequestSchema,
  retentionRequestSchema,
  screenshotRequestSchema,
  sitemapRequestSchema,
  trendsQuerySchema,
} from './server/validation.ts';
import { SCORING_VERSION } from './src/types/audit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
// Only trust proxy headers when explicitly deployed behind a trusted edge proxy.
if (process.env.TRUSTED_PROXY === 'true' || process.env.VERCEL === '1') {
  app.set('trust proxy', 1);
}

app.use(express.json({ limit: '4mb' }));

// Global baseline security headers (frame-ancestors unrestricted for HTML preview frame)
app.use((req, res, next) => {
  applySecurityHeaders(res, {
    isApi: req.path.startsWith('/api'),
    isHttps: isHttpsRequest(req),
  });
  next();
});

// Strict allow-listed CORS for API routes
app.use('/api', (req, res, next) => {
  applyCorsHeaders(req, res, { allowMethods: 'GET, POST, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'PageLens API',
    scoringVersion: SCORING_VERSION,
    runtime: process.env.VERCEL === '1' ? 'vercel' : 'node',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasPageSpeedKey: Boolean(process.env.PAGESPEED_API_KEY?.trim()),
    storageBackend: getStorageBackendName(),
  });
});

// ---------------- Auth Endpoints ----------------

app.get('/api/auth/session', async (req, res) => {
  try {
    const status = await getAuthStatus(req);
    res.status(200).json(status);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    res.status(statusCode).json(body);
  }
});

app.post('/api/auth/setup', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    await enforceRateLimit('auth', clientIp, 'setup');
    const parsed = parseOrThrow(authSetupSchema, req.body ?? {});
    const { token, session } = await setupInitialOrgAdmin(parsed);
    res.status(201).json({
      token,
      session: {
        email: session.email,
        orgId: session.orgId,
        role: session.role,
        expiresAt: new Date(session.exp * 1000).toISOString(),
      },
    });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    res.status(statusCode).json(body);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    await enforceRateLimit('auth', clientIp, 'login');
    const parsed = parseOrThrow(authLoginSchema, req.body ?? {});
    const { token, session } = await loginWithCredentials(parsed);
    res.status(200).json({
      token,
      session: {
        email: session.email,
        orgId: session.orgId,
        role: session.role,
        expiresAt: new Date(session.exp * 1000).toISOString(),
      },
    });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    res.status(statusCode).json(body);
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    if (session) {
      revokeSession(session);
      await recordAuditEvent({
        orgId: session.orgId,
        actor: session.email,
        action: 'auth.logout',
      });
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    res.status(statusCode).json(body);
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const admin = await requireAdminSession(req);
    await enforceRateLimit('admin', clientIp, `org:${admin.orgId}`);
    const parsed = parseOrThrow(authRegisterSchema, req.body ?? {});
    const created = await registerOrgMember(admin, parsed);
    res.status(201).json({ member: created });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    res.status(statusCode).json(body);
  }
});

// ---------------- Core Grading Endpoints ----------------

app.post('/api/grade', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('grade', clientIp, session ? `org:${session.orgId}` : 'anon');
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const audit = await executeGradePipeline((req.body ?? {}) as Record<string, unknown>, session);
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

app.post('/api/render', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('render', clientIp, session ? `org:${session.orgId}` : 'anon');
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const parsed = parseOrThrow(renderRequestSchema, (req.body ?? {}) as Record<string, unknown>);
    const rendered = await renderPageWithBrowser(parsed.url);
    res.status(200).json(rendered);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/render] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/screenshots', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit(
      'screenshots',
      clientIp,
      session ? `org:${session.orgId}` : 'anon',
    );
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const parsed = parseOrThrow(
      screenshotRequestSchema,
      (req.body ?? {}) as Record<string, unknown>,
    );
    const result = await captureWebsiteScreenshots({
      url: parsed.url,
      viewports: parsed.viewports,
      format: parsed.format,
      includeGeminiSummary: parsed.includeGeminiSummary,
    });
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/screenshots] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/plagiarism', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('plagiarism', clientIp, session ? `org:${session.orgId}` : 'anon');
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const report = await executePlagiarismPipeline((req.body ?? {}) as Record<string, unknown>, session);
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

    const body = parseOrThrow(sitemapRequestSchema, req.body ?? {});
    const maxUrls = body.maxUrls ?? body.limit ?? 100;

    if (body.xml && body.xml.trim().length > 0) {
      const result = parseSitemapXml(body.xml, {
        maxUrls,
        source: body.source || 'Uploaded Sitemap',
      });
      res.status(200).json(result);
      return;
    }

    const result = await fetchSitemapUrls(body.url || '', maxUrls);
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

app.post('/api/competitors', async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('competitors', clientIp, session ? `org:${session.orgId}` : 'anon');
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const body = parseOrThrow(competitorsRequestSchema, (req.body ?? {}) as Record<string, unknown>);
    const result = await findCompetitorsForUrl(body);
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/competitors] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

// ---------------- Protected Org Endpoints (fail-closed 401) ----------------

app.get('/api/history', async (req, res) => {
  try {
    const session = await requireAuthSession(req);
    const query = parseOrThrow(historyQuerySchema, req.query ?? {});
    const result = await listAuditHistory({
      orgId: session.orgId,
      limit: query.limit,
      type: query.type,
      url: query.url || undefined,
    });
    res.status(200).json({ ...result, orgId: session.orgId });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/history] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.get('/api/trends', async (req, res) => {
  try {
    const session = await requireAuthSession(req);
    const query = parseOrThrow(trendsQuerySchema, req.query ?? {});
    const trends = await getTrendsForUrl(
      query.url,
      session.orgId,
      query.scoringVersion || SCORING_VERSION,
    );
    res.status(200).json(trends);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/trends] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/retention', async (req, res) => {
  try {
    const session = await requireAdminSession(req);
    const body = parseOrThrow(retentionRequestSchema, req.body ?? {});
    const result = await purgeExpiredAudits(session.orgId, body.retentionDays);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.email,
      action: 'retention.purge',
      metadata: {
        deletedCount: result.deletedCount,
        retentionDays: result.retentionDays,
      },
    });
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[POST /api/retention] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.get('/api/audit-log', async (req, res) => {
  try {
    const session = await requireAuthSession(req);
    const query = parseOrThrow(auditLogQuerySchema, req.query ?? {});
    const result = await listAuditLogs(session.orgId, query.limit);
    res.status(200).json({ ...result, orgId: session.orgId });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/audit-log] ${statusCode}:`, body.error);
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
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error('[GET /api/extension/zip]', body.error);
    res.status(statusCode).json(body);
  }
});

// ---------------- Email Monitoring & Cron Endpoints ----------------

app.post('/api/subscriptions', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit('auth', clientIp, 'subscribe');
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

    const result = await createOrRenewSubscription((req.body ?? {}) as Record<string, unknown>);
    res.status(201).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/subscriptions] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.post('/api/subscriptions/confirm', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    await enforceRateLimit('auth', clientIp, 'subscribe-confirm');

    const result = await confirmSubscriptionByToken((req.body ?? {}) as Record<string, unknown>);
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/subscriptions/confirm] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.get('/api/subscriptions/unsubscribe', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const target = token
    ? `/?view=subscribe&action=unsubscribe&token=${encodeURIComponent(token)}`
    : '/?view=subscribe';
  res.redirect(302, target);
});

app.post('/api/subscriptions/unsubscribe', async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    await enforceRateLimit('auth', clientIp, 'subscribe-unsub');

    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    const payload = queryToken
      ? { token: queryToken }
      : ((req.body ?? {}) as Record<string, unknown>);
    const result = await unsubscribeByToken(payload);
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/subscriptions/unsubscribe] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.all('/api/cron/reports', async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use GET or POST /api/cron/reports.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }
  try {
    assertValidCronSecret(req.headers.authorization);
    const hopRaw = typeof req.query.hop === 'string' ? Number(req.query.hop) : 0;
    const hop = Number.isFinite(hopRaw) && hopRaw >= 0 ? Math.floor(hopRaw) : 0;
    const summary = await runScheduledReportsCron({ hop });
    res.status(200).json(summary);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[${req.method} /api/cron/reports] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}`, code: 'NOT_FOUND' });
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
      console.error('[API ERROR]', req.method, req.path, body.error);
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
