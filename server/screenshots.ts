import { GoogleGenAI } from '@google/genai';
import type { Browser, HTTPRequest } from 'puppeteer-core';
import type {
  CapturedScreenshotItem,
  ScreenshotCaptureResponse,
  ScreenshotFormat,
  ScreenshotViewport,
} from '../src/types/audit.ts';
import { badGateway, badRequest, scrubSensitiveErrorText, unprocessableEntity } from './errors.ts';
import { redactSensitiveText, redactUrlSecrets } from './redact.ts';
import { launchSecureBrowser } from './renderer.ts';
import { assertSafeExternalUrl } from './security.ts';

const SCREENSHOT_LEGAL_NOTICE =
  'Captured ephemerally on request for a publicly accessible URL and delivered directly to your browser. PageLens does not store or redistribute captures; do not use automated captures to bypass logins, paywalls, or site Terms of Service.';

const LOGIN_URL_PATTERN =
  /(\/login|\/signin|\/sign-in|\/authwall|\/uas\/login|\/accounts\/login|accounts\.google\.com|\/checkpoint\/|\/challenge\/)/i;

const LOGIN_TITLE_PATTERN =
  /^(log\s*in|sign\s*in|sign\s*up|join\s+linkedin|login\s*•\s*instagram|security\s+check|attention\s+required)/i;

function detectLoginWall(finalUrl: string, title: string): boolean {
  return LOGIN_URL_PATTERN.test(finalUrl) || LOGIN_TITLE_PATTERN.test(title.trim());
}

function approxBytesFromBase64(b64: string): number {
  return Math.floor((b64.length * 3) / 4);
}

async function generateGeminiVisualSummary(
  imageBase64: string,
  mimeType: 'image/png' | 'image/jpeg',
  pageTitle: string,
  targetUrl: string,
): Promise<string | undefined> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !imageBase64) return undefined;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interactionPromise = ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction:
        'Describe the captured webpage screenshot concisely in 2 plain English sentences: what kind of page/profile it shows, its main visual layout, and whether any blocking/login overlay appeared. Never mention API keys or invent details not visible.',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text: `Captured page title: "${pageTitle}" (${targetUrl}). Summarize the visible screenshot.`,
        },
      ],
      store: false,
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('GEMINI_SUMMARY_TIMEOUT')), 9_000);
    });

    const interaction = await Promise.race([interactionPromise, timeoutPromise]);
    const text = interaction.output_text?.trim();
    return text ? redactSensitiveText(text).slice(0, 600) : undefined;
  } catch (err) {
    console.warn(
      '[screenshots] Gemini visual summary skipped:',
      scrubSensitiveErrorText(err instanceof Error ? err.message : String(err)),
    );
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface PsiScreenshotResponse {
  id?: string;
  lighthouseResult?: {
    finalUrl?: string;
    audits?: {
      'final-screenshot'?: {
        details?: {
          data?: string;
          width?: number;
          height?: number;
        };
      };
      'full-page-screenshot'?: {
        details?: {
          screenshot?: {
            data?: string;
            width?: number;
            height?: number;
          };
        };
      };
    };
  };
}

async function captureViaPageSpeedFallback(
  safeUrl: string,
  viewports: ScreenshotViewport[],
): Promise<{
  finalUrl: string;
  title: string;
  screenshots: CapturedScreenshotItem[];
}> {
  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('NO_PAGESPEED_FALLBACK');
  }

  const wantsMobile = viewports.includes('mobile');
  const wantsDesktop = viewports.includes('desktop') || viewports.includes('fullpage') || !wantsMobile;

  const screenshots: CapturedScreenshotItem[] = [];
  let resolvedUrl = safeUrl;

  const strategies: Array<{ strategy: 'desktop' | 'mobile'; targets: ScreenshotViewport[] }> = [];
  if (wantsDesktop) {
    const t: ScreenshotViewport[] = [];
    if (viewports.includes('desktop')) t.push('desktop');
    if (viewports.includes('fullpage')) t.push('fullpage');
    if (t.length === 0) t.push('desktop');
    strategies.push({ strategy: 'desktop', targets: t });
  }
  if (wantsMobile) {
    strategies.push({ strategy: 'mobile', targets: ['mobile'] });
  }

  for (const item of strategies) {
    const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    endpoint.searchParams.set('url', safeUrl);
    endpoint.searchParams.set('strategy', item.strategy);
    endpoint.searchParams.set('category', 'performance');
    endpoint.searchParams.set('key', apiKey);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16_000);
    try {
      const resp = await fetch(endpoint.toString(), {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as PsiScreenshotResponse;
      if (data.lighthouseResult?.finalUrl) {
        resolvedUrl = redactUrlSecrets(data.lighthouseResult.finalUrl);
      }
      const finalShot = data.lighthouseResult?.audits?.['final-screenshot']?.details;
      const fullShot = data.lighthouseResult?.audits?.['full-page-screenshot']?.details?.screenshot;

      for (const vp of item.targets) {
        const chosen = vp === 'fullpage' && fullShot?.data ? fullShot : finalShot;
        if (!chosen?.data || !chosen.data.startsWith('data:image/')) continue;
        const mimeMatch = /^data:(image\/(?:png|jpeg));base64,(.+)$/i.exec(chosen.data);
        if (!mimeMatch) continue;
        const mimeType = mimeMatch[1].toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg';
        const b64 = mimeMatch[2];
        screenshots.push({
          id: `${vp}-${item.strategy}`,
          label:
            vp === 'fullpage'
              ? 'Full Page (PageSpeed Capture)'
              : vp === 'mobile'
                ? 'Mobile Viewport (PageSpeed Capture)'
                : 'Desktop Viewport (PageSpeed Capture)',
          viewport: vp,
          width: chosen.width || (vp === 'mobile' ? 412 : 1350),
          height: chosen.height || (vp === 'mobile' ? 823 : 940),
          mimeType,
          dataUrl: chosen.data,
          byteSize: approxBytesFromBase64(b64),
          fullPage: vp === 'fullpage',
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (screenshots.length === 0) {
    throw new Error('PAGESPEED_NO_SCREENSHOTS');
  }

  return {
    finalUrl: resolvedUrl,
    title: new URL(resolvedUrl).hostname,
    screenshots,
  };
}

export async function captureWebsiteScreenshots(opts: {
  url: string;
  viewports?: ScreenshotViewport[];
  format?: ScreenshotFormat;
  includeGeminiSummary?: boolean;
  timeoutMs?: number;
}): Promise<ScreenshotCaptureResponse> {
  const startedAt = Date.now();
  let safeTarget: Awaited<ReturnType<typeof assertSafeExternalUrl>>;
  try {
    safeTarget = await assertSafeExternalUrl(opts.url);
  } catch (err) {
    throw badRequest(
      err instanceof Error ? err.message : 'Please enter a valid public http or https URL.',
      'UNSAFE_OR_INVALID_URL',
    );
  }
  const viewports: ScreenshotViewport[] =
    opts.viewports && opts.viewports.length > 0 ? Array.from(new Set(opts.viewports)) : ['desktop', 'mobile'];
  const requestedFormat: ScreenshotFormat = opts.format === 'png' ? 'png' : 'jpeg';
  const overallTimeoutMs = opts.timeoutMs ?? (process.env.VERCEL === '1' ? 24_000 : 30_000);

  let browser: Browser | null = null;
  let remote = false;

  try {
    const launched = await launchSecureBrowser();
    browser = launched.browser;
    remote = launched.remote;

    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      );

      page.on('dialog', (dialog) => {
        dialog.dismiss().catch(() => {});
      });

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
            if (!allowed) return request.abort('accessdenied');
            return request.continue();
          })
          .catch(() => {
            request.abort('failed').catch(() => {});
          });
      });

      const navBudget = Math.max(7_000, Math.min(15_000, overallTimeoutMs - (Date.now() - startedAt) - 5_000));
      try {
        await page.goto(safeTarget.url.toString(), {
          waitUntil: 'networkidle2',
          timeout: navBudget,
        });
      } catch (err) {
        if (
          err instanceof Error &&
          /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ABORTED/i.test(err.message)
        ) {
          throw unprocessableEntity(
            `Unable to load ${safeTarget.url.hostname} inside the browser renderer.`,
            'SCREENSHOT_NAVIGATION_FAILED',
          );
        }
        // Continue with whatever already rendered if networkidle2 timed out on background polling
      }

      // Let fonts & final layout settle cleanly
      await new Promise((r) => setTimeout(r, 450));
      await page
        .evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        .catch(() => {});

      const finalUrl = redactUrlSecrets(page.url() || safeTarget.url.toString());
      const rawTitle = await page.title().catch(() => '');
      const cleanTitle = redactSensitiveText(rawTitle || safeTarget.url.hostname).slice(0, 140);
      const loginWallDetected = detectLoginWall(finalUrl, cleanTitle);

      const screenshots: CapturedScreenshotItem[] = [];

      const captureSingle = async (params: {
        viewport: ScreenshotViewport;
        label: string;
        width: number;
        height: number;
        isMobile: boolean;
        deviceScaleFactor: number;
        fullPage: boolean;
      }) => {
        await page.setViewport({
          width: params.width,
          height: params.height,
          isMobile: params.isMobile,
          hasTouch: params.isMobile,
          deviceScaleFactor: params.deviceScaleFactor,
        });
        await new Promise((r) => setTimeout(r, 220));

        const docDims = (await page
          .evaluate(() => ({
            scrollHeight: Math.min(
              6000,
              Math.max(
                document.documentElement?.scrollHeight || 0,
                document.body?.scrollHeight || 0,
                window.innerHeight,
              ),
            ),
          }))
          .catch(() => ({ scrollHeight: params.height }))) as { scrollHeight: number };

        let usedFormat: ScreenshotFormat = requestedFormat;
        let b64 = (await page.screenshot({
          type: usedFormat,
          ...(usedFormat === 'jpeg' ? { quality: 82 } : {}),
          fullPage: params.fullPage,
          ...(params.fullPage
            ? {
                clip: {
                  x: 0,
                  y: 0,
                  width: params.width,
                  height: docDims.scrollHeight,
                },
              }
            : {}),
          encoding: 'base64',
        })) as string;

        // Keep responses safely below serverless JSON payload limits (~1.4 MB max per screenshot)
        if (b64.length > 1_500_000 && usedFormat === 'png') {
          usedFormat = 'jpeg';
          b64 = (await page.screenshot({
            type: 'jpeg',
            quality: 76,
            fullPage: params.fullPage,
            ...(params.fullPage
              ? {
                  clip: {
                    x: 0,
                    y: 0,
                    width: params.width,
                    height: docDims.scrollHeight,
                  },
                }
              : {}),
            encoding: 'base64',
          })) as string;
        }

        const mimeType: 'image/png' | 'image/jpeg' =
          usedFormat === 'png' ? 'image/png' : 'image/jpeg';

        screenshots.push({
          id: params.viewport,
          label: params.label,
          viewport: params.viewport,
          width: params.width,
          height: params.fullPage ? docDims.scrollHeight : params.height,
          mimeType,
          dataUrl: `data:${mimeType};base64,${b64}`,
          byteSize: approxBytesFromBase64(b64),
          fullPage: params.fullPage,
        });
      };

      if (viewports.includes('desktop')) {
        await captureSingle({
          viewport: 'desktop',
          label: 'Desktop (1440×900)',
          width: 1440,
          height: 900,
          isMobile: false,
          deviceScaleFactor: 1,
          fullPage: false,
        });
      }

      if (viewports.includes('fullpage')) {
        await captureSingle({
          viewport: 'fullpage',
          label: 'Full Page (Desktop)',
          width: 1440,
          height: 900,
          isMobile: false,
          deviceScaleFactor: 1,
          fullPage: true,
        });
      }

      if (viewports.includes('mobile')) {
        await captureSingle({
          viewport: 'mobile',
          label: 'Mobile (390×844)',
          width: 390,
          height: 844,
          isMobile: true,
          deviceScaleFactor: 2,
          fullPage: false,
        });
      }

      if (screenshots.length === 0) {
        throw badGateway('No screenshots could be captured for this URL.', 'SCREENSHOT_EMPTY');
      }

      let geminiCaption: string | undefined;
      let captionSource: 'gemini' | 'none' = 'none';
      if (opts.includeGeminiSummary) {
        const primary = screenshots[0];
        const b64Part = primary.dataUrl.split(',')[1] || '';
        const summary = await generateGeminiVisualSummary(
          b64Part,
          primary.mimeType,
          cleanTitle,
          finalUrl,
        );
        if (summary) {
          geminiCaption = summary;
          captionSource = 'gemini';
        }
      }

      return {
        url: safeTarget.url.toString(),
        finalUrl,
        title: cleanTitle,
        capturedAt: new Date().toISOString(),
        engine: 'headless-chromium',
        loginWallDetected,
        ...(loginWallDetected
          ? {
              loginWallNote:
                'This site redirected to a sign-in or verification screen. Anonymous server browsers cannot capture private/logged-in profiles—open the profile in Chrome and use the PageLens Chrome Extension to capture your active tab.',
            }
          : {}),
        ...(geminiCaption ? { geminiCaption } : {}),
        captionSource,
        screenshots,
        legalNotice: SCREENSHOT_LEGAL_NOTICE,
      };
    } finally {
      await context.close().catch(() => {});
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AppHttpError') {
      throw err;
    }

    // Attempt Google PageSpeed fallback when headless Chromium binary isn't available
    try {
      const psi = await captureViaPageSpeedFallback(safeTarget.url.toString(), viewports);
      const loginWallDetected = detectLoginWall(psi.finalUrl, psi.title);
      let geminiCaption: string | undefined;
      let captionSource: 'gemini' | 'none' = 'none';
      if (opts.includeGeminiSummary && psi.screenshots[0]) {
        const primary = psi.screenshots[0];
        const b64Part = primary.dataUrl.split(',')[1] || '';
        const summary = await generateGeminiVisualSummary(
          b64Part,
          primary.mimeType,
          psi.title,
          psi.finalUrl,
        );
        if (summary) {
          geminiCaption = summary;
          captionSource = 'gemini';
        }
      }

      return {
        url: safeTarget.url.toString(),
        finalUrl: psi.finalUrl,
        title: psi.title,
        capturedAt: new Date().toISOString(),
        engine: 'pagespeed-fallback',
        loginWallDetected,
        ...(loginWallDetected
          ? {
              loginWallNote:
                'This site showed a sign-in screen. For logged-in profiles, capture directly with the PageLens Chrome Extension.',
            }
          : {}),
        ...(geminiCaption ? { geminiCaption } : {}),
        captionSource,
        screenshots: psi.screenshots,
        legalNotice: SCREENSHOT_LEGAL_NOTICE,
      };
    } catch {
      // Fall through to structured error
    }

    const msg = scrubSensitiveErrorText(
      err instanceof Error ? err.message : 'Unable to capture screenshots for this URL.',
    );
    throw badGateway(
      `Headless browser screenshot engine could not run (${msg.slice(0, 150)}). Configure BROWSER_WS_ENDPOINT, CHROME_EXECUTABLE_PATH, or PAGESPEED_API_KEY in your environment, or use the PageLens Chrome Extension for live tab capture.`,
      'SCREENSHOT_CAPTURE_FAILED',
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
