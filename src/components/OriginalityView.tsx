import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Copy, RotateCw } from 'lucide-react';
import React, { useState } from 'react';
import { SAMPLE_SITES } from '../data/samples';
import type { OriginalityReport, SentenceAnalysis, SpanFlag } from '../types/audit';
import { LuminousDial, MagneticButton, SPRING_CRISP, toneTextClass } from './LensMotion';

interface OriginalityViewProps {
  initialReport: OriginalityReport | null;
  onReportGenerated: (report: OriginalityReport) => void;
  onCopySuccess: (msg: string) => void;
}

const FLAG_META: Record<
  SpanFlag,
  { label: string; colorClass: string; underlineClass: string }
> = {
  original: {
    label: 'Human-voiced',
    colorClass: 'text-[#15803D]',
    underlineClass: 'decoration-[#15803D]/45 hover:bg-[#15803D]/8',
  },
  generic: {
    label: 'Generic phrasing',
    colorClass: 'text-[#C2410C]',
    underlineClass: 'decoration-[#C2410C]/65 underline underline-offset-4 bg-[#C2410C]/6 hover:bg-[#C2410C]/12',
  },
  'ai-pattern': {
    label: 'Likely AI pattern',
    colorClass: 'text-[#C81E3A]',
    underlineClass: 'decoration-[#C81E3A]/75 underline underline-offset-4 bg-[#C81E3A]/8 hover:bg-[#C81E3A]/14',
  },
  boilerplate: {
    label: 'Template boilerplate',
    colorClass: 'text-[#C2410C]',
    underlineClass: 'decoration-[#C2410C]/65 underline underline-offset-4 bg-[#C2410C]/6 hover:bg-[#C2410C]/12',
  },
};

export function OriginalityView({
  initialReport,
  onReportGenerated,
  onCopySuccess,
}: OriginalityViewProps) {
  const [text, setText] = useState<string>(initialReport?.rawTextPreview || '');
  const [sourceLabel, setSourceLabel] = useState<string>(initialReport?.sourceLabel || '');
  const [report, setReport] = useState<OriginalityReport | null>(initialReport);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialReport?.sentences[0]?.id || null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedSentence: SentenceAnalysis | null =
    report?.sentences.find((s) => s.id === selectedId) || report?.sentences[0] || null;

  const runCheck = async (overrideText?: string, overrideLabel?: string) => {
    const content = (overrideText ?? text).trim();
    if (content.length < 40) {
      setError('Paste at least 40 characters of prose to run the AI originality check.');
      return;
    }

    setError(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/plagiarism', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: content,
          sourceLabel: (overrideLabel ?? sourceLabel).trim() || 'Pasted Copy',
        }),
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
          throw new Error(
            `The originality backend endpoint (/api/plagiarism) returned HTTP 404${
              snippet ? ` ("${snippet}")` : ''
            }. Refresh the live Development App preview or republish the app so the backend API server is running.`,
          );
        }
        const msg = snippet
          ? `Originality check failed (HTTP ${res.status}): ${snippet}`
          : `Originality check failed with HTTP ${res.status}. Please try again.`;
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
      const reportData = data as unknown as OriginalityReport;
      setReport(reportData);
      setSelectedId(reportData.sentences?.[0]?.id || null);
      onReportGenerated(reportData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Originality check failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyRewrite = async (sentence: SentenceAnalysis) => {
    try {
      await navigator.clipboard.writeText(sentence.rewrite);
      setCopiedId(sentence.id);
      onCopySuccess('Copied human-voiced rewrite');
      setTimeout(() => setCopiedId((curr) => (curr === sentence.id ? null : curr)), 1800);
    } catch {
      onCopySuccess('Could not access clipboard');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E8DDD3] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1B1918]">
            AI Plagiarism & Originality Checker
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#5F5650]">
            Paste landing page copy, essays, or product drafts to measure sentence burstiness, stock cliché density, and likely AI-generated patterns—complete with sentence-level rewrites.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[#82776F]">Load sample</span>
          <button
            type="button"
            onClick={() => {
              const s = SAMPLE_SITES[0];
              setText(s.copyText);
              setSourceLabel(`${s.name} Copy`);
              runCheck(s.copyText, `${s.name} Copy`);
            }}
            className="font-medium text-[#15803D] hover:underline underline-offset-4 cursor-pointer"
          >
            Human craft sample
          </button>
          <span className="text-[#D6C7B9]">·</span>
          <button
            type="button"
            onClick={() => {
              const s = SAMPLE_SITES[2];
              setText(s.copyText);
              setSourceLabel(`${s.name} Copy`);
              runCheck(s.copyText, `${s.name} Copy`);
            }}
            className="font-medium text-[#C81E3A] hover:underline underline-offset-4 cursor-pointer"
          >
            AI-slop sample
          </button>
        </div>
      </div>

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCheck();
        }}
        className="rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF] p-5 space-y-4"
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <label htmlFor="orig-source" className="sr-only">
              Document or page label
            </label>
            <input
              id="orig-source"
              type="text"
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder="Label this draft (optional, e.g. Homepage Hero Copy)"
              className="w-full rounded-lg border border-[#DECFC2] bg-[#FAF7F4] px-3.5 py-2 text-sm text-[#1B1918] placeholder-[#9A8F87] focus:border-[#EA580C] focus:outline-none"
            />
          </div>
          <span className="font-mono text-xs text-[#82776F] tabular-nums">
            {text.trim() ? text.trim().split(/\s+/).length : 0} words
          </span>
        </div>

        <label htmlFor="orig-textarea" className="sr-only">
          Text to analyze for AI patterns and originality
        </label>
        <textarea
          id="orig-textarea"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste at least two or three sentences here to run burstiness scoring, cliché detection, and sentence-level originality grading..."
          className="w-full rounded-lg border border-[#DECFC2] bg-[#FAF7F4] p-3.5 text-sm leading-relaxed text-[#1B1918] placeholder-[#9A8F87] focus:border-[#EA580C] focus:outline-none"
        />

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-[#C81E3A]/35 bg-[#C81E3A]/8 p-3 text-xs text-[#EA580C]" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E3A]" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#82776F]">
            Analyzes sentence variance, lexical diversity, repeated 3-grams, and stock phrasing.
          </span>
          <MagneticButton
            type="submit"
            disabled={isLoading}
            className="flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-[#FAF7F4] transition-colors hover:bg-[#C2410C] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {isLoading ? (
              <>
                <RotateCw className="h-4 w-4 animate-spin" />
                <span>Scanning copy...</span>
              </>
            ) : (
              <span>Run Originality Audit</span>
            )}
          </MagneticButton>
        </div>
      </form>

      {/* Report Output */}
      <AnimatePresence mode="wait">
        {report && (
          <motion.div
            key={report.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_CRISP}
            className="space-y-6"
          >
            {/* Score Summary Strip */}
            <div className="grid gap-6 rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF] p-6 md:grid-cols-[auto_1fr_auto] md:items-center">
              <LuminousDial
                score={report.originalityScore}
                label="Originality"
                size={112}
                strokeWidth={8}
                subtitle={report.verdict}
              />

              <div className="space-y-2">
                <div className={`text-xs font-semibold ${toneTextClass(report.originalityScore)}`}>
                  {report.verdict} · {report.aiProbability}% estimated AI likelihood
                </div>
                <h2 className="font-display text-xl font-semibold text-[#1B1918]">
                  {report.sourceLabel}
                </h2>
                <p className="text-sm leading-relaxed text-[#5F5650]">{report.summary}</p>
                {report.clicheHits.length > 0 && (
                  <p className="text-xs font-medium text-[#C2410C]">
                    Stock phrases spotted: {report.clicheHits.join(' · ')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-[#E8DDD3] pt-4 md:grid-cols-1 md:border-t-0 md:border-l md:pl-6 md:pt-0">
                <div>
                  <div className="text-xs text-[#82776F]">Burstiness</div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#1B1918]">
                    {report.burstinessScore}/100
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#82776F]">Diversity</div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#1B1918]">
                    {report.lexicalDiversity}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#82776F]">Repeated 3-grams</div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#1B1918]">
                    {report.repeatedPhraseCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Sentence Highlighter + Inspector Split */}
            <div className="grid gap-6 lg:grid-cols-12 items-stretch">
              <div className="flex flex-col overflow-hidden rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF] lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DDD3] bg-[#F3ECE5] px-5 py-3 text-xs">
                  <span className="font-medium text-[#3A3430]">Sentence-by-Sentence Scan</span>
                  <span className="text-[#82776F]">
                    Click any sentence to inspect reason & rewrite
                  </span>
                </div>

                <div className="flex-1 p-5 space-y-2.5">
                  {report.sentences.map((s) => {
                    const meta = FLAG_META[s.flag];
                    const active = selectedSentence?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        className={`block w-full rounded-lg border px-3.5 py-2.5 text-left text-sm leading-relaxed transition-colors cursor-pointer ${
                          active
                            ? 'border-[#EA580C] bg-[#FAF7F4] text-[#1B1918]'
                            : `border-transparent text-[#3A3430] ${meta.underlineClass}`
                        }`}
                      >
                        <span>{s.text}</span>
                        <span className={`ml-2 font-mono text-[11px] tabular-nums ${meta.colorClass}`}>
                          · {meta.label} ({s.confidence}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Sentence Coaching Drawer */}
              <div className="flex flex-col rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF] p-5 lg:col-span-5">
                <div className="text-xs font-medium text-[#82776F]">Sentence Inspector</div>
                {selectedSentence ? (
                  <div className="mt-4 flex flex-1 flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div>
                        <div className={`text-xs font-semibold ${FLAG_META[selectedSentence.flag].colorClass}`}>
                          {FLAG_META[selectedSentence.flag].label} ·{' '}
                          <span className="font-mono tabular-nums">{selectedSentence.confidence}%</span> confidence
                        </div>
                        <p className="mt-2 rounded-lg border border-[#E8DDD3] bg-[#FAF7F4] p-3 text-sm leading-relaxed text-[#1B1918]">
                          {selectedSentence.text}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-medium text-[#5F5650]">Why it was flagged</div>
                        <p className="mt-1 text-sm leading-relaxed text-[#3A3430]">
                          {selectedSentence.reason}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-[#EA580C]">
                          Suggested human-voiced rewrite
                        </div>
                        <p className="mt-1.5 rounded-lg border border-[#DECFC2] bg-[#F3ECE5]/70 p-3 text-sm leading-relaxed text-[#1B1918]">
                          {selectedSentence.rewrite}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyRewrite(selectedSentence)}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] py-2.5 text-xs font-semibold text-[#FAF7F4] transition-colors hover:bg-[#C2410C] cursor-pointer"
                    >
                      {copiedId === selectedSentence.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Copied rewrite</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Rewrite</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-[#82776F]">
                    Select a sentence on the left to inspect its tone score and rewrite suggestion.
                  </p>
                )}
              </div>
            </div>

            {/* Signal Diagnostics Table */}
            {report.signals.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-[#E8DDD3] bg-[#FFFFFF]">
                <div className="border-b border-[#E8DDD3] bg-[#F3ECE5] px-5 py-3 text-xs font-medium text-[#5F5650]">
                  Linguistic Signals Breakdown
                </div>
                <div className="divide-y divide-[#EFE6DD]">
                  {report.signals.map((sig) => (
                    <div
                      key={sig.label}
                      className="grid gap-2 px-5 py-3 text-sm sm:grid-cols-[200px_110px_1fr] sm:items-center"
                    >
                      <span className="font-medium text-[#1B1918]">{sig.label}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#EA580C]">
                        {sig.value}
                      </span>
                      <span className="text-[#5F5650]">{sig.interpretation}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
