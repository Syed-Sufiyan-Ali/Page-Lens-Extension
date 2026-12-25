import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Maximize2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { buildAuthHeaders } from '../lib/auth';
import { normalizeUrlInput } from '../lib/urlUtils';
import type {
  CapturedScreenshotItem,
  ScreenshotCaptureResponse,
  ScreenshotFormat,
  ScreenshotViewport,
} from '../types/audit';
import { ApertureMark, MagneticButton } from './LensMotion';

interface ScreenshotStudioViewProps {
  initialUrl?: string;
  onNotify?: (msg: string) => void;
  onOpenInstallGuide?: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function safeSlugFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.hostname.replace(/[^a-z0-9.-]/gi, '-').toLowerCase() || 'webpage';
  } catch {
    return 'webpage';
  }
}

export function ScreenshotStudioView({
  initialUrl = '',
  onNotify,
  onOpenInstallGuide,
}: ScreenshotStudioViewProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [viewports, setViewports] = useState<ScreenshotViewport[]>(['desktop', 'mobile']);
  const [format, setFormat] = useState<ScreenshotFormat>('jpeg');
  const [includeGeminiSummary, setIncludeGeminiSummary] = useState(true);
  const [permissionGranted, setPermissionGranted] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScreenshotCaptureResponse | null>(null);
  const [zoomedItem, setZoomedItem] = useState<CapturedScreenshotItem | null>(null);

  const toggleViewport = (vp: ScreenshotViewport) => {
    setViewports((prev) => {
      if (prev.includes(vp)) {
        return prev.length > 1 ? prev.filter((item) => item !== vp) : prev;
      }
      return [...prev, vp];
    });
  };

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeUrlInput(urlInput, { stripHash: true, allowLocalhost: false });
    if (!normalized) {
      setError('Enter a valid public website or profile URL (for example, https://example.com).');
      return;
    }
    if (!permissionGranted) {
      setError('Confirm permission that the URL is public and you are authorized to capture it.');
      return;
    }

    setError(null);
    setResult(null);
    setIsLoading(true);
    setUrlInput(normalized);

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 32_000) : undefined;

    try {
      const res = await fetch('/api/screenshots', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          url: normalized,
          permissionGranted: true,
          viewports,
          format,
          includeGeminiSummary,
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const rawText = await res.text();
      let payload: Record<string, unknown> | null = null;
      try {
        payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        payload = null;
      }
      if (!res.ok) {
        const msg =
          payload && typeof payload.error === 'string'
            ? payload.error
            : `Screenshot capture failed (HTTP ${res.status}).`;
        throw new Error(msg);
      }
      if (!payload) {
        throw new Error(`Unexpected response from screenshot service (HTTP ${res.status}).`);
      }

      const data = payload as unknown as ScreenshotCaptureResponse;
      setResult(data);
      onNotify?.(`Captured ${data.screenshots.length} screenshot(s)`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Screenshot capture timed out. Try unchecking Full Page or check that the URL responds quickly.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to capture screenshots for this URL.');
      }
    } finally {
      if (timer) window.clearTimeout(timer);
      setIsLoading(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!result || result.screenshots.length === 0) return;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      const slug = safeSlugFromUrl(result.finalUrl);
      for (const shot of result.screenshots) {
        const b64 = shot.dataUrl.split(',')[1];
        if (!b64) continue;
        const ext = shot.mimeType === 'image/png' ? 'png' : 'jpg';
        zip.file(`pagelens-${slug}-${shot.viewport}.${ext}`, b64, { base64: true });
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `pagelens-screenshots-${slug}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      onNotify?.('Downloaded screenshot bundle (.zip)');
    } catch {
      setError('Could not package the screenshot archive. Download individual images below instead.');
    } finally {
      setIsZipping(false);
    }
  };

  const slug = result ? safeSlugFromUrl(result.finalUrl) : 'webpage';

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-8 px-4 py-6 sm:px-8 sm:py-9">
      {/* Header Plate */}
      <section className="relative overflow-hidden rounded-2xl surface-plate p-6 sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 workbench-grid opacity-30" />
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="font-mono text-xs text-[#762B3C]">
              Live Browser Capture · Desktop, Mobile &amp; Full Page
            </div>
            <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-[#241016] sm:text-3xl">
              Capture &amp; download live website screenshots
            </h1>
            <p className="text-sm leading-relaxed text-[#5A3F47]">
              Paste any public website or public profile URL to render real Desktop, Mobile, and Full-Page screenshots via headless Chromium—plus an optional Gemini visual layout summary—without taking screenshots manually.
            </p>
          </div>
          <div className="rounded-xl border border-[#521B29]/15 bg-[#F3EDE2]/80 px-4 py-3 text-xs text-[#4A2530] max-w-sm">
            <div className="font-semibold text-[#241016]">Note for private or logged-in profiles</div>
            <p className="mt-1 leading-relaxed text-[#5A3F47]">
              Sites behind a login wall (private LinkedIn, Instagram, Facebook) block anonymous server browsers. Open those in Chrome and use the{' '}
              {onOpenInstallGuide ? (
                <button
                  type="button"
                  onClick={onOpenInstallGuide}
                  className="font-semibold text-[#521B29] underline underline-offset-2 cursor-pointer"
                >
                  PageLens Extension
                </button>
              ) : (
                'PageLens Extension'
              )}{' '}
              to capture your active tab.
            </p>
          </div>
        </div>
      </section>

      {/* Capture Form */}
      <section className="rounded-2xl surface-plate p-6 sm:p-7">
        <form onSubmit={handleCapture} className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="space-y-1.5">
              <label htmlFor="screenshot-url-input" className="block text-xs font-semibold text-[#241016]">
                Public Website or Profile URL
              </label>
              <input
                id="screenshot-url-input"
                type="text"
                inputMode="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com or https://github.com/username"
                className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-4 py-3 text-sm text-[#241016] placeholder-[#8E7078] focus:border-[#521B29] focus:outline-none"
              />
            </div>

            <MagneticButton
              type="submit"
              disabled={isLoading}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-6 py-3 text-sm font-semibold text-[#FFF9F0] shadow-[0_12px_26px_-10px_rgba(82,27,41,0.55)] transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              <Camera className="h-4 w-4" />
              <span>{isLoading ? 'Capturing screenshots...' : 'Capture Screenshots'}</span>
            </MagneticButton>
          </div>

          <div className="grid gap-4 border-t border-[#EAE1D3] pt-4 md:grid-cols-3">
            {/* Viewport options */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#241016]">Viewports to capture</div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'desktop', label: 'Desktop 1440×900', icon: <Laptop className="h-3.5 w-3.5" /> },
                    { id: 'mobile', label: 'Mobile 390×844', icon: <Smartphone className="h-3.5 w-3.5" /> },
                    { id: 'fullpage', label: 'Full Page', icon: <Maximize2 className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((item) => {
                  const active = viewports.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleViewport(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[#521B29] bg-[#521B29] text-[#FFF9F0]'
                          : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/50'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Format */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#241016]">Image format</div>
              <div className="flex gap-2">
                {(['jpeg', 'png'] as const).map((fmt) => {
                  const active = format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setFormat(fmt)}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold uppercase transition-colors cursor-pointer ${
                        active
                          ? 'border-[#521B29] bg-[#521B29] text-[#FFF9F0]'
                          : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/50'
                      }`}
                    >
                      {fmt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Gemini Caption */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#241016]">Gemini visual summary</div>
              <label className="flex items-start gap-2.5 text-xs text-[#4A2530] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeGeminiSummary}
                  onChange={(e) => setIncludeGeminiSummary(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#C6B2A6] accent-[#521B29]"
                />
                <span>Have Gemini describe the captured layout (optional; capture itself runs via browser engine).</span>
              </label>
            </div>
          </div>

          {/* Authorization Confirmation */}
          <div className="rounded-xl border border-[#DDD0C2] bg-[#FAF4EA] p-4">
            <label className="flex items-start gap-3 text-xs leading-relaxed text-[#241016] cursor-pointer">
              <input
                type="checkbox"
                checked={permissionGranted}
                onChange={(e) => setPermissionGranted(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#C6B2A6] accent-[#521B29]"
              />
              <span>
                <span className="font-semibold">Permission &amp; public-page confirmation:</span> I confirm this URL is publicly accessible (not behind a login, paywall, or CAPTCHA) and I own or have permission to capture and download screenshots of it.
              </span>
            </label>
          </div>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-[#BE123C]/35 bg-[#FFF1F3] p-4 text-sm text-[#7F1D1D]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#BE123C]" />
          <div className="space-y-1">
            <div className="font-semibold">Screenshot capture could not complete</div>
            <p className="text-xs leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {isLoading && (
        <section className="flex flex-col items-center justify-center rounded-2xl surface-plate py-14 text-center">
          <ApertureMark size={54} spinning />
          <div className="mt-4 font-display text-lg font-semibold text-[#241016]">
            Rendering viewports in headless browser...
          </div>
          <p className="mt-1 text-xs text-[#5A3F47]">
            Capturing selected screen sizes directly from the live page without storing images on the server.
          </p>
        </section>
      )}

      {result && !isLoading && (
        <section className="space-y-6">
          {/* Result Summary & Batch Download Bar */}
          <div className="flex flex-col gap-4 rounded-2xl surface-plate p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#059669] font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {result.screenshots.length} screenshot(s) ready · Engine:{' '}
                  {result.engine === 'headless-chromium' ? 'Headless Chromium' : 'PageSpeed Fallback'}
                </span>
              </div>
              <h2 className="truncate font-display text-xl font-semibold text-[#241016]">
                {result.title}
              </h2>
              <a
                href={result.finalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-mono text-[#521B29] hover:underline break-all"
              >
                <span>{result.finalUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>

            <button
              type="button"
              onClick={handleDownloadAllZip}
              disabled={isZipping}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#521B29] px-4 py-2.5 text-xs font-semibold text-[#FFF9F0] hover:bg-[#762B3C] disabled:opacity-60 shrink-0 cursor-pointer"
            >
              <Archive className="h-4 w-4" />
              <span>{isZipping ? 'Packaging ZIP...' : 'Download All (.zip)'}</span>
            </button>
          </div>

          {result.loginWallDetected && result.loginWallNote && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-[#B45309]/35 bg-[#FFF9F0] p-4 text-xs text-[#4A3828]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
              <div className="space-y-1">
                <div className="font-semibold text-[#241016]">Sign-in wall detected on target site</div>
                <p className="leading-relaxed">{result.loginWallNote}</p>
              </div>
            </div>
          )}

          {result.geminiCaption && (
            <div className="flex items-start gap-3 rounded-xl border border-[#521B29]/20 bg-[#FAF4EA] p-4 text-xs text-[#241016]">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
              <div className="space-y-1">
                <div className="font-semibold text-[#521B29]">Gemini Visual Summary</div>
                <p className="leading-relaxed text-[#4A2530]">{result.geminiCaption}</p>
              </div>
            </div>
          )}

          {/* Screenshot Cards Grid */}
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {result.screenshots.map((shot) => {
              const ext = shot.mimeType === 'image/png' ? 'png' : 'jpg';
              const filename = `pagelens-${slug}-${shot.viewport}.${ext}`;
              return (
                <article
                  key={shot.id}
                  className="flex flex-col overflow-hidden rounded-2xl surface-plate"
                >
                  <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/75 px-4 py-3">
                    <div>
                      <div className="text-xs font-semibold text-[#241016]">{shot.label}</div>
                      <div className="font-mono text-[11px] text-[#5A3F47]">
                        {shot.width}×{shot.height} px · {formatBytes(shot.byteSize)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setZoomedItem(shot)}
                        aria-label={`Inspect ${shot.label}`}
                        className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-1.5 text-[#4A2530] hover:border-[#521B29] hover:text-[#241016] cursor-pointer"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={shot.dataUrl}
                        download={filename}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#521B29] px-2.5 py-1.5 text-[11px] font-semibold text-[#FFF9F0] hover:bg-[#762B3C] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </a>
                    </div>
                  </div>

                  <div className="flex-1 bg-[#F3EDE2] p-3">
                    <div className="overflow-hidden rounded-xl border border-[#DDD0C2] bg-[#FFFFFF] max-h-[380px]">
                      <img
                        src={shot.dataUrl}
                        alt={`${shot.label} capture of ${result.title}`}
                        className="block w-full h-auto object-cover object-top"
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-4 text-[11px] leading-relaxed text-[#5A3F47]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
            <span>{result.legalNotice}</span>
          </div>
        </section>
      )}

      {/* Lightbox Modal */}
      {zoomedItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedItem.label}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#241016]/75 p-4 backdrop-blur-xs"
          onClick={() => setZoomedItem(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-[#DDD0C2] bg-[#FFF9F0] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3] px-5 py-3">
              <div className="text-sm font-semibold text-[#241016]">
                {zoomedItem.label} · {zoomedItem.width}×{zoomedItem.height} px
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={zoomedItem.dataUrl}
                  download={`pagelens-${slug}-${zoomedItem.viewport}.${zoomedItem.mimeType === 'image/png' ? 'png' : 'jpg'}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#521B29] px-3 py-1.5 text-xs font-semibold text-[#FFF9F0] hover:bg-[#762B3C]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setZoomedItem(null)}
                  aria-label="Close preview"
                  className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-1.5 text-[#241016] hover:border-[#521B29] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto bg-[#F3EDE2] p-4">
              <img
                src={zoomedItem.dataUrl}
                alt={zoomedItem.label}
                className="mx-auto block max-w-full rounded-lg border border-[#DDD0C2]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
