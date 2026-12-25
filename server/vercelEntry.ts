import type { IncomingMessage, ServerResponse } from 'node:http';
import { executeGradePipeline, executePlagiarismPipeline } from './auditPipeline.ts';
import {
  getAuthStatus,
  getSessionFromRequest,
  loginWithCredentials,
  registerOrgMember,
  requireAdminSession,
  requireAuthSession,
  revokeSession,
  setupInitialOrgAdmin,
} from './auth.ts';
import {
  getStorageBackendName,
  getTrendsForUrl,
  listAuditHistory,
  listAuditLogs,
  purgeExpiredAudits,
  recordAuditEvent,
} from './db.ts';
import { badRequest, toHttpErrorResponse } from './errors.ts';
import { buildExtensionZipBuffer } from './extensionZip.ts';
import { findCompetitorsForUrl } from './competitors.ts';
import { applyCorsHeaders, applySecurityHeaders, isHttpsRequest } from './headers.ts';
import { enforceRateLimit, extractClientIp } from './ratelimit.ts';
import { renderPageWithBrowser } from './renderer.ts';
import { captureWebsiteScreenshots } from './screenshots.ts';
import { fetchSitemapUrls, parseSitemapXml } from './sitemap.ts';
import {
  assertValidCronSecret,
  confirmSubscriptionByToken,
  createOrRenewSubscription,
  runScheduledReportsCron,
  unsubscribeByToken,
} from './subscriptions.ts';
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
} from './validation.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

type ApiRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string; encrypted?: boolean };
};

type ApiResponse = ServerResponse & {
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => void;
  send?: (body: unknown) => void;
};

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function sendJson(res: ApiResponse, statusCode: number, body: unknown): void {
  const statusFn = res.status;
  const jsonFn = res.json;
  if (typeof statusFn === 'function' && typeof jsonFn === 'function') {
    const next = statusFn.call(res, statusCode);
    if (typeof next.json === 'function') {
      next.json(body);
      return;
    }
  }
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(payload);
}

function sendBuffer(res: ApiResponse, statusCode: number, buffer: Buffer): void {
  const statusFn = res.status;
  const sendFn = res.send;
  if (typeof statusFn === 'function' && typeof sendFn === 'function') {
    const next = statusFn.call(res, statusCode);
    if (typeof next.send === 'function') {
      next.send(buffer);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(buffer);
}

function endEmpty(res: ApiResponse, statusCode: number): void {
  if (typeof res.status === 'function') {
    res.status(statusCode).end();
    return;
  }
  res.statusCode = statusCode;
  res.end();
}

function readHeader(req: ApiRequest, name: string): string | undefined {
  const val = req.headers[name];
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val[0];
  return undefined;
}

function getQueryParam(
  req: ApiRequest,
  urlParams: URLSearchParams,
  key: string,
): string | undefined {
  const raw = req.query?.[key];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
  const fromUrl = urlParams.get(key);
  return fromUrl === null ? undefined : fromUrl;
}

function resolveApiRoute(req: ApiRequest): { pathname: string; urlParams: URLSearchParams } {
  const rawUrl = req.url || '/';
  const qIdx = rawUrl.indexOf('?');
  const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const urlParams = new URLSearchParams(qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '');

  const rewriteRoute = req.query?.__route ?? urlParams.get('__route');
  if (rewriteRoute) {
    const joined = Array.isArray(rewriteRoute) ? rewriteRoute.join('/') : rewriteRoute;
    const normalized = `/api/${joined.replace(/^\/+/, '').replace(/\/+$/, '')}`;
    return { pathname: normalized === '/api/' ? '/api' : normalized, urlParams };
  }

  const matchedPath = readHeader(req, 'x-matched-path');
  if (matchedPath && matchedPath.startsWith('/api/') && !matchedPath.startsWith('/api/index')) {
    return { pathname: matchedPath.replace(/\/+$/, '') || '/api', urlParams };
  }

  return { pathname: rawPath.replace(/\/+$/, '') || '/', urlParams };
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body || '{}');
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw badRequest('Request body must be valid JSON.', 'INVALID_JSON');
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const parsed = JSON.parse(req.body.toString('utf8') || '{}');
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw badRequest('Request body must be valid JSON.', 'INVALID_JSON');
      }
    }
    if (typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
  }

  if (req.readableEnded) {
    return {};
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(badRequest('Request body exceeds the 4 MB limit.', 'PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve());
    req.on('error', (err) => reject(err));
  });

  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw badRequest('Request body must be valid JSON.', 'INVALID_JSON');
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  applySecurityHeaders(res, { isApi: true, isHttps: isHttpsRequest(req) });
  applyCorsHeaders(req, res, { allowMethods: 'GET, POST, DELETE, OPTIONS' });

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    endEmpty(res, 204);
    return;
  }

  const { pathname, urlParams } = resolveApiRoute(req);

  try {
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'PageLens API',
        scoringVersion: SCORING_VERSION,
        runtime: process.env.VERCEL === '1' ? 'vercel' : 'node',
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
        hasPageSpeedKey: Boolean(process.env.PAGESPEED_API_KEY?.trim()),
        storageBackend: getStorageBackendName(),
      });
      return;
    }

    if (pathname === '/api/auth/session') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed. Use GET /api/auth/session.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const status = await getAuthStatus(req);
      sendJson(res, 200, status);
      return;
    }

    if (pathname === '/api/auth/setup') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/auth/setup.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit('auth', clientIp, 'setup');
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authSetupSchema, rawBody);
      const { token, session } = await setupInitialOrgAdmin(parsed);
      sendJson(res, 201, {
        token,
        session: {
          email: session.email,
          orgId: session.orgId,
          role: session.role,
          expiresAt: new Date(session.exp * 1000).toISOString(),
        },
      });
      return;
    }

    if (pathname === '/api/auth/login') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/auth/login.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit('auth', clientIp, 'login');
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authLoginSchema, rawBody);
      const { token, session } = await loginWithCredentials(parsed);
      sendJson(res, 200, {
        token,
        session: {
          email: session.email,
          orgId: session.orgId,
          role: session.role,
          expiresAt: new Date(session.exp * 1000).toISOString(),
        },
      });
      return;
    }

    if (pathname === '/api/auth/logout') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/auth/logout.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await getSessionFromRequest(req);
      if (session) {
        revokeSession(session);
        await recordAuditEvent({
          orgId: session.orgId,
          actor: session.email,
          action: 'auth.logout',
        });
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/auth/register') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/auth/register.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const admin = await requireAdminSession(req);
      await enforceRateLimit('admin', clientIp, `org:${admin.orgId}`);
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authRegisterSchema, rawBody);
      const created = await registerOrgMember(admin, parsed);
      sendJson(res, 201, { member: created });
      return;
    }

    if (pathname === '/api/grade') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/grade.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('grade', clientIp, session ? `org:${session.orgId}` : 'anon');
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const audit = await executeGradePipeline(rawBody, session);
      sendJson(res, 200, audit);
      return;
    }

    if (pathname === '/api/render') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/render.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('render', clientIp, session ? `org:${session.orgId}` : 'anon');
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(renderRequestSchema, rawBody);
      const rendered = await renderPageWithBrowser(parsed.url);
      sendJson(res, 200, rendered);
      return;
    }

    if (pathname === '/api/screenshots') {
      if (method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use POST /api/screenshots.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit(
        'screenshots',
        clientIp,
        session ? `org:${session.orgId}` : 'anon',
      );
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(screenshotRequestSchema, rawBody);
      const result = await captureWebsiteScreenshots({
        url: parsed.url,
        viewports: parsed.viewports,
        format: parsed.format,
        includeGeminiSummary: parsed.includeGeminiSummary,
      });
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/plagiarism') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/plagiarism.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('plagiarism', clientIp, session ? `org:${session.orgId}` : 'anon');
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const report = await executePlagiarismPipeline(rawBody, session);
      sendJson(res, 200, report);
      return;
    }

    if (pathname === '/api/sitemap') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/sitemap.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('sitemap', clientIp);
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(sitemapRequestSchema, rawBody);
      const maxUrls = body.maxUrls ?? body.limit ?? 100;

      if (body.xml && body.xml.trim().length > 0) {
        const result = parseSitemapXml(body.xml, {
          maxUrls,
          source: body.source || 'Uploaded Sitemap',
        });
        sendJson(res, 200, result);
        return;
      }

      const result = await fetchSitemapUrls(body.url || '', maxUrls);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/competitors') {
      if (method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use POST /api/competitors.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('competitors', clientIp, session ? `org:${session.orgId}` : 'anon');
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(competitorsRequestSchema, rawBody);
      const result = await findCompetitorsForUrl(body);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/history') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed. Use GET /api/history.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(historyQuerySchema, {
        limit: getQueryParam(req, urlParams, 'limit'),
        type: getQueryParam(req, urlParams, 'type'),
        url: getQueryParam(req, urlParams, 'url'),
      });
      const result = await listAuditHistory({
        orgId: session.orgId,
        limit: query.limit,
        type: query.type,
        url: query.url || undefined,
      });
      sendJson(res, 200, { ...result, orgId: session.orgId });
      return;
    }

    if (pathname === '/api/trends') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed. Use GET /api/trends.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(trendsQuerySchema, {
        url: getQueryParam(req, urlParams, 'url'),
        scoringVersion: getQueryParam(req, urlParams, 'scoringVersion'),
      });
      const trends = await getTrendsForUrl(
        query.url,
        session.orgId,
        query.scoringVersion || SCORING_VERSION,
      );
      sendJson(res, 200, trends);
      return;
    }

    if (pathname === '/api/retention') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed. Use POST /api/retention.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await requireAdminSession(req);
      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(retentionRequestSchema, rawBody);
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
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/audit-log') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed. Use GET /api/audit-log.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(auditLogQuerySchema, {
        limit: getQueryParam(req, urlParams, 'limit'),
      });
      const result = await listAuditLogs(session.orgId, query.limit);
      sendJson(res, 200, { ...result, orgId: session.orgId });
      return;
    }

    if (pathname === '/api/extension/zip') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed. Use GET /api/extension/zip.', code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const storeParam = getQueryParam(req, urlParams, 'store');
      const storeOnly = storeParam === '1' || storeParam === 'true';

      const envAppUrl = process.env.APP_URL?.trim();
      const proto = readHeader(req, 'x-forwarded-proto')?.split(',')[0] || 'https';
      const host = readHeader(req, 'x-forwarded-host') || readHeader(req, 'host') || 'localhost:3000';
      const derivedOrigin =
        envAppUrl && /^https?:\/\//i.test(envAppUrl) ? envAppUrl : `${proto}://${host}`;

      const zipBuffer = await buildExtensionZipBuffer(derivedOrigin, storeOnly);
      const filename = storeOnly ? 'pagelens-webstore.zip' : 'pagelens-extension.zip';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(zipBuffer.length));
      sendBuffer(res, 200, zipBuffer);
      return;
    }

    if (pathname === '/api/subscriptions') {
      if (method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use POST /api/subscriptions.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit('auth', clientIp, 'subscribe');
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

      const rawBody = await readJsonBody(req);
      const result = await createOrRenewSubscription(rawBody);
      sendJson(res, 201, result);
      return;
    }

    if (pathname === '/api/subscriptions/confirm') {
      if (method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use POST /api/subscriptions/confirm.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit('auth', clientIp, 'subscribe-confirm');

      const rawBody = await readJsonBody(req);
      const result = await confirmSubscriptionByToken(rawBody);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/subscriptions/unsubscribe') {
      if (method === 'GET') {
        const token = getQueryParam(req, urlParams, 'token') || '';
        const target = token
          ? `/?view=subscribe&action=unsubscribe&token=${encodeURIComponent(token)}`
          : '/?view=subscribe';
        res.statusCode = 302;
        res.setHeader('Location', target);
        res.end();
        return;
      }
      if (method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use POST /api/subscriptions/unsubscribe.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit('auth', clientIp, 'subscribe-unsub');

      const queryToken = getQueryParam(req, urlParams, 'token');
      const payload = queryToken ? { token: queryToken } : await readJsonBody(req);
      const result = await unsubscribeByToken(payload);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/cron/reports') {
      if (method !== 'GET' && method !== 'POST') {
        sendJson(res, 405, {
          error: 'Method not allowed. Use GET or POST /api/cron/reports.',
          code: 'METHOD_NOT_ALLOWED',
        });
        return;
      }
      assertValidCronSecret(readHeader(req, 'authorization'));
      const hopParam = getQueryParam(req, urlParams, 'hop');
      const hopRaw = hopParam ? Number(hopParam) : 0;
      const hop = Number.isFinite(hopRaw) && hopRaw >= 0 ? Math.floor(hopRaw) : 0;
      const summary = await runScheduledReportsCron({ hop });
      sendJson(res, 200, summary);
      return;
    }

    sendJson(res, 404, {
      error: `API endpoint not found: ${method} ${pathname}`,
      code: 'NOT_FOUND',
    });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === 'number') {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    console.error(`[${method} ${pathname}] ${statusCode}:`, body.error);
    sendJson(res, statusCode, body);
  }
}
