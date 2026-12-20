import * as cheerio from 'cheerio';
import type {
  SecurityAuditReport,
  SecurityHeaderFinding,
  SecuritySeverity,
  SecurityVulnerability,
} from '../src/types/audit.ts';
import { scoreToGrade } from '../src/types/audit.ts';

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function parseSemver(raw: string): [number, number, number] | null {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(raw);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

function isVersionLessThan(
  actual: [number, number, number],
  target: [number, number, number],
): boolean {
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== target[i]) return actual[i] < target[i];
  }
  return false;
}

function getHostname(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isExternalAssetUrl(src: string, pageHost: string | null): boolean {
  if (!/^https?:\/\//i.test(src)) return false;
  if (!pageHost) return true;
  try {
    return new URL(src).hostname.toLowerCase() !== pageHost;
  } catch {
    return false;
  }
}

function sanitizeHeaderPreview(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 140);
}

/**
 * Purely passive defensive security posture analysis of HTTP response headers and HTML markup.
 * Performs zero active probing, fuzzing, or exploit generation, and never echoes raw cookie values.
 */
export function runPassiveSecurityAudit(params: {
  html: string;
  targetUrl?: string;
  responseHeaders?: Record<string, string>;
  setCookies?: string[];
  inputMode: 'url' | 'html' | 'copy';
}): SecurityAuditReport {
  const { html, targetUrl, inputMode } = params;
  const headersMap = params.responseHeaders ?? {};
  const hasHeaders = inputMode === 'url' && Object.keys(headersMap).length > 0;
  const setCookies = params.setCookies ?? [];
  const httpsEnabled = targetUrl ? /^https:\/\//i.test(targetUrl) : true;
  const pageHost = getHostname(targetUrl);

  const $ = cheerio.load(html);
  const headers: SecurityHeaderFinding[] = [];
  const vulnerabilities: SecurityVulnerability[] = [];

  const pushVuln = (v: SecurityVulnerability) => {
    if (!vulnerabilities.some((x) => x.id === v.id)) {
      vulnerabilities.push(v);
    }
  };

  // --- 1. Transport & HTTP Response Headers (URL mode only) ---
  if (hasHeaders) {
    // HTTPS check
    if (!httpsEnabled && targetUrl) {
      pushVuln({
        id: 'insecure-http-transport',
        title: 'Unencrypted HTTP transport',
        severity: 'high',
        category: 'Transport & Headers',
        reference: 'OWASP A02 / CWE-319',
        evidence: `Target responded over plain HTTP (${targetUrl.slice(0, 90)}).`,
        fix: 'Serve all pages over HTTPS with a valid TLS certificate and issue 301 redirects from HTTP to HTTPS.',
      });
    }

    // Strict-Transport-Security (HSTS)
    const hsts = headersMap['strict-transport-security'];
    if (!hsts) {
      headers.push({
        name: 'Strict-Transport-Security',
        present: false,
        status: httpsEnabled ? 'fail' : 'warn',
        value: 'Missing',
        recommendation:
          'Add Strict-Transport-Security: max-age=31536000; includeSubDomains; preload.',
      });
      pushVuln({
        id: 'missing-hsts',
        title: 'Missing HTTP Strict Transport Security (HSTS)',
        severity: 'medium',
        category: 'Transport & Headers',
        reference: 'OWASP A05 / CWE-523',
        evidence: 'Response did not include a Strict-Transport-Security header.',
        fix: 'Enable HSTS with at least a 6–12 month max-age so browsers enforce HTTPS on repeat visits.',
      });
    } else {
      const maxAgeMatch = /max-age\s*=\s*(\d+)/i.exec(hsts);
      const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : 0;
      const strong = maxAge >= 15_552_000;
      headers.push({
        name: 'Strict-Transport-Security',
        present: true,
        status: strong ? 'pass' : 'warn',
        value: sanitizeHeaderPreview(hsts),
        recommendation: strong
          ? 'HSTS enforces HTTPS cleanly.'
          : 'Increase max-age to at least 31536000 (1 year).',
      });
      if (!strong) {
        pushVuln({
          id: 'weak-hsts',
          title: 'Short HSTS max-age duration',
          severity: 'low',
          category: 'Transport & Headers',
          reference: 'OWASP A05 / CWE-523',
          evidence: `HSTS max-age is ${maxAge}s (< 180 days).`,
          fix: 'Extend max-age to 31536000 seconds and consider includeSubDomains.',
        });
      }
    }

    // Content-Security-Policy (CSP)
    const csp = headersMap['content-security-policy'];
    if (!csp) {
      headers.push({
        name: 'Content-Security-Policy',
        present: false,
        status: 'fail',
        value: 'Missing',
        recommendation:
          "Define a strict Content-Security-Policy restricting default-src, script-src, and frame-ancestors.",
      });
      pushVuln({
        id: 'missing-csp',
        title: 'Missing Content-Security-Policy (CSP)',
        severity: 'high',
        category: 'Transport & Headers',
        reference: 'OWASP A05 / CWE-693',
        evidence: 'No Content-Security-Policy header was returned by the server.',
        fix: "Roll out a CSP starting in Report-Only mode, restricting script-src to 'self' and trusted CDNs with nonces or hashes.",
      });
    } else {
      const hasUnsafeInline = /'unsafe-inline'/i.test(csp);
      const hasUnsafeEval = /'unsafe-eval'/i.test(csp);
      const hasWildcardScript = /script-src[^;]*\s\*/i.test(csp);
      const weakened = hasUnsafeInline || hasUnsafeEval || hasWildcardScript;
      headers.push({
        name: 'Content-Security-Policy',
        present: true,
        status: weakened ? 'warn' : 'pass',
        value: sanitizeHeaderPreview(csp),
        recommendation: weakened
          ? "Tighten script-src by removing 'unsafe-inline', 'unsafe-eval', and wildcard origins."
          : 'CSP header is configured without obvious unsafe script directives.',
      });
      if (hasUnsafeEval || hasWildcardScript) {
        pushVuln({
          id: 'weak-csp-script',
          title: 'Permissive Content-Security-Policy script directive',
          severity: 'medium',
          category: 'XSS & Script Surface',
          reference: 'OWASP A03 / CWE-693',
          evidence: hasUnsafeEval
            ? "CSP includes 'unsafe-eval', allowing dynamic code execution."
            : 'CSP script-src permits wildcard (*) origins.',
          fix: "Remove 'unsafe-eval' and wildcard sources from script-src; use nonces or SRI hashes instead.",
        });
      } else if (hasUnsafeInline) {
        pushVuln({
          id: 'csp-unsafe-inline',
          title: "CSP permits 'unsafe-inline'",
          severity: 'low',
          category: 'XSS & Script Surface',
          reference: 'OWASP A03 / CWE-79',
          evidence: "Content-Security-Policy includes 'unsafe-inline'.",
          fix: "Migrate inline scripts and styles to external files or cryptographic nonces where feasible.",
        });
      }
    }

    // X-Content-Type-Options
    const xcto = headersMap['x-content-type-options'];
    const xctoPass = xcto?.toLowerCase().includes('nosniff') ?? false;
    headers.push({
      name: 'X-Content-Type-Options',
      present: Boolean(xcto),
      status: xctoPass ? 'pass' : 'fail',
      value: xcto ? sanitizeHeaderPreview(xcto) : 'Missing',
      recommendation: xctoPass
        ? 'MIME-type sniffing protection is active.'
        : 'Set X-Content-Type-Options: nosniff on all responses.',
    });
    if (!xctoPass) {
      pushVuln({
        id: 'missing-xcto',
        title: 'Missing X-Content-Type-Options: nosniff',
        severity: 'low',
        category: 'Transport & Headers',
        reference: 'OWASP A05 / CWE-16',
        evidence: xcto ? `Unexpected value "${sanitizeHeaderPreview(xcto)}".` : 'Header not present.',
        fix: 'Configure your server or CDN to send X-Content-Type-Options: nosniff.',
      });
    }

    // Clickjacking protection (X-Frame-Options or CSP frame-ancestors)
    const xfo = headersMap['x-frame-options'];
    const hasFrameAncestors = Boolean(csp && /frame-ancestors/i.test(csp));
    const frameOk = Boolean(xfo) || hasFrameAncestors;
    headers.push({
      name: 'X-Frame-Options / frame-ancestors',
      present: frameOk,
      status: frameOk ? 'pass' : 'warn',
      value: xfo ? sanitizeHeaderPreview(xfo) : hasFrameAncestors ? 'Covered by CSP frame-ancestors' : 'Missing',
      recommendation: frameOk
        ? 'Clickjacking framing protection is declared.'
        : "Add X-Frame-Options: DENY (or SAMEORIGIN) and CSP frame-ancestors 'self'.",
    });
    if (!frameOk) {
      pushVuln({
        id: 'missing-clickjacking-protection',
        title: 'No clickjacking framing protection',
        severity: 'medium',
        category: 'Transport & Headers',
        reference: 'OWASP A05 / CWE-1021',
        evidence: 'Neither X-Frame-Options nor CSP frame-ancestors was sent.',
        fix: "Set X-Frame-Options: SAMEORIGIN and add frame-ancestors 'self' (or 'none') to your CSP.",
      });
    }

    // Referrer-Policy
    const refPol = headersMap['referrer-policy'];
    const refOk =
      Boolean(refPol) &&
      !/^(unsafe-url|no-referrer-when-downgrade)$/i.test(refPol.trim());
    headers.push({
      name: 'Referrer-Policy',
      present: Boolean(refPol),
      status: refOk ? 'pass' : 'warn',
      value: refPol ? sanitizeHeaderPreview(refPol) : 'Missing',
      recommendation: refOk
        ? 'Referrer leakage is constrained.'
        : 'Set Referrer-Policy: strict-origin-when-cross-origin.',
    });

    // Permissions-Policy
    const permPol = headersMap['permissions-policy'];
    headers.push({
      name: 'Permissions-Policy',
      present: Boolean(permPol),
      status: permPol ? 'pass' : 'warn',
      value: permPol ? sanitizeHeaderPreview(permPol) : 'Missing',
      recommendation: permPol
        ? 'Browser feature permissions are explicitly bounded.'
        : 'Add Permissions-Policy to disable unused APIs like camera, microphone, and geolocation.',
    });

    // Cross-Origin-Opener-Policy
    const coop = headersMap['cross-origin-opener-policy'];
    headers.push({
      name: 'Cross-Origin-Opener-Policy',
      present: Boolean(coop),
      status: coop ? 'pass' : 'warn',
      value: coop ? sanitizeHeaderPreview(coop) : 'Missing',
      recommendation: coop
        ? 'Cross-origin window isolation is configured.'
        : 'Consider Cross-Origin-Opener-Policy: same-origin-allow-popups (or same-origin) to isolate browsing contexts.',
    });

    // Server / X-Powered-By version fingerprinting disclosure
    const poweredBy = headersMap['x-powered-by'];
    const serverHdr = headersMap['server'];
    const exposesVersion = Boolean(
      (poweredBy && poweredBy.trim().length > 0) ||
        (serverHdr && /\/\d+\.\d+/.test(serverHdr)),
    );
    if (exposesVersion) {
      const disclosed = [
        poweredBy ? `X-Powered-By: ${sanitizeHeaderPreview(poweredBy)}` : '',
        serverHdr && /\/\d+\.\d+/.test(serverHdr)
          ? `Server: ${sanitizeHeaderPreview(serverHdr)}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
      pushVuln({
        id: 'server-version-disclosure',
        title: 'Server or runtime header disclosure',
        severity: 'low',
        category: 'Information Exposure',
        reference: 'OWASP A05 / CWE-200',
        evidence: disclosed,
        fix: 'Strip X-Powered-By (e.g., app.disable("x-powered-by")) and suppress version numbers from the Server header.',
      });
    }

    // Cookie flags audit (never stores or returns cookie name/value pairs)
    if (setCookies.length > 0) {
      let missingSecure = 0;
      let missingHttpOnly = 0;
      let missingSameSite = 0;
      for (const cookie of setCookies) {
        if (!/;\s*secure\b/i.test(cookie)) missingSecure++;
        if (!/;\s*httponly\b/i.test(cookie)) missingHttpOnly++;
        if (!/;\s*samesite\s*=/i.test(cookie)) missingSameSite++;
      }
      if (missingSecure > 0 || missingHttpOnly > 0 || missingSameSite > 0) {
        pushVuln({
          id: 'cookie-flags-incomplete',
          title: 'Incomplete Set-Cookie security flags',
          severity: missingSecure > 0 ? 'medium' : 'low',
          category: 'Cookies & Sessions',
          reference: 'OWASP A07 / CWE-614',
          evidence: `Checked ${setCookies.length} Set-Cookie header(s): ${missingSecure} missing Secure, ${missingHttpOnly} missing HttpOnly, ${missingSameSite} missing SameSite (values omitted).`,
          fix: 'Set Secure, HttpOnly, and SameSite=Lax (or Strict) on session and authentication cookies.',
        });
      }
    }
  } else {
    [
      'Strict-Transport-Security',
      'Content-Security-Policy',
      'X-Content-Type-Options',
      'X-Frame-Options / frame-ancestors',
      'Referrer-Policy',
      'Permissions-Policy',
      'Cross-Origin-Opener-Policy',
    ].forEach((name) => {
      headers.push({
        name,
        present: false,
        status: 'not-observed',
        value: 'Not observed (HTML/copy input)',
        recommendation: 'Run a live URL scan to inspect HTTP response security headers.',
      });
    });
  }

  // --- 2. Client-Side HTML & Passive Supply-Chain Checks ---
  // Mixed content (http:// subresources on https:// page)
  if (httpsEnabled) {
    const mixedUrls: string[] = [];
    $('script[src], link[href], img[src], iframe[src]').each((_, el) => {
      const attr = el.tagName === 'link' ? $(el).attr('href') : $(el).attr('src');
      if (attr && /^http:\/\//i.test(attr.trim()) && mixedUrls.length < 4) {
        mixedUrls.push(attr.trim().slice(0, 80));
      }
    });
    if (mixedUrls.length > 0) {
      pushVuln({
        id: 'mixed-content',
        title: 'Mixed content (HTTP resources on HTTPS page)',
        severity: 'high',
        category: 'Transport & Headers',
        reference: 'OWASP A02 / CWE-319',
        evidence: `${mixedUrls.length} subresource(s) use http:// (e.g., ${mixedUrls[0]}).`,
        fix: 'Upgrade all embedded script, stylesheet, image, and iframe URLs to https://.',
      });
    }
  }

  // Missing Subresource Integrity (SRI) on external third-party scripts/stylesheets
  let externalNoSri = 0;
  let sampleNoSri = '';
  $('script[src], link[rel="stylesheet"][href]').each((_, el) => {
    const src = (el.tagName === 'link' ? $(el).attr('href') : $(el).attr('src')) || '';
    if (!isExternalAssetUrl(src, pageHost)) return;
    if (!$(el).attr('integrity')) {
      externalNoSri++;
      if (!sampleNoSri) sampleNoSri = src.slice(0, 80);
    }
  });
  if (externalNoSri > 0) {
    pushVuln({
      id: 'missing-sri',
      title: 'External assets missing Subresource Integrity (SRI)',
      severity: externalNoSri >= 3 ? 'medium' : 'low',
      category: 'Supply Chain & Integrity',
      reference: 'OWASP A08 / CWE-353',
      evidence: `${externalNoSri} external script/stylesheet tag(s) lack an integrity hash (e.g., ${sampleNoSri}).`,
      fix: 'Add integrity="sha384-..." and crossorigin="anonymous" to pinned third-party CDN scripts and styles, or self-host them.',
    });
  }

  // Inline event handler attributes (XSS surface)
  const eventAttrs = [
    'onclick', 'onload', 'onerror', 'onmouseover', 'onfocus', 'onsubmit',
    'oninput', 'onchange', 'onkeydown', 'onkeyup',
  ];
  let inlineHandlerCount = 0;
  $('*').each((_, el) => {
    if (el.type !== 'tag' || !el.attribs) return;
    for (const k of Object.keys(el.attribs)) {
      if (eventAttrs.includes(k.toLowerCase())) inlineHandlerCount++;
    }
  });
  if (inlineHandlerCount > 0) {
    pushVuln({
      id: 'inline-event-handlers',
      title: 'Inline HTML event handlers detected',
      severity: inlineHandlerCount >= 5 ? 'medium' : 'low',
      category: 'XSS & Script Surface',
      reference: 'OWASP A03 / CWE-79',
      evidence: `Found ${inlineHandlerCount} inline on* event attribute(s) in HTML markup.`,
      fix: 'Move event listeners into external JavaScript modules using addEventListener so a strict CSP can block inline scripts.',
    });
  }

  // Risky DOM execution sinks in inline script text
  let inlineScriptsText = '';
  let inlineScriptCount = 0;
  $('script:not([src])').each((_, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    if (type === 'application/ld+json' || type === 'application/json' || type === 'importmap') return;
    inlineScriptCount++;
    inlineScriptsText += `\n${$(el).html() || ''}`;
  });
  const riskyPatterns: string[] = [];
  if (/\beval\s*\(/.test(inlineScriptsText)) riskyPatterns.push('eval()');
  if (/\bnew\s+Function\s*\(/.test(inlineScriptsText)) riskyPatterns.push('new Function()');
  if (/\bdocument\.write\s*\(/.test(inlineScriptsText)) riskyPatterns.push('document.write()');
  if (/\.innerHTML\s*=/.test(inlineScriptsText)) riskyPatterns.push('innerHTML assignment');
  if (/javascript:\s*[^\s"']+/i.test(html)) riskyPatterns.push('javascript: URI');

  if (riskyPatterns.length > 0) {
    pushVuln({
      id: 'risky-dom-sinks',
      title: 'Potentially unsafe DOM/script patterns in markup',
      severity: riskyPatterns.includes('eval()') || riskyPatterns.includes('new Function()') ? 'high' : 'medium',
      category: 'XSS & Script Surface',
      reference: 'OWASP A03 / CWE-79 / CWE-95',
      evidence: `Detected passive pattern(s): ${riskyPatterns.join(', ')} (${inlineScriptCount} inline script block(s)).`,
      fix: 'Avoid eval(), new Function(), document.write(), and raw innerHTML assignment; use textContent or a vetted sanitizer like DOMPurify.',
    });
  }

  // Reverse tabnabbing: target="_blank" without rel="noopener"
  let unsafeBlankLinks = 0;
  $('a[target="_blank"]').each((_, el) => {
    const rel = ($(el).attr('rel') || '').toLowerCase();
    if (!rel.includes('noopener') && !rel.includes('noreferrer')) {
      unsafeBlankLinks++;
    }
  });
  if (unsafeBlankLinks > 0) {
    pushVuln({
      id: 'tabnabbing-blank-links',
      title: 'External links missing rel="noopener"',
      severity: 'low',
      category: 'Forms & Navigation',
      reference: 'CWE-1022',
      evidence: `${unsafeBlankLinks} link(s) use target="_blank" without rel="noopener" or "noreferrer".`,
      fix: 'Add rel="noopener noreferrer" to all target="_blank" anchor tags.',
    });
  }

  // Insecure form action or password input hygiene
  let insecureForms = 0;
  $('form').each((_, el) => {
    const action = ($(el).attr('action') || '').trim();
    if (/^http:\/\//i.test(action)) insecureForms++;
  });
  if (insecureForms > 0) {
    pushVuln({
      id: 'insecure-form-action',
      title: 'Form submits over unencrypted HTTP',
      severity: 'high',
      category: 'Forms & Navigation',
      reference: 'OWASP A02 / CWE-319',
      evidence: `${insecureForms} <form> tag(s) target an http:// action URL.`,
      fix: 'Change all form action URLs to HTTPS endpoints to protect submitted user data.',
    });
  }

  // Source map disclosure or sensitive keyword hints in HTML comments (redacted!)
  const hasSourceMapHint = /sourceMappingURL=[^\s*]+/i.test(html);
  if (hasSourceMapHint) {
    pushVuln({
      id: 'sourcemap-reference',
      title: 'Source map comment referenced in HTML',
      severity: 'info',
      category: 'Information Exposure',
      reference: 'CWE-540',
      evidence: 'Detected sourceMappingURL comment hint in delivered markup.',
      fix: 'Disable public source map comments in production builds or restrict .map access to authenticated monitoring tools.',
    });
  }

  const secretHintMatch = /(?:api[_-]?key|secret[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*["']([^"']{8,})["']/i.exec(
    html.replace(/<!--[\s\S]*?-->/g, ''),
  );
  if (secretHintMatch) {
    pushVuln({
      id: 'possible-client-secret-hint',
      title: 'Possible hardcoded key or token pattern in HTML',
      severity: 'critical',
      category: 'Information Exposure',
      reference: 'OWASP A02 / CWE-798',
      evidence: 'Found an inline key/token-like assignment pattern in delivered HTML (value redacted for safety).',
      fix: 'Move private credentials to server-side environment variables and rotate any key that was exposed publicly.',
    });
  }

  // Passive outdated JS library version hints from <script src> URLs
  const scriptSrcs: string[] = [];
  $('script[src]').each((_, el) => {
    const src = $(el).attr('src');
    if (src) scriptSrcs.push(src);
  });

  const libraryChecks: Array<{
    name: string;
    regex: RegExp;
    minSafe: [number, number, number];
    minLabel: string;
    ref: string;
  }> = [
    {
      name: 'jQuery',
      regex: /jquery[.-](\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [3, 5, 0],
      minLabel: '3.5.0',
      ref: 'CWE-1104 (known XSS fixes in >= 3.5.0)',
    },
    {
      name: 'Bootstrap JS',
      regex: /bootstrap[.-](?:bundle[.-])?(\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [4, 6, 0],
      minLabel: '4.6.0',
      ref: 'CWE-1104 (known XSS fixes in >= 4.6 / 5.x)',
    },
    {
      name: 'Lodash',
      regex: /lodash[.-](\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [4, 17, 21],
      minLabel: '4.17.21',
      ref: 'CWE-1321 (prototype pollution fixed in 4.17.21)',
    },
    {
      name: 'AngularJS (1.x EOL)',
      regex: /angular(?:\.min)?[.-](1\.\d+(?:\.\d+)?)/i,
      minSafe: [2, 0, 0],
      minLabel: 'Modern Angular / React / Vue',
      ref: 'CWE-1104 (AngularJS 1.x reached end of life)',
    },
  ];

  for (const src of scriptSrcs) {
    for (const lib of libraryChecks) {
      const m = lib.regex.exec(src);
      if (!m) continue;
      const parsed = parseSemver(m[1]);
      if (parsed && isVersionLessThan(parsed, lib.minSafe)) {
        pushVuln({
          id: `outdated-lib-${lib.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          title: `Outdated ${lib.name} detected (${m[1]})`,
          severity: 'high',
          category: 'Supply Chain & Integrity',
          reference: `OWASP A06 / ${lib.ref}`,
          evidence: `Script URL indicates ${lib.name} v${m[1]}: ${src.slice(0, 90)}`,
          fix: `Upgrade ${lib.name} to ${lib.minLabel} or newer and run npm audit to check transitive packages.`,
        });
      }
    }
  }

  // Severity counts & deterministic defensive score
  const counts = {
    critical: vulnerabilities.filter((v) => v.severity === 'critical').length,
    high: vulnerabilities.filter((v) => v.severity === 'high').length,
    medium: vulnerabilities.filter((v) => v.severity === 'medium').length,
    low: vulnerabilities.filter((v) => v.severity === 'low').length,
    info: vulnerabilities.filter((v) => v.severity === 'info').length,
  };

  const severityRank: Record<SecuritySeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  vulnerabilities.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const penalty =
    counts.critical * 28 +
    counts.high * 15 +
    counts.medium * 8 +
    counts.low * 3;
  const score = clampScore(100 - penalty);

  const riskLevel: SecurityAuditReport['riskLevel'] =
    counts.critical > 0 || score < 45
      ? 'High'
      : counts.high >= 2 || score < 65
        ? 'Elevated'
        : counts.high >= 1 || counts.medium >= 2 || score < 82
          ? 'Moderate'
          : 'Low';

  const summary = hasHeaders
    ? `Passive inspection of HTTPS headers and HTML found ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, and ${counts.low} low-severity risk signal(s).`
    : `Passive HTML-only inspection found ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, and ${counts.low} low-severity risk signal(s). Scan a live URL to include HTTP security headers.`;

  return {
    score,
    grade: scoreToGrade(score),
    riskLevel,
    source: hasHeaders ? 'headers+html' : 'html-only',
    httpsEnabled,
    summary,
    headers,
    vulnerabilities,
    counts,
  };
}
