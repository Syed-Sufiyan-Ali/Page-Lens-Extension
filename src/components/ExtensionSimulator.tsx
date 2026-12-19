import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  PanelRight,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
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
  errorMessage: string | null;
  onFallbackToPaste: () => void;
  onRetry?: () => void;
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
  errorMessage,
  onFallbackToPaste,
  onRetry,
  onOpenOriginality,
  onOpenQuickFixesAiStudio,
  soundEnabled,
  onToggleSound,
}: ExtensionSimulatorProps) {
  const [extTab, setExtTab] = useState<ExtTab>('grades');
  const originCheck = audit ? resolveAiStudioOrigin(audit) : null;

  return (
    <motion.aside
      initial={{ opacity: 0.94, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_CRISP}
      className={`flex flex-col overflow-hidden rounded-2xl border border-[#DECFC2] bg-[#FFFFFF] transform-gpu ${
        mode === 'popup'
          ? 'mx-auto w-full max-w-[400px] shadow-[0_24px_54px_-22px_rgba(234,88,12,0.34)]'
          : 'w-full h-full shadow-[0_14px_38px_-22px_rgba(234,88,12,0.22)]'
      }`}
      aria-label="PageLens Chrome Extension Simulator"
    >
      {/* Signature Warm Sunset Gradient Extension Header */}
      <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#B4340A] via-[#EA580C] to-[#F97316] px-4 py-3 text-[#FAF7F4]">
        <div className="flex items-center gap-2.5 min-w-0">
          <ApertureMark size={24} spinning={isScanning} variant="inverted" />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-semibold text-[#FAF7F4]">
              PageLens
            </div>
            <div className="truncate text-[11px] text-[#FFEDD5]">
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
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#FAF7F4]/25 text-[#FAF7F4]/85 transition-colors hover:bg-[#FAF7F4]/12 hover:text-[#FAF7F4] cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => onModeChange(mode === 'sidepanel' ? 'popup' : 'sidepanel')}
            className="flex items-center gap-1.5 rounded-md border border-[#FAF7F4]/25 px-2.5 py-1.5 text-[11px] font-medium text-[#FAF7F4] transition-colors hover:bg-[#FAF7F4]/12 whitespace-nowrap cursor-pointer"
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
      <div className="border-b border-[#E8DDD3] bg-[#F3ECE5] px-3 pt-2.5 pb-2">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E8DDD3] bg-[#FAF7F4] p-0.5">
          {(
            [
              { id: 'grades', label: 'Grades' },
              { id: 'fixes', label: 'Quick Fixes' },
              { id: 'ai', label: 'AI Check' },
            ] as Array<{ id: ExtTab; label: string }>
          ).map((tab) => {
            const active = extTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setExtTab(tab.id)}
                className={`relative rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-[#FAF7F4]' : 'text-[#5F5650] hover:text-[#1B1918]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="extInnerTab"
                    transition={SPRING_CRISP}
                    className="absolute inset-0 rounded-md bg-[#EA580C]"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Extension Body */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto bg-[#FAF7F4] p-4">
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg border border-[#C81E3A]/35 bg-[#C81E3A]/8 p-3 text-xs text-[#EA580C]"
            role="alert"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E3A]" />
              <div className="space-y-2">
                <p className="leading-relaxed">{errorMessage}</p>
                <div className="flex flex-wrap items-center gap-3">
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="rounded-md bg-[#EA580C] px-2.5 py-1 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#C2410C] cursor-pointer"
                    >
                      Retry URL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onFallbackToPaste}
                    className="font-semibold text-[#C2410C] underline underline-offset-4 hover:text-[#C81E3A] cursor-pointer"
                  >
                    Switch to Paste HTML / Copy
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {isScanning ? (
          <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
            <ApertureMark size={54} spinning />
            <div className="mt-4 font-display text-lg font-semibold text-[#1B1918]">
              Inspecting active tab
            </div>
            <p className="mt-1 text-xs text-[#5F5650]">
              {scanStepLabel || 'Analyzing DOM structure, contrast cues, and copy rhythm...'}
            </p>
            <div className="mt-6 w-full max-w-[240px] space-y-2">
              {[72, 90, 56].map((w, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0.45 }}
                  animate={{ opacity: [0.45, 0.9, 0.45] }}
                  transition={{ repeat: Infinity, duration: 1.4, delay: idx * 0.2 }}
                  className="h-2 rounded-full bg-[#E8DDD3]"
                  style={{ width: `${w}%` }}
                />
              ))}
            </div>
          </div>
        ) : !audit ? (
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
            <h3 className="mt-5 font-display text-lg font-semibold text-[#1B1918]">
              Ready to grade
            </h3>
            <p className="mt-1.5 max-w-[280px] text-xs leading-relaxed text-[#5F5650]">
              Select a sample tab on the left or paste a website URL to populate all five grade dials and the AI originality check.
            </p>
          </div>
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
                {/* Overall Composite */}
                <div className="flex items-center gap-4 border-b border-[#E8DDD3] pb-4">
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
                    <h3 className="mt-1 font-display text-base font-semibold leading-snug text-[#1B1918]">
                      {audit.verdictTitle}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#5F5650]">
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
                          className={`flex flex-col items-center rounded-xl border px-1.5 py-2.5 transition-colors cursor-pointer ${
                            active
                              ? 'border-[#EA580C] bg-[#FFFFFF] shadow-[0_6px_18px_-12px_rgba(234,88,12,0.3)]'
                              : 'border-[#E8DDD3]/80 bg-[#FFFFFF]/70 hover:border-[#D6C7B9] hover:bg-[#FFFFFF]'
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
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#EA580C] bg-[#FFFFFF] shadow-[0_6px_18px_-12px_rgba(234,88,12,0.3)]'
                              : 'border-[#E8DDD3]/80 bg-[#FFFFFF]/70 hover:border-[#D6C7B9] hover:bg-[#FFFFFF]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#3A3430]">
                              {pillar.shortName}
                            </div>
                            <div className={`text-[11px] font-semibold ${toneTextClass(pillar.score)}`}>
                              Grade {pillar.grade}
                            </div>
                          </div>
                          <span className="font-mono text-lg font-semibold tabular-nums text-[#1B1918] shrink-0">
                            {pillar.score}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Pillar Quick Summary */}
                <div className="rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1B1918]">
                      {audit.pillars[selectedPillar].name}
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${toneTextClass(
                        audit.pillars[selectedPillar].score,
                      )}`}
                    >
                      {audit.pillars[selectedPillar].score}/100 ({audit.pillars[selectedPillar].grade})
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#5F5650]">
                    {audit.pillars[selectedPillar].summary}
                  </p>
                </div>

                {/* Embedded AI Originality Snapshot */}
                <button
                  type="button"
                  onClick={onOpenOriginality}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-[#DECFC2] bg-[#C2410C] p-3.5 text-left text-[#FAF7F4] transition-colors hover:bg-[#D9480F] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#FFEDD5]">AI Originality Checker</div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-base font-semibold tabular-nums text-[#FAF7F4]">
                        {audit.originality.originalityScore}%
                      </span>
                      <span className="truncate text-xs font-medium text-[#FFF7ED]">
                        {audit.originality.verdict}
                      </span>
                    </div>
                  </div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-[#FAF7F4] whitespace-nowrap shrink-0">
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
                <div className="flex flex-col gap-2.5 rounded-xl border border-[#DECFC2] bg-[#FFFFFF] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1B1918]">
                        Fix these in Google AI Studio
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px]">
                        {originCheck?.status === 'detected' ? (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                            <span className="font-medium text-[#15803D]">
                              AI Studio website verified
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#C2410C]" />
                            <span className="text-[#5F5650]">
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
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#C2410C] to-[#EA580C] px-3 py-2 text-xs font-semibold text-[#FAF7F4] transition-opacity hover:opacity-95 cursor-pointer"
                  >
                    <span>Open Quick Fixes in AI Studio Chat</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>

                <div className="text-xs font-medium text-[#5F5650]">
                  Highest-leverage fixes surfaced from this scan
                </div>
                {audit.quickWins.length > 0 ? (
                  <ul className="divide-y divide-[#EFE6DD] rounded-xl border border-[#E8DDD3] bg-[#FFFFFF]">
                    {audit.quickWins.map((win, idx) => (
                      <motion.li
                        key={idx}
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className="flex items-start gap-2.5 p-3 text-xs leading-relaxed text-[#3A3430]"
                      >
                        <span className="font-mono text-[11px] font-semibold text-[#EA580C] tabular-nums">
                          0{idx + 1}
                        </span>
                        <span>{win}</span>
                      </motion.li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-3 text-xs text-[#5F5650]">
                    Run a full URL or HTML scan to see prioritized DOM fixes.
                  </div>
                )}

                <div className="mt-1 space-y-2">
                  <div className="text-xs font-medium text-[#5F5650]">
                    {audit.pillars[selectedPillar].name} checklist
                  </div>
                  {audit.pillars[selectedPillar].findings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-3 text-xs"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-[#1B1918]">
                        {f.status === 'pass' && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                        )}
                        {f.status === 'warn' && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#C2410C]" />
                        )}
                        {f.status === 'fail' && (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#C81E3A]" />
                        )}
                        <span>{f.title}</span>
                      </div>
                      <p className="mt-1 text-[#5F5650]">{f.fix}</p>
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
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E8DDD3] bg-[#FFFFFF] p-3.5">
                  <div>
                    <div className="text-[11px] text-[#82776F]">Originality Score</div>
                    <div
                      className={`font-mono text-2xl font-semibold tabular-nums ${toneTextClass(
                        audit.originality.originalityScore,
                      )}`}
                    >
                      {audit.originality.originalityScore}%
                    </div>
                    <div className="text-xs font-medium text-[#1B1918]">{audit.originality.verdict}</div>
                  </div>
                  <div className="text-right text-xs text-[#5F5650] space-y-1 font-mono tabular-nums">
                    <div>AI Likelihood: {audit.originality.aiProbability}%</div>
                    <div>Burstiness: {audit.originality.burstinessScore}/100</div>
                    <div>Clichés: {audit.originality.clicheHits.length}</div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#5F5650]">
                  {audit.originality.summary}
                </p>

                <button
                  type="button"
                  onClick={onOpenOriginality}
                  className="w-full rounded-lg bg-[#EA580C] py-2.5 text-xs font-semibold text-[#FAF7F4] transition-colors hover:bg-[#C2410C] cursor-pointer"
                >
                  Open Full Sentence Highlighter
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </div>
    </motion.aside>
  );
}
