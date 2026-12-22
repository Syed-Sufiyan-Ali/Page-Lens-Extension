import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getAuthStatus,
  loginWithCredentials,
  registerOrgMember,
  requireAdminSession,
  requireAuthSession,
  revokeSession,
  setupInitialOrgAdmin,
} from '../server/auth.ts';
import {
  _resetDbMemoryForTests,
  listAuditHistory,
  listAuditLogs,
  purgeExpiredAudits,
  recordAuditEvent,
  saveAuditRecord,
} from '../server/db.ts';
import { AppHttpError, toHttpErrorResponse } from '../server/errors.ts';
import { buildExtensionZipBuffer } from '../server/extensionZip.ts';
import { PLAGIARISM_SCHEMA, WEBSITE_AUDIT_SCHEMA } from '../server/gemini.ts';
import { applyCorsHeaders, applySecurityHeaders } from '../server/headers.ts';
import { _resetRateLimitMemoryForTests, enforceRateLimit, extractClientIp } from '../server/ratelimit.ts';
import { redactSensitiveHtml, redactSensitiveText, redactUrlSecrets } from '../server/redact.ts';
import { assertSafeExternalUrl, isBlockedIp } from '../server/security.ts';
import { gradeRequestSchema, parseOrThrow, trendsQuerySchema } from '../server/validation.ts';
import type { OriginalityOnlyRecord } from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

function findNumericSchemaFields(node: unknown, path = 'root'): string[] {
  if (!node || typeof node !== 'object') return [];
  const obj = node as Record<string, unknown>;
  const hits: string[] = [];
  if (obj.type === 'number' || obj.type === 'integer') {
    hits.push(`${path} (type=${String(obj.type)})`);
  }
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object') {
      hits.push(...findNumericSchemaFields(value, `${path}.${key}`));
    }
  }
  return hits;
}

function makeSampleOriginalityRecord(id: string, createdAt: string, url = 'https://example.com'): OriginalityOnlyRecord {
  return {
    id,
    type: 'originality',
    scoringVersion: SCORING_VERSION,
    createdAt,
    targetUrl: url,
    title: `Scan ${id}`,
    source: 'web',
    originality: {
      id: `orig-${id}`,
      createdAt,
      sourceLabel: `Scan ${id}`,
      sourceUrl: url,
      wordCount: 120,
      originalityScore: 84,
      aiProbability: 16,
      verdict: 'Likely Human',
      summary: 'Sample summary.',
      burstinessScore: 62,
      lexicalDiversity: 66,
      lexicalDiversityMethod: 'MATTR-100',
      repeatedPhraseCount: 0,
      clicheHits: [],
      webMatches: [],
      searchProvider: 'none',
      droppedUnverifiedSentences: 0,
      disclaimer: 'Heuristic estimate.',
      signals: [],
      sentences: [],
      rawTextPreview: 'Sample text preview.',
    },
  };
}

describe('Phase 1: SSRF, DNS-rebinding guards & rate limit IP trust', () => {
  it('blocks private, loopback, link-local, metadata, and hex-mapped IPv6 addresses', () => {
    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.0.0.5')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true);
    expect(isBlockedIp('192.168.1.1')).toBe(true);
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('::ffff:7f00:1')).toBe(true);
    expect(isBlockedIp('93.184.216.34')).toBe(false);
  });

  it('rejects localhost, internal hostnames, non-HTTP schemes, and embedded creds', async () => {
    await expect(assertSafeExternalUrl('http://localhost:3000')).rejects.toThrow();
    await expect(assertSafeExternalUrl('http://metadata.google.internal')).rejects.toThrow();
    await expect(assertSafeExternalUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(assertSafeExternalUrl('https://user:pass@93.184.216.34')).rejects.toThrow();

    const safe = await assertSafeExternalUrl('https://93.184.216.34');
    expect(safe.pinnedAddress).toBe('93.184.216.34');
    expect(safe.family).toBe(4);
  });

  it('ignores spoofed X-Forwarded-For headers when TRUSTED_PROXY is not enabled', () => {
    const prevProxy = process.env.TRUSTED_PROXY;
    const prevVercel = process.env.VERCEL;
    delete process.env.TRUSTED_PROXY;
    delete process.env.VERCEL;

    try {
      const ip = extractClientIp(
        { 'x-forwarded-for': '1.2.3.4, 5.6.7.8', 'x-real-ip': '9.9.9.9' },
        '203.0.113.10',
      );
      expect(ip).toBe('203.0.113.10');
    } finally {
      if (prevProxy !== undefined) process.env.TRUSTED_PROXY = prevProxy;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
    }
  });

  it('enforces per-bucket rate limits cleanly', async () => {
    _resetRateLimitMemoryForTests();
    for (let i = 0; i < 12; i++) {
      await enforceRateLimit('grade', '198.51.100.7');
    }
    await expect(enforceRateLimit('grade', '198.51.100.7')).rejects.toMatchObject({
      statusCode: 429,
      code: 'RATE_LIMITED',
    });
  });
});

describe('Phase 2: Authentication, revocation & per-org data isolation', () => {
  beforeEach(() => {
    _resetDbMemoryForTests();
    delete process.env.PAGELENS_ADMIN_EMAIL;
    delete process.env.PAGELENS_ADMIN_PASSWORD;
  });

  it('fails closed (401) without a bearer token and isolates org history & audit logs', async () => {
    await expect(requireAuthSession({ headers: {} })).rejects.toMatchObject({ statusCode: 401 });

    const statusBefore = await getAuthStatus({ headers: {} });
    expect(statusBefore.authenticated).toBe(false);

    const orgA = await setupInitialOrgAdmin({
      orgId: 'org-alpha',
      email: 'admin@alpha.test',
      password: 'StrongPassword#Alpha1',
    });

    // Second setup attempt must be locked (409)
    await expect(
      setupInitialOrgAdmin({
        orgId: 'org-evil',
        email: 'evil@attacker.test',
        password: 'StrongPassword#Evil1',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Non-admin member cannot call requireAdminSession (403)
    await registerOrgMember(orgA.session, {
      email: 'member@alpha.test',
      password: 'MemberPassword#Alpha1',
      role: 'member',
    });
    const memberLogin = await loginWithCredentials({
      email: 'member@alpha.test',
      password: 'MemberPassword#Alpha1',
    });
    await expect(
      requireAdminSession({ headers: { authorization: `Bearer ${memberLogin.token}` } }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Cross-org data isolation
    await saveAuditRecord(makeSampleOriginalityRecord('a1', new Date().toISOString()), 'org-alpha');
    await saveAuditRecord(makeSampleOriginalityRecord('b1', new Date().toISOString()), 'org-beta');
    await recordAuditEvent({ orgId: 'org-alpha', actor: 'admin@alpha.test', action: 'audit.created' });
    await recordAuditEvent({ orgId: 'org-beta', actor: 'admin@beta.test', action: 'audit.created' });

    const alphaHistory = await listAuditHistory({ orgId: 'org-alpha' });
    const betaHistory = await listAuditHistory({ orgId: 'org-beta' });
    expect(alphaHistory.items.map((i) => i.id)).toEqual(['a1']);
    expect(betaHistory.items.map((i) => i.id)).toEqual(['b1']);

    const alphaLogs = await listAuditLogs('org-alpha');
    expect(alphaLogs.items.every((l) => l.orgId === 'org-alpha')).toBe(true);

    // Logout revokes token immediately
    revokeSession(orgA.session);
    await expect(
      requireAuthSession({ headers: { authorization: `Bearer ${orgA.token}` } }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe('Phase 3: Schema validation, security headers & error scrubbing', () => {
  it('rejects malformed payloads with 400 VALIDATION_ERROR', () => {
    expect(() => parseOrThrow(gradeRequestSchema, { mode: 'url' })).toThrow(AppHttpError);
    expect(() => parseOrThrow(gradeRequestSchema, { mode: 'url', url: 'ftp://example.com' })).toThrow();
    expect(() => parseOrThrow(trendsQuerySchema, { url: '' })).toThrow();
  });

  it('scrubs secrets and omits stack traces in 500 error responses', () => {
    const leaky = new Error(
      'Failed calling Gemini with key AIzaSySecretExampleKey1234567890123 at /app/server/gemini.ts:55:12',
    );
    const formatted = toHttpErrorResponse(leaky);
    expect(formatted.statusCode).toBe(500);
    expect(JSON.stringify(formatted.body)).not.toContain('AIzaSy');
    expect(JSON.stringify(formatted.body)).not.toContain('stack');
    expect(JSON.stringify(formatted.body)).not.toContain('/app/server/gemini.ts');
  });

  it('applies strict CSP on API responses without framing HTML previews', () => {
    const apiHeaders: Record<string, string | number | readonly string[]> = {};
    applySecurityHeaders(
      { setHeader: (k, v) => { apiHeaders[k] = v; } },
      { isApi: true, isHttps: true },
    );
    expect(apiHeaders['X-Content-Type-Options']).toBe('nosniff');
    expect(apiHeaders['Content-Security-Policy']).toContain("default-src 'none'");
    expect(apiHeaders['Strict-Transport-Security']).toContain('max-age=31536000');

    const htmlHeaders: Record<string, string | number | readonly string[]> = {};
    applySecurityHeaders(
      { setHeader: (k, v) => { htmlHeaders[k] = v; } },
      { isApi: false, isHttps: true },
    );
    expect(htmlHeaders['X-Frame-Options']).toBeUndefined();
  });
});

describe('Phase 4: Redaction & retention auto-deletion', () => {
  beforeEach(() => _resetDbMemoryForTests());

  it('redacts emails, tokens, password inputs, and sensitive query parameters', () => {
    const raw =
      'Contact jane.doe@example.com using Bearer abcdefghijklmnop12345 and api_key=supersecretvalue99';
    const scrubbed = redactSensitiveText(raw);
    expect(scrubbed).not.toContain('jane.doe@example.com');
    expect(scrubbed).not.toContain('abcdefghijklmnop12345');
    expect(scrubbed).not.toContain('supersecretvalue99');

    const html = '<input type="password" value="Hunter2Secret!" /><meta name="csrf-token" content="tok123456" />';
    const scrubbedHtml = redactSensitiveHtml(html);
    expect(scrubbedHtml).not.toContain('Hunter2Secret!');
    expect(scrubbedHtml).not.toContain('tok123456');

    const safeUrl = redactUrlSecrets('https://example.com/page?token=abc123&tab=overview');
    expect(safeUrl).not.toContain('abc123');
    expect(safeUrl).toContain('tab=overview');
  });

  it('purges records older than the retention window automatically and on demand', async () => {
    const oldDate = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const midDate = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const freshDate = new Date().toISOString();

    await saveAuditRecord(makeSampleOriginalityRecord('old-1', oldDate), 'org-ret');
    await saveAuditRecord(makeSampleOriginalityRecord('mid-1', midDate), 'org-ret');
    await saveAuditRecord(makeSampleOriginalityRecord('new-1', freshDate), 'org-ret');

    // Default 90-day auto-retention should already have removed old-1
    const afterAuto = await listAuditHistory({ orgId: 'org-ret' });
    expect(afterAuto.items.map((r) => r.id).sort()).toEqual(['mid-1', 'new-1']);

    // Manual 30-day retention sweep should remove mid-1 while keeping new-1
    const purgeResult = await purgeExpiredAudits('org-ret', 30);
    expect(purgeResult.deletedCount).toBe(1);

    const remaining = await listAuditHistory({ orgId: 'org-ret' });
    expect(remaining.items.map((r) => r.id)).toEqual(['new-1']);
  });
});

describe('Phase 5: Chrome extension manifest & API origin allow-list', () => {
  it('omits <all_urls> host_permissions and embeds ALLOWED_API_ORIGINS allow-list', async () => {
    const zipBuf = await buildExtensionZipBuffer('https://pagelens.example.com', false);
    const zip = await JSZip.loadAsync(zipBuf);
    const manifestRaw = await zip.file('manifest.json')!.async('string');
    const manifest = JSON.parse(manifestRaw) as {
      host_permissions?: string[];
      optional_host_permissions?: string[];
    };
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeDefined();

    const panelJs = await zip.file('panel.js')!.async('string');
    expect(panelJs).toContain('ALLOWED_API_ORIGINS');
    expect(panelJs).toContain('https://pagelens.example.com');
    expect(panelJs).toContain('chrome.storage.session');
    expect(panelJs).toContain('safeReadJson');
  });

  it('allows valid chrome-extension origins without credentials while blocking arbitrary HTTPS origins', () => {
    const extHeaders: Record<string, string | number | readonly string[]> = {};
    applyCorsHeaders(
      { headers: { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' } },
      { setHeader: (k, v) => { extHeaders[k] = v; } },
      { allowCredentials: true },
    );
    expect(extHeaders['Access-Control-Allow-Origin']).toBe(
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    );
    expect(extHeaders['Access-Control-Allow-Credentials']).toBeUndefined();

    const evilHeaders: Record<string, string | number | readonly string[]> = {};
    applyCorsHeaders(
      { headers: { origin: 'https://evil.example.net' } },
      { setHeader: (k, v) => { evilHeaders[k] = v; } },
      { allowCredentials: true },
    );
    expect(evilHeaders['Access-Control-Allow-Origin']).toBeUndefined();
  });
});

describe('Phase 6: Scoring integrity (zero numeric model output)', () => {
  it('ensures neither Gemini JSON schema requests any integer or number field', () => {
    expect(findNumericSchemaFields(WEBSITE_AUDIT_SCHEMA)).toEqual([]);
    expect(findNumericSchemaFields(PLAGIARISM_SCHEMA)).toEqual([]);
  });
});
