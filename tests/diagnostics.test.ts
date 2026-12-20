import { describe, expect, it } from 'vitest';
import { extractPageMetrics } from '../server/analyzer.ts';
import { buildTechnicalDiagnostics } from '../server/diagnostics.ts';
import { runPassiveSecurityAudit } from '../server/securityAudit.ts';

const SAMPLE_VULNERABLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Test Diagnostics Page</title>
  <script src="https://cdn.example.com/jquery-2.2.4.min.js"></script>
  <script src="http://insecure.example.com/tracker.js"></script>
</head>
<body>
  <main>
    <h1>Demo Heading</h1>
    <p>This is a sample paragraph with enough words for rendering diagnostics and passive security analysis across PageLens reports.</p>
    <img src="/hero.jpg" alt="Hero image" />
    <img src="/card.jpg" width="600" height="400" alt="Card image" />
    <form action="http://example.com/submit"><input type="text" aria-label="Email" /></form>
    <a href="https://external.example.com" target="_blank">External link</a>
    <button onclick="alert('hi')">Click me</button>
    <canvas width="400" height="200"></canvas>
    <script>const x = document.write('test');</script>
  </main>
</body>
</html>`;

describe('runPassiveSecurityAudit', () => {
  it('flags missing security headers, cookie flags, mixed content, SRI, outdated jQuery, and never echoes cookie values', () => {
    const secretCookie = 'session=SUPER_SECRET_TOKEN_XYZ_999';
    const report = runPassiveSecurityAudit({
      html: SAMPLE_VULNERABLE_HTML,
      targetUrl: 'https://demo.example.com/',
      inputMode: 'url',
      responseHeaders: {
        'x-powered-by': 'Express/4.18.2',
      },
      setCookies: [secretCookie],
    });

    expect(report.source).toBe('headers+html');
    const ids = report.vulnerabilities.map((v) => v.id);
    expect(ids).toContain('missing-hsts');
    expect(ids).toContain('missing-csp');
    expect(ids).toContain('missing-xcto');
    expect(ids).toContain('mixed-content');
    expect(ids).toContain('missing-sri');
    expect(ids).toContain('tabnabbing-blank-links');
    expect(ids).toContain('insecure-form-action');
    expect(ids).toContain('inline-event-handlers');
    expect(ids).toContain('risky-dom-sinks');
    expect(ids).toContain('server-version-disclosure');
    expect(ids).toContain('cookie-flags-incomplete');
    expect(ids).toContain('outdated-lib-jquery');

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('SUPER_SECRET_TOKEN_XYZ_999');
  });

  it('scores hardened HTTPS headers cleanly with low risk', () => {
    const hardenedHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clean</title></head><body><main><h1>Clean Site</h1><p>No external unpinned scripts, no inline handlers, HTTPS enforced.</p></main></body></html>`;
    const report = runPassiveSecurityAudit({
      html: hardenedHtml,
      targetUrl: 'https://clean.example.com/',
      inputMode: 'url',
      responseHeaders: {
        'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
        'content-security-policy': "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'permissions-policy': 'camera=(), microphone=()',
        'cross-origin-opener-policy': 'same-origin',
      },
      setCookies: ['sid=abc; Secure; HttpOnly; SameSite=Lax'],
    });

    expect(report.score).toBe(100);
    expect(report.riskLevel).toBe('Low');
    expect(report.vulnerabilities).toHaveLength(0);
  });
});

describe('buildTechnicalDiagnostics', () => {
  it('computes rendering speed, rendering quality, RAM breakdown, and uses measured JS heap when provided', () => {
    const metrics = extractPageMetrics(SAMPLE_VULNERABLE_HTML, 180, 200, 'Test Diagnostics Page', 'https://demo.example.com/');
    const diagnostics = buildTechnicalDiagnostics({
      html: SAMPLE_VULNERABLE_HTML,
      inputMode: 'url',
      targetUrl: 'https://demo.example.com/',
      metrics,
      renderedMetrics: {
        fontFamilies: ['DM Sans', 'Fraunces'],
        fontSizesPx: [14, 16, 32],
        bodyFontSizePx: 16,
        paletteHexCount: 8,
        paletteSample: ['#141312', '#F8F7F4'],
        spacingValuesPx: [8, 16, 24],
        spacingOnGridRatio: 1,
        smallTapTargets: 0,
        totalTapTargets: 2,
        lowContrastNodes: 0,
        minContrastRatio: 9.2,
        viewportWidth: 1440,
        runtimeTiming: {
          ttfbMs: 95,
          fcpMs: 640,
          lcpMs: 1120,
          cls: 0.02,
          fpsEstimate: 60,
          avgFrameMs: 16.6,
          p95FrameMs: 17.8,
          droppedFrames: 0,
          frameSamplesMs: [16.5, 16.7, 16.6, 17.2],
        },
        memoryTelemetry: {
          usedJsHeapMb: 28.4,
          totalJsHeapMb: 42.0,
          jsHeapLimitMb: 2048,
          canvasCount: 1,
          iframeCount: 0,
          svgCount: 0,
          source: 'chromium-performance-memory',
        },
      },
    });

    expect(diagnostics.renderingSpeed.fpsEstimate).toBe(60);
    expect(diagnostics.renderingSpeed.renderBlockingScripts).toBe(2);
    expect(diagnostics.renderingQuality.source).toBe('measured');
    expect(diagnostics.renderingQuality.assetStats.imagesWithDimensions).toBe(1);
    expect(diagnostics.renderingQuality.assetStats.totalImages).toBe(2);
    expect(diagnostics.memory.source).toBe('measured-heap');
    expect(diagnostics.memory.usedJsHeapMb).toBe(28.4);
    expect(diagnostics.memory.breakdown.length).toBe(5);
    const totalShare = diagnostics.memory.breakdown.reduce((sum, s) => sum + s.sharePct, 0);
    expect(totalShare).toBeGreaterThanOrEqual(98);
    expect(totalShare).toBeLessThanOrEqual(102);
  });
});
