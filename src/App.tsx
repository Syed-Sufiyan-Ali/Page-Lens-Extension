import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ChevronUp, Download, Lock, Menu, ShieldCheck } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { AiStudioQuickFixModal } from './components/AiStudioQuickFixModal';
import { BatchAuditView } from './components/BatchAuditView';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { ExtensionSimulator } from './components/ExtensionSimulator';
import { HistoryView } from './components/HistoryView';
import { InstallGuideView } from './components/InstallGuideView';
import { LandingPage } from './components/LandingPage';
import {
  ApertureMark,
  EASE_EDITORIAL,
  MagneticButton,
  SPRING_CRISP,
  ScrollProgressRule,
} from './components/LensMotion';
import { OrgAuthModal } from './components/OrgAuthBar';
import { OriginalityView } from './components/OriginalityView';
import { PillarInspector } from './components/PillarInspector';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { SampleBrowserStage } from './components/SampleBrowserStage';
import { SupportView } from './components/SupportView';
import { SAMPLE_SITES } from './data/samples';
import { buildAuthHeaders, fetchAuthStatus } from './lib/auth';
import type { OrgSessionInfo } from './lib/auth';
import { exportAuditAsPdf } from './lib/pdfReport';
import { playCopyPop, playMechanicalReload, playScanComplete, playTick } from './lib/sound';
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

type AppView = 'home' | 'simulator' | 'batch' | 'originality' | 'history' | 'install' | 'privacy' | 'support';

function getInitialViewFromPath(): AppView {
  try {
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
    if (path === '/support' || path === '/help') return 'support';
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
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [activeAudit, setActiveAudit] = useState<AuditRecord | null>(() => {
    const initial = loadHistory();
    return initial.find((i): i is AuditRecord => i.type === 'full') || null;
  });
  const [activeOriginality, setActiveOriginality] = useState<OriginalityReport | null>(() => {
    const initial = loadHistory();
    const first = initial[0];
    return first ? first.originality : null;
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scanStepLabel, setScanStepLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsRenderingInfo, setNeedsRenderingInfo] = useState<{
    message: string;
    recommendation: string;
    url?: string;
  } | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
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
    const absoluteOgImage = `${window.location.origin}/og-image.jpg`;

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
      home: 'PageLens – Website Grader & AI Originality Checker',
      simulator: 'Live Website Grader | PageLens',
      batch: 'Batch Sitemap Audit | PageLens',
      originality: 'AI Originality Checker | PageLens',
      history: 'Audit History | PageLens',
      install: 'Install Chrome Extension | PageLens',
      privacy: 'Privacy Policy | PageLens Chrome Extension',
      support: 'Support & Help | PageLens Chrome Extension',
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

  const handleRunScan = async (overrideSample?: SampleSitePreset) => {
    setErrorMessage(null);
    setNeedsRenderingInfo(null);
    let payload: Record<string, string>;

    if (overrideSample) {
      setSelectedSample(overrideSample);
      setUrlInput(overrideSample.url);
      payload = {
        mode: 'html',
        url: overrideSample.url,
        title: overrideSample.name,
        html: overrideSample.html,
      };
    } else if (inputMode === 'url') {
      const trimmed = urlInput.trim();
      if (!trimmed) {
        setErrorMessage('Enter a website URL to scan, or click one of the sample tabs.');
        return;
      }
      setSelectedSample(null);
      payload = { mode: 'url', url: trimmed };
    } else if (inputMode === 'html') {
      if (htmlInput.trim().length < 25) {
        setErrorMessage('Paste at least a small HTML snippet to inspect.');
        return;
      }
      setSelectedSample(null);
      payload = { mode: 'html', html: htmlInput, title: 'HTML Snapshot' };
    } else {
      if (copyInput.trim().length < 40) {
        setErrorMessage('Paste at least 40 characters of copy to evaluate.');
        return;
      }
      setSelectedSample(null);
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

    try {
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        if (res.status === 422 && data && data.status === 'needs-rendering') {
          setNeedsRenderingInfo({
            message:
              typeof data.message === 'string'
                ? data.message
                : 'This page returned a client-rendered SPA shell with fewer than 15 visible words.',
            recommendation:
              typeof data.recommendation === 'string'
                ? data.recommendation
                : 'Use the PageLens Chrome Extension to capture the rendered DOM and computed styles.',
            url: typeof data.url === 'string' ? data.url : undefined,
          });
          setErrorMessage(null);
          return;
        }
        const snippet = rawText
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
        if (data && typeof data.error === 'string') {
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
      const msg = err instanceof Error ? err.message : 'Unable to grade this site.';
      setErrorMessage(msg);
    } finally {
      if (stageTimer.current) {
        window.clearInterval(stageTimer.current);
        stageTimer.current = null;
      }
      setIsScanning(false);
      setScanStepLabel('');
    }
  };

  const handleDownloadZip = async (storeOnly = false) => {
    if (isDownloadingZip) return;
    setIsDownloadingZip(true);
    playTick(soundEnabled);
    try {
      const endpoint = storeOnly ? '/api/extension/zip?store=1' : '/api/extension/zip';
      const filename = storeOnly ? 'pagelens-webstore.zip' : 'pagelens-extension.zip';
      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error('Could not build extension archive.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast(`Downloaded ${filename}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setIsDownloadingZip(false);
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
      const targetPath = next === 'privacy' ? '/privacy' : next === 'support' ? '/support' : '/';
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
    { id: 'install', label: 'Install' },
  ];

  const activeDomainLabel =
    selectedSample?.url ||
    (inputMode === 'url' && urlInput.trim()) ||
    (inputMode === 'html' ? 'local://html-snapshot' : 'local://copy-draft');

  const isHeaderHidden = headerCollapsed || scrollHidden;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FBF7F2] text-[#241016] flex flex-col">
        {/* Compact floating reopen tab shown whenever header is collapsed or scrolled away */}
        <AnimatePresence>
          {isHeaderHidden && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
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
              className="fixed top-3 right-4 z-40 flex items-center gap-1.5 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF]/95 px-3 py-2 text-xs font-medium text-[#241016] shadow-[0_6px_18px_-8px_rgba(59,10,22,0.18)] hover:border-[#241016] whitespace-nowrap cursor-pointer transform-gpu"
            >
              <Menu className="h-3.5 w-3.5" />
              <span>Menu</span>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Collapsible 3-Zone Top Bar — translates smoothly on GPU transform */}
        <header
          className={`sticky top-0 z-30 border-b border-[#E5D8CE] bg-[#FBF7F2] transition-transform duration-200 ease-out will-change-transform transform-gpu ${
            isHeaderHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
          }`}
        >
          <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-8 px-5 sm:px-8">
            {/* Zone 1: Brand wordmark only */}
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-[#241016] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ApertureMark size={22} />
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

            {/* Zone 3: Org session control + Primary action + header collapse */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  playTick(soundEnabled);
                  setAuthModalOpen(true);
                }}
                title={orgSession ? `Signed in as ${orgSession.email}` : setupRequired ? 'Set up org admin' : 'Sign in'}
                className={`hidden sm:flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  orgSession
                    ? 'border-[#1A6A4A]/30 bg-[#ECFDF3] text-[#1A6A4A] hover:border-[#1A6A4A]'
                    : 'border-[#E5D8CE] bg-[#FFFFFF] text-[#5E4B50] hover:border-[#241016] hover:text-[#241016]'
                }`}
              >
                {orgSession ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{orgSession.orgId}</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>{setupRequired ? 'Setup Admin' : 'Sign In'}</span>
                  </>
                )}
              </button>
              <MagneticButton
                type="button"
                onClick={() => handleDownloadZip(false)}
                disabled={isDownloadingZip}
                className="rounded-lg bg-[#241016] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isDownloadingZip ? 'Building...' : 'Download ZIP'}</span>
              </MagneticButton>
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
                  onClick={() => setView(item.id)}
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

        {/* Main Workspace Viewport — Home renders full-bleed, tool views sit inside 1380px workbench */}
        <main className="flex-1 w-full">
          <AnimatePresence mode="wait">
            {view === 'home' && (
              <motion.div
                key="view-home"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: EASE_EDITORIAL }}
              >
                <LandingPage
                  onStartGrading={() => navigate('simulator')}
                  onOpenOriginality={() => navigate('originality')}
                  onOpenInstall={() => navigate('install')}
                  onDownloadZip={handleDownloadZip}
                  soundEnabled={soundEnabled}
                  onToggleSound={toggleSound}
                />
              </motion.div>
            )}

            {view === 'simulator' && (
              <motion.div
                key="view-simulator"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] space-y-10 px-5 py-8 sm:px-8 will-change-transform"
              >
                {/* Refined Editorial Intro */}
                <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                  <div className="max-w-2xl">
                    <h1 className="font-display text-3xl font-semibold tracking-tight text-[#241016] sm:text-4xl">
                      Grade any website before you ship it
                    </h1>
                    <p className="mt-2 text-sm leading-relaxed text-[#5E4B50]">
                      Preview the PageLens Chrome extension docked beside a live tab—scoring UI/UX, practicality, aesthetics, performance, accessibility, and AI-generated copy originality.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView('install')}
                    className="self-start text-xs font-semibold text-[#5C1025] hover:text-[#3B0A16] underline underline-offset-4 whitespace-nowrap cursor-pointer md:self-auto"
                  >
                    Share & Chrome Store steps
                  </button>
                </div>

                {needsRenderingInfo && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#9A5A13]/35 bg-[#FFF9F2] px-5 py-4 text-sm text-[#4A3828]"
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="font-semibold text-[#241016]">
                        Client-rendered SPA shell detected — not scored
                      </div>
                      <p className="text-xs leading-relaxed">
                        {needsRenderingInfo.message} {needsRenderingInfo.recommendation}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setView('install')}
                        className="rounded-lg bg-[#241016] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#4A1A26] cursor-pointer"
                      >
                        Install Extension
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNeedsRenderingInfo(null);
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
                    errorMessage={errorMessage}
                    onFallbackToPaste={() => {
                      setErrorMessage(null);
                      setInputMode('html');
                    }}
                    onRetry={() => handleRunScan()}
                    onOpenOriginality={() => setView('originality')}
                    onOpenQuickFixesAiStudio={() => {
                      playTick(soundEnabled);
                      setQuickFixModalOpen(true);
                    }}
                    soundEnabled={soundEnabled}
                    onToggleSound={toggleSound}
                  />
                </div>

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
                transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8"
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
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8"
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
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8"
              >
                <HistoryView
                  items={history}
                  storageBackend={storageBackend}
                  retentionDays={retentionDays}
                  session={orgSession}
                  setupRequired={setupRequired}
                  onOpenAuth={() => setAuthModalOpen(true)}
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
                  onGoToSimulator={() => setView('simulator')}
                  onNotify={showToast}
                />
              </motion.div>
            )}

            {view === 'install' && (
              <motion.div
                key="view-install"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8"
              >
                <InstallGuideView
                  onDownloadZip={handleDownloadZip}
                  isDownloading={isDownloadingZip}
                />
              </motion.div>
            )}

            {view === 'privacy' && (
              <motion.div
                key="view-privacy"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="mx-auto w-full max-w-[1380px] px-5 py-10 sm:px-8"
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
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="mx-auto w-full max-w-[1380px] px-5 py-10 sm:px-8"
              >
                <SupportView
                  onBackHome={() => navigate('home')}
                  onOpenPrivacy={() => navigate('privacy')}
                  onOpenInstall={() => navigate('install')}
                  onDownloadZip={handleDownloadZip}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Quiet Editorial Footer */}
        <footer className={`border-t border-[#E5D8CE] bg-[#FBF7F2] py-6 ${view === 'home' ? '' : 'mt-8'}`}>
          <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-5 text-xs text-[#7A6369] sm:px-8">
            <span>PageLens · Website grader, batch sitemap audit &amp; Chrome extension</span>
            <div className="flex items-center gap-5">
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
              <button
                type="button"
                onClick={() => handleDownloadZip(true)}
                className="hover:text-[#241016] cursor-pointer"
              >
                Store Upload ZIP
              </button>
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
        </footer>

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

        {/* Organization Sign-In / First-Run Setup Modal */}
        <OrgAuthModal
          open={authModalOpen}
          setupRequired={setupRequired}
          session={orgSession}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={(session) => {
            setOrgSession(session);
            setSetupRequired(false);
            refreshServerHistory();
            showToast(`Signed in to org "${session.orgId}"`);
          }}
          onSignedOut={() => {
            setOrgSession(null);
            setStorageBackend('offline');
            showToast('Signed out of organization session');
          }}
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
