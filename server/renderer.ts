import fs from 'node:fs';
import type { Browser, HTTPRequest } from 'puppeteer-core';
import type { RenderedStyleMetrics } from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';
import { sanitizeRenderedMetrics } from './auditPipeline.ts';
import { badGateway, unprocessableEntity } from './errors.ts';
import { redactSensitiveHtml, redactSensitiveText, redactUrlSecrets } from './redact.ts';
import { assertSafeExternalUrl } from './security.ts';
import { evaluateTapTargets, TAP_TARGET_MIN_CSS_PX } from './tapTargets.ts';

export interface BrowserRenderResult {
  html: string;
  finalUrl: string;
  title: string;
  renderedMetrics: RenderedStyleMetrics;
  wordCount: number;
  renderTimeMs: number;
}

const DEFAULT_PACK_BASE =
  'https://github.com/Sparticuz/chromium/releases/download/v158.0.1';

const SYSTEM_CHROME_CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

let cachedExecPathPromise: Promise<string> | null = null;

function getPackUrl(): string {
  const custom = process.env.CHROMIUM_PACK_URL?.trim();
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom;
  }
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `${DEFAULT_PACK_BASE}/chromium-v158.0.1-pack.${arch}.tar`;
}

async function resolveChromiumExecutablePath(
  chromiumMod: { executablePath: (input?: string) => Promise<string> },
): Promise<string> {
  const envPath = process.env.CHROME_EXECUTABLE_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  for (const candidate of SYSTEM_CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  if (!cachedExecPathPromise) {
    cachedExecPathPromise = chromiumMod.executablePath(getPackUrl()).catch((err) => {
      cachedExecPathPromise = null;
      throw err;
    });
  }
  return cachedExecPathPromise;
}

export async function launchSecureBrowser(): Promise<{ browser: Browser; remote: boolean }> {
  const puppeteerMod = await import('puppeteer-core');
  const puppeteer = puppeteerMod.default ?? puppeteerMod;

  const wsEndpoint = process.env.BROWSER_WS_ENDPOINT?.trim();
  if (wsEndpoint && /^wss?:\/\//i.test(wsEndpoint)) {
    const browser = await puppeteer.connect({ browserWSEndpoint: wsEndpoint });
    return { browser, remote: true };
  }

  const chromiumMod = await import('@sparticuz/chromium-min');
  const chromium = chromiumMod.default ?? chromiumMod;
  const executablePath = await resolveChromiumExecutablePath(chromium);

  const browser = await puppeteer.launch({
    args: [
      ...chromium.args,
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--disable-extensions',
      '--disable-sync',
      '--mute-audio',
      '--no-first-run',
    ],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
    executablePath,
    headless: true,
  });

  return { browser, remote: false };
}

/**
 * Launches an isolated, SSRF-guarded headless browser context to render
 * JavaScript/React single-page apps after the user grants permission.
 */
export async function renderPageWithBrowser(
  rawUrl: string,
  opts: { timeoutMs?: number } = {},
): Promise<BrowserRenderResult> {
  const startedAt = Date.now();
  const safeTarget = await assertSafeExternalUrl(rawUrl);
  const overallTimeoutMs = opts.timeoutMs ?? (process.env.VERCEL === '1' ? 24_000 : 28_000);

  let browser: Browser | null = null;
  let remote = false;

  try {
    const launched = await launchSecureBrowser();
    browser = launched.browser;
    remote = launched.remote;

    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      );

      page.on('dialog', (dialog) => {
        dialog.dismiss().catch(() => {});
      });

      // Cache per-host DNS/IP SSRF validations within this render session
      const hostSafetyCache = new Map<string, Promise<boolean>>();
      const isUrlAllowed = (reqUrl: string): Promise<boolean> => {
        if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank') {
          return Promise.resolve(true);
        }
        let parsed: URL;
        try {
          parsed = new URL(reqUrl);
        } catch {
          return Promise.resolve(false);
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return Promise.resolve(false);
        }
        const hostKey = `${parsed.protocol}//${parsed.host.toLowerCase()}`;
        const existing = hostSafetyCache.get(hostKey);
        if (existing) return existing;

        const check = assertSafeExternalUrl(reqUrl)
          .then(() => true)
          .catch(() => false);
        hostSafetyCache.set(hostKey, check);
        return check;
      };

      await page.setRequestInterception(true);
      page.on('request', (request: HTTPRequest) => {
        const rType = request.resourceType();
        if (rType === 'media' || rType === 'websocket' || rType === 'eventsource') {
          request.abort('blockedbyclient').catch(() => {});
          return;
        }
        isUrlAllowed(request.url())
          .then((allowed) => {
            if (!allowed) {
              return request.abort('accessdenied');
            }
            return request.continue();
          })
          .catch(() => {
            request.abort('failed').catch(() => {});
          });
      });

      const navBudget = Math.max(7_000, Math.min(14_000, overallTimeoutMs - (Date.now() - startedAt) - 3_500));
      try {
        await page.goto(safeTarget.url.toString(), {
          waitUntil: 'domcontentloaded',
          timeout: navBudget,
        });
      } catch (err) {
        if (err instanceof Error && /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ABORTED/i.test(err.message)) {
          throw unprocessableEntity(
            `Unable to load ${safeTarget.url.hostname} inside the browser renderer.`,
            'RENDER_NAVIGATION_FAILED',
          );
        }
        // Proceed if DOM already loaded partially before timeout
      }

      // Wait smartly for client-side React/Vite hydration & content settlement
      const hydrationDeadline = Date.now() + Math.min(6_500, Math.max(2_500, overallTimeoutMs - (Date.now() - startedAt) - 2_500));
      let lastWords = -1;
      let stableTicks = 0;

      while (Date.now() < hydrationDeadline) {
        const wordCountNow = await page
          .evaluate(() => {
            const text = (document.body?.innerText || '').trim();
            return text ? text.split(/\s+/).filter(Boolean).length : 0;
          })
          .catch(() => 0);

        if (wordCountNow >= 20) {
          if (wordCountNow === lastWords) {
            stableTicks += 1;
            if (stableTicks >= 2) break;
          } else {
            stableTicks = 0;
          }
        }
        lastWords = wordCountNow;
        await new Promise((r) => setTimeout(r, 250));
      }

      // Allow one final paint frame for layout & computed styles
      await page
        .evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        .catch(() => {});

      const domCapture = (await page.evaluate(`(() => {
        const parseRgb = (str) => {
          const m = /rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i.exec(str || '');
          if (!m) return null;
          return {
            r: Number(m[1]),
            g: Number(m[2]),
            b: Number(m[3]),
            a: m[4] === undefined ? 1 : Number(m[4]),
          };
        };

        const rgbToHex = (c) => {
          const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
          return '#' + h(c.r) + h(c.g) + h(c.b);
        };

        const relLuminance = (c) => {
          const lin = (v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
        };

        const contrastRatio = (fg, bg) => {
          const l1 = relLuminance(fg);
          const l2 = relLuminance(bg);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };

        const getEffectiveBg = (el) => {
          let cur = el;
          while (cur) {
            const bg = parseRgb(getComputedStyle(cur).backgroundColor);
            if (bg && bg.a > 0.1) return bg;
            cur = cur.parentElement;
          }
          return { r: 255, g: 255, b: 255, a: 1 };
        };

        const clone = document.documentElement.cloneNode(true);
        clone.querySelectorAll('input[type="password"], input[type="hidden"]').forEach((el) => {
          el.removeAttribute('value');
        });
        clone.querySelectorAll('script').forEach((s) => {
          if (!s.getAttribute('src') && s.textContent && s.textContent.length > 2000) {
            s.textContent = '/* compacted inline script */';
          }
        });
        clone.querySelectorAll('style').forEach((st) => {
          if (st.textContent && st.textContent.length > 14000) {
            st.textContent = '/* compacted inline style */';
          }
        });

        const serialized = clone.outerHTML;
        const doctype = document.doctype ? '<!DOCTYPE ' + document.doctype.name + '>\\n' : '<!DOCTYPE html>\\n';
        const html = (doctype + serialized).slice(0, 480000);

        const bodyText = (document.body && document.body.innerText ? document.body.innerText : '').trim();
        const wordCount = bodyText ? bodyText.split(/\\s+/).filter(Boolean).length : 0;

        const meaningfulElementCount = (() => {
          const imgs = document.querySelectorAll('img').length;
          const links = document.querySelectorAll('a').length;
          const btns = document.querySelectorAll('button').length;
          let roleBtns = 0;
          document.querySelectorAll('[role="button"]').forEach((el) => {
            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            if (tag !== 'button' && tag !== 'a') roleBtns += 1;
          });
          let fields = 0;
          document.querySelectorAll('input, select, textarea').forEach((el) => {
            const t = (el.getAttribute('type') || '').toLowerCase();
            if (t !== 'hidden') fields += 1;
          });
          return imgs + links + btns + roleBtns + fields;
        })();

        const fonts = new Set();
        const fontSizes = new Set();
        const palette = new Set();
        const spacings = new Set();
        let lowContrastNodes = 0;
        let minContrast = 21;

        const bodyStyle = document.body ? getComputedStyle(document.body) : null;
        const bodyFontSizePx = bodyStyle ? Math.round(parseFloat(bodyStyle.fontSize) || 16) : 16;
        if (bodyStyle && bodyStyle.fontFamily) {
          fonts.add(bodyStyle.fontFamily.split(',')[0].replace(/["']/g, '').trim());
        }

        const elements = Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,section,main,header,footer,nav,div')).slice(0, 260);
        for (const el of elements) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const fam = cs.fontFamily ? cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() : '';
          if (fam) fonts.add(fam);
          const fs = parseFloat(cs.fontSize);
          if (fs > 0) fontSizes.add(Math.round(fs));
          const fg = parseRgb(cs.color);
          const bg = parseRgb(cs.backgroundColor);
          if (fg && fg.a > 0.2) palette.add(rgbToHex(fg));
          if (bg && bg.a > 0.2) palette.add(rgbToHex(bg));
          for (const prop of ['paddingTop', 'paddingBottom', 'marginTop', 'marginBottom']) {
            const val = parseFloat(cs[prop]);
            if (val > 0 && val <= 160) spacings.add(Math.round(val));
          }
        }

        const isInlineInText = (el) => {
          const tag = el.tagName ? el.tagName.toLowerCase() : '';
          const role = (el.getAttribute('role') || '').toLowerCase();
          if (tag !== 'a' && role !== 'link') return false;
          const cs = getComputedStyle(el);
          if (cs.display !== 'inline') return false;
          const block = el.closest('p, li, dd, dt, td, th, blockquote, figcaption, article, section, div');
          if (!block) return false;
          const cloneBlock = block.cloneNode(true);
          cloneBlock.querySelectorAll('a, button, nav, [role="button"]').forEach((n) => n.remove());
          const surroundingText = (cloneBlock.textContent || '').replace(/\\s+/g, ' ').trim();
          return /[a-zA-Z0-9]{2,}/.test(surroundingText);
        };

        const rawTapTargetBoxes = [];
        document.querySelectorAll('a, button, [role="button"], input, select, textarea').forEach((el, idx) => {
          if (idx > 140) return;
          const tag = el.tagName ? el.tagName.toLowerCase() : '';
          if (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'hidden') return;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          rawTapTargetBoxes.push({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            isInlineInText: isInlineInText(el),
          });
        });

        document.querySelectorAll('h1,h2,h3,p,a,button,li,span').forEach((el, idx) => {
          if (idx > 140) return;
          const direct = Array.from(el.childNodes)
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent || '')
            .join('')
            .trim();
          if (!direct) return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          const cs = getComputedStyle(el);
          const fg = parseRgb(cs.color);
          if (!fg || fg.a < 0.2) return;
          const bg = getEffectiveBg(el);
          const ratio = contrastRatio(fg, bg);
          if (ratio < minContrast) minContrast = ratio;
          const fs = parseFloat(cs.fontSize) || 14;
          const bold = Number(cs.fontWeight) >= 700;
          const isLarge = fs >= 24 || (bold && fs >= 18.66);
          if (ratio < (isLarge ? 3.0 : 4.5)) lowContrastNodes += 1;
        });

        const spacingArr = Array.from(spacings).slice(0, 30);
        const onGrid = spacingArr.filter((v) => v % 4 === 0).length;

        const nav = performance.getEntriesByType('navigation')[0];
        const paints = performance.getEntriesByType('paint');
        const fp = paints.find((p) => p.name === 'first-paint');
        const fcp = paints.find((p) => p.name === 'first-contentful-paint');
        const resources = performance.getEntriesByType('resource');
        const transferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);

        const runtimeTiming = {
          ttfbMs: nav ? Math.round(Math.max(0, nav.responseStart - nav.requestStart)) : undefined,
          domInteractiveMs: nav ? Math.round(Math.max(0, nav.domInteractive)) : undefined,
          domContentLoadedMs: nav ? Math.round(Math.max(0, nav.domContentLoadedEventEnd)) : undefined,
          loadEventMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : undefined,
          firstPaintMs: fp ? Math.round(fp.startTime) : undefined,
          fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
          transferSizeKb: Math.round(((nav ? nav.transferSize : 0) + transferBytes) / 1024),
        };

        const perfMem = performance.memory;
        const memoryTelemetry = {
          usedJsHeapMb: perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : undefined,
          totalJsHeapMb: perfMem ? Number((perfMem.totalJSHeapSize / (1024 * 1024)).toFixed(1)) : undefined,
          jsHeapLimitMb: perfMem ? Number((perfMem.jsHeapSizeLimit / (1024 * 1024)).toFixed(1)) : undefined,
          styleRuleCount: Array.from(document.styleSheets || []).reduce((acc, sheet) => {
            try {
              return acc + (sheet.cssRules ? sheet.cssRules.length : 0);
            } catch {
              return acc;
            }
          }, 0),
          decodedImageCount: document.querySelectorAll('img').length,
          canvasCount: document.querySelectorAll('canvas').length,
          iframeCount: document.querySelectorAll('iframe').length,
          svgCount: document.querySelectorAll('svg').length,
          source: perfMem ? 'chromium-performance-memory' : 'dom-only',
        };

        return {
          title: document.title || '',
          html,
          wordCount,
          meaningfulElementCount,
          rawTapTargetBoxes,
          renderedMetricsRaw: {
            fontFamilies: Array.from(fonts).slice(0, 12),
            fontSizesPx: Array.from(fontSizes).sort((a, b) => a - b).slice(0, 20),
            bodyFontSizePx,
            paletteHexCount: palette.size,
            paletteSample: Array.from(palette).slice(0, 12),
            spacingValuesPx: spacingArr,
            spacingOnGridRatio: spacingArr.length ? Number((onGrid / spacingArr.length).toFixed(2)) : 1,
            lowContrastNodes,
            minContrastRatio: Number(minContrast.toFixed(2)),
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            runtimeTiming,
            memoryTelemetry,
          },
        };
      })()`)) as {
        title: string;
        html: string;
        wordCount: number;
        meaningfulElementCount: number;
        rawTapTargetBoxes: Array<{
          left: number;
          top: number;
          right: number;
          bottom: number;
          width: number;
          height: number;
          isInlineInText?: boolean;
        }>;
        renderedMetricsRaw: Record<string, unknown>;
      };

      let screenshotDataUrl: string | undefined;
      try {
        const b64 = (await page.screenshot({
          type: 'jpeg',
          quality: 58,
          encoding: 'base64',
        })) as string;
        if (b64 && b64.length < 1_200_000) {
          screenshotDataUrl = `data:image/jpeg;base64,${b64}`;
        }
      } catch {
        // screenshot is best-effort
      }

      const finalUrl = redactUrlSecrets(page.url() || safeTarget.url.toString());
      const cleanHtml = redactSensitiveHtml(domCapture.html);
      const cleanTitle = redactSensitiveText(domCapture.title || finalUrl).slice(0, 140);
      const tapEval = evaluateTapTargets(
        Array.isArray(domCapture.rawTapTargetBoxes) ? domCapture.rawTapTargetBoxes : [],
        TAP_TARGET_MIN_CSS_PX,
      );
      const renderedMetrics = sanitizeRenderedMetrics({
        ...domCapture.renderedMetricsRaw,
        smallTapTargets: tapEval.smallTapTargets,
        totalTapTargets: tapEval.totalTapTargets,
        exemptInlineTapTargets: tapEval.exemptInlineTapTargets,
        exemptSpacingTapTargets: tapEval.exemptSpacingTapTargets,
        tapTargetThresholdPx: TAP_TARGET_MIN_CSS_PX,
        ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
      });

      if (!renderedMetrics || (domCapture.wordCount < 30 && domCapture.meaningfulElementCount < 3)) {
        throw unprocessableEntity(
          `Even after executing JavaScript, this page had insufficient content to score (${domCapture.wordCount} visible word(s) and ${domCapture.meaningfulElementCount} interactive/media element(s); at least 30 visible words or 3 meaningful elements are required).`,
          'INSUFFICIENT_CONTENT',
          {
            status: 'insufficient-content',
            url: finalUrl,
            wordCount: domCapture.wordCount,
            meaningfulElementCount: domCapture.meaningfulElementCount,
            scoringVersion: SCORING_VERSION,
          },
        );
      }

      return {
        html: cleanHtml,
        finalUrl,
        title: cleanTitle,
        renderedMetrics,
        wordCount: domCapture.wordCount,
        renderTimeMs: Date.now() - startedAt,
      };
    } finally {
      await context.close().catch(() => {});
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AppHttpError') {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Unable to render this page.';
    throw badGateway(
      `Browser renderer could not complete for this page (${msg.slice(0, 160)}). Try Paste Rendered HTML or run the PageLens Chrome Extension.`,
      'RENDER_FAILED',
    );
  } finally {
    if (browser) {
      if (remote) {
        await browser.disconnect().catch(() => {});
      } else {
        await browser.close().catch(() => {});
      }
    }
  }
}
