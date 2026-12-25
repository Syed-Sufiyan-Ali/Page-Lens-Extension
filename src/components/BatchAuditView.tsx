import { AnimatePresence, motion } from 'framer-motion';
import { buildAuthHeaders } from '../lib/auth';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  Globe,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_BATCH_URLS,
  buildBatchSummaryText,
  computeSiteSummary,
  exportBatchAsCsv,
  formatShortPath,
  parseSitemapXmlClient,
  parseUrlListInput,
} from '../lib/batchUtils';
import { playMechanicalReload, playScanComplete, playTick } from '../lib/sound';
import { clearBatchSession, loadBatchSession, saveBatchSession, triggerFileDownload } from '../lib/storage';
import { normalizeUrlInput } from '../lib/urlUtils';
import type { AuditRecord, BatchJobItem, BatchSession, PillarId } from '../types/audit';
import {
  ApertureMark,
  LuminousDial,
  MagneticButton,
  SPRING_CRISP,
  toneBarClass,
  toneTextClass,
} from './LensMotion';

interface BatchAuditViewProps {
  onAuditCompleted: (audit: AuditRecord) => void;
  onInspectAudit: (audit: AuditRecord) => void;
  onNotify: (msg: string) => void;
  soundEnabled: boolean;
}

type InputTab = 'urls' | 'sitemap';
type SortMode = 'order' | 'score-asc' | 'score-desc' | 'originality' | 'url';

const PILLAR_BARS: Array<{ id: PillarId; label: string; short: string }> = [
  { id: 'uiux', label: 'UI / UX Clarity', short: 'UX' },
  { id: 'practicality', label: 'Practicality', short: 'PR' },
  { id: 'aesthetics', label: 'Aesthetics', short: 'AE' },
  { id: 'performance', label: 'Performance', short: 'PF' },
  { id: 'accessibility', label: 'Accessibility', short: 'A11Y' },
];

export function BatchAuditView({
  onAuditCompleted,
  onInspectAudit,
  onNotify,
  soundEnabled,
}: BatchAuditViewProps) {
  const [inputTab, setInputTab] = useState<InputTab>('urls');
  const [urlsText, setUrlsText] = useState('');
  const [sitemapUrl, setSitemapUrl] = useState('');
  const [sitemapLoading, setSitemapLoading] = useState(false);
  const [sitemapError, setSitemapError] = useState<string | null>(null);
  const [sitemapMeta, setSitemapMeta] = useState<{
    source: string;
    totalFound: number;
    isIndex: boolean;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [discoveredUrls, setDiscoveredUrls] = useState<string[]>([]);
  const [selectedSet, setSelectedSet] = useState<Set<string>>(() => new Set());
  const [filterQuery, setFilterQuery] = useState('');
  const [concurrency, setConcurrency] = useState<1 | 2 | 3>(2);
  const [sourceType, setSourceType] = useState<BatchSession['sourceType']>('urls');

  const [session, setSession] = useState<BatchSession | null>(() => loadBatchSession());
  const [isRunning, setIsRunning] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('order');
  const [allowJsRender, setAllowJsRender] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stopRef = useRef(false);
  const allowJsRenderRef = useRef(allowJsRender);
  const abortControllersRef = useRef<Set<AbortController>>(new Set());
  const sessionRef = useRef<BatchSession | null>(session);

  useEffect(() => {
    allowJsRenderRef.current = allowJsRender;
  }, [allowJsRender]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    return () => {
      stopRef.current = true;
      abortControllersRef.current.forEach((ctrl) => ctrl.abort());
      abortControllersRef.current.clear();
    };
  }, []);

  const parsedTextarea = useMemo(() => parseUrlListInput(urlsText, 120), [urlsText]);

  const applyDiscoveredUrls = (
    urls: string[],
    nextSourceType: BatchSession['sourceType'],
    autoSelectCount = 10,
  ) => {
    setDiscoveredUrls(urls);
    setSourceType(nextSourceType);
    setSelectedSet(new Set(urls.slice(0, Math.min(autoSelectCount, MAX_BATCH_URLS))));
    setFilterQuery('');
  };

  const handleLoadFromTextarea = () => {
    setSitemapError(null);
    if (parsedTextarea.urls.length === 0) {
      setSitemapError('Paste at least one valid website URL (for example, https://example.com).');
      return;
    }
    playTick(soundEnabled);
    applyDiscoveredUrls(parsedTextarea.urls, 'urls', MAX_BATCH_URLS);
    onNotify(`Loaded ${parsedTextarea.urls.length} unique URL${parsedTextarea.urls.length === 1 ? '' : 's'}`);
  };

  const handleSitemapFile = async (file: File) => {
    setSitemapError(null);
    if (!file.name.toLowerCase().endsWith('.xml') && !file.type.includes('xml') && !file.type.includes('text')) {
      setSitemapError('Please upload a sitemap .xml file.');
      return;
    }
    try {
      const xmlText = await file.text();
      const parsed = parseSitemapXmlClient(xmlText, file.name, 150);
      if (parsed.isIndex && parsed.urls.length === 0) {
        setSitemapError(
          `This file is a sitemap index linking to ${parsed.childSitemaps.length} child sitemaps. Paste the live sitemap URL above so PageLens can follow them automatically.`,
        );
        return;
      }
      if (parsed.urls.length === 0) {
        setSitemapError('No valid page URLs (<loc>) were found inside that XML file.');
        return;
      }
      playTick(soundEnabled);
      setSitemapMeta({
        source: file.name,
        totalFound: parsed.totalFound,
        isIndex: parsed.isIndex,
      });
      applyDiscoveredUrls(parsed.urls, 'sitemap-file', 10);
      onNotify(`Found ${parsed.urls.length} page URL${parsed.urls.length === 1 ? '' : 's'} in ${file.name}`);
    } catch {
      setSitemapError('Could not read that XML file. Make sure it is valid UTF-8 sitemap XML.');
    }
  };

  const handleFetchSitemap = async () => {
    setSitemapError(null);
    const trimmed = sitemapUrl.trim();
    if (!trimmed) {
      setSitemapError('Enter a sitemap URL (for example, https://example.com/sitemap.xml).');
      return;
    }
    const normalized = normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false });
    if (!normalized) {
      setSitemapError('Please enter a valid website or sitemap URL (for example, example.com/sitemap.xml).');
      return;
    }
    setSitemapUrl(normalized);
    setSitemapLoading(true);
    playTick(soundEnabled);
    try {
      const res = await fetch('/api/sitemap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized, maxUrls: 150 }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        if (data && typeof data.error === 'string') throw new Error(data.error);
        const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
        throw new Error(
          res.status === 404
            ? 'The /api/sitemap endpoint returned 404 on this host. Upload your sitemap.xml file directly or redeploy with the updated api/ folder.'
            : `Sitemap fetch failed (HTTP ${res.status})${snippet ? `: ${snippet}` : ''}`,
        );
      }
      const urls = Array.isArray(data?.urls) ? (data.urls as string[]) : [];
      if (urls.length === 0) {
        throw new Error('No page URLs were returned from that sitemap.');
      }
      setSitemapMeta({
        source: typeof data?.source === 'string' ? data.source : trimmed,
        totalFound: typeof data?.totalFound === 'number' ? data.totalFound : urls.length,
        isIndex: Boolean(data?.isIndex),
      });
      applyDiscoveredUrls(urls, 'sitemap-url', 10);
      onNotify(`Loaded ${urls.length} URL${urls.length === 1 ? '' : 's'} from sitemap`);
    } catch (err) {
      setSitemapError(err instanceof Error ? err.message : 'Unable to fetch sitemap XML.');
    } finally {
      setSitemapLoading(false);
    }
  };

  const filteredDiscovered = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return discoveredUrls;
    return discoveredUrls.filter((u) => u.toLowerCase().includes(q));
  }, [discoveredUrls, filterQuery]);

  const toggleUrl = (url: string) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(url)) {
        next.delete(url);
      } else {
        if (next.size >= MAX_BATCH_URLS) {
          onNotify(`Batch limit is ${MAX_BATCH_URLS} pages per run`);
          return prev;
        }
        next.add(url);
      }
      return next;
    });
  };

  const updateSession = (updater: (prev: BatchSession | null) => BatchSession | null) => {
    setSession((prev) => {
      const next = updater(prev);
      if (next) {
        saveBatchSession(next);
      }
      return next;
    });
  };

  const gradeSingleItem = async (item: BatchJobItem): Promise<BatchJobItem> => {
    const controller = new AbortController();
    abortControllersRef.current.add(controller);
    const timeoutId = window.setTimeout(() => controller.abort(), 32_000);
    try {
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mode: 'url', url: item.url }),
        signal: controller.signal,
      });
      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const shouldTryBrowserRender =
          allowJsRenderRef.current &&
          ((res.status === 422 && data && data.status === 'needs-rendering') ||
            (data && data.canRender === true));

        if (shouldTryBrowserRender) {
          const renderController = new AbortController();
          abortControllersRef.current.add(renderController);
          const renderTimeout = window.setTimeout(() => renderController.abort(), 34_000);
          try {
            const renderRes = await fetch('/api/render', {
              method: 'POST',
              headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ url: item.url, permissionGranted: true }),
              signal: renderController.signal,
            });
            const renderRaw = await renderRes.text();
            const renderData = renderRaw ? (JSON.parse(renderRaw) as Record<string, unknown>) : null;
            if (!renderRes.ok || !renderData || typeof renderData.html !== 'string') {
              const rCode = renderData && typeof renderData.code === 'string' ? renderData.code : '';
              const rErr =
                (renderData && typeof renderData.error === 'string' && renderData.error) ||
                `Browser render failed (HTTP ${renderRes.status}).`;
              return {
                ...item,
                status: 'error',
                error: rCode === 'INSUFFICIENT_CONTENT' ? `Not enough content (${rCode}): ${rErr}` : rErr,
                finishedAt: new Date().toISOString(),
              };
            }

            const renderedGradeRes = await fetch('/api/grade', {
              method: 'POST',
              headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                mode: 'html',
                url: typeof renderData.finalUrl === 'string' ? renderData.finalUrl : item.url,
                title: typeof renderData.title === 'string' ? renderData.title : undefined,
                html: renderData.html,
                renderedMetrics: renderData.renderedMetrics,
                source: 'batch',
              }),
              signal: controller.signal,
            });
            const renderedGradeRaw = await renderedGradeRes.text();
            const renderedGradeData = renderedGradeRaw
              ? (JSON.parse(renderedGradeRaw) as Record<string, unknown>)
              : null;
            if (!renderedGradeRes.ok || !renderedGradeData) {
              const gCode =
                renderedGradeData && typeof renderedGradeData.code === 'string'
                  ? renderedGradeData.code
                  : '';
              const gErr =
                (renderedGradeData && typeof renderedGradeData.error === 'string' && renderedGradeData.error) ||
                `HTTP ${renderedGradeRes.status} while grading rendered page.`;
              return {
                ...item,
                status: 'error',
                error: gCode === 'INSUFFICIENT_CONTENT' ? `Not enough content (${gCode}): ${gErr}` : gErr,
                finishedAt: new Date().toISOString(),
              };
            }
            const renderedAudit = renderedGradeData as unknown as AuditRecord;
            onAuditCompleted(renderedAudit);
            return {
              ...item,
              status: 'done',
              audit: renderedAudit,
              error: undefined,
              finishedAt: new Date().toISOString(),
            };
          } finally {
            window.clearTimeout(renderTimeout);
            abortControllersRef.current.delete(renderController);
          }
        }

        if (res.status === 422 && data && data.status === 'needs-rendering') {
          return {
            ...item,
            status: 'needs-rendering',
            error:
              typeof data.message === 'string'
                ? data.message
                : 'Client-rendered SPA shell (<15 words). Grant render permission to execute scripts.',
            finishedAt: new Date().toISOString(),
          };
        }
        const errCode = data && typeof data.code === 'string' ? data.code : '';
        const baseMsg =
          data && typeof data.error === 'string'
            ? data.error
            : res.status === 502 || res.status === 503 || res.status === 504
              ? `Server timed out while grading page (HTTP ${res.status}). Retry below.`
              : `HTTP ${res.status} while grading page.`;
        const msg =
          errCode === 'INSUFFICIENT_CONTENT'
            ? `Not enough content (${errCode}): ${baseMsg}`
            : baseMsg;
        return {
          ...item,
          status: 'error',
          error: msg,
          finishedAt: new Date().toISOString(),
        };
      }
      if (!data) {
        return {
          ...item,
          status: 'error',
          error: 'Received empty or non-JSON grading response.',
          finishedAt: new Date().toISOString(),
        };
      }
      const audit = data as unknown as AuditRecord;
      onAuditCompleted(audit);
      return {
        ...item,
        status: 'done',
        audit,
        error: undefined,
        finishedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        if (stopRef.current) {
          return { ...item, status: 'cancelled', finishedAt: new Date().toISOString() };
        }
        return {
          ...item,
          status: 'error',
          error: 'Request timed out after 32 seconds while grading this URL. Retry below.',
          finishedAt: new Date().toISOString(),
        };
      }
      return {
        ...item,
        status: 'error',
        error: err instanceof Error ? err.message : 'Unable to grade page.',
        finishedAt: new Date().toISOString(),
      };
    } finally {
      window.clearTimeout(timeoutId);
      abortControllersRef.current.delete(controller);
    }
  };

  const runQueue = async (targetSession: BatchSession, idsToRun: string[]) => {
    if (idsToRun.length === 0) return;
    stopRef.current = false;
    setIsRunning(true);
    playMechanicalReload(soundEnabled);

    const queue = [...idsToRun];
    let completedCount = 0;

    const worker = async () => {
      while (!stopRef.current && queue.length > 0) {
        const nextId = queue.shift();
        if (!nextId) break;
        const current = sessionRef.current?.items.find((i) => i.id === nextId);
        if (!current) continue;

        const startedAt = new Date().toISOString();
        updateSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((it) =>
              it.id === nextId
                ? { ...it, status: 'scanning', error: undefined, startedAt }
                : it,
            ),
          };
        });

        const result = await gradeSingleItem({ ...current, status: 'scanning', startedAt });
        if (result.status === 'done') completedCount++;

        updateSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((it) => (it.id === nextId ? result : it)),
          };
        });
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, () => worker());
    await Promise.all(workers);

    if (stopRef.current) {
      updateSession((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.status === 'queued' || it.status === 'scanning'
              ? { ...it, status: 'cancelled' }
              : it,
          ),
        };
      });
      onNotify('Batch audit stopped');
    } else {
      playScanComplete(soundEnabled, completedCount > 0);
      onNotify(`Batch finished — graded ${completedCount} of ${idsToRun.length} page${idsToRun.length === 1 ? '' : 's'}`);
    }
    setIsRunning(false);
  };

  const handleStartBatch = async () => {
    setSitemapError(null);
    let urlsToRun = Array.from(selectedSet);
    let effectiveSource = sourceType;

    // Convenience: if user pasted URLs into textarea and clicked Run directly without pressing Load
    if (urlsToRun.length === 0 && inputTab === 'urls' && parsedTextarea.urls.length > 0) {
      urlsToRun = parsedTextarea.urls.slice(0, MAX_BATCH_URLS);
      effectiveSource = 'urls';
      applyDiscoveredUrls(parsedTextarea.urls, 'urls', MAX_BATCH_URLS);
    }

    if (urlsToRun.length === 0) {
      setSitemapError('Add or select at least one URL to start a batch audit.');
      return;
    }

    let label = `${urlsToRun.length} URL Batch`;
    try {
      const host = new URL(urlsToRun[0]).hostname;
      label = host;
    } catch {
      // fallback label
    }

    const items: BatchJobItem[] = urlsToRun.map((url, idx) => ({
      id: `batch-${Date.now()}-${idx}`,
      url,
      status: 'queued',
    }));

    const nextSession: BatchSession = {
      id: `session-${Date.now()}`,
      label,
      createdAt: new Date().toISOString(),
      sourceType: effectiveSource,
      items,
    };

    sessionRef.current = nextSession;
    setSession(nextSession);
    saveBatchSession(nextSession);
    await runQueue(nextSession, items.map((i) => i.id));
  };

  const handleStopBatch = () => {
    stopRef.current = true;
    abortControllersRef.current.forEach((ctrl) => ctrl.abort());
    abortControllersRef.current.clear();
  };

  const handleRetryIds = async (ids: string[]) => {
    if (!session || isRunning || ids.length === 0) return;
    const idSet = new Set(ids);
    const updated: BatchSession = {
      ...session,
      items: session.items.map((it) =>
        idSet.has(it.id) ? { ...it, status: 'queued', error: undefined } : it,
      ),
    };
    sessionRef.current = updated;
    setSession(updated);
    saveBatchSession(updated);
    await runQueue(updated, ids);
  };

  const handleClearBatch = () => {
    if (isRunning) handleStopBatch();
    setSession(null);
    clearBatchSession();
    onNotify('Cleared batch results');
  };

  const summary = useMemo(
    () => (session ? computeSiteSummary(session.items) : null),
    [session],
  );

  const sortedItems = useMemo(() => {
    if (!session) return [];
    const copy = [...session.items];
    if (sortMode === 'score-asc') {
      copy.sort((a, b) => (a.audit?.overallScore ?? 999) - (b.audit?.overallScore ?? 999));
    } else if (sortMode === 'score-desc') {
      copy.sort((a, b) => (b.audit?.overallScore ?? -1) - (a.audit?.overallScore ?? -1));
    } else if (sortMode === 'originality') {
      copy.sort(
        (a, b) =>
          (a.audit?.originality.originalityScore ?? 999) -
          (b.audit?.originality.originalityScore ?? 999),
      );
    } else if (sortMode === 'url') {
      copy.sort((a, b) => a.url.localeCompare(b.url));
    }
    return copy;
  }, [session, sortMode]);

  const progressRatio = summary && summary.total > 0
    ? (summary.done + summary.errors + summary.needsRendering + summary.cancelled) / summary.total
    : 0;

  const failedIds = useMemo(
    () =>
      session
        ? session.items
            .filter((i) => i.status === 'error' || i.status === 'cancelled')
            .map((i) => i.id)
        : [],
    [session],
  );

  const needsRenderingIds = useMemo(
    () =>
      session
        ? session.items
            .filter((i) => i.status === 'needs-rendering')
            .map((i) => i.id)
        : [],
    [session],
  );

  const handleGrantAndRenderIds = async (ids: string[]) => {
    setAllowJsRender(true);
    allowJsRenderRef.current = true;
    await handleRetryIds(ids);
  };

  const handleExportCsv = () => {
    if (!session) return;
    const slug = session.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'site';
    triggerFileDownload(`${slug}-batch-audit.csv`, exportBatchAsCsv(session), 'text/csv;charset=utf-8');
    onNotify('Downloaded batch CSV report');
  };

  const handleExportJson = () => {
    if (!session) return;
    const slug = session.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'site';
    triggerFileDownload(
      `${slug}-batch-audit.json`,
      JSON.stringify({ session, summary }, null, 2),
      'application/json',
    );
    onNotify('Downloaded batch JSON report');
  };

  const handleCopySummary = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(buildBatchSummaryText(session));
      onNotify('Copied site-wide audit summary');
    } catch {
      onNotify('Could not access clipboard');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#DDD0C2] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#241016] sm:text-4xl">
            Batch Site Audit
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A3F47]">
            Paste multiple URLs or upload a <span className="font-mono text-xs text-[#241016]">sitemap.xml</span> to grade an entire website in one pass—tracking live pillar averages, weakest pages, and writing style signals across every route.
          </p>
        </div>
        <div className="text-xs text-[#785B63]">
          Up to <span className="font-mono font-semibold text-[#241016]">{MAX_BATCH_URLS}</span> pages per run · Saved locally
        </div>
      </div>

      {/* Input Workbench Bento Card */}
      <div className="relative rounded-2xl surface-plate p-5 sm:p-6">
        <span className="pointer-events-none absolute top-2.5 left-2.5 h-2.5 w-2.5 border-t border-l border-[#521B29]/25" />
        <span className="pointer-events-none absolute right-2.5 bottom-2.5 h-2.5 w-2.5 border-r border-b border-[#521B29]/25" />

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD0C2] pb-4">
          <div className="inline-flex rounded-lg surface-recessed p-0.5">
            {(
              [
                { id: 'urls', label: 'Multiple URLs', icon: Link2 },
                { id: 'sitemap', label: 'Sitemap XML', icon: FileCode2 },
              ] as const
            ).map((tab) => {
              const active = inputTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    playTick(soundEnabled);
                    setInputTab(tab.id);
                    setSitemapError(null);
                  }}
                  className={`relative flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active ? 'text-[#FFF9F0]' : 'text-[#5A3F47] hover:text-[#241016]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="batchInputTab"
                      transition={SPRING_CRISP}
                      className="absolute inset-0 rounded-md bg-gradient-to-r from-[#521B29] to-[#762B3C]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#5A3F47]">
            <span>Parallel speed:</span>
            <div className="inline-flex rounded-md border border-[#DDD0C2] bg-[#FFF9F0] p-0.5">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    playTick(soundEnabled);
                    setConcurrency(n);
                  }}
                  className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    concurrency === n
                      ? 'bg-[#521B29] text-[#FFF9F0]'
                      : 'text-[#5A3F47] hover:text-[#241016]'
                  }`}
                >
                  {n}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <AnimatePresence mode="wait">
            {inputTab === 'urls' ? (
              <motion.div
                key="batch-tab-urls"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <label htmlFor="batch-urls-input" className="block text-xs font-medium text-[#5A3F47]">
                  Enter one URL per line (or separated by commas)
                </label>
                <textarea
                  id="batch-urls-input"
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.target.value)}
                  rows={5}
                  placeholder={`https://example.com\nhttps://example.com/about\nhttps://example.com/pricing\nhttps://example.com/docs`}
                  className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3.5 font-mono text-xs leading-relaxed text-[#241016] placeholder:text-[#9D858D] focus:border-[#521B29] focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#5A3F47]">
                    <span className="font-mono font-semibold text-[#241016]">
                      {parsedTextarea.urls.length}
                    </span>{' '}
                    valid unique URL{parsedTextarea.urls.length === 1 ? '' : 's'} detected
                    {parsedTextarea.invalidLines.length > 0 && (
                      <span className="ml-2 text-[#BE123C]">
                        · Skipped {parsedTextarea.invalidLines.length} invalid entry
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadFromTextarea}
                    disabled={parsedTextarea.urls.length === 0}
                    className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2 text-xs font-semibold text-[#241016] transition-colors hover:border-[#521B29] hover:text-[#521B29] disabled:opacity-50 cursor-pointer"
                  >
                    Preview URL List
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="batch-tab-sitemap"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="grid gap-4 lg:grid-cols-2"
              >
                {/* Live Sitemap URL */}
                <div className="flex flex-col justify-between rounded-xl surface-recessed p-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#241016]">
                      <Globe className="h-4 w-4 text-[#521B29]" />
                      <span>Fetch live sitemap URL</span>
                    </div>
                    <p className="mt-1 text-xs text-[#5A3F47]">
                      Paste a site root or <span className="font-mono">sitemap.xml</span> link—sitemap indexes are expanded automatically.
                    </p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <input
                      type="text"
                      value={sitemapUrl}
                      onChange={(e) => setSitemapUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleFetchSitemap();
                      }}
                      placeholder="https://example.com/sitemap.xml"
                      className="min-w-0 flex-1 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 font-mono text-xs text-[#241016] placeholder:text-[#9D858D] focus:border-[#521B29] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleFetchSitemap()}
                      disabled={sitemapLoading}
                      className="flex shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-3.5 py-2 text-xs font-semibold text-[#FFF9F0] transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
                    >
                      {sitemapLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Loading...</span>
                        </>
                      ) : (
                        <span>Fetch XML</span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Upload Sitemap XML File */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleSitemapFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                    isDragOver
                      ? 'border-[#521B29] bg-[#FAF1EE]'
                      : 'border-[#DDD0C2] bg-[#FFF9F0]/75 hover:border-[#521B29]/70 hover:bg-[#FAF1EE]/65'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xml,application/xml,text/xml"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleSitemapFile(file);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#521B29]/10 text-[#521B29]">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="mt-2.5 text-xs font-semibold text-[#241016]">
                    Upload sitemap.xml file
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#5A3F47]">
                    Drag &amp; drop here, or click to choose an XML file from your computer
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {sitemapError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-[#BE123C]/35 bg-[#FFF5F6] p-3 text-xs text-[#BE123C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#BE123C]" />
              <span>{sitemapError}</span>
            </div>
          )}

          {/* Discovered URL Selection List */}
          {discoveredUrls.length > 0 && (
            <div className="mt-5 rounded-xl surface-recessed p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#4A2530]">
                  <span className="font-semibold text-[#241016]">
                    {selectedSet.size} of {discoveredUrls.length}
                  </span>{' '}
                  pages selected (max {MAX_BATCH_URLS} per run)
                  {sitemapMeta && inputTab === 'sitemap' && (
                    <span className="ml-2 text-[#785B63]">
                      · from {sitemapMeta.source}
                      {sitemapMeta.isIndex ? ' (sitemap index)' : ''}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSet(new Set(discoveredUrls.slice(0, Math.min(10, MAX_BATCH_URLS))))
                    }
                    className="rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1 text-[11px] font-medium text-[#4A2530] hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                  >
                    First 10
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSet(
                        new Set(filteredDiscovered.slice(0, MAX_BATCH_URLS)),
                      )
                    }
                    className="rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1 text-[11px] font-medium text-[#4A2530] hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                  >
                    Select {Math.min(filteredDiscovered.length, MAX_BATCH_URLS)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSet(new Set())}
                    className="rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1 text-[11px] font-medium text-[#5A3F47] hover:text-[#241016] cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {discoveredUrls.length > 6 && (
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#785B63]" />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Filter URLs by path (e.g. /blog, /pricing)..."
                    className="w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] py-1.5 pl-8 pr-3 text-xs text-[#241016] placeholder:text-[#9D858D] focus:border-[#521B29] focus:outline-none"
                  />
                </div>
              )}

              <div className="mt-3 max-h-[220px] divide-y divide-[#EAE1D3] overflow-y-auto rounded-lg border border-[#DDD0C2] bg-[#FFF9F0]">
                {filteredDiscovered.map((url) => {
                  const checked = selectedSet.has(url);
                  return (
                    <label
                      key={url}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[#F3EDE2]/65 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUrl(url)}
                        className="h-3.5 w-3.5 shrink-0 accent-[#521B29] cursor-pointer"
                      />
                      <span className="truncate font-mono text-[11.5px] text-[#241016]">
                        {url}
                      </span>
                    </label>
                  );
                })}
                {filteredDiscovered.length === 0 && (
                  <div className="p-4 text-center text-xs text-[#785B63]">
                    No URLs match “{filterQuery}”.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Primary Launch Bar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-[#4A2530] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowJsRender}
                disabled={isRunning}
                onChange={(e) => {
                  playTick(soundEnabled);
                  setAllowJsRender(e.target.checked);
                }}
                className="h-3.5 w-3.5 accent-[#521B29] cursor-pointer"
              />
              <span>Grant permission to render JavaScript/React SPAs in headless browser</span>
            </label>
            <div className="flex items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={handleStopBatch}
                  className="flex items-center gap-1.5 rounded-lg border border-[#BE123C]/40 bg-[#FFF5F6] px-4 py-2.5 text-xs font-semibold text-[#BE123C] hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop Batch</span>
                </button>
              ) : (
                <MagneticButton
                  type="button"
                  onClick={() => void handleStartBatch()}
                  disabled={
                    selectedSet.size === 0 &&
                    !(inputTab === 'urls' && parsedTextarea.urls.length > 0)
                  }
                  className="rounded-lg bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] px-5 py-2.5 text-xs font-semibold text-[#FFF9F0] shadow-[0_14px_28px_-14px_rgba(82,27,41,0.55)] transition-all hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    Grade{' '}
                    {selectedSet.size > 0
                      ? selectedSet.size
                      : Math.min(parsedTextarea.urls.length, MAX_BATCH_URLS)}{' '}
                    Page
                    {(selectedSet.size || parsedTextarea.urls.length) === 1 ? '' : 's'}
                  </span>
                </MagneticButton>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Site-Wide Summary + Results */}
      {session && summary && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_CRISP}
          className="space-y-5"
        >
          {/* Progress Bar */}
          <div className="relative rounded-2xl surface-plate p-5 sm:p-6">
            <span className="pointer-events-none absolute top-2.5 left-2.5 h-2.5 w-2.5 border-t border-l border-[#521B29]/25" />
            <span className="pointer-events-none absolute right-2.5 bottom-2.5 h-2.5 w-2.5 border-r border-b border-[#521B29]/25" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-lg font-semibold text-[#241016]">
                    {session.label}
                  </h2>
                  {isRunning && (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#521B29]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Scanning {summary.scanning} active
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#5A3F47]">
                  {summary.done} graded · {summary.errors} failed · {summary.queued + summary.scanning} remaining of {summary.total}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isRunning && needsRenderingIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleGrantAndRenderIds(needsRenderingIds)}
                    className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-3 py-1.5 text-xs font-semibold text-[#FFF9F0] hover:brightness-110 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Render {needsRenderingIds.length} SPA Page{needsRenderingIds.length === 1 ? '' : 's'}</span>
                  </button>
                )}
                {!isRunning && failedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRetryIds(failedIds)}
                    className="flex items-center gap-1.5 rounded-lg border border-[#521B29]/35 bg-[#FAF1EE] px-3 py-1.5 text-xs font-semibold text-[#521B29] hover:bg-[#F3E2DF] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry {failedIds.length} Failed</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  disabled={summary.done === 0}
                  className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-medium text-[#4A2530] hover:border-[#521B29] hover:text-[#521B29] disabled:opacity-50 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Summary</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-medium text-[#4A2530] hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-medium text-[#4A2530] hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearBatch}
                  aria-label="Clear batch session"
                  title="Clear batch session"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] text-[#785B63] hover:border-[#BE123C]/40 hover:text-[#BE123C] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#EAE1D3]">
              <motion.div
                initial={false}
                animate={{ scaleX: Math.max(0.02, Math.min(1, progressRatio)) }}
                transition={{ duration: 0.28, ease: 'easeOut' }}
                style={{ transformOrigin: '0% 50%' }}
                className="h-full w-full rounded-full bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] will-change-transform transform-gpu"
              />
            </div>

            {/* Site-Wide Bento Averages */}
            <div className="mt-5 grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
              <div className="flex items-center gap-4 rounded-xl surface-recessed p-4">
                <LuminousDial
                  score={summary.avgOverallScore}
                  grade={summary.done > 0 ? summary.avgOverallGrade : '—'}
                  label="Site Avg"
                  size={88}
                  strokeWidth={7}
                />
                <div className="min-w-0 space-y-1 text-xs">
                  <div className="font-semibold text-[#241016]">
                    Style Score:{' '}
                    {summary.done > 0
                      ? summary.avgOriginalityScore === null
                        ? 'N/A'
                        : `${summary.avgOriginalityScore}%`
                      : '—'}
                  </div>
                  <div className="text-[#059669]">{summary.strongPages} strong (78+)</div>
                  <div className="text-[#521B29]">{summary.needsWorkPages} needs work</div>
                  <div className="text-[#BE123C]">{summary.criticalPages} critical (&lt;58)</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {PILLAR_BARS.map((p) => {
                  const score = summary.pillarAverages[p.id];
                  const isWeakest = summary.weakestPillar?.id === p.id && summary.done > 0;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        isWeakest
                          ? 'border-[#BE123C]/35 bg-[#FAF1EE]'
                          : 'border-[#DDD0C2] bg-[#FFF9F0]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#5A3F47]">{p.short}</span>
                        <span
                          className={`font-mono text-base font-semibold tabular-nums ${
                            summary.done > 0 ? toneTextClass(score) : 'text-[#785B63]'
                          }`}
                        >
                          {summary.done > 0 ? (score === null ? 'N/A' : score) : '—'}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EAE1D3]">
                        <motion.div
                          initial={false}
                          animate={{ scaleX: summary.done > 0 && score !== null ? score / 100 : 0 }}
                          transition={SPRING_CRISP}
                          style={{ transformOrigin: '0% 50%' }}
                          className={`h-full w-full rounded-full transform-gpu ${toneBarClass(score)}`}
                        />
                      </div>
                      <div className="mt-1.5 truncate text-[10.5px] text-[#785B63]">
                        {isWeakest ? 'Weakest pillar' : p.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Per-Page Results Table */}
          <div className="overflow-hidden rounded-2xl surface-plate">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3.5">
              <div className="text-xs font-semibold text-[#241016]">
                Page-by-Page Breakdown
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-[#785B63] mr-1">Sort:</span>
                {(
                  [
                    { id: 'order', label: 'Order' },
                    { id: 'score-asc', label: 'Lowest Score' },
                    { id: 'score-desc', label: 'Highest Score' },
                    { id: 'originality', label: 'Originality' },
                    { id: 'url', label: 'URL' },
                  ] as Array<{ id: SortMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSortMode(opt.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                      sortMode === opt.id
                        ? 'bg-gradient-to-r from-[#521B29] to-[#762B3C] text-[#FFF9F0] shadow-xs'
                        : 'bg-[#FFF9F0] text-[#5A3F47] hover:text-[#241016]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DDD0C2] bg-[#F3EDE2]/65 text-xs font-medium text-[#5A3F47]">
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Page</th>
                    <th className="px-3 py-2.5 text-right">Overall</th>
                    <th className="px-2 py-2.5 text-right">UX</th>
                    <th className="px-2 py-2.5 text-right">PR</th>
                    <th className="px-2 py-2.5 text-right">AE</th>
                    <th className="px-2 py-2.5 text-right">PF</th>
                    <th className="px-2 py-2.5 text-right">A11Y</th>
                    <th className="px-3 py-2.5 text-right">Style</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE1D3]">
                  {sortedItems.map((item) => {
                    const audit = item.audit;
                    return (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-[#F3EDE2]/65"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          {item.status === 'queued' && (
                            <span className="inline-flex items-center gap-1.5 text-[#785B63]">
                              <Clock className="h-3.5 w-3.5" />
                              Queued
                            </span>
                          )}
                          {item.status === 'scanning' && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#521B29]">
                              <ApertureMark size={16} spinning />
                              Grading
                            </span>
                          )}
                          {item.status === 'done' && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#059669]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Done
                            </span>
                          )}
                          {item.status === 'needs-rendering' && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#B45309]">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Needs Ext.
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#BE123C]">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Error
                            </span>
                          )}
                          {item.status === 'cancelled' && (
                            <span className="inline-flex items-center gap-1.5 text-[#785B63]">
                              <XCircle className="h-3.5 w-3.5" />
                              Stopped
                            </span>
                          )}
                        </td>

                        <td className="max-w-[300px] px-4 py-3">
                          <div className="truncate font-semibold text-[#241016]">
                            {audit?.title || formatShortPath(item.url)}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[#785B63]">
                            {item.url}
                          </div>
                          {item.error && (
                            <div className="mt-1 text-[11px] leading-snug text-[#BE123C]">
                              {item.error}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {audit ? (
                            <span className={`font-semibold ${toneTextClass(audit.overallScore)}`}>
                              {audit.overallScore === null
                                ? 'N/A'
                                : `${audit.overallScore} (${audit.overallGrade})`}
                            </span>
                          ) : (
                            <span className="text-[#9D858D]">—</span>
                          )}
                        </td>

                        {(['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'] as PillarId[]).map(
                          (pid) => (
                            <td
                              key={pid}
                              className="px-2 py-3 text-right font-mono text-[11.5px] tabular-nums text-[#4A2530]"
                            >
                              {audit ? (audit.pillars[pid].score ?? 'N/A') : '—'}
                            </td>
                          ),
                        )}

                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {audit ? (
                            <span className={toneTextClass(audit.originality.originalityScore)}>
                              {audit.originality.originalityScore === null
                                ? 'N/A'
                                : `${audit.originality.originalityScore}%`}
                            </span>
                          ) : (
                            <span className="text-[#9D858D]">—</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {audit ? (
                            <button
                              type="button"
                              onClick={() => onInspectAudit(audit)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1 text-[11px] font-semibold text-[#241016] hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                            >
                              <span>Inspect</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          ) : item.status === 'needs-rendering' && !isRunning ? (
                            <button
                              type="button"
                              onClick={() => void handleGrantAndRenderIds([item.id])}
                              className="inline-flex items-center gap-1 rounded-md bg-gradient-to-r from-[#521B29] to-[#762B3C] px-2.5 py-1 text-[11px] font-semibold text-[#FFF9F0] hover:brightness-110 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Grant &amp; Render</span>
                            </button>
                          ) : (item.status === 'error' || item.status === 'cancelled') && !isRunning ? (
                            <button
                              type="button"
                              onClick={() => void handleRetryIds([item.id])}
                              className="inline-flex items-center gap-1 rounded-md border border-[#521B29]/35 bg-[#FAF1EE] px-2.5 py-1 text-[11px] font-semibold text-[#521B29] hover:bg-[#F3E2DF] cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Retry</span>
                            </button>
                          ) : (
                            <span className="text-[#9D858D]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </motion.section>
      )}
    </div>
  );
}
