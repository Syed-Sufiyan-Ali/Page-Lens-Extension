import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Download } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { AiStudioQuickFixModal } from './components/AiStudioQuickFixModal';
import { BatchAuditView } from './components/BatchAuditView';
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
import { OriginalityView } from './components/OriginalityView';
import { PillarInspector } from './components/PillarInspector';
import { SampleBrowserStage } from './components/SampleBrowserStage';
import { SAMPLE_SITES } from './data/samples';
import { playCopyPop, playMechanicalReload, playScanComplete, playTick } from './lib/sound';
import {
  appendAuditToHistory,
  clearHistory,
  loadHistory,
  loadSoundEnabled,
  removeHistoryItem,
  saveSoundEnabled,
  wrapOriginalityAsRecord,
} from './lib/storage';
import type {
  AuditRecord,
  InputMode,
  OriginalityReport,
  PillarId,
  SampleSitePreset,
} from './types/audit';

type AppView = 'home' | 'simulator' | 'batch' | 'originality' | 'history' | 'install';

const SCAN_STAGES = [
  'Reading page markup...',
  'Checking performance & accessibility...',
  'Grading UI/UX, practicality & aesthetics...',
  'Running AI originality & cliché scan...',
];

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [extMode, setExtMode] = useState<'sidepanel' | 'popup'>('sidepanel');
  const [inputMode, setInputMode] = useState<InputMode>('url');
  const [urlInput, setUrlInput] = useState('');
  const [htmlInput, setHtmlInput] = useState('');
  const [copyInput, setCopyInput] = useState('');
  const [selectedSample, setSelectedSample] = useState<SampleSitePreset | null>(SAMPLE_SITES[0]);
  const [selectedPillar, setSelectedPillar] = useState<PillarId>('uiux');

  const [history, setHistory] = useState<AuditRecord[]>(() => loadHistory());
  const [activeAudit, setActiveAudit] = useState<AuditRecord | null>(() => {
    const initial = loadHistory();
    return initial.find((i) => i.type === 'full') || null;
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scanStepLabel, setScanStepLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundEnabled());
  const [toast, setToast] = useState<string | null>(null);
  const [quickFixModalOpen, setQuickFixModalOpen] = useState(false);

  const toastTimer = useRef<number | null>(null);
  const stageTimer = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    playCopyPop(soundEnabled);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (stageTimer.current) window.clearInterval(stageTimer.current);
    };
  }, []);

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
        headers: { 'Content-Type': 'application/json' },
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
    const wrapped = wrapOriginalityAsRecord(report);
    const next = appendAuditToHistory(wrapped);
    setHistory(next);
    if (!activeAudit) {
      setActiveAudit(wrapped);
    }
    playScanComplete(soundEnabled, report.originalityScore >= 72);
    showToast(`Originality score: ${report.originalityScore}% (${report.verdict})`);
  };

  const handleOpenHistoryItem = (item: AuditRecord) => {
    playTick(soundEnabled);
    setActiveAudit(item);
    if (item.type === 'originality') {
      setView('originality');
    } else {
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

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FAF7F4] text-[#1B1918] flex flex-col">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-30 border-b border-[#E8DDD3] bg-[#FAF7F4]/98 transform-gpu">
          <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-8 px-5 sm:px-8">
            {/* Zone 1: Brand wordmark only (single line) */}
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#C2410C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ApertureMark size={26} />
              <span>PageLens</span>
            </button>

            {/* Zone 2: 5 clean single-line nav links */}
            <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
              {navItems.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-[#C2410C]' : 'text-[#5F5650] hover:text-[#1B1918]'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <motion.span
                        layoutId="topNavUnderline"
                        transition={SPRING_CRISP}
                        className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#EA580C]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Single primary action */}
            <div className="shrink-0">
              <MagneticButton
                type="button"
                onClick={() => handleDownloadZip(false)}
                disabled={isDownloadingZip}
                className="rounded-lg bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F97316] px-4 py-2 text-xs font-semibold text-[#FFFFFF] shadow-[0_8px_20px_-10px_rgba(234,88,12,0.55)] transition-all hover:brightness-105 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isDownloadingZip ? 'Building...' : 'Download ZIP'}</span>
              </MagneticButton>
            </div>
          </div>
          <ScrollProgressRule />
        </header>

        {/* Mobile Sub-Navigation */}
        <nav
          className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-[#E8DDD3] bg-[#F3ECE5] px-4 py-2"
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
                    ? 'bg-[#EA580C] text-[#FAF7F4]'
                    : 'text-[#5F5650] hover:text-[#1B1918]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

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
                    <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1B1918] sm:text-4xl">
                      Grade any website before you ship it
                    </h1>
                    <p className="mt-2 text-sm leading-relaxed text-[#5F5650]">
                      Preview the PageLens Chrome extension docked beside a live tab—scoring UI/UX, practicality, aesthetics, performance, accessibility, and AI-generated copy originality.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView('install')}
                    className="self-start text-xs font-semibold text-[#EA580C] hover:text-[#C2410C] underline underline-offset-4 whitespace-nowrap cursor-pointer md:self-auto"
                  >
                    Share & Chrome Store steps
                  </button>
                </div>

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

                {/* Detailed Five-Pillar Breakdown below the fold */}
                {activeAudit && activeAudit.type === 'full' && (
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
                  initialReport={activeAudit?.originality || null}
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
                  onOpenAudit={handleOpenHistoryItem}
                  onDeleteItem={(id) => {
                    const next = removeHistoryItem(id);
                    setHistory(next);
                    if (activeAudit?.id === id) {
                      setActiveAudit(next[0] || null);
                    }
                    showToast('Removed scan from history');
                  }}
                  onClearAll={() => {
                    clearHistory();
                    setHistory([]);
                    setActiveAudit(null);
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
          </AnimatePresence>
        </main>

        {/* Quiet Footer */}
        <footer className={`border-t border-[#E8DDD3] bg-[#FAF7F4] py-6 ${view === 'home' ? '' : 'mt-8'}`}>
          <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-5 text-xs text-[#82776F] sm:px-8">
            <span>PageLens · Manifest V3 Chrome Extension & Editorial Web Grader</span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setView('history')}
                className="hover:text-[#C2410C] cursor-pointer"
              >
                History ({history.length})
              </button>
              <button
                type="button"
                onClick={() => handleDownloadZip(true)}
                className="hover:text-[#C2410C] cursor-pointer"
              >
                Store Upload ZIP
              </button>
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

        {/* Tactile Feedback Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={SPRING_CRISP}
              role="status"
              className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-[#EA580C]/40 bg-[#C2410C] px-4 py-2.5 text-xs font-medium text-[#FAF7F4] shadow-[0_14px_32px_-8px_rgba(234,88,12,0.45)] whitespace-nowrap will-change-transform transform-gpu"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
