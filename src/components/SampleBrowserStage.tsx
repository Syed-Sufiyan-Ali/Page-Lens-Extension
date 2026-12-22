import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, AlertTriangle, Code2, FileText, Globe, RotateCw, Search } from 'lucide-react';
import React from 'react';
import { SAMPLE_SITES } from '../data/samples';
import type { InputMode, SampleSitePreset } from '../types/audit';
import { MagneticButton, SPRING_CRISP } from './LensMotion';

interface SampleBrowserStageProps {
  inputMode: InputMode;
  onInputModeChange: (mode: InputMode) => void;
  urlInput: string;
  onUrlInputChange: (val: string) => void;
  htmlInput: string;
  onHtmlInputChange: (val: string) => void;
  copyInput: string;
  onCopyInputChange: (val: string) => void;
  selectedSample: SampleSitePreset | null;
  onSelectSample: (sample: SampleSitePreset) => void;
  onRunScan: (overrideSample?: SampleSitePreset) => void;
  isScanning: boolean;
  scanStepLabel: string;
  activeDomainLabel: string;
  statusBanner?: {
    type: 'error' | 'spa';
    message: string;
  } | null;
}

export function SampleBrowserStage({
  inputMode,
  onInputModeChange,
  urlInput,
  onUrlInputChange,
  htmlInput,
  onHtmlInputChange,
  copyInput,
  onCopyInputChange,
  selectedSample,
  onSelectSample,
  onRunScan,
  isScanning,
  scanStepLabel,
  activeDomainLabel,
  statusBanner,
}: SampleBrowserStageProps) {
  const modeTabs: Array<{ id: InputMode; label: string; icon: React.ReactNode }> = [
    { id: 'url', label: 'Live URL', icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'html', label: 'Paste HTML', icon: <Code2 className="h-3.5 w-3.5" /> },
    { id: 'copy', label: 'Paste Copy', icon: <FileText className="h-3.5 w-3.5" /> },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onRunScan();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E5D8CE] bg-[#FFFFFF] shadow-[0_12px_36px_-22px_rgba(92,16,37,0.18)]">
      {/* Browser Address Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5D8CE] bg-[#F3ECE5] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 pr-2" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#C81E3A]/45" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#3B0A16]/40" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#059669]/40" />
          </div>
          <span className="truncate font-mono text-xs text-[#5E4B50] max-w-[260px]">
            {activeDomainLabel || 'newtab://pagelens-stage'}
          </span>
        </div>

        {/* Input Mode Segmented Switcher */}
        <div className="flex items-center gap-1 rounded-lg border border-[#E5D8CE] bg-[#FAF7F4] p-0.5">
          {modeTabs.map((tab) => {
            const active = inputMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onInputModeChange(tab.id)}
                className={`relative flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#FAF7F4]' : 'text-[#5E4B50] hover:text-[#241016]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="inputModePill"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#5C1025]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {tab.icon}
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="border-b border-[#E5D8CE] bg-[#FAF7F4] p-4"
      >
        <AnimatePresence mode="wait">
          {inputMode === 'url' && (
            <motion.div
              key="url-input"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <label htmlFor="target-url" className="sr-only">
                Website URL to grade
              </label>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#82776F]" />
                <input
                  id="target-url"
                  type="text"
                  value={urlInput}
                  onChange={(e) => onUrlInputChange(e.target.value)}
                  placeholder="Enter any URL (e.g., stripe.com or linear.app)"
                  className="w-full rounded-lg border border-[#DECFC2] bg-[#FFFFFF] py-2.5 pl-9 pr-3 font-mono text-sm text-[#241016] placeholder-[#9A8F87] transition-colors focus:border-[#5C1025] focus:outline-none"
                />
              </div>
              <MagneticButton
                type="submit"
                disabled={isScanning}
                className="flex items-center justify-center gap-2 rounded-lg bg-[#5C1025] px-5 py-2.5 text-sm font-semibold text-[#FAF7F4] transition-colors hover:bg-[#3B0A16] disabled:cursor-wait disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isScanning ? (
                  <>
                    <RotateCw className="h-4 w-4 animate-spin" />
                    <span>{scanStepLabel || 'Grading...'}</span>
                  </>
                ) : (
                  <span>Grade Website</span>
                )}
              </MagneticButton>
            </motion.div>
          )}

          {inputMode === 'html' && (
            <motion.div
              key="html-input"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <label htmlFor="html-snapshot" className="sr-only">
                Paste HTML source code
              </label>
              <textarea
                id="html-snapshot"
                rows={4}
                value={htmlInput}
                onChange={(e) => onHtmlInputChange(e.target.value)}
                placeholder="Paste raw HTML from View Source or DevTools (ideal for local builds or sites that block bots)..."
                className="w-full rounded-lg border border-[#DECFC2] bg-[#FFFFFF] p-3 font-mono text-xs text-[#3A3430] placeholder-[#9A8F87] focus:border-[#5C1025] focus:outline-none"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#82776F] tabular-nums">
                  {htmlInput.length.toLocaleString()} characters
                </span>
                <MagneticButton
                  type="submit"
                  disabled={isScanning}
                  className="flex items-center gap-2 rounded-lg bg-[#5C1025] px-5 py-2 text-sm font-semibold text-[#FAF7F4] transition-colors hover:bg-[#3B0A16] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isScanning ? 'Inspecting...' : 'Grade HTML Snapshot'}
                </MagneticButton>
              </div>
            </motion.div>
          )}

          {inputMode === 'copy' && (
            <motion.div
              key="copy-input"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <label htmlFor="copy-snapshot" className="sr-only">
                Paste website copy or draft text
              </label>
              <textarea
                id="copy-snapshot"
                rows={4}
                value={copyInput}
                onChange={(e) => onCopyInputChange(e.target.value)}
                placeholder="Paste landing page copy, blog draft, or product pitch to grade voice clarity and detect AI-sounding patterns..."
                className="w-full rounded-lg border border-[#DECFC2] bg-[#FFFFFF] p-3 text-sm text-[#241016] placeholder-[#9A8F87] focus:border-[#5C1025] focus:outline-none"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#82776F] tabular-nums">
                  {copyInput.trim() ? copyInput.trim().split(/\s+/).length : 0} words
                </span>
                <MagneticButton
                  type="submit"
                  disabled={isScanning}
                  className="flex items-center gap-2 rounded-lg bg-[#5C1025] px-5 py-2 text-sm font-semibold text-[#FAF7F4] transition-colors hover:bg-[#3B0A16] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isScanning ? 'Evaluating...' : 'Grade Copy & Originality'}
                </MagneticButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick Sample Tabs */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#E5D8CE] pt-3">
          <span className="text-xs text-[#82776F] whitespace-nowrap">Try a sample tab</span>
          {SAMPLE_SITES.map((sample) => {
            const active = selectedSample?.id === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                disabled={isScanning}
                onClick={() => {
                  onSelectSample(sample);
                  onRunScan(sample);
                }}
                className={`text-xs transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'font-semibold text-[#5C1025] underline underline-offset-4'
                    : 'text-[#3A3430] hover:text-[#5C1025]'
                }`}
              >
                {sample.name}
                <span className="ml-1.5 text-[#82776F]">· {sample.badgeLabel}</span>
              </button>
            );
          })}
        </div>

        {statusBanner && !isScanning && (
          <div
            role="alert"
            className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed ${
              statusBanner.type === 'spa'
                ? 'border-[#9A5A13]/35 bg-[#FFF9F2] text-[#4A3828]'
                : 'border-[#C81E3A]/30 bg-[#C81E3A]/8 text-[#5C1025]'
            }`}
          >
            {statusBanner.type === 'spa' ? (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A5A13]" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C81E3A]" />
            )}
            <span>{statusBanner.message}</span>
          </div>
        )}
      </form>

      {/* Browser Viewport Preview */}
      <div className="relative flex-1 overflow-hidden p-5 workbench-grid">
        <AnimatePresence mode="wait">
          {selectedSample ? (
            <motion.div
              key={selectedSample.id}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="flex h-full flex-col overflow-hidden rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]"
            >
              {selectedSample.heroImage ? (
                <div className="relative h-56 w-full shrink-0 overflow-hidden bg-[#241016] sm:h-64">
                  <img
                    src={selectedSample.heroImage}
                    alt={`${selectedSample.name} preview`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#2A0710]/90 via-[#2A0710]/35 to-transparent" />
                  <div className="absolute bottom-4 left-5 right-5">
                    <div className="text-xs text-[#EAE1D8]">
                      {selectedSample.url} · {selectedSample.badgeLabel}
                    </div>
                    <h3 className="mt-1 font-display text-2xl font-semibold text-[#FAF7F4]">
                      {selectedSample.name}
                    </h3>
                  </div>
                </div>
              ) : (
                <div className="border-b border-[#E5D8CE] bg-[#3B0A16] px-5 py-7 text-[#FAF7F4]">
                  <div className="text-xs text-[#F7E6EA]">
                    {selectedSample.url} · {selectedSample.badgeLabel}
                  </div>
                  <h3 className="mt-1 font-display text-2xl font-semibold">
                    Unlock Your Digital Landscape. Elevate Your Workflow Seamlessly.
                  </h3>
                  <p className="mt-2 text-xs text-[#F7E6EA]">
                    Intentional AI-cliché stress test with missing alt tags, duplicate H1s, and unlabeled inputs.
                  </p>
                </div>
              )}

              <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                <p className="text-sm leading-relaxed text-[#3A3430]">
                  {selectedSample.copyText}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFE6DD] pt-3 text-xs text-[#5E4B50]">
                  <span>{selectedSample.tagline}</span>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => onRunScan(selectedSample)}
                    className="font-semibold text-[#5C1025] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    Re-scan tab
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="empty-stage"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D6C7B9] bg-[#FFFFFF]/75 px-6 text-center"
            >
              <Globe className="h-7 w-7 text-[#5C1025]/80" />
              <h3 className="mt-3 font-display text-xl font-semibold text-[#241016]">
                Point PageLens at any web page
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-[#5E4B50]">
                Paste a live URL above, drop in raw HTML or copy, or pick one of the three sample tabs to watch the Chrome extension grade it beside the page.
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle burgundy scanning sweep */}
        <AnimatePresence>
          {isScanning && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <motion.div
                initial={{ y: '-10%' }}
                animate={{ y: '110%' }}
                transition={{ repeat: Infinity, duration: 1.5, ease: 'easeInOut' }}
                className="h-24 w-full bg-gradient-to-b from-transparent via-[#5C1025]/14 to-transparent"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
