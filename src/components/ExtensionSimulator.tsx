import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  MinusCircle,
  PanelRight,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { CHROME_WEBSTORE_URL } from '../lib/extensionLink';
import type { AuditRecord, PillarId } from '../types/audit';
import { resolveAiStudioOrigin } from '../lib/aiStudioHandoff';
import {
  ApertureMark,
  LuminousDial,
  SPRING_CRISP,
  toneLabel,
  toneTextClass,
} from './LensMotion';

const PILLAR_ORDER: PillarId[] = [
  'uiux',
  'practicality',
  'aesthetics',
  'performance',
  'accessibility',
];

interface ExtensionSimulatorProps {
  mode: 'sidepanel' | 'popup';
  onModeChange: (mode: 'sidepanel' | 'popup') => void;
  audit: AuditRecord | null;
  selectedPillar: PillarId;
  onSelectPillar: (id: PillarId) => void;
  isScanning: boolean;
  scanStepLabel: string;
  attemptedTarget?: string | null;
  errorMessage: string | null;
  needsRenderingInfo?: {
    message: string;
    recommendation: string;
    url?: string;
  } | null;
  onFallbackToPaste: () => void;
  onDismissNeedsRendering?: () => void;
  onGrantRenderPermission?: (url: string) => void;
  renderCandidateUrl?: string | null;
  onRetry?: () => void;
  onRunSample?: () => void;
  onOpenOriginality: () => void;
  onOpenQuickFixesAiStudio: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

type ExtTab = 'grades' | 'fixes' | 'ai';

export function ExtensionSimulator({
  mode,
  onModeChange,
  audit,
  selectedPillar,
  onSelectPillar,
  isScanning,
  scanStepLabel,
  attemptedTarget,
  errorMessage,
  needsRenderingInfo,
  onFallbackToPaste,
  onDismissNeedsRendering,
  onGrantRenderPermission,
  renderCandidateUrl,
  onRetry,
  onRunSample,
  onOpenOriginality,
  onOpenQuickFixesAiStudio,
  soundEnabled,
  onToggleSound,
}: ExtensionSimulatorProps) {
  const [extTab, setExtTab] = useState<ExtTab>('grades');
  const originCheck = audit ? resolveAiStudioOrigin(audit) : null;

  return (
    <aside
      className={`flex flex-col overflow-hidden rounded-2xl surface-plate ${
        mode === 'popup'
          ? 'mx-auto w-full max-w-[400px] shadow-[0_24px_48px_-20px_rgba(82,27,41,0.4)]'
          : 'w-full h-full'
      }`}
      aria-label="PageLens Chrome Extension Simulator"
    >
      {/* Signature Deep Burgundy & Crimson 3D Extension Header */}
      <div className="relative flex items-center justify-between gap-2 border-b border-[#340F19] bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] px-4 py-3 text-[#FFF9F0] shadow-[inset_0_1px_0_rgba(255,249,240,0.22)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <ApertureMark size={24} spinning={isScanning} variant="inverted" />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-semibold text-[#FFF9F0]">
              PageLens
            </div>
            <div className="truncate font-mono text-[11px] text-[#F3EDE2]/80">
              {mode === 'popup' ? 'Popup · 400px view' : 'Side Panel view'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute tactile sound cues' : 'Enable tactile sound cues'}
            title={soundEnabled ? 'Mute audio cues' : 'Enable audio cues'}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#FFF9F0]/25 text-[#FFF9F0]/85 transition-colors hover:bg-[#FFF9F0]/14 hover:text-[#FFF9F0] cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => onModeChange(mode === 'sidepanel' ? 'popup' : 'sidepanel')}
            className="flex items-center gap-1.5 rounded-md border border-[#FFF9F0]/25 px-2.5 py-1.5 text-[11px] font-medium text-[#FFF9F0] transition-colors hover:bg-[#FFF9F0]/14 whitespace-nowrap cursor-pointer"
            title="Switch extension window mode"
          >
            {mode === 'sidepanel' ? (
              <>
                <Square className="h-3 w-3" />
                <span>Popup</span>
              </>
            ) : (
              <>
                <PanelRight className="h-3 w-3" />
                <span>Dock</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Extension Inner Tabs */}
      <div className="border-b border-[#521B29]/12 bg-[#EAE1D3]/75 px-3 pt-2.5 pb-2.5">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#E4D8C9] border border-[#DDD0C2] p-0.5 shadow-[inset_0_1px_3px_rgba(36,16,22,0.06)]">
          {(
            [
              { id: 'grades', label: 'Grades' },
              { id: 'fixes', label: 'Quick Fixes' },
              { id: 'ai', label: 'Style Signals' },
            ] as Array<{ id: ExtTab; label: string }>
          ).map((tab) => {
            const active = extTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setExtTab(tab.id)}
                className={`relative rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-[#FFF9F0]' : 'text-[#5A3F47] hover:text-[#241016]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="extInnerTab"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-gradient-to-r from-[#521B29] to-[#762B3C] shadow-sm"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Extension Body — recessed cream surface so Soft Cream grade dials stand forward */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto bg-[#EFE7DA]/75 p-4">
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg border border-[#C81E3A]/35 bg-[#C81E3A]/8 p-3 text-xs text-[#5C1025]"
            role="alert"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E3A]" />
              <div className="space-y-2">
                <p className="leading-relaxed">{errorMessage}</p>
                <div className="flex flex-wrap items-center gap-3">
                  {onGrantRenderPermission && renderCandidateUrl && (
                    <button
                      type="button"
                      onClick={() => onGrantRenderPermission(renderCandidateUrl)}
                      className="rounded-md bg-[#5C1025] px-2.5 py-1 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#3B0A16] cursor-pointer"
                    >
                      Grant Permission &amp; Render
                    </button>
                  )}
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="rounded-md border border-[#5C1025]/35 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#5C1025] hover:bg-[#FBF2F4] cursor-pointer"
                    >
                      Retry URL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onFallbackToPaste}
                    className="font-semibold text-[#3B0A16] underline underline-offset-4 hover:text-[#C81E3A] cursor-pointer"
                  >
                    Switch to Paste HTML / Copy
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {needsRenderingInfo && !isScanning && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg border border-[#9A5A13]/35 bg-[#FFF9F2] p-3 text-xs text-[#4A3828]"
            role="alert"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5A13]" />
              <div className="space-y-2">
                <div className="font-semibold text-[#241016]">
                  JavaScript app shell — rendered DOM needed
                </div>
                <p className="leading-relaxed">{needsRenderingInfo.message}</p>
                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  {onGrantRenderPermission && (needsRenderingInfo.url || attemptedTarget) && (
                    <button
                      type="button"
                      onClick={() => onGrantRenderPermission((needsRenderingInfo.url || attemptedTarget)!)}
                      className="rounded-md bg-[#5C1025] px-2.5 py-1 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#3B0A16] cursor-pointer"
                    >
                      Grant Permission &amp; Render Page
                    </button>
                  )}
                  <a
                    href={CHROME_WEBSTORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md bg-[#241016] px-2.5 py-1 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#4A1A26] cursor-pointer"
                  >
                    Add Extension
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      onDismissNeedsRendering?.();
                      onFallbackToPaste();
                    }}
                    className="font-semibold text-[#3B0A16] underline underline-offset-4 hover:text-[#5C1025] cursor-pointer"
                  >
                    Paste Rendered HTML
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {isScanning ? (
          <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
            <ApertureMark size={54} spinning />
            <div className="mt-4 font-display text-lg font-semibold text-[#241016]">
              Inspecting active tab
            </div>
            {attemptedTarget && (
              <div className="mt-1 max-w-[300px] truncate font-mono text-[11px] text-[#5C1025]">
                {attemptedTarget}
              </div>
            )}
            <p className="mt-1 text-xs text-[#5E4B50]">
              {scanStepLabel || 'Analyzing DOM structure, contrast cues, and copy rhythm...'}
            </p>
            <div className="mt-6 w-full max-w-[240px] space-y-2">
              {[72, 90, 56].map((w, idx) => (
                <div
                  key={idx}
                  className="h-2 animate-pulse rounded-full bg-[#E5D8CE]"
                  style={{ width: `${w}%` }}
                />
              ))}
            </div>
          </div>
        ) : !audit ? (
          errorMessage || needsRenderingInfo ? (
            <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#DECFC2] bg-[#FFFFFF] text-[#5C1025]">
                {needsRenderingInfo ? (
                  <AlertTriangle className="h-5 w-5 text-[#9A5A13]" />
                ) : (
                  <AlertCircle className="h-5 w-5 text-[#C81E3A]" />
                )}
              </div>
              <h3 className="mt-4 font-display text-base font-semibold text-[#241016]">
                {needsRenderingInfo
                  ? 'Rendered browser DOM needed'
                  : 'No scores generated for this target'}
              </h3>
              {attemptedTarget && (
                <div className="mt-1 max-w-[300px] truncate font-mono text-[11px] text-[#7A6369]">
                  {attemptedTarget}
                </div>
              )}
              <p className="mt-2 max-w-[280px] text-xs leading-relaxed text-[#5E4B50]">
                {needsRenderingInfo
                  ? 'Previous audit results were cleared. Grant permission above to run this JavaScript app in a headless browser, or use the Chrome Extension / Paste HTML.'
                  : 'Previous audit results were cleared so stale scores are never shown. Verify the URL above, grant browser render permission, or paste HTML directly.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {onGrantRenderPermission && (needsRenderingInfo?.url || renderCandidateUrl) && (
                  <button
                    type="button"
                    onClick={() => onGrantRenderPermission((needsRenderingInfo?.url || renderCandidateUrl)!)}
                    className="rounded-lg bg-[#5C1025] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#3B0A16] cursor-pointer"
                  >
                    Grant Permission &amp; Render
                  </button>
                )}
                {onRunSample && (
                  <button
                    type="button"
                    onClick={onRunSample}
                    className="rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#241016] hover:border-[#5C1025] hover:text-[#5C1025] cursor-pointer"
                  >
                    Run Sample Tab Instead
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <div className="grid grid-cols-5 gap-2">
                {['UX', 'PR', 'AE', 'PF', 'A11Y'].map((lbl) => (
                  <div
                    key={lbl}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[#DECFC2] bg-[#FFFFFF] font-mono text-[10px] font-medium text-[#82776F]"
                  >
                    {lbl}
                  </div>
                ))}
              </div>
              <h3 className="mt-5 font-display text-lg font-semibold text-[#241016]">
                Ready to grade
              </h3>
              <p className="mt-1.5 max-w-[280px] text-xs leading-relaxed text-[#5E4B50]">
                Select a sample tab on the left or paste a website URL to populate all five grade dials and writing style signals.
              </p>
            </div>
          )
        ) : (
          <AnimatePresence mode="wait">
            {extTab === 'grades' && (
              <motion.div
                key="tab-grades"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-4"
              >
                {audit.commentarySource === 'fallback' && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-[#B45309]/35 bg-[#FFF9F0] px-3 py-2 text-[11px] leading-snug text-[#4A3828]"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                    <span>
                      AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.
                    </span>
                  </div>
                )}

                {/* Overall Composite Pedestal */}
                <div className="flex items-center gap-4 rounded-xl surface-plate p-3.5">
                  <LuminousDial
                    score={audit.overallScore}
                    grade={audit.overallGrade}
                    label="Overall"
                    size={96}
                    strokeWidth={7}
                  />
                  <div className="min-w-0 flex-1">
                    <div className={`text-xs font-semibold ${toneTextClass(audit.overallScore)}`}>
                      {toneLabel(audit.overallScore)} · {audit.inputMode === 'url' ? 'Live URL' : audit.inputMode === 'html' ? 'HTML snapshot' : 'Copy audit'}
                    </div>
                    <h3 className="mt-1 font-display text-base font-semibold leading-snug text-[#241016]">
                      {audit.verdictTitle}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#5E4B50]">
                      {audit.executiveSummary}
                    </p>
                  </div>
                </div>

                {/* Five Pillar Dials — clean 3 + 2 balanced rows so labels never crowd */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    {PILLAR_ORDER.slice(0, 3).map((id, idx) => {
                      const pillar = audit.pillars[id];
                      const active = selectedPillar === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onSelectPillar(id)}
                          className={`flex flex-col items-center rounded-xl border px-1.5 py-2.5 transition-all duration-150 cursor-pointer ${
                            active
                              ? 'border-[#521B29] bg-[#FFF9F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_24px_-12px_rgba(82,27,41,0.38)]'
                              : 'border-[#521B29]/12 bg-[#FFF9F0]/80 hover:border-[#762B3C]/40 hover:bg-[#FFF9F0]'
                          }`}
                        >
                          <LuminousDial
                            score={pillar.score}
                            grade={pillar.grade}
                            label={pillar.shortName}
                            size={58}
                            strokeWidth={5}
                            delay={idx * 0.06}
                            active={active}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {PILLAR_ORDER.slice(3).map((id) => {
                      const pillar = audit.pillars[id];
                      const active = selectedPillar === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onSelectPillar(id)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all duration-150 cursor-pointer ${
                            active
                              ? 'border-[#521B29] bg-[#FFF9F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_24px_-12px_rgba(82,27,41,0.38)]'
                              : 'border-[#521B29]/12 bg-[#FFF9F0]/80 hover:border-[#762B3C]/40 hover:bg-[#FFF9F0]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#4A2530]">
                              {pillar.shortName}
                            </div>
                            <div className={`text-[11px] font-semibold ${toneTextClass(pillar.score)}`}>
                              Grade {pillar.grade}
                            </div>
                          </div>
                          <span className="font-mono text-lg font-semibold tabular-nums text-[#241016] shrink-0">
                            {pillar.score === null ? 'N/A' : pillar.score}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Pillar Quick Summary */}
                <div className="rounded-xl border border-[#521B29]/14 bg-[#FFF9F0] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#241016]">
                      {audit.pillars[selectedPillar].name}
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${toneTextClass(
                        audit.pillars[selectedPillar].score,
                      )}`}
                    >
                      {audit.pillars[selectedPillar].score === null
                        ? 'N/A (not applicable)'
                        : `${audit.pillars[selectedPillar].score}/100 (${audit.pillars[selectedPillar].grade})`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#5A3F47]">
                    {audit.pillars[selectedPillar].summary}
                  </p>
                </div>

                {/* Embedded Writing Style Snapshot */}
                <button
                  type="button"
                  onClick={onOpenOriginality}
                  className="group relative flex items-center justify-between gap-3 overflow-hidden rounded-xl surface-burgundy p-3.5 text-left text-[#FFF9F0] transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-[#F3EDE2]/80">Writing style signals</div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-base font-semibold tabular-nums text-[#FFF9F0]">
                        {audit.originality.originalityScore === null
                          ? 'N/A'
                          : `${audit.originality.originalityScore}%`}
                      </span>
                      <span className="truncate text-xs font-medium text-[#F3EDE2]">
                        {audit.originality.verdict}
                      </span>
                    </div>
                  </div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-[#FFF9F0] whitespace-nowrap shrink-0">
                    Inspect
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </button>
              </motion.div>
            )}

            {extTab === 'fixes' && (
              <motion.div
                key="tab-fixes"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-col gap-2.5 rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#241016]">
                        Fix these in Google AI Studio
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px]">
                        {originCheck?.status === 'detected' ? (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                            <span className="font-medium text-[#059669]">
                              AI Studio website verified
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#521B29]" />
                            <span className="text-[#5A3F47]">
                              Origin unverified · asks permission first
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenQuickFixesAiStudio}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-3 py-2 text-xs font-semibold text-[#FFF9F0] transition-opacity hover:opacity-95 cursor-pointer"
                  >
                    <span>Open Quick Fixes in AI Studio Chat</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>

                <div className="text-xs font-medium text-[#5A3F47]">
                  Highest-leverage fixes surfaced from this scan
                </div>
                {audit.quickWins.length > 0 ? (
                  <ul className="divide-y divide-[#DDD0C2]/70 rounded-xl border border-[#DDD0C2] bg-[#FFF9F0]">
                    {audit.quickWins.map((win, idx) => (
                      <motion.li
                        key={idx}
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className="flex items-start gap-2.5 p-3 text-xs leading-relaxed text-[#4A2530]"
                      >
                        <span className="font-mono text-[11px] font-semibold text-[#521B29] tabular-nums">
                          0{idx + 1}
                        </span>
                        <span>{win}</span>
                      </motion.li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3 text-xs text-[#5A3F47]">
                    Run a full URL or HTML scan to see prioritized DOM fixes.
                  </div>
                )}

                <div className="mt-1 space-y-2">
                  <div className="text-xs font-medium text-[#5A3F47]">
                    {audit.pillars[selectedPillar].name} checklist
                  </div>
                  {audit.pillars[selectedPillar].findings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3 text-xs"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-[#241016]">
                        {f.status === 'pass' && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                        )}
                        {f.status === 'warn' && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                        )}
                        {f.status === 'fail' && (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#BE123C]" />
                        )}
                        {f.status === 'not-applicable' && (
                          <MinusCircle className="h-3.5 w-3.5 shrink-0 text-[#785B63]" />
                        )}
                        <span>{f.title}</span>
                      </div>
                      <p className="mt-1 text-[#5A3F47]">{f.fix}</p>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {extTab === 'ai' && (
              <motion.div
                key="tab-ai"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-3"
              >
                {(audit.originality.commentarySource ?? audit.commentarySource) === 'fallback' && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-[#B45309]/35 bg-[#FFF9F0] px-3 py-2 text-[11px] leading-snug text-[#4A3828]"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                    <span>
                      AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3.5">
                  <div>
                    <div className="font-mono text-[11px] text-[#785B63]">Writing style signals</div>
                    <div
                      className={`font-mono text-2xl font-semibold tabular-nums ${toneTextClass(
                        audit.originality.originalityScore,
                      )}`}
                    >
                      {audit.originality.originalityScore === null
                        ? 'N/A'
                        : `${audit.originality.originalityScore}%`}
                    </div>
                    <div className="text-xs font-medium text-[#241016]">{audit.originality.verdict}</div>
                  </div>
                  <div className="text-right text-[11px] text-[#5A3F47] space-y-1 font-mono tabular-nums">
                    <div>Sentence variety: {audit.originality.burstinessScore}/100</div>
                    <div>Vocab variety: {audit.originality.lexicalDiversity}%</div>
                    <div>
                      Stock {audit.originality.clicheHits.length} · Repeated {audit.originality.repeatedPhraseCount} · Overlap{' '}
                      {audit.originality.webMatches?.length
                        ? `${Math.max(...audit.originality.webMatches.map((m) => m.similarityPct))}%`
                        : '0%'}
                    </div>
                  </div>
                </div>

                <p className="rounded-lg surface-recessed px-3 py-2 text-[11px] font-medium text-[#241016]">
                  {audit.originality.writingStyleNote ||
                    'These describe writing style. They cannot tell who or what wrote the text.'}
                </p>

                <p className="text-xs leading-relaxed text-[#5A3F47]">
                  {audit.originality.summary}
                </p>

                <button
                  type="button"
                  onClick={onOpenOriginality}
                  className="w-full rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] py-2.5 text-xs font-semibold text-[#FFF9F0] transition-opacity hover:opacity-95 cursor-pointer"
                >
                  Open Full Writing Style Highlighter
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </div>
    </aside>
  );
}
