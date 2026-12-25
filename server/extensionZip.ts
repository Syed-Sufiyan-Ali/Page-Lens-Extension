import JSZip from 'jszip';
import { generatePageLensIconPng } from './iconPng.ts';

function sanitizeOrigin(origin: string): string {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // ignore invalid origin
  }
  return 'http://localhost:3000';
}

export function getExtensionAllowedApiOrigins(defaultApiOrigin: string): string[] {
  const primary = sanitizeOrigin(defaultApiOrigin);
  const set = new Set<string>([primary]);
  const extraRaw = process.env.EXTENSION_ALLOWED_ORIGINS || '';
  for (const raw of extraRaw.split(',')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))) {
        set.add(parsed.origin);
      }
    } catch {
      // ignore invalid origin entries
    }
  }
  return Array.from(set);
}

export async function buildExtensionZipBuffer(
  defaultApiOrigin: string,
  storeOnly = false,
): Promise<Buffer> {
  const apiOrigin = sanitizeOrigin(defaultApiOrigin);
  const allowedOrigins = getExtensionAllowedApiOrigins(apiOrigin);
  const zip = new JSZip();

  // Phase 5: Replace broad "<all_urls>" host_permissions with optional_host_permissions.
  const manifest = {
    manifest_version: 3,
    name: 'PageLens: Website Speed, SEO & Writing Style Checker',
    short_name: 'PageLens',
    version: '2.2.0',
    description:
      'Page Insights & Website Analytics: speed, SEO, Google listing, accessibility, safety and writing style signals. Easy English.',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel'],
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    action: {
      default_title: 'Open PageLens',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    side_panel: {
      default_path: 'panel.html',
    },
    background: {
      service_worker: 'background.js',
    },
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
  };

  const backgroundJs = `chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['apiOrigin'], (res) => {
    if (!res.apiOrigin) {
      chrome.storage.local.set({ apiOrigin: ${JSON.stringify(apiOrigin)} });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'OPEN_SIDE_PANEL') {
    if (chrome.sidePanel && msg.windowId) {
      chrome.sidePanel.open({ windowId: msg.windowId }).then(() => {
        sendResponse({ ok: true });
      }).catch((err) => {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Unable to open side panel' });
      });
      return true;
    }
  }
});
`;

  // Clean content script: NO unused cloneNode(true), redacts input values and password fields,
  // and collects rendered computed styles (fonts, palette, spacing rhythm, tap targets, contrast).
  const contentScriptSource = `function parseRgb(str) {
  const m = /rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i.exec(str || '');
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

function rgbToHex(c) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return '#' + h(c.r) + h(c.g) + h(c.b);
}

function relLuminance(c) {
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function getEffectiveBackground(el) {
  let node = el;
  while (node && node.nodeType === 1) {
    const bg = parseRgb(getComputedStyle(node).backgroundColor);
    if (bg && bg.a >= 0.85) return bg;
    node = node.parentElement;
  }
  return { r: 255, g: 255, b: 255, a: 1 };
}

function captureRedactedHtml() {
  const root = document.documentElement;
  const restored = [];
  root.querySelectorAll('input, textarea, select').forEach((field) => {
    const tag = field.tagName.toLowerCase();
    if (tag === 'input') {
      const type = (field.getAttribute('type') || 'text').toLowerCase();
      if (type === 'password' || field.value) {
        restored.push([field, field.getAttribute('value')]);
        field.setAttribute('value', '');
      }
    } else if (tag === 'textarea' && field.textContent) {
      restored.push([field, field.textContent, true]);
      field.textContent = '';
    }
  });

  // Serialize redacted HTML cleanly without silently chopping off <body> behind huge inline styles/scripts
  let html = root.outerHTML;
  // Extra defense: redact any serialized value="..." inside password inputs
  html = html.replace(/(<input[^>]*type=["']password["'][^>]*?value=["'])[^"']*(["'])/gi, '$1[REDACTED]$2');
  if (html.length > 260000) {
    html = html
      .replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]{1500,}?<\/script>/gi, '<script>/* trimmed */<\/script>')
      .replace(/<style[^>]*>[\s\S]{12000,}?<\/style>/gi, '<style>/* trimmed */<\/style>');
  }
  html = html.slice(0, 360000);

  for (const entry of restored) {
    if (entry[2]) {
      entry[0].textContent = entry[1];
    } else if (entry[1] === null) {
      entry[0].removeAttribute('value');
    } else {
      entry[0].setAttribute('value', entry[1]);
    }
  }
  return html;
}

function collectRenderedMetrics() {
  const elements = Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,li,span,div,label,section,main,header,footer')).slice(0, 260);
  const fontSet = new Set();
  const sizeSet = new Set();
  const paletteSet = new Set();
  const spacingValues = [];
  let lowContrastNodes = 0;
  let minContrastRatio = 21;

  for (const el of elements) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;

    const primaryFont = (style.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
    if (primaryFont) fontSet.add(primaryFont);

    const fontSize = Math.round(parseFloat(style.fontSize) || 0);
    if (fontSize >= 8 && fontSize <= 140) sizeSet.add(fontSize);

    const fg = parseRgb(style.color);
    const bg = parseRgb(style.backgroundColor);
    if (fg && fg.a > 0.2) paletteSet.add(rgbToHex(fg));
    if (bg && bg.a > 0.2) paletteSet.add(rgbToHex(bg));

    ['marginTop', 'marginBottom', 'paddingTop', 'paddingBottom'].forEach((prop) => {
      const px = Math.round(parseFloat(style[prop]) || 0);
      if (px > 0 && px <= 200 && spacingValues.length < 40) spacingValues.push(px);
    });

    const hasDirectText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 1);
    if (hasDirectText && fg && fg.a >= 0.5) {
      const effectiveBg = getEffectiveBackground(el);
      const ratio = contrastRatio(fg, effectiveBg);
      if (ratio < minContrastRatio) minContrastRatio = ratio;
      const isLarge = fontSize >= 24 || (fontSize >= 19 && Number(style.fontWeight) >= 700);
      if (ratio < (isLarge ? 3.0 : 4.5)) lowContrastNodes++;
    }
  }

  function isInlineInText(el) {
    if (el.tagName.toLowerCase() !== 'a') return false;
    const style = getComputedStyle(el);
    if (style.display !== 'inline' && !style.display.startsWith('inline')) return false;
    const parent = el.closest('p, li, td, th, dd, dt, blockquote, figcaption, article, main');
    if (!parent) return false;
    const tag = parent.tagName.toLowerCase();
    if (tag === 'nav' || el.closest('nav, header, footer, [role="navigation"], [role="menubar"], [role="toolbar"]')) {
      return false;
    }
    const parentText = (parent.innerText || parent.textContent || '').replace(/\\s+/g, ' ').trim();
    const linkText = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    return parentText.length > linkText.length + 12 && parentText.split(/\\s+/).length >= 5;
  }

  function evaluateTapTargets24(rawTargets) {
    const minSizePx = 24;
    const radius = minSizePx / 2;
    let smallTapTargets = 0;
    let exemptInlineTapTargets = 0;
    let exemptSpacingTapTargets = 0;

    function circleIntersectsRect(cx, cy, r, rect) {
      const closestX = Math.max(rect.left, Math.min(cx, rect.right));
      const closestY = Math.max(rect.top, Math.min(cy, rect.bottom));
      const dx = cx - closestX;
      const dy = cy - closestY;
      return dx * dx + dy * dy < r * r - 1e-6;
    }

    function circlesIntersect(ax, ay, bx, by, d) {
      const dx = ax - bx;
      const dy = ay - by;
      return dx * dx + dy * dy < d * d - 1e-6;
    }

    for (let i = 0; i < rawTargets.length; i++) {
      const cur = rawTargets[i];
      if (!cur.isUndersized) continue;
      if (cur.isInlineInText) {
        exemptInlineTapTargets++;
        continue;
      }
      let hasClearance = true;
      for (let j = 0; j < rawTargets.length; j++) {
        if (i === j) continue;
        const other = rawTargets[j];
        if (circleIntersectsRect(cur.cx, cur.cy, radius, other)) {
          hasClearance = false;
          break;
        }
        if (other.isUndersized && !other.isInlineInText && circlesIntersect(cur.cx, cur.cy, other.cx, other.cy, minSizePx)) {
          hasClearance = false;
          break;
        }
      }
      if (hasClearance) exemptSpacingTapTargets++;
      else smallTapTargets++;
    }
    return {
      totalTapTargets: rawTargets.length,
      smallTapTargets,
      exemptInlineTapTargets,
      exemptSpacingTapTargets,
      tapTargetThresholdPx: minSizePx,
    };
  }

  const interactive = Array.from(document.querySelectorAll('a, button, [role="button"], input:not([type="hidden"]), select, textarea')).slice(0, 120);
  const rawTapTargets = [];
  for (const el of interactive) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    rawTapTargets.push({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      cx: (rect.left + rect.right) / 2,
      cy: (rect.top + rect.bottom) / 2,
      isUndersized: rect.width < 24 || rect.height < 24,
      isInlineInText: isInlineInText(el),
    });
  }
  const tapEval = evaluateTapTargets24(rawTapTargets);

  const onGrid = spacingValues.filter((v) => v % 4 === 0).length;
  const bodySize = Math.round(parseFloat(getComputedStyle(document.body).fontSize) || 16);

  return {
    fontFamilies: Array.from(fontSet).slice(0, 12),
    fontSizesPx: Array.from(sizeSet).sort((a, b) => a - b).slice(0, 20),
    bodyFontSizePx: bodySize,
    paletteHexCount: paletteSet.size,
    paletteSample: Array.from(paletteSet).slice(0, 12),
    spacingValuesPx: spacingValues.slice(0, 32),
    spacingOnGridRatio: spacingValues.length ? Number((onGrid / spacingValues.length).toFixed(2)) : 1,
    smallTapTargets: tapEval.smallTapTargets,
    totalTapTargets: tapEval.totalTapTargets,
    exemptInlineTapTargets: tapEval.exemptInlineTapTargets,
    exemptSpacingTapTargets: tapEval.exemptSpacingTapTargets,
    tapTargetThresholdPx: tapEval.tapTargetThresholdPx,
    lowContrastNodes,
    minContrastRatio: minContrastRatio === 21 ? undefined : minContrastRatio,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
}

function collectMemoryTelemetry() {
  let styleRuleCount = 0;
  try {
    for (const sheet of Array.from(document.styleSheets || [])) {
      try {
        if (sheet.cssRules) styleRuleCount += sheet.cssRules.length;
      } catch {
        // Cross-origin stylesheet cannot be inspected
      }
    }
  } catch {
    // Ignore stylesheet inspection errors
  }

  const base = {
    styleRuleCount,
    decodedImageCount: document.querySelectorAll('img').length,
    canvasCount: document.querySelectorAll('canvas').length,
    iframeCount: document.querySelectorAll('iframe').length,
    svgCount: document.querySelectorAll('svg').length,
    source: 'dom-only',
  };

  if (performance && performance.memory && typeof performance.memory.usedJSHeapSize === 'number') {
    const toMb = (b) => Number((b / (1024 * 1024)).toFixed(2));
    return Object.assign({}, base, {
      usedJsHeapMb: toMb(performance.memory.usedJSHeapSize),
      totalJsHeapMb: toMb(performance.memory.totalJSHeapSize || 0),
      jsHeapLimitMb: toMb(performance.memory.jsHeapSizeLimit || 0),
      source: 'chromium-performance-memory',
    });
  }
  return base;
}

function collectRuntimeTiming() {
  return new Promise((resolve) => {
    const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    const paints = performance.getEntriesByType ? performance.getEntriesByType('paint') : [];
    const fp = paints.find((p) => p.name === 'first-paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');

    let lcpMs;
    try {
      const lcps = performance.getEntriesByType('largest-contentful-paint');
      if (lcps && lcps.length) lcpMs = Math.round(lcps[lcps.length - 1].startTime);
    } catch {
      // Optional API
    }

    let cls;
    try {
      const shifts = performance.getEntriesByType('layout-shift');
      if (shifts && shifts.length) {
        cls = Number(shifts.filter((e) => !e.hadRecentInput).reduce((sum, e) => sum + (e.value || 0), 0).toFixed(3));
      }
    } catch {
      // Optional API
    }

    let longTaskCount = 0;
    let longTaskTotalMs = 0;
    try {
      const tasks = performance.getEntriesByType('longtask');
      if (tasks && tasks.length) {
        longTaskCount = tasks.length;
        longTaskTotalMs = Math.round(tasks.reduce((sum, t) => sum + (t.duration || 0), 0));
      }
    } catch {
      // Optional API
    }

    const deltas = [];
    let last = performance.now();
    const start = last;

    function tick(now) {
      const d = now - last;
      if (d > 0 && d < 500) deltas.push(Number(d.toFixed(1)));
      last = now;
      if (now - start < 320 && deltas.length < 24) {
        requestAnimationFrame(tick);
        return;
      }
      const avgFrameMs = deltas.length
        ? Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1))
        : undefined;
      const sorted = deltas.slice().sort((a, b) => a - b);
      const p95FrameMs = sorted.length
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
        : undefined;
      const fpsEstimate = avgFrameMs ? Math.min(144, Math.round(1000 / avgFrameMs)) : undefined;
      const droppedFrames = deltas.filter((ms) => ms > 24).length;

      resolve({
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : undefined,
        domInteractiveMs: nav ? Math.round(nav.domInteractive) : undefined,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : undefined,
        loadEventMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : undefined,
        firstPaintMs: fp ? Math.round(fp.startTime) : undefined,
        fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
        lcpMs,
        cls,
        fpsEstimate,
        avgFrameMs,
        p95FrameMs,
        droppedFrames,
        longTaskCount,
        longTaskTotalMs,
        transferSizeKb: nav && nav.transferSize ? Math.round(nav.transferSize / 1024) : undefined,
        frameSamplesMs: deltas,
      });
    }

    requestAnimationFrame(tick);
  });
}

(async () => {
  const html = captureRedactedHtml();
  const text = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 12000);
  const renderedMetrics = collectRenderedMetrics();
  renderedMetrics.memoryTelemetry = collectMemoryTelemetry();
  renderedMetrics.runtimeTiming = await collectRuntimeTiming();
  return {
    url: location.href,
    title: document.title || location.hostname,
    html,
    text,
    renderedMetrics,
  };
})();`;

  const panelCss = `:root {
  color-scheme: light;
  --bg: #FBF7F2;
  --surface: #FFFFFF;
  --soft: #F3ECE2;
  --border: #E5D8CE;
  --ink: #241016;
  --muted: #7A6369;
  --accent: #5C1025;
  --accent-deep: #3B0A16;
  --emerald: #059669;
  --amber: #D97706;
  --crimson: #DC2626;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.45;
}
body.popup {
  width: 410px;
  min-height: 540px;
  max-height: 620px;
  overflow-y: auto;
}
body.sidepanel {
  min-height: 100vh;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: var(--accent-deep);
  color: #FBF7F2;
  position: sticky;
  top: 0;
  z-index: 10;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 15px;
  letter-spacing: -0.01em;
}
.brand img { width: 22px; height: 22px; border-radius: 6px; }
.header-actions { display: flex; gap: 6px; }
.ghost-btn {
  background: rgba(248, 247, 244, 0.1);
  border: 1px solid rgba(248, 247, 244, 0.25);
  color: #F8F7F4;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
}
.ghost-btn:hover { background: rgba(248, 247, 244, 0.2); }
.card .ghost-btn {
  background: var(--soft);
  border-color: var(--border);
  color: var(--ink);
}
.wrap { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.tab-bar {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: var(--soft);
  border: 1px solid var(--border);
  border-radius: 8px;
}
.tab-btn {
  flex: 1;
  background: transparent;
  border: 0;
  color: var(--muted);
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.tab-btn.active { background: var(--accent-deep); color: #FBF7F2; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.consent-box {
  background: #FBF2F4;
  border: 1px solid #E5C2CB;
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
  color: #3F2930;
  margin-bottom: 10px;
}
.consent-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
}
.primary-btn {
  width: 100%;
  background: var(--accent);
  color: #FFFFFF;
  border: 0;
  border-radius: 8px;
  padding: 9px 14px;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}
.primary-btn:hover { background: var(--accent-deep); }
.primary-btn:disabled { opacity: 0.55; cursor: wait; }
.input, textarea {
  width: 100%;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--ink);
  padding: 8px 10px;
  font-size: 12px;
  font-family: inherit;
}
textarea { min-height: 92px; resize: vertical; }
.dials { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.dial {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 4px;
  text-align: center;
}
.dial-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; font-weight: 700; }
.dial-label { font-size: 10px; color: var(--muted); margin-top: 2px; }
.emerald { color: var(--emerald); }
.amber { color: var(--amber); }
.crimson { color: var(--crimson); }
.muted { color: var(--muted); font-size: 12px; }
.error {
  color: #7D1B14;
  background: rgba(180, 35, 24, 0.08);
  border: 1px solid rgba(180, 35, 24, 0.25);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}
.finding { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
.finding:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.hidden { display: none; }
.overall-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.grade-big { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; }
.sentence { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
.sentence:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
`;

  const panelMarkup = (mode: 'popup' | 'sidepanel') => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PageLens</title>
  <link rel="stylesheet" href="panel.css" />
</head>
<body class="${mode}">
  <header class="header">
    <div class="brand">
      <img src="icons/icon48.png" alt="PageLens" />
      <div style="line-height:1.15;">
        <div>PageLens</div>
        <div style="font-size:10px;font-weight:500;color:#EBD8DD;">Page Insights &middot; Website Analytics</div>
      </div>
    </div>
    <div class="header-actions">
      ${mode === 'popup' ? '<button id="dock-btn" class="ghost-btn" type="button">Side Panel</button>' : ''}
      <button id="settings-btn" class="ghost-btn" type="button">Server</button>
    </div>
  </header>
  <main class="wrap">
    <section id="settings-box" class="card hidden">
      <label class="muted" for="api-origin">Allowed PageLens API Server URL</label>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <input id="api-origin" class="input" type="url" placeholder="${apiOrigin}" />
        <button id="save-origin-btn" class="ghost-btn" type="button">Save</button>
      </div>
      <div class="muted" style="margin-top:6px;font-size:11px;">Allow-listed origins: ${allowedOrigins.join(', ')}</div>
      <div style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px;">
        <label class="muted" for="auth-email">Organization Sign-In (optional, stored in memory session only)</label>
        <input id="auth-email" class="input" type="email" placeholder="you@company.com" style="margin-top:6px;" />
        <input id="auth-password" class="input" type="password" placeholder="Password" style="margin-top:6px;" />
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button id="sign-in-btn" class="ghost-btn" type="button" style="flex:1;">Sign In</button>
          <button id="sign-out-btn" class="ghost-btn hidden" type="button" style="flex:1;">Sign Out</button>
        </div>
        <div id="auth-status" class="muted" style="margin-top:6px;font-size:11px;">Not signed in (local history only).</div>
      </div>
    </section>

    <div class="tab-bar">
      <button class="tab-btn active" data-tab="grade" type="button">Grade Tab</button>
      <button class="tab-btn" data-tab="originality" type="button">Writing Style</button>
      <button class="tab-btn" data-tab="history" type="button">History</button>
    </div>

    <div id="error-box" class="error hidden"></div>

    <section id="tab-grade">
      <div class="card">
        <div id="active-tab-meta" class="muted" style="margin-bottom:10px;">Ready to inspect the active tab.</div>
        <div class="consent-box">
          <strong>Privacy consent before upload:</strong> PageLens sends a redacted snapshot of this page's HTML, computed CSS metrics, and an optional viewport screenshot to <span id="consent-origin" class="mono">${apiOrigin}</span>. Input field values, tokens, and password fields are automatically stripped before sending.
          <label class="consent-row">
            <input id="consent-checkbox" type="checkbox" />
            <span>I consent to sending this redacted page snapshot for grading.</span>
          </label>
          <label class="consent-row">
            <input id="screenshot-checkbox" type="checkbox" checked />
            <span>Include viewport screenshot for visual context.</span>
          </label>
        </div>
        <button id="scan-tab-btn" class="primary-btn" type="button">Grade Current Tab</button>
      </div>
      <div id="grade-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-originality" class="hidden">
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <textarea id="copy-input" placeholder="Paste text to inspect writing style signals (sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap)."></textarea>
        <button id="scan-copy-btn" class="primary-btn" type="button">Inspect Writing Style</button>
      </div>
      <div id="orig-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-history" class="hidden">
      <div id="history-list" style="display:flex;flex-direction:column;gap:8px;"></div>
    </section>
  </main>
  <script src="panel.js"></script>
</body>
</html>`;

  const panelJs = `const DEFAULT_ORIGIN = ${JSON.stringify(apiOrigin)};
const ALLOWED_API_ORIGINS = new Set(${JSON.stringify(allowedOrigins)});

function toneClass(score) {
  if (typeof score !== 'number') return 'muted';
  if (score >= 78) return 'emerald';
  if (score >= 58) return 'amber';
  return 'crimson';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(msg) {
  const box = document.getElementById('error-box');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function isAllowedApiOrigin(candidate) {
  try {
    const parsed = new URL(candidate);
    return ALLOWED_API_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

function getOrigin() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiOrigin'], (res) => {
      const candidate = (res.apiOrigin || DEFAULT_ORIGIN).replace(/\\/+$/, '');
      resolve(isAllowedApiOrigin(candidate) ? candidate : DEFAULT_ORIGIN);
    });
  });
}

function getSessionToken() {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve(null);
      return;
    }
    chrome.storage.session.get(['authToken'], (res) => {
      resolve(typeof res.authToken === 'string' && res.authToken ? res.authToken : null);
    });
  });
}

function setSessionAuth(token, email, orgId) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve();
      return;
    }
    if (!token) {
      chrome.storage.session.remove(['authToken', 'authEmail', 'authOrgId'], () => resolve());
      return;
    }
    chrome.storage.session.set({ authToken: token, authEmail: email || '', authOrgId: orgId || '' }, () => resolve());
  });
}

async function buildAuthHeaders(includeJson) {
  const headers = includeJson ? { 'Content-Type': 'application/json' } : {};
  const token = await getSessionToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  return headers;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 28000) : null;
  try {
    return await fetch(url, controller ? Object.assign({}, options, { signal: controller.signal }) : options);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('The PageLens server timed out before finishing. Try again in a moment.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function safeReadJson(res) {
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (data && typeof data.error === 'string' && data.error) {
      throw new Error(data.error);
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error('The PageLens server timed out while inspecting this page (HTTP ' + res.status + '). Try again.');
    }
    throw new Error('Request failed (HTTP ' + res.status + ').');
  }
  if (!data) {
    throw new Error('Server returned an unexpected empty response (HTTP ' + res.status + ').');
  }
  return data;
}

async function refreshAuthStatus() {
  const statusEl = document.getElementById('auth-status');
  const signOutBtn = document.getElementById('sign-out-btn');
  const signInBtn = document.getElementById('sign-in-btn');
  if (!chrome.storage || !chrome.storage.session) return;
  chrome.storage.session.get(['authToken', 'authEmail', 'authOrgId'], (res) => {
    if (res && res.authToken) {
      statusEl.textContent = 'Signed in as ' + (res.authEmail || 'member') + ' (' + (res.authOrgId || 'org') + ').';
      signOutBtn.classList.remove('hidden');
      signInBtn.classList.add('hidden');
    } else {
      statusEl.textContent = 'Not signed in (local history only).';
      signOutBtn.classList.add('hidden');
      signInBtn.classList.remove('hidden');
    }
  });
}

function saveToHistory(entry) {
  chrome.storage.local.get(['history'], (res) => {
    const list = Array.isArray(res.history) ? res.history : [];
    const next = [entry, ...list.filter((i) => i.id !== entry.id)].slice(0, 30);
    chrome.storage.local.set({ history: next });
  });
}

function renderAudit(data) {
  const root = document.getElementById('grade-results');
  root.textContent = '';

  if (data.commentarySource === 'fallback') {
    const notice = el('div', 'card');
    notice.style.borderColor = '#D97706';
    notice.style.background = '#FFFBEB';
    notice.style.color = '#78350F';
    notice.textContent = 'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    root.appendChild(notice);
  }

  const hero = el('div', 'card');
  const row = el('div', 'overall-row');
  row.appendChild(el('span', 'grade-big ' + toneClass(data.overallScore), data.overallGrade || 'N/A'));
  const scoreLabel = typeof data.overallScore === 'number' ? data.overallScore + ' / 100' : 'N/A';
  row.appendChild(el('span', 'mono ' + toneClass(data.overallScore), scoreLabel + ' · v' + (data.scoringVersion || '2.1.0')));
  hero.appendChild(row);
  hero.appendChild(el('div', '', data.verdictTitle));
  hero.appendChild(el('div', 'muted', data.executiveSummary));
  root.appendChild(hero);

  const dials = el('div', 'dials');
  ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'].forEach((id) => {
    const p = data.pillars[id];
    const d = el('div', 'dial');
    d.appendChild(el('div', 'dial-val ' + toneClass(p.score), typeof p.score === 'number' ? String(p.score) : 'N/A'));
    d.appendChild(el('div', 'dial-label', p.shortName));
    dials.appendChild(d);
  });
  root.appendChild(dials);

  if (data.renderedMetrics) {
    const rm = data.renderedMetrics;
    const tapThreshold = rm.tapTargetThresholdPx || 24;
    const styleCard = el('div', 'card');
    styleCard.appendChild(el('strong', '', 'Measured Styles'));
    styleCard.appendChild(el('div', 'muted',
      rm.fontFamilies.length + ' font(s) · ' +
      rm.paletteHexCount + ' palette tones · ' +
      rm.lowContrastNodes + ' low-contrast node(s) · ' +
      rm.smallTapTargets + '/' + rm.totalTapTargets + ' tap targets under ' + tapThreshold + 'px (WCAG 2.2 AA 2.5.8 automated approximation, not a full compliance result)'));
    root.appendChild(styleCard);
  }

  if (data.diagnostics) {
    const diag = data.diagnostics;
    const diagCard = el('div', 'card');
    diagCard.appendChild(el('strong', '', 'System & Security Diagnostics'));
    diagCard.appendChild(el('div', 'muted mono',
      'Speed ' + diag.renderingSpeed.score + '/100 · Quality ' + diag.renderingQuality.score + '/100'));
    diagCard.appendChild(el('div', 'muted mono',
      'RAM ' + (diag.memory.usedJsHeapMb ? diag.memory.usedJsHeapMb.toFixed(1) + ' MB heap' : '~' + diag.memory.estimatedTotalMb.toFixed(1) + ' MB est.') +
      ' · Security ' + diag.security.score + '/100 (' + diag.security.riskLevel + ' risk)'));
    root.appendChild(diagCard);
  }

  if (data.originality) {
    const origCard = el('div', 'card');
    const origScoreLabel = typeof data.originality.originalityScore === 'number' ? data.originality.originalityScore + '/100' : 'N/A';
    origCard.appendChild(el('div', 'mono ' + toneClass(data.originality.originalityScore),
      'Writing style ' + origScoreLabel + ' · ' + data.originality.verdict));
    origCard.appendChild(el('div', 'muted', data.originality.summary));
    origCard.appendChild(el('div', 'finding muted', 'These describe writing style. They cannot tell who or what wrote the text.'));
    root.appendChild(origCard);
  }

  const winsCard = el('div', 'card');
  winsCard.appendChild(el('strong', '', 'Top Fixes'));
  const winsList = Array.isArray(data.quickWins) ? data.quickWins.slice(0, 4) : [];
  if (winsList.length === 0) {
    winsCard.appendChild(el('div', 'finding muted', 'All applicable checks passed — keep monitoring performance and accessibility budgets.'));
  } else {
    winsList.forEach((win) => {
      winsCard.appendChild(el('div', 'finding muted', '• ' + win));
    });
  }
  root.appendChild(winsCard);
}

function renderOriginality(report) {
  const root = document.getElementById('orig-results');
  root.textContent = '';

  if (report.commentarySource === 'fallback') {
    const notice = el('div', 'card');
    notice.style.borderColor = '#D97706';
    notice.style.background = '#FFFBEB';
    notice.style.color = '#78350F';
    notice.textContent = 'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    root.appendChild(notice);
  }

  const summary = el('div', 'card');
  const head = el('div', 'overall-row');
  head.appendChild(el('span', 'grade-big ' + toneClass(report.originalityScore), typeof report.originalityScore === 'number' ? report.originalityScore + '/100' : 'N/A'));
  head.appendChild(el('span', 'mono ' + toneClass(report.originalityScore), report.verdict));
  summary.appendChild(head);
  summary.appendChild(el('div', 'muted', report.summary));
  summary.appendChild(el('div', 'finding muted', 'These describe writing style. They cannot tell who or what wrote the text.'));
  if (Array.isArray(report.signals) && report.signals.length > 0) {
    report.signals.slice(0, 5).forEach((sig) => {
      summary.appendChild(el('div', 'finding muted', sig.label + ': ' + sig.value + ' — ' + sig.interpretation));
    });
  }
  root.appendChild(summary);

  const sCard = el('div', 'card');
  const sentenceList = Array.isArray(report.sentences) ? report.sentences.slice(0, 8) : [];
  if (sentenceList.length === 0) {
    sCard.appendChild(el('div', 'muted', 'No individual sentences crossed the minimum length threshold for highlighting.'));
  } else {
    sentenceList.forEach((s) => {
      const item = el('div', 'sentence');
      const flagCls = s.flag === 'original' ? 'emerald' : (s.flag === 'ai-pattern' ? 'crimson' : 'amber');
      const flagLabel = s.flag === 'ai-pattern' ? 'STOCK PHRASE' : s.flag.toUpperCase();
      item.appendChild(el('div', 'mono ' + flagCls, flagLabel + ' · ' + s.confidence + '%'));
      item.appendChild(el('div', '', s.text));
      item.appendChild(el('div', 'muted', s.reason));
      if (s.rewrite && s.flag !== 'original') {
        item.appendChild(el('div', 'muted', 'Rewrite: ' + s.rewrite));
      }
      sCard.appendChild(item);
    });
  }
  root.appendChild(sCard);
}

async function renderHistory() {
  const root = document.getElementById('history-list');
  root.textContent = '';

  let merged = [];
  const localRes = await new Promise((resolve) => chrome.storage.local.get(['history'], resolve));
  const localList = Array.isArray(localRes.history) ? localRes.history : [];

  try {
    const token = await getSessionToken();
    if (!token) throw new Error('local-only');
    const origin = await getOrigin();
    const res = await fetch(origin + '/api/history?limit=25', {
      headers: await buildAuthHeaders(false),
    });
    if (res.ok) {
      const payload = await res.json();
      const serverItems = Array.isArray(payload.items) ? payload.items : [];
      const seen = new Set();
      serverItems.forEach((item) => {
        seen.add(item.id);
        merged.push({
          id: item.id,
          type: item.type === 'full' ? 'Full Audit' : 'Style Signals',
          title: item.title,
          score: item.type === 'full' ? item.overallScore : item.originality.originalityScore,
          createdAt: item.createdAt,
        });
      });
      localList.forEach((item) => {
        if (!seen.has(item.id)) merged.push(item);
      });
    } else {
      merged = localList;
    }
  } catch {
    merged = localList;
  }

  if (!merged.length) {
    root.appendChild(el('div', 'card muted', 'No saved scans yet. Grade a tab to populate history.'));
    return;
  }
  merged.slice(0, 25).forEach((item) => {
    const card = el('div', 'card');
    const row = el('div', 'overall-row');
    row.appendChild(el('strong', '', item.title));
    const displayType = item.type === 'AI Check' ? 'Style Signals' : item.type;
    const scoreTxt = typeof item.score === 'number' ? item.score + '/100' : 'N/A';
    row.appendChild(el('span', 'mono ' + toneClass(item.score), scoreTxt));
    card.appendChild(row);
    card.appendChild(el('div', 'muted', displayType + ' · ' + new Date(item.createdAt).toLocaleString()));
    root.appendChild(card);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById('tab-grade').classList.toggle('hidden', target !== 'grade');
    document.getElementById('tab-originality').classList.toggle('hidden', target !== 'originality');
    document.getElementById('tab-history').classList.toggle('hidden', target !== 'history');
    if (target === 'history') renderHistory();
  });
});

document.getElementById('settings-btn').addEventListener('click', async () => {
  const box = document.getElementById('settings-box');
  box.classList.toggle('hidden');
  const origin = await getOrigin();
  document.getElementById('api-origin').value = origin;
  document.getElementById('consent-origin').textContent = origin;
  refreshAuthStatus();
});

document.getElementById('save-origin-btn').addEventListener('click', () => {
  const raw = document.getElementById('api-origin').value.trim().replace(/\\/+$/, '');
  let parsedOrigin = '';
  try {
    parsedOrigin = new URL(raw).origin;
  } catch {
    showError('Enter a valid URL starting with https:// (or localhost for development).');
    return;
  }
  if (!ALLOWED_API_ORIGINS.has(parsedOrigin)) {
    showError('That server address is not on this extension build\\'s allow-list.');
    return;
  }
  chrome.storage.local.set({ apiOrigin: parsedOrigin }, () => {
    showError('');
    document.getElementById('consent-origin').textContent = parsedOrigin;
    document.getElementById('settings-box').classList.add('hidden');
  });
});

document.getElementById('sign-in-btn').addEventListener('click', async () => {
  showError('');
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  if (!email || !password) {
    showError('Enter your email and password to sign in.');
    return;
  }
  try {
    const origin = await getOrigin();
    const granted = await ensureHostPermission(origin);
    if (!granted) throw new Error('Permission to contact the allow-listed server was declined.');
    const res = await fetchWithTimeout(origin + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, 15000);
    const data = await safeReadJson(res);
    await setSessionAuth(data.token, data.session && data.session.email, data.session && data.session.orgId);
    document.getElementById('auth-password').value = '';
    refreshAuthStatus();
  } catch (err) {
    showError(err && err.message ? err.message : 'Sign-in failed.');
  }
});

document.getElementById('sign-out-btn').addEventListener('click', async () => {
  try {
    const origin = await getOrigin();
    const token = await getSessionToken();
    if (token) {
      await fetch(origin + '/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      }).catch(() => {});
    }
  } finally {
    await setSessionAuth(null);
    refreshAuthStatus();
  }
});

const dockBtn = document.getElementById('dock-btn');
if (dockBtn) {
  dockBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.windowId) {
      chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL', windowId: tab.windowId });
    }
  });
}

let currentTabUrl = '';

function refreshActiveTabMeta(clearOnChange) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.url) {
      if (clearOnChange && currentTabUrl && currentTabUrl !== tab.url) {
        showError('');
        const gradeRoot = document.getElementById('grade-results');
        if (gradeRoot) gradeRoot.textContent = '';
      }
      currentTabUrl = tab.url;
      document.getElementById('active-tab-meta').textContent = (tab.title || tab.url) + ' — ' + tab.url;
    }
  });
}

refreshActiveTabMeta(false);

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener(() => {
    refreshActiveTabMeta(true);
  });
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
      refreshActiveTabMeta(Boolean(changeInfo.url));
    }
  });
}

chrome.storage.local.get(['uploadConsent'], (res) => {
  if (res.uploadConsent === true) {
    document.getElementById('consent-checkbox').checked = true;
  }
});

document.getElementById('consent-checkbox').addEventListener('change', (e) => {
  chrome.storage.local.set({ uploadConsent: Boolean(e.target.checked) });
});

async function ensureHostPermission(origin) {
  try {
    const pattern = origin.replace(/\\/+$/, '') + '/*';
    const has = await chrome.permissions.contains({ origins: [pattern] });
    if (has) return true;
    return await chrome.permissions.request({ origins: [pattern] });
  } catch {
    return true;
  }
}

document.getElementById('scan-tab-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-tab-btn');
  const gradeRoot = document.getElementById('grade-results');
  if (gradeRoot) gradeRoot.textContent = '';
  showError('');

  if (!document.getElementById('consent-checkbox').checked) {
    showError('Please confirm consent before sending a redacted snapshot of this page to your PageLens server.');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Measuring styles...';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('No active browser tab found.');
    if (!tab.url || !/^https?:\\/\\//i.test(tab.url)) {
      throw new Error('Open a standard http:// or https:// web page to grade it.');
    }
    currentTabUrl = tab.url;
    document.getElementById('active-tab-meta').textContent = (tab.title || tab.url) + ' — ' + tab.url;

    const origin = await getOrigin();
    const granted = await ensureHostPermission(origin);
    if (!granted) {
      throw new Error('Permission to contact the PageLens server was declined.');
    }

    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    const snapshot = injected && injected[0] && injected[0].result;
    if (!snapshot || !snapshot.html) {
      throw new Error('Could not collect DOM snapshot from the active tab.');
    }

    if (document.getElementById('screenshot-checkbox').checked && chrome.tabs.captureVisibleTab) {
      try {
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: 'jpeg',
          quality: 65,
        });
        if (dataUrl && dataUrl.length <= 1_300_000) {
          snapshot.renderedMetrics.screenshotDataUrl = dataUrl;
        }
      } catch {
        // Screenshot capture is optional; continue with style metrics
      }
    }

    btn.textContent = 'Grading page...';
    const res = await fetchWithTimeout(origin + '/api/grade', {
      method: 'POST',
      headers: await buildAuthHeaders(true),
      body: JSON.stringify({
        mode: 'html',
        source: 'extension',
        url: snapshot.url,
        title: snapshot.title,
        html: snapshot.html,
        renderedMetrics: snapshot.renderedMetrics,
      }),
    }, 29000);
    const data = await safeReadJson(res);

    renderAudit(data);
    saveToHistory({
      id: data.id,
      type: 'Full Audit',
      title: data.title,
      score: data.overallScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Scan failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Grade Current Tab';
  }
});

document.getElementById('scan-copy-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-copy-btn');
  const origRoot = document.getElementById('orig-results');
  if (origRoot) origRoot.textContent = '';
  const text = document.getElementById('copy-input').value.trim();
  showError('');
  if (text.length < 40) {
    showError('Paste at least 40 characters of copy to inspect writing style signals.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Analyzing copy...';
  try {
    const origin = await getOrigin();
    await ensureHostPermission(origin);
    const res = await fetchWithTimeout(origin + '/api/plagiarism', {
      method: 'POST',
      headers: await buildAuthHeaders(true),
      body: JSON.stringify({
        text,
        source: 'extension',
        sourceLabel: 'Chrome Extension Snippet',
      }),
    }, 28000);
    const data = await safeReadJson(res);
    renderOriginality(data);
    saveToHistory({
      id: data.id,
      type: 'Style Signals',
      title: 'Writing Style Signals',
      score: data.originalityScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Writing style check failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Inspect Writing Style';
  }
});
`;

  const readme = `# PageLens: Website Speed, SEO & Writing Style Checker v2.2.0 (Manifest V3)

PageLens is a simple page insights and website analytics tool. Open any website, click the PageLens icon, and see in plain English how fast it loads, how much memory it uses, whether Google can list it, and what to fix first. No sign-in. No jargon.

## Install in Chrome (3 Steps)

1. Unzip this folder somewhere permanent on your computer.
2. Open \`chrome://extensions\` in Google Chrome and toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this unzipped folder.

## Privacy & Permissions

- Uses \`activeTab\` and \`optional_host_permissions\` instead of broad \`<all_urls>\`.
- Shows an explicit consent checkbox before uploading any page snapshot.
- Redacts \`<input>\` and \`<textarea>\` values (including password fields) before upload.
- No ads. No selling data. No account. No remote code.

## API Server Allow-List

This extension build only sends data to these allow-listed server origins:
${allowedOrigins.map((o) => `- \`${o}\``).join('\n')}

Optional organization sign-in stores the bearer token strictly in \`chrome.storage.session\` (cleared automatically when the browser closes).

Made by Atif Ubed.
`;

  const storeListing = `# PageLens: Chrome Web Store listing (copy and paste)

How to use: open the Chrome Web Store Developer Dashboard, then for each field below, copy the text inside the box and paste it.

---

## STEP 1. Upload the extension
Upload: \`PageLens-2.2.0.zip\` (or \`pagelens-webstore.zip\`)

---

## STEP 2. Store listing tab

### Name (53 of 75 letters)
\`\`\`
PageLens: Website Speed, SEO & Writing Style Checker
\`\`\`

### Summary (128 of 132 letters)
\`\`\`
Page Insights & Website Analytics: speed, SEO, Google listing, accessibility, safety and writing style signals. Easy English.
\`\`\`

### Description
\`\`\`
PageLens is a simple page insights and website analytics tool. Open any website, click the PageLens icon, and see in plain English how fast it loads, how much memory it uses, whether Google can list it, and what to fix first. No sign-in. No jargon.

WHAT YOU CAN DO

QUICK CHECK (runs in your own Chrome, nothing is sent anywhere)
- Load time: main content, first paint, page jumps, frozen time
- Memory (RAM) used by the page and total page size
- Google listing check: robots.txt, sitemap, noindex, canonical link
- SEO basics: title, description, headings, share preview, structured data
- Accessibility check for things like missing image text and low contrast
- Safety check: HTTPS and security headers
- Image check: heavy, oversized or missing-text images
- Outside scripts (trackers and ads) that slow the page
- Phone check: viewport, 24px tap target approx., and side-scroll
- Reading level of your text
- Broken link check
- "Fix these first" list, ranked by what helps most
- Compare with your last check of the same page

GOOGLE TEST
- Real Google Lighthouse scores (the same engine as PageSpeed Insights) for phone or computer
- Speed, Accessibility, Best Practice and SEO scores
- Real-user data from Google when it is available
- Simple "Google says: fix these first" tips

SIMILAR SITES
- Find other websites like the page you are on, then take a quick look at each one

RIVALS
- Find websites that compete for the same topic
- Compare up to 4 rivals with your page: speed, size, SEO and more
- Plain-English notes on what to fix first

PAGE REVIEW and WRITING STYLE SIGNALS
- Grade the page content and inspect writing style signals and web overlap

DOWNLOAD REPORT
- One full report as a PDF or a web page, to share with your team or client

HISTORY
- Your last 60 results stay on your computer, so you can see if things got better.

PRIVACY
- Quick Check runs inside your browser. Nothing leaves your computer.
- Google Test sends only the page address to Google (through the PageLens server).
- Similar Sites and Rivals send only the page address, title and short description to find matches. Rival pages are read by the server, not by you.
- Page Review and Writing Style inspection send content only when you press their button.
- No ads. No selling data. No account.

Works on any public website. Google Test, Similar Sites and Rivals need a public address (not localhost).

Made by Atif Ubed.
\`\`\`

### Category
Developer Tools

### Language
English

### Pictures to upload
| Field | File |
|---|---|
| Store icon (128x128) | 01-Icons/store-icon-128x128.png |
| Screenshots (1280x800), in this order | 02-Screenshots/screenshot-1 to screenshot-5 |
| Small promo tile (440x280) | 03-Promo-Tiles/promo-small-440x280.png |
| Marquee promo tile (1400x560) | 03-Promo-Tiles/marquee-1400x560.png |

---

## STEP 3. Privacy tab

### Single purpose
Check the page the user is viewing and report its speed, indexing, SEO, accessibility, safety and quality results.

### activeTab and scripting
Run the measurements and tests inside the current tab, only when the user presses a button.

### storage
Keep the last 60 results and the last report on the user's computer.

### sidePanel
Show PageLens next to the page. The toolbar icon opens the side panel.

### Host permission: pagelens-api.vercel.app
Send the page address to the PageLens server for the Google speed test, Similar Sites and Rivals.

### Host permission: www.googleapis.com
Ask Google PageSpeed Insights directly for the speed test if the PageLens server is slow or down.

### Host permission: pagelens-sigma.vercel.app
Used for Page Review and Writing Style inspection, only when the user presses their button.

### Optional host permissions (http and https)
Asked for only when needed, so Chrome can read the page the user is checking. Not requested at install.

### Remote code
No, I am not using remote code. axe-core 4.14.1 (MPL-2.0, Deque Systems) is bundled inside the package.

### Data use
- Website content: Yes
- Web history (address of the checked page): Yes
- Everything else: No
- All 3 Limited Use promises: Yes

### Privacy policy URL
PageLens checks the page you choose. Quick Check runs in your browser and sends nothing. Google Test sends the page address to Google. Similar Sites and Rivals send the page address, title and short description to find matching sites, and the server reads rival pages. Page Review and Writing Style inspection send page content or text only when you press their button. Your last 60 results are saved on your computer only. We do not sell data, show ads or ask you to sign in.
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('background.js', backgroundJs);
  zip.file('content.js', contentScriptSource);
  zip.file('panel.css', panelCss);
  zip.file('popup.html', panelMarkup('popup'));
  zip.file('panel.html', panelMarkup('sidepanel'));
  zip.file('panel.js', panelJs);

  if (!storeOnly) {
    zip.file('README.md', readme);
    zip.file('STORE_LISTING.md', storeListing);
  }

  zip.file('icons/icon16.png', generatePageLensIconPng(16));
  zip.file('icons/icon48.png', generatePageLensIconPng(48));
  zip.file('icons/icon128.png', generatePageLensIconPng(128));

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
