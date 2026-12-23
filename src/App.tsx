import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ArrowUpRight, ChevronUp, Menu, Puzzle } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { AdminPortalView } from './components/AdminPortalView';
import { AiStudioQuickFixModal } from './components/AiStudioQuickFixModal';
import { BatchAuditView } from './components/BatchAuditView';
import { CompetitorsPanel } from './components/CompetitorsPanel';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { ExtensionSimulator } from './components/ExtensionSimulator';
import { HistoryView } from './components/HistoryView';
import { InstallGuideView } from './components/InstallGuideView';
import { LandingPage } from './components/LandingPage';
import Logo from './components/Logo';
import {
  EASE_EDITORIAL,
  SPRING_CRISP,
  ScrollProgressRule,
} from './components/LensMotion';
import { OriginalityView } from './components/OriginalityView';
import { PillarInspector } from './components/PillarInspector';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { RenderPermissionModal } from './components/RenderPermissionModal';
import { SampleBrowserStage } from './components/SampleBrowserStage';
import { SupportView } from './components/SupportView';
import { SAMPLE_SITES } from './data/samples';
import { buildAuthHeaders, fetchAuthStatus } from './lib/auth';
import type { OrgSessionInfo } from './lib/auth';
import { CHROME_WEBSTORE_URL } from './lib/extensionLink';
import { exportAuditAsPdf } from './lib/pdfReport';
import { playCopyPop, playMechanicalReload, playScanComplete, playTick } from './lib/sound';
import { normalizeUrlInput } from './lib/urlUtils';
import {
  appendAuditToHistory,
  clearHistory,
  createOriginalityRecord,
  fetchServerHistory,
  loadHistory,
  loadSoundEnabled,
  mergeHistoryLists,
  removeHistoryItem,
  saveSoundEnabled,
} from './lib/storage';
import type { StoredHistoryItem } from './lib/storage';
import type {
  AuditRecord,
  InputMode,
  OriginalityReport,
  PillarId,
  SampleSitePreset,
} from './types/audit';

type AppView = 'home' | 'simulator' | 'batch' | 'originality' | 'history' | 'install' | 'privacy' | 'support' | 'admin';

function getInitialViewFromPath(): AppView {
  try {
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
    if (path === '/support' || path === '/help') return 'support';
    if (path === '/admin/sufiyan') return 'admin';
  } catch {
    // ignore
  }
  return 'home';
}

const SCAN_STAGES = [
  'Reading page markup...',
  'Checking performance & accessibility...',
  'Grading UI/UX, practicality & aesthetics...',
  'Running AI originality & cliché scan...',
];

export default function App() {
  const [view, setView] = useState<AppView>(() => getInitialViewFromPath());
  const [extMode, setExtMode] = useState<'sidepanel' | 'popup'>('sidepanel');
  const [inputMode, setInputMode] = useState<InputMode>('url');
  const [urlInput, setUrlInput] = useState('');
  const [htmlInput, setHtmlInput] = useState('');
  const [copyInput, setCopyInput] = useState('');
  const [selectedSample, setSelectedSample] = useState<SampleSitePreset | null>(SAMPLE_SITES[0]);
  const [selectedPillar, setSelectedPillar] = useState<PillarId>('uiux');

  const [history, setHistory] = useState<StoredHistoryItem[]>(() => loadHistory());
  const [storageBackend, setStorageBackend] = useState<'supabase' | 'memory' | 'offline'>('offline');
  const [retentionDays, setRetentionDays] = useState<number>(90);
  const [orgSession, setOrgSession] = useState<OrgSessionInfo | null>(null);
  const [setupRequired, setSetupRequired] = useState<boolean>(false);
  const [activeAudit, setActiveAudit] = useState<AuditRecord | null>(null);
  const [activeOriginality, setActiveOriginality] = useState<OriginalityReport | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanStepLabel, setScanStepLabel] = useState('');
  const [attemptedTarget, setAttemptedTarget] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsRenderingInfo, setNeedsRenderingInfo] = useState<{
    message: string;
    recommendation: string;
    url?: string;
  } | null>(null);
  const [renderCandidateUrl, setRenderCandidateUrl] = useState<string | null>(null);
  const [renderPermissionPrompt, setRenderPermissionPrompt] = useState<{
    url: string;
    reason: string;
    isBotBlock?: boolean;
  } | null>(null);
  const [autoRenderSession, setAutoRenderSession] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('pagelens_auto_render_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundEnabled());
  const [toast, setToast] = useState<string | null>(null);
  const [quickFixModalOpen, setQuickFixModalOpen] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pagelens_header_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [scrollHidden, setScrollHidden] = useState(false);

  const toastTimer = useRef<number | null>(null);
  const stageTimer = useRef<number | null>(null);
  const scanRequestIdRef = useRef(0);
  const lastScrollY = useRef(0);

  const showToast = (msg: string) => {
    setToast(msg);
    playCopyPop(soundEnabled);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const refreshServerHistory = () => {
    fetchServerHistory(50).then(({ items, storageBackend: backend, retentionDays: days }) => {
      setStorageBackend(backend);
      if (typeof days === 'number') setRetentionDays(days);
      if (items.length > 0) {
        setHistory((prev) => mergeHistoryLists(prev, items));
      }
    });
  };

  useEffect(() => {
    let active = true;
    fetchAuthStatus().then((status) => {
      if (!active) return;
      setSetupRequired(status.setupRequired);
      if (status.authenticated && status.session) {
        setOrgSession(status.session);
        fetchServerHistory(50).then(({ items, storageBackend: backend, retentionDays: days }) => {
          if (!active) return;
          setStorageBackend(backend);
          if (typeof days === 'number') setRetentionDays(days);
          if (items.length > 0) {
            setHistory((prev) => mergeHistoryLists(prev, items));
          }
        });
      } else {
        setOrgSession(null);
        setStorageBackend('offline');
      }
    });
    return () => {
      active = false;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (stageTimer.current) window.clearInterval(stageTimer.current);
    };
  }, []);

  // Keep canonical, og:url, and social share image URLs absolute for crawlers
  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    const absoluteOgImage = `${window.location.origin}/assets/aistudio/marquee-1400x560_c7ed7f3a.png`;

    let canonicalEl = document.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    let ogUrl = document.querySelector('meta[property="og:url"]');
    if (!ogUrl) {
      ogUrl = document.createElement('meta');
      ogUrl.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrl);
    }
    ogUrl.setAttribute('content', canonicalUrl);

    const ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg) ogImg.setAttribute('content', absoluteOgImage);
    const twImg = document.querySelector('meta[name="twitter:image"]');
    if (twImg) twImg.setAttribute('content', absoluteOgImage);
  }, []);

  // Keep browser Back/Forward in sync for /privacy route
  useEffect(() => {
    const onPopState = () => {
      setView(getInitialViewFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Sync per-view document title for clean navigation clarity
  useEffect(() => {
    const titles: Record<AppView, string> = {
      home: 'PageLens: Website Speed, SEO & AI Originality Checker',
      simulator: 'Live Website Grader | PageLens',
      batch: 'Batch Sitemap Audit | PageLens',
      originality: 'AI Originality Checker | PageLens',
      history: 'Audit History | PageLens',
      install: 'Add Chrome Extension | PageLens',
      privacy: 'Privacy Policy | PageLens Chrome Extension',
      support: 'Support & Help | PageLens Chrome Extension',
      admin: 'Admin Access | PageLens',
    };
    document.title = titles[view];
  }, [view]);

  // Smooth scroll-aware auto-collapse (GPU transform only, zero layout shift)
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;
        const delta = y - lastScrollY.current;
        if (y < 48) {
          setScrollHidden(false);
        } else if (delta > 8 && y > 120) {
          setScrollHidden(true);
        } else if (delta < -6) {
          setScrollHidden(false);
        }
        lastScrollY.current = y;
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const toggleHeaderCollapsed = () => {
    playTick(soundEnabled);
    setHeaderCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pagelens_header_collapsed_v1', String(next));
      } catch {
        // ignore
      }
      if (!next) setScrollHidden(false);
      return next;
    });
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveSoundEnabled(next);
      if (next) playMechanicalReload(true);
      return next;
    });
  };

  const runHeadlessRenderAndGrade = async (
    targetUrl: string,
    rememberSession = false,
    existingRequestId?: number,
  ) => {
    const requestId = existingRequestId ?? ++scanRequestIdRef.current;
    if (rememberSession) {
      setAutoRenderSession(true);
      try {
        sessionStorage.setItem('pagelens_auto_render_v1', 'true');
      } catch {
        // ignore storage errors
      }
    }

    setRenderPermissionPrompt(null);
    setNeedsRenderingInfo(null);
    setRenderCandidateUrl(null);
    setErrorMessage(null);
    setActiveAudit(null);
    setActiveOriginality(null);
    setAttemptedTarget(targetUrl);

    if (!existingRequestId) {
      playMechanicalReload(soundEnabled);
    }
    setIsScanning(true);

    const renderStages = [
      'Launching isolated headless browser...',
      'Executing page scripts & waiting for hydration...',
      'Capturing rendered DOM, fonts & contrast...',
      'Grading all 5 pillars & AI originality...',
    ];
    let stageIdx = 0;
    setScanStepLabel(renderStages[0]);
    if (stageTimer.current) window.clearInterval(stageTimer.current);
    stageTimer.current = window.setInterval(() => {
      stageIdx = Math.min(renderStages.length - 1, stageIdx + 1);
      setScanStepLabel(renderStages[stageIdx]);
    }, 2400);

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const renderTimeout = controller
      ? window.setTimeout(() => controller.abort(), 34_000)
      : undefined;

    try {
      const renderRes = await fetch('/api/render', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url: targetUrl, permissionGranted: true }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (requestId !== scanRequestIdRef.current) return;

      const renderRaw = await renderRes.text();
      if (requestId !== scanRequestIdRef.current) return;

      let renderData: Record<string, unknown> | null = null;
      try {
        renderData = renderRaw ? (JSON.parse(renderRaw) as Record<string, unknown>) : null;
      } catch {
        renderData = null;
      }

      if (!renderRes.ok || !renderData || typeof renderData.html !== 'string') {
        const errMsg =
          (renderData && typeof renderData.error === 'string' && renderData.error) ||
          `Headless rendering failed (HTTP ${renderRes.status}). Try pasting rendered HTML directly.`;
        throw new Error(errMsg);
      }

      setScanStepLabel('Grading rendered DOM, styles & originality...');

      const gradeController = typeof AbortController === 'function' ? new AbortController() : null;
      const gradeTimeout = gradeController
        ? window.setTimeout(() => gradeController.abort(), 32_000)
        : undefined;

      try {
        const gradeRes = await fetch('/api/grade', {
          method: 'POST',
          headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            mode: 'html',
            url: typeof renderData.finalUrl === 'string' ? renderData.finalUrl : targetUrl,
            title: typeof renderData.title === 'string' ? renderData.title : undefined,
            html: renderData.html,
            renderedMetrics: renderData.renderedMetrics,
            source: 'web',
          }),
          ...(gradeController ? { signal: gradeController.signal } : {}),
        });
        if (requestId !== scanRequestIdRef.current) return;

        const gradeRaw = await gradeRes.text();
        if (requestId !== scanRequestIdRef.current) return;
        const gradeData = gradeRaw ? (JSON.parse(gradeRaw) as Record<string, unknown>) : null;

        if (!gradeRes.ok || !gradeData) {
          const msg =
            (gradeData && typeof gradeData.error === 'string' && gradeData.error) ||
            `Grading rendered page failed (HTTP ${gradeRes.status}).`;
          throw new Error(msg);
        }

        const audit = gradeData as unknown as AuditRecord;
        setActiveAudit(audit);
        setActiveOriginality(audit.originality);
        setSelectedPillar('uiux');
        const nextHistory = appendAuditToHistory(audit);
        setHistory(nextHistory);
        playScanComplete(soundEnabled, audit.overallScore >= 72);
        showToast(`Rendered & graded ${audit.title} — ${audit.overallScore}/100 (${audit.overallGrade})`);
      } finally {
        if (gradeTimeout !== undefined) window.clearTimeout(gradeTimeout);
      }
    } catch (err) {
      if (requestId !== scanRequestIdRef.current) return;
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Browser rendering timed out. Retry once (warm browser cache is faster) or paste rendered HTML.'
          : err instanceof Error
            ? err.message
            : 'Unable to render this page in the headless browser.';
      setErrorMessage(msg);
    } finally {
      if (renderTimeout !== undefined) window.clearTimeout(renderTimeout);
      if (requestId === scanRequestIdRef.current) {
        if (stageTimer.current) {
          window.clearInterval(stageTimer.current);
          stageTimer.current = null;
        }
        setIsScanning(false);
        setScanStepLabel('');
      }
    }
  };

  const handleRunScan = async (overrideSample?: SampleSitePreset, overrideUrl?: string) => {
    const requestId = ++scanRequestIdRef.current;
    setErrorMessage(null);
    setNeedsRenderingInfo(null);
    setRenderCandidateUrl(null);
    setRenderPermissionPrompt(null);
    setActiveAudit(null);
    setActiveOriginality(null);
    let payload: Record<string, string>;
    let nextTargetLabel = '';

    if (overrideSample) {
      setSelectedSample(overrideSample);
      setUrlInput(overrideSample.url);
      nextTargetLabel = overrideSample.url;
      setAttemptedTarget(nextTargetLabel);
      payload = {
        mode: 'html',
        url: overrideSample.url,
        title: overrideSample.name,
        html: overrideSample.html,
      };
    } else if (overrideUrl || inputMode === 'url') {
      const trimmed = (overrideUrl ?? urlInput).trim();
      setSelectedSample(null);
      if (overrideUrl) {
        setInputMode('url');
      }
      if (!trimmed) {
        setAttemptedTarget(null);
        setErrorMessage('Enter a website URL to scan, or click one of the sample tabs.');
        return;
      }
      const normalized = normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false });
      if (!normalized) {
        setAttemptedTarget(trimmed);
        setErrorMessage('Please enter a valid web address (for example, example.com or https://example.com).');
        return;
      }
      if (normalized !== urlInput) {
        setUrlInput(normalized);
      }
      nextTargetLabel = normalized;
      setAttemptedTarget(nextTargetLabel);
      payload = { mode: 'url', url: normalized };
    } else if (inputMode === 'html') {
      setSelectedSample(null);
      nextTargetLabel = 'HTML Snapshot';
      setAttemptedTarget(nextTargetLabel);
      if (htmlInput.trim().length < 25) {
        setErrorMessage('Paste at least a small HTML snippet to inspect.');
        return;
      }
      payload = { mode: 'html', html: htmlInput, title: 'HTML Snapshot' };
    } else {
      setSelectedSample(null);
      nextTargetLabel = 'Pasted Copy Audit';
      setAttemptedTarget(nextTargetLabel);
      if (copyInput.trim().length < 40) {
        setErrorMessage('Paste at least 40 characters of copy to evaluate.');
        return;
      }
      payload = { mode: 'copy', text: copyInput, title: 'Pasted Copy Audit' };
    }

    playMechanicalReload(soundEnabled);
    setIsScanning(true);
    let stageIdx = 0;
    setScanStepLabel(SCAN_STAGES[0]);
    if (stageTimer.current) window.clearInterval(stageTimer.current);
    stageTimer.current = window.setInterval(() => {
      stageIdx = Math.min(SCAN_STAGES.length - 1, stageIdx + 1);
      setScanStepLabel(SCAN_STAGES[stageIdx]);
    }, 1500);

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const fetchTimeout = controller
      ? window.setTimeout(() => controller.abort(), 32_000)
      : undefined;

    try {
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (requestId !== scanRequestIdRef.current) return;
      const rawText = await res.text();
      if (requestId !== scanRequestIdRef.current) return;

      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        if (res.status === 422 && data && data.status === 'needs-rendering') {
          const renderTarget = typeof data.url === 'string' ? data.url : nextTargetLabel;
          const reason =
            typeof data.message === 'string'
              ? data.message
              : 'This page returned a client-rendered SPA shell with fewer than 15 visible words.';
          if (autoRenderSession && renderTarget && /^https?:\/\//i.test(renderTarget)) {
            await runHeadlessRenderAndGrade(renderTarget, false, requestId);
            return;
          }
          setNeedsRenderingInfo({
            message: reason,
            recommendation:
              typeof data.recommendation === 'string'
                ? data.recommendation
                : 'Grant permission to render in a headless browser, or use the PageLens Chrome Extension.',
            url: renderTarget || undefined,
          });
          if (renderTarget && /^https?:\/\//i.test(renderTarget)) {
            setRenderCandidateUrl(renderTarget);
            setRenderPermissionPrompt({ url: renderTarget, reason, isBotBlock: false });
          }
          setErrorMessage(null);
          return;
        }
        const snippet = rawText
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
        if (data && typeof data.error === 'string') {
          if (data.canRender === true && inputMode === 'url' && /^https?:\/\//i.test(nextTargetLabel)) {
            if (autoRenderSession) {
              await runHeadlessRenderAndGrade(nextTargetLabel, false, requestId);
              return;
            }
            setRenderCandidateUrl(nextTargetLabel);
            setRenderPermissionPrompt({
              url: nextTargetLabel,
              reason: data.error,
              isBotBlock: true,
            });
          }
          throw new Error(data.error);
        }
        if (res.status === 404) {
          const isVercel = snippet.includes('NOT_FOUND') || snippet.includes('bom1::') || /::[a-z0-9]+-\d+-/i.test(snippet);
          throw new Error(
            isVercel
              ? 'This Vercel deployment is serving static files without the /api/grade serverless endpoint. Push the latest repo (including the new api/ folder and vercel.json), set GEMINI_API_KEY in Vercel Environment Variables, and redeploy.'
              : `The grading backend endpoint (/api/grade) returned HTTP 404${
                  snippet ? ` ("${snippet}")` : ''
                }. Refresh the live Development App preview or republish the app so the backend API server is running.`,
          );
        }
        if (res.status === 500) {
          const isInvocationFailure =
            snippet.includes('FUNCTION_INVOCATION_FAILED') ||
            /::[a-z0-9]+-\d+-/i.test(snippet);
          throw new Error(
            isInvocationFailure
              ? 'The live server function crashed (HTTP 500 FUNCTION_INVOCATION_FAILED). Push and redeploy the latest repo (with the bundled api/index.mjs and updated vercel.json), verify GEMINI_API_KEY in Vercel Environment Variables, and open /api/health to confirm the runtime is up.'
              : `Request failed (HTTP 500): ${snippet || 'Internal server error'}. Check /api/health and server logs for details.`,
          );
        }
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          throw new Error(
            `The server timed out while grading this page (HTTP ${res.status}). Retry in a moment or paste the page HTML directly.`,
          );
        }
        const msg = snippet
          ? `Request failed (HTTP ${res.status}): ${snippet}`
          : `Request failed with HTTP ${res.status}. Please try again.`;
        throw new Error(msg);
      }
      if (!data) {
        const snippet = rawText
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
          : 'empty body';
        throw new Error(
          `Unexpected non-JSON response (HTTP ${res.status}): ${snippet}`,
        );
      }
      const audit = data as unknown as AuditRecord;
      if (overrideSample) {
        audit.sampleId = overrideSample.id;
      }
      setActiveAudit(audit);
      setActiveOriginality(audit.originality);
      setSelectedPillar('uiux');
      const nextHistory = appendAuditToHistory(audit);
      setHistory(nextHistory);
      playScanComplete(soundEnabled, audit.overallScore >= 72);
      showToast(`Graded ${audit.title} — ${audit.overallScore}/100 (${audit.overallGrade})`);
    } catch (err) {
      if (requestId !== scanRequestIdRef.current) return;
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'The grading request timed out after 32 seconds. Retry or paste the page HTML directly.'
          : err instanceof Error
            ? err.message
            : 'Unable to grade this site.';
      setErrorMessage(msg);
    } finally {
      if (fetchTimeout !== undefined) window.clearTimeout(fetchTimeout);
      if (requestId === scanRequestIdRef.current) {
        if (stageTimer.current) {
          window.clearInterval(stageTimer.current);
          stageTimer.current = null;
        }
        setIsScanning(false);
        setScanStepLabel('');
      }
    }
  };

  const handleOriginalityGenerated = (report: OriginalityReport) => {
    const record = createOriginalityRecord(report);
    const next = appendAuditToHistory(record);
    setHistory(next);
    setActiveOriginality(report);
    playScanComplete(soundEnabled, report.originalityScore >= 72);
    showToast(`Originality heuristic: ${report.originalityScore}% (${report.verdict})`);
  };

  const handleOpenHistoryItem = (item: StoredHistoryItem) => {
    playTick(soundEnabled);
    setActiveOriginality(item.originality);
    if (item.type === 'originality') {
      setView('originality');
    } else {
      setActiveAudit(item);
      const matchedSample = item.sampleId
        ? SAMPLE_SITES.find((s) => s.id === item.sampleId) || null
        : null;
      setSelectedSample(matchedSample);
      if (item.targetUrl) setUrlInput(item.targetUrl);
      setSelectedPillar('uiux');
      setView('simulator');
    }
  };

  const navigate = (next: AppView) => {
    playTick(soundEnabled);
    setView(next);
    try {
      const targetPath =
        next === 'privacy'
          ? '/privacy'
          : next === 'support'
            ? '/support'
            : next === 'admin'
              ? '/admin/sufiyan'
              : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ view: next }, '', targetPath);
      }
    } catch {
      // ignore history errors inside restricted iframes
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'simulator', label: 'Grader' },
    { id: 'batch', label: 'Batch' },
    { id: 'originality', label: 'Originality' },
    { id: 'history', label: 'History' },
    { id: 'install', label: 'Extension' },
  ];

  const activeDomainLabel =
    selectedSample?.url ||
    (inputMode === 'url' && urlInput.trim()) ||
    (inputMode === 'html' ? 'local://html-snapshot' : 'local://copy-draft');

  const isHeaderHidden = headerCollapsed || scrollHidden;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FBF7F2] text-[#241016] flex flex-col">
        {/* Compact floating reopen tab + collapsible 3-zone top bar hidden on minimalist Entry Gateway */}
        {view !== 'home' && (
          <>
            <AnimatePresence>
              {isHeaderHidden && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  transition={{ duration: 0.18, ease: EASE_EDITORIAL }}
                  onClick={() => {
                    playTick(soundEnabled);
                    setScrollHidden(false);
                    if (headerCollapsed) {
                      setHeaderCollapsed(false);
                      try {
                        localStorage.setItem('pagelens_header_collapsed_v1', 'false');
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  aria-label="Show navigation header"
                  title="Show navigation header"
                  className="fixed bottom-5 right-5 z-40 flex min-h-[38px] items-center gap-1.5 rounded-lg surface-plate px-3.5 py-2 text-xs font-medium text-[#241016] hover:border-[#5C1025] whitespace-nowrap cursor-pointer transform-gpu"
                >
                  <Menu className="h-3.5 w-3.5" />
                  <span>Menu</span>
                </motion.button>
              )}
            </AnimatePresence>

            {/* Collapsible 3-Zone Top Bar — translates smoothly on GPU transform */}
            <header
              className={`sticky top-0 z-30 border-b border-[#E2D4C9] bg-[#FBF7F2]/92 backdrop-blur-md shadow-[0_8px_28px_-24px_rgba(36,16,22,0.18)] transition-transform duration-200 ease-out will-change-transform transform-gpu ${
                isHeaderHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
              }`}
            >
          <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-8 px-5 sm:px-8">
            {/* Zone 1: Brand mark & wordmark */}
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-[#241016] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Logo size={26} className="shrink-0 rounded-md" />
              <span>PageLens</span>
            </button>

            {/* Zone 2: Clean single-line typography nav links */}
            <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
              {navItems.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`relative py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-[#241016]' : 'text-[#5E4B50] hover:text-[#241016]'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <motion.span
                        layoutId="topNavUnderline"
                        transition={SPRING_CRISP}
                        className="absolute inset-x-0 -bottom-[14px] h-[2px] bg-[#5C1025]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Add Extension CTA + header collapse */}
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={CHROME_WEBSTORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => playTick(soundEnabled)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#5C1025] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#3B0A16] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Puzzle className="h-3.5 w-3.5" />
                <span>Add Extension</span>
                <ArrowUpRight className="h-3 w-3 opacity-80" />
              </a>
              <button
                type="button"
                onClick={toggleHeaderCollapsed}
                aria-label="Collapse header bar"
                title="Collapse header for more reading space"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5D8CE] bg-[#FFFFFF] text-[#5E4B50] transition-colors hover:border-[#241016] hover:text-[#241016] shrink-0 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile Sub-Navigation tucked inside collapsible header */}
          <nav
            className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-[#E5D8CE] bg-[#F3ECE2] px-4 py-1.5"
            aria-label="Mobile navigation"
          >
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#241016] text-[#FFFFFF]'
                      : 'text-[#5E4B50] hover:text-[#241016]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
          <ScrollProgressRule />
        </header>
          </>
        )}

        {/* Main Workspace Viewport — Home renders full-bleed, tool views sit inside 1380px workbench */}
        <main className="flex-1 w-full">
          <AnimatePresence mode="wait">
            {view === 'home' && (
              <motion.div
                key="view-home"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="will-change-transform"
              >
                <LandingPage
                  onStartGrading={() => navigate('simulator')}
                  onOpenOriginality={() => navigate('originality')}
                  onLaunchFromSurvey={({ url, targetView = 'simulator', autoRun }) => {
                    if (url) {
                      setInputMode('url');
                      setSelectedSample(null);
                      setUrlInput(url);
                    }
                    navigate(targetView);
                    if (autoRun && url && targetView === 'simulator') {
                      window.setTimeout(() => {
                        void handleRunScan(undefined, url);
                      }, 120);
                    }
                  }}
                  soundEnabled={soundEnabled}
                  onToggleSound={toggleSound}
                />
              </motion.div>
            )}

            {view === 'simulator' && (
              <motion.div
                key="view-simulator"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] space-y-8 sm:space-y-10 px-4 py-6 sm:px-8 sm:py-9 will-change-transform"
              >
                {/* Refined Editorial Intro */}
                <div className="flex flex-col gap-4 border-b border-[#E2D4C9] pb-6 md:flex-row md:items-end md:justify-between">
                  <div className="max-w-2xl space-y-1.5">
                    <h1 className="font-display text-2xl font-semibold leading-[1.12] tracking-tight text-[#241016] sm:text-3xl lg:text-[2.2rem]">
                      Grade any website before you ship it
                    </h1>
                    <p className="text-sm leading-relaxed text-[#5E4B50]">
                      Preview the PageLens Chrome extension docked beside a live tab—scoring UI/UX, practicality, aesthetics, performance, accessibility, and AI-generated copy originality.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('install')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 self-start rounded-lg border border-[#E2D4C9] bg-[#FFFFFF]/80 px-3.5 py-2 text-xs font-semibold text-[#5C1025] transition-colors hover:border-[#5C1025] hover:bg-[#FFFFFF] whitespace-nowrap cursor-pointer md:self-auto"
                  >
                    <span>Chrome Web Store Extension</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {needsRenderingInfo && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#B45309]/35 bg-[#FFF9F2] px-5 py-4 text-sm text-[#4A3828] shadow-[0_12px_28px_-20px_rgba(59,10,22,0.16)]"
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="font-semibold text-[#241016]">
                        Client-rendered SPA shell detected — not scored
                      </div>
                      <p className="text-xs leading-relaxed">
                        {needsRenderingInfo.message} {needsRenderingInfo.recommendation}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(needsRenderingInfo.url || renderCandidateUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            void runHeadlessRenderAndGrade(
                              (needsRenderingInfo.url || renderCandidateUrl)!,
                              false,
                            )
                          }
                          className="rounded-lg bg-[#5C1025] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#3B0A16] cursor-pointer"
                        >
                          Grant Permission &amp; Render Page
                        </button>
                      )}
                      <a
                        href={CHROME_WEBSTORE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg bg-[#241016] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#4A1A26] cursor-pointer"
                      >
                        Add Extension
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setNeedsRenderingInfo(null);
                          setRenderCandidateUrl(null);
                          setInputMode('html');
                        }}
                        className="rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#241016] hover:border-[#241016] cursor-pointer"
                      >
                        Paste Rendered HTML
                      </button>
                    </div>
                  </div>
                )}

                {/* Primary Simulator Split */}
                <div
                  className={`grid gap-6 items-stretch ${
                    extMode === 'sidepanel'
                      ? 'lg:grid-cols-[minmax(0,1fr)_420px]'
                      : 'lg:grid-cols-[minmax(0,1fr)_400px]'
                  }`}
                >
                  <SampleBrowserStage
                    inputMode={inputMode}
                    onInputModeChange={setInputMode}
                    urlInput={urlInput}
                    onUrlInputChange={setUrlInput}
                    htmlInput={htmlInput}
                    onHtmlInputChange={setHtmlInput}
                    copyInput={copyInput}
                    onCopyInputChange={setCopyInput}
                    selectedSample={selectedSample}
                    onSelectSample={setSelectedSample}
                    onRunScan={handleRunScan}
                    isScanning={isScanning}
                    scanStepLabel={scanStepLabel}
                    activeDomainLabel={activeDomainLabel}
                    statusBanner={
                      errorMessage
                        ? { type: 'error', message: errorMessage }
                        : needsRenderingInfo
                          ? { type: 'spa', message: needsRenderingInfo.message }
                          : null
                    }
                  />

                  <ExtensionSimulator
                    mode={extMode}
                    onModeChange={(next) => {
                      playTick(soundEnabled);
                      setExtMode(next);
                    }}
                    audit={activeAudit?.type === 'full' ? activeAudit : null}
                    selectedPillar={selectedPillar}
                    onSelectPillar={(id) => {
                      playTick(soundEnabled);
                      setSelectedPillar(id);
                    }}
                    isScanning={isScanning}
                    scanStepLabel={scanStepLabel}
                    attemptedTarget={attemptedTarget}
                    errorMessage={errorMessage}
                    needsRenderingInfo={needsRenderingInfo}
                    onFallbackToPaste={() => {
                      setErrorMessage(null);
                      setRenderCandidateUrl(null);
                      setInputMode('html');
                    }}
                    onDismissNeedsRendering={() => {
                      setNeedsRenderingInfo(null);
                      setRenderCandidateUrl(null);
                    }}
                    onGrantRenderPermission={(url) => void runHeadlessRenderAndGrade(url, false)}
                    renderCandidateUrl={renderCandidateUrl}
                    onRetry={() => handleRunScan()}
                    onRunSample={() => handleRunScan(selectedSample || SAMPLE_SITES[0])}
                    onOpenOriginality={() => navigate('originality')}
                    onOpenQuickFixesAiStudio={() => {
                      playTick(soundEnabled);
                      setQuickFixModalOpen(true);
                    }}
                    soundEnabled={soundEnabled}
                    onToggleSound={toggleSound}
                  />
                </div>

                {/* Real-Time Competitor Radar for Pasted or Audited URL (isolated from grading calculator) */}
                {(inputMode === 'url' ? urlInput.trim() : activeAudit?.targetUrl) && (
                  <CompetitorsPanel
                    targetUrl={inputMode === 'url' && urlInput.trim() ? urlInput.trim() : activeAudit?.targetUrl || ''}
                    targetTitle={
                      activeAudit?.type === 'full' && activeAudit.targetUrl === urlInput.trim()
                        ? activeAudit.title
                        : undefined
                    }
                    isGrading={isScanning}
                    onGradeCompetitor={(competitorUrl) => {
                      void handleRunScan(undefined, competitorUrl);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  />
                )}

                {/* Detailed Five-Pillar Breakdown & Technical Diagnostics below the fold */}
                {activeAudit && activeAudit.type === 'full' && (
                  <>
                    <PillarInspector
                      audit={activeAudit}
                      selectedPillar={selectedPillar}
                      onSelectPillar={(id) => {
                        playTick(soundEnabled);
                        setSelectedPillar(id);
                      }}
                      onExportFeedback={showToast}
                      onOpenQuickFixesAiStudio={() => {
                        playTick(soundEnabled);
                        setQuickFixModalOpen(true);
                      }}
                    />
                    <DiagnosticsPanel
                      audit={activeAudit}
                      onExportPdf={() => {
                        const filename = exportAuditAsPdf(activeAudit);
                        showToast(`Downloaded ${filename}`);
                      }}
                      onRescanNeeded={() => handleRunScan(selectedSample || undefined)}
                    />
                  </>
                )}
              </motion.div>
            )}

            {view === 'batch' && (
              <motion.div
                key="view-batch"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8 will-change-transform"
              >
                <BatchAuditView
                  soundEnabled={soundEnabled}
                  onNotify={showToast}
                  onAuditCompleted={(audit) => {
                    const nextHistory = appendAuditToHistory(audit);
                    setHistory(nextHistory);
                  }}
                  onInspectAudit={(audit) => {
                    handleOpenHistoryItem(audit);
                  }}
                />
              </motion.div>
            )}

            {view === 'originality' && (
              <motion.div
                key="view-originality"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8 will-change-transform"
              >
                <OriginalityView
                  initialReport={activeOriginality}
                  onReportGenerated={handleOriginalityGenerated}
                  onCopySuccess={showToast}
                />
              </motion.div>
            )}

            {view === 'history' && (
              <motion.div
                key="view-history"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8 will-change-transform"
              >
                <HistoryView
                  items={history}
                  storageBackend={storageBackend}
                  retentionDays={retentionDays}
                  session={orgSession}
                  onRefreshHistory={refreshServerHistory}
                  onOpenAudit={handleOpenHistoryItem}
                  onDeleteItem={(id) => {
                    const next = removeHistoryItem(id);
                    setHistory(next);
                    if (activeAudit?.id === id) {
                      setActiveAudit(next.find((i): i is AuditRecord => i.type === 'full') || null);
                    }
                    showToast('Removed scan from history');
                  }}
                  onClearAll={() => {
                    clearHistory();
                    setHistory([]);
                    setActiveAudit(null);
                    setActiveOriginality(null);
                  }}
                  onGoToSimulator={() => navigate('simulator')}
                  onNotify={showToast}
                />
              </motion.div>
            )}

            {view === 'install' && (
              <motion.div
                key="view-install"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8 will-change-transform"
              >
                <InstallGuideView
                  onOpenPrivacy={() => navigate('privacy')}
                  onOpenSupport={() => navigate('support')}
                />
              </motion.div>
            )}

            {view === 'privacy' && (
              <motion.div
                key="view-privacy"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-10 sm:px-8 will-change-transform"
              >
                <PrivacyPolicyView
                  onBackHome={() => navigate('home')}
                  onOpenInstall={() => navigate('install')}
                />
              </motion.div>
            )}

            {view === 'support' && (
              <motion.div
                key="view-support"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-10 sm:px-8 will-change-transform"
              >
                <SupportView
                  onBackHome={() => navigate('home')}
                  onOpenPrivacy={() => navigate('privacy')}
                  onOpenInstall={() => navigate('install')}
                />
              </motion.div>
            )}

            {view === 'admin' && (
              <motion.div
                key="view-admin"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-10 sm:px-8 will-change-transform"
              >
                <AdminPortalView
                  session={orgSession}
                  setupRequired={setupRequired}
                  storageBackend={storageBackend}
                  retentionDays={retentionDays}
                  onAuthenticated={(session) => {
                    setOrgSession(session);
                    setSetupRequired(false);
                    refreshServerHistory();
                    showToast(`Unlocked admin session (${session.orgId})`);
                  }}
                  onSignedOut={() => {
                    setOrgSession(null);
                    setStorageBackend('offline');
                    showToast('Signed out of admin session');
                  }}
                  onBackHome={() => navigate('home')}
                  onOpenHistory={() => navigate('history')}
                  onNotify={showToast}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Quiet Editorial Footer — stepped down in background depth, hidden on minimalist Entry Gateway */}
        {view !== 'home' && (
        <footer className="mt-10 border-t border-[#E2D4C9] bg-[#F4ECE3]/75 py-8">
          <div className="mx-auto max-w-[1380px] px-5 text-xs text-[#7A6369] sm:px-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span>PageLens · Website grader, batch sitemap audit &amp; Chrome extension</span>
              <div className="flex flex-wrap items-center gap-5">
                <button
                  type="button"
                  onClick={() => navigate('batch')}
                  className="hover:text-[#241016] cursor-pointer"
                >
                  Batch Audit
                </button>
                <button
                  type="button"
                  onClick={() => navigate('history')}
                  className="hover:text-[#241016] cursor-pointer"
                >
                  History ({history.length})
                </button>
                <a
                  href={CHROME_WEBSTORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#241016] cursor-pointer"
                >
                  Add Extension
                </a>
                <a
                  href="/privacy"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('privacy');
                  }}
                  className="hover:text-[#241016] cursor-pointer"
                >
                  Privacy Policy
                </a>
                <a
                  href="/support"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('support');
                  }}
                  className="hover:text-[#241016] cursor-pointer"
                >
                  Support
                </a>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-[#EADFD7] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-[#5E464D]">
                <span>
                  <span className="font-semibold text-[#241016]">Lead Developers:</span>{' '}
                  Syed Sufiyan Ali &amp; Atif Ubed Soomro
                </span>
                <span className="hidden sm:inline text-[#D6C2B8]">|</span>
                <span>
                  <span className="font-semibold text-[#241016]">Co-Developers:</span>{' '}
                  Arham Qureshi &amp; Bilal Abbasi
                </span>
              </div>
              <p className="text-[11px] text-[#5C1025] font-medium">
                Special thanks to Atif Ubed Soomro for his work on the Chrome Extension.
              </p>
            </div>
          </div>
        </footer>
        )}

        {/* Google AI Studio Quick Fix Text Handoff & Permission Modal */}
        {activeAudit && activeAudit.type === 'full' && (
          <AiStudioQuickFixModal
            open={quickFixModalOpen}
            onClose={() => setQuickFixModalOpen(false)}
            audit={activeAudit}
            selectedPillar={selectedPillar}
            onNotify={showToast}
          />
        )}

        <RenderPermissionModal
          prompt={renderPermissionPrompt}
          onGrant={(url, remember) => void runHeadlessRenderAndGrade(url, remember)}
          onFallbackToPaste={() => {
            setNeedsRenderingInfo(null);
            setErrorMessage(null);
            setInputMode('html');
          }}
          onClose={() => setRenderPermissionPrompt(null)}
        />

        {/* Tactile Feedback Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={SPRING_CRISP}
              role="status"
              className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-[#4A1A26] bg-[#241016] px-4 py-2.5 text-xs font-medium text-[#FBF7F2] whitespace-nowrap will-change-transform transform-gpu"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
