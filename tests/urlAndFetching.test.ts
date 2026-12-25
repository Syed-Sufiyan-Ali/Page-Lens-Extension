import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractPageMetrics } from '../server/analyzer.ts';
import { buildTechnicalDiagnostics } from '../server/diagnostics.ts';
import { toHttpErrorResponse } from '../server/errors.ts';
import JSZip from 'jszip';
import { buildExtensionZipBuffer } from '../server/extensionZip.ts';
import { runPlagiarismAuditWithGemini, runWebsiteAuditWithGemini } from '../server/gemini.ts';
import { computeAllDeterministicScores } from '../server/scoring.ts';
import { buildHttpErrorMessage, decodeResponseBody } from '../server/security.ts';
import { parseSitemapXml } from '../server/sitemap.ts';
import { renderPageWithBrowser } from '../server/renderer.ts';
import {
  gradeRequestSchema,
  parseOrThrow,
  renderRequestSchema,
  sitemapRequestSchema,
  trendsQuerySchema,
} from '../server/validation.ts';
import {
  normalizeAuditHistoryKey,
  normalizeUrlInput,
  parseNormalizedUrl,
} from '../src/lib/urlUtils.ts';

describe('URL normalization & schema preprocessing', () => {
  it('cleans quotes, scheme typos, trailing dots, hashes, and bare domains', () => {
    expect(normalizeUrlInput('  "https://example.com"  ')).toBe('https://example.com/');
    expect(normalizeUrlInput('“https://Example.COM.”')).toBe('https://example.com/');
    expect(normalizeUrlInput('http:/example.com/path#section')).toBe('http://example.com/path');
    expect(normalizeUrlInput('https:\\\\example.com/docs/intro')).toBe(
      'https://example.com/docs/intro',
    );
    expect(normalizeUrlInput('https://https://example.com/app')).toBe('https://example.com/app');
    expect(normalizeUrlInput('example.com/pricing?plan=pro')).toBe(
      'https://example.com/pricing?plan=pro',
    );
    expect(normalizeUrlInput('HTTPS://EXAMPLE.COM:8443/api v2')).toBe(
      'https://example.com:8443/api%20v2',
    );
  });

  it('tracks explicitScheme and rejects non-HTTP(S) schemes without breaking ports', () => {
    expect(parseNormalizedUrl('example.com')?.explicitScheme).toBe(false);
    expect(parseNormalizedUrl('http://example.com')?.explicitScheme).toBe(true);
    expect(parseNormalizedUrl('example.com:8080/health')?.normalized).toBe(
      'https://example.com:8080/health',
    );
    expect(normalizeUrlInput('ftp://example.com/file')).toBeNull();
    expect(normalizeUrlInput('javascript:alert(1)')).toBeNull();
    expect(normalizeUrlInput('mailto:test@example.com')).toBeNull();
  });

  it('groups history URLs consistently across scheme/www/trailing-slash/hash differences', () => {
    const k1 = normalizeAuditHistoryKey('https://www.Example.com/blog/#top');
    const k2 = normalizeAuditHistoryKey('https://example.com/blog');
    expect(k1).toBe('https://example.com/blog');
    expect(k1).toBe(k2);
  });

  it('accepts messy valid URLs inside grade, sitemap, and trends validation schemas', () => {
    const grade = parseOrThrow(gradeRequestSchema, {
      mode: 'url',
      url: '  "http:/example.com.#hero"  ',
    });
    expect(grade.url).toBe('http://example.com/');

    const sitemap = parseOrThrow(sitemapRequestSchema, {
      url: 'example.com',
    });
    expect(sitemap.url).toBe('https://example.com/');

    const trends = parseOrThrow(trendsQuerySchema, {
      url: 'https://Example.com/page/',
    });
    expect(trends.url).toBe('https://example.com/page/');
  });
});

describe('HTTP decompression & body error mapping', () => {
  it('decompresses gzip, brotli, deflate, and magic-byte gzip payloads cleanly', () => {
    const sample = '<!doctype html><html lang="en"><head><title>Compressed Café</title></head><body><h1>Hello</h1></body></html>';
    const rawBuf = Buffer.from(sample, 'utf8');

    expect(
      decodeResponseBody(zlib.gzipSync(rawBuf), 'gzip', 'text/html; charset=utf-8', 2_000_000),
    ).toBe(sample);
    expect(
      decodeResponseBody(
        zlib.brotliCompressSync(rawBuf),
        'br',
        'text/html; charset=utf-8',
        2_000_000,
      ),
    ).toBe(sample);
    expect(
      decodeResponseBody(zlib.deflateSync(rawBuf), 'deflate', 'text/html', 2_000_000),
    ).toBe(sample);
    expect(decodeResponseBody(zlib.gzipSync(rawBuf), '', 'text/html', 2_000_000)).toBe(sample);
  });

  it('maps malformed JSON and oversized payloads to 400/413 instead of 500', () => {
    const parseErr = Object.assign(new SyntaxError('Unexpected token'), {
      status: 400,
      type: 'entity.parse.failed',
    });
    const res400 = toHttpErrorResponse(parseErr);
    expect(res400.statusCode).toBe(400);
    expect(res400.body.code).toBe('INVALID_JSON');

    const sizeErr = Object.assign(new Error('request entity too large'), {
      status: 413,
      type: 'entity.too.large',
    });
    const res413 = toHttpErrorResponse(sizeErr);
    expect(res413.statusCode).toBe(413);
    expect(res413.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('HTML extraction & deterministic scoring accuracy', () => {
  it('handles case-insensitive metadata, SVG icon labels, <head> title priority, and eager hero images', () => {
    const html = `<!doctype html>
      <html lang="en">
      <head>
        <TITLE>PageLens Accuracy Verification Page</TITLE>
        <META NAME="Description" CONTENT="Comprehensive semantic HTML page verifying case-insensitive metadata extraction, accessible SVG icon buttons, and eager LCP hero image handling.">
        <meta name="VIEWPORT" content="width=device-width, initial-scale=1">
        <LINK REL="Canonical" HREF="https://example.com/accuracy">
        <meta property="OG:Title" content="PageLens Accuracy">
        <link rel="StyleSheet" href="/app.css">
      </head>
      <body>
        <header><nav><a href="#content">Skip to content</a><button><svg><title>Open Menu</title></svg></button></nav></header>
        <main id="content">
          <h1>Accurate Page Scoring</h1>
          <img src="/hero.webp" alt="Hero preview" width="1200" height="600" />
          <img src="/card1.webp" alt="Feature one" loading="lazy" width="400" height="300" />
          <img src="/card2.webp" alt="Feature two" loading="lazy" width="400" height="300" />
          <p>Substantive editorial copy describing how deterministic website diagnostics evaluate performance, accessibility, structure, and originality cleanly.</p>
        </main>
        <footer><p>Footer note</p></footer>
      </body>
      </html>`;

    const metrics = extractPageMetrics(html, 150, 200, 'Fallback', 'https://example.com/accuracy');
    expect(metrics.title).toBe('PageLens Accuracy Verification Page');
    expect(metrics.metaDescription).toContain('Comprehensive semantic HTML');
    expect(metrics.hasViewport).toBe(true);
    expect(metrics.hasCanonical).toBe(true);
    expect(metrics.hasOpenGraph).toBe(true);
    expect(metrics.stylesheetCount).toBe(1);
    expect(metrics.emptyInteractiveCount).toBe(0);

    const scores = computeAllDeterministicScores({ metrics });
    const lazyCheck = scores.pillars.performance.checks.find((c) => c.id === 'est-lazy-images');
    expect(lazyCheck?.status).toBe('pass');
    expect(scores.pillars.practicality.score).toBeGreaterThanOrEqual(85);

    const diag = buildTechnicalDiagnostics({
      html,
      inputMode: 'html',
      targetUrl: 'https://example.com/accuracy',
      metrics,
    });
    expect(Number.isFinite(diag.renderingSpeed.score)).toBe(true);
    expect(Number.isFinite(diag.renderingQuality.score)).toBe(true);
    expect(Number.isFinite(diag.memory.score)).toBe(true);
  });

  it('normalizes <loc> URLs in sitemap parsing', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://example.com/docs/#intro</loc></url>
        <url><loc>https://example.com/logo.png</loc></url>
      </urlset>`;
    const parsed = parseSitemapXml(xml);
    expect(parsed.urls).toEqual(['https://example.com/docs/']);
  });

  it('completes audit and originality pipelines cleanly with deterministic commentary when GEMINI_API_KEY is absent', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const html = `<!doctype html><html lang="en"><head><title>Fallback Audit Test</title></head><body><main><h1>Fallback Audit Test</h1><p>This sample paragraph explains deterministic scoring cleanly when AI commentary is unavailable.</p></main></body></html>`;
      const metrics = extractPageMetrics(html, 80, 200, 'Fallback', 'https://example.com');

      const audit = await runWebsiteAuditWithGemini({
        inputMode: 'html',
        targetUrl: 'https://example.com',
        metrics,
        htmlSnippet: html,
      });
      expect(audit.overallScore).toBeGreaterThan(0);
      expect(audit.pillars.performance.checks.length).toBeGreaterThan(0);
      expect(audit.quickWins.length).toBeGreaterThan(0);
      expect(audit.originality.sentences.length).toBeGreaterThan(0);
      for (const pillar of Object.values(audit.pillars)) {
        expect(pillar.findings.length).toBeGreaterThan(0);
      }

      const headlineOnlyHtml = `<!doctype html><html lang="en"><head><title>Portal</title></head><body><main><h1>Top Hacker Stories Today</h1><p>Open source PostgreSQL vacuum planner visual inspector guide</p></main></body></html>`;
      const headlineMetrics = extractPageMetrics(headlineOnlyHtml, 60, 200, 'Portal', 'https://example.com');
      const headlineAudit = await runWebsiteAuditWithGemini({
        inputMode: 'html',
        targetUrl: 'https://example.com',
        metrics: headlineMetrics,
        htmlSnippet: headlineOnlyHtml,
      });
      expect(headlineAudit.originality.sentences.length).toBeGreaterThan(0);

      const longSample =
        'This sample paragraph explains deterministic scoring cleanly when AI commentary is unavailable across audited web pages. Another clear sentence demonstrates natural editorial phrasing while keeping sentence length varied across practical engineering documentation and customer release notes.';
      const plag = await runPlagiarismAuditWithGemini({
        text: longSample,
        stats: {
          wordCount: 38,
          avgSentenceLength: 19,
          burstinessRatio: 48,
          lexicalDiversity: 85,
          lexicalDiversityMethod: 'MATTR-100',
          clicheHits: [],
          repeatedPhrases: [],
          sentences: [
            'This sample paragraph explains deterministic scoring cleanly when AI commentary is unavailable across audited web pages.',
          ],
        },
      });
      expect(plag.commentarySource).toBe('fallback');
      expect(plag.originalityScore).not.toBeNull();
      expect(plag.originalityScore!).toBeGreaterThan(0);
      expect(plag.signals.length).toBeGreaterThan(0);
      expect(plag.sentences.length).toBeGreaterThan(0);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('reports clear Vercel DEPLOYMENT_NOT_FOUND diagnostics and clears stale state in extension zip', async () => {
    const msgHeader = buildHttpErrorMessage(404, { 'x-vercel-error': 'DEPLOYMENT_NOT_FOUND' }, '');
    expect(msgHeader).toContain('DEPLOYMENT_NOT_FOUND');

    const msgBody = buildHttpErrorMessage(
      404,
      {},
      '<html><body>404: NOT_FOUND Code: DEPLOYMENT_NOT_FOUND</body></html>',
    );
    expect(msgBody).toContain('DEPLOYMENT_NOT_FOUND');

    const zipBuf = await buildExtensionZipBuffer('https://pagelens.example.com');
    const loaded = await JSZip.loadAsync(zipBuf);
    const panelJs = await loaded.file('panel.js')?.async('string');
    const contentJs = await loaded.file('content.js')?.async('string');

    expect(panelJs).toBeTruthy();
    expect(panelJs).toContain("gradeRoot.textContent = ''");
    expect(panelJs).toContain("origRoot.textContent = ''");
    expect(panelJs).toContain('tabs.onActivated');

    expect(contentJs).toBeTruthy();
    expect(contentJs).toContain('260000');
    expect(contentJs).toContain('captureRedactedHtml');
  });

  it('enforces explicit permission and public-host SSRF checks on browser render requests', async () => {
    expect(() =>
      parseOrThrow(renderRequestSchema, { url: 'https://bbs-utech.vercel.app/' }),
    ).toThrow(/permission/i);

    expect(() =>
      parseOrThrow(renderRequestSchema, {
        url: 'https://bbs-utech.vercel.app/',
        permissionGranted: false,
      }),
    ).toThrow(/permission/i);

    expect(() =>
      parseOrThrow(renderRequestSchema, {
        url: 'http://127.0.0.1:3000/',
        permissionGranted: true,
      }),
    ).toThrow(/public http or https/i);

    const parsed = parseOrThrow(renderRequestSchema, {
      url: 'bbs-utech.vercel.app',
      permissionGranted: true,
    });
    expect(parsed.url).toBe('https://bbs-utech.vercel.app/');
    expect(parsed.permissionGranted).toBe(true);

    await expect(
      renderPageWithBrowser('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow(/private/i);
  });

  it('validates competitor URLs cleanly, blocks SSRF targets, and deduplicates/excludes same-site domains', async () => {
    const { competitorsRequestSchema } = await import('../server/validation.ts');
    const { cleanCompetitorCandidateUrl, isDirectoryOrAggregatorHost, isSameSiteDomain } = await import(
      '../server/competitors.ts'
    );

    expect(() => parseOrThrow(competitorsRequestSchema, { url: 'http://127.0.0.1:8080/' })).toThrow(
      /public http or https/i,
    );
    expect(() => parseOrThrow(competitorsRequestSchema, { url: 'http://localhost:3000/' })).toThrow(
      /public http or https/i,
    );

    const parsed = parseOrThrow(competitorsRequestSchema, {
      url: 'devx-sufiyan.vercel.app',
      nicheHint: 'developer portfolio',
    });
    expect(parsed.url).toBe('https://devx-sufiyan.vercel.app/');
    expect(parsed.nicheHint).toBe('developer portfolio');

    expect(isSameSiteDomain('www.linear.app', 'linear.app')).toBe(true);
    expect(isSameSiteDomain('docs.linear.app', 'linear.app')).toBe(true);
    expect(isSameSiteDomain('other-portfolio.vercel.app', 'devx-sufiyan.vercel.app')).toBe(false);

    expect(isDirectoryOrAggregatorHost('www.g2.com')).toBe(true);
    expect(isDirectoryOrAggregatorHost('jira.atlassian.com')).toBe(false);

    expect(cleanCompetitorCandidateUrl('https://linear.app/features?utm_source=test', 'linear.app')).toBeNull();
    const cleaned = cleanCompetitorCandidateUrl(
      'https://shortcut.com/?utm_source=google&ref=search',
      'linear.app',
    );
    expect(cleaned).toEqual({
      url: 'https://shortcut.com/',
      domain: 'shortcut.com',
    });
  });
});


