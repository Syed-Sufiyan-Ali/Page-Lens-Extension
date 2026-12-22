import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Copy, ExternalLink, Info, RotateCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { SAMPLE_SITES } from '../data/samples';
import { buildAuthHeaders } from '../lib/auth';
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
    label: 'Likely human-voiced',
    colorClass: 'text-[#059669]',
    underlineClass: 'decoration-[#059669]/45 hover:bg-[#059669]/8',
  },
  generic: {
    label: 'Possible generic phrasing',
    colorClass: 'text-[#9A5A13]',
    underlineClass:
      'decoration-[#9A5A13]/65 underline underline-offset-4 bg-[#9A5A13]/6 hover:bg-[#9A5A13]/12',
  },
  'ai-pattern': {
    label: 'Possible AI pattern',
    colorClass: 'text-[#B42318]',
    underlineClass:
      'decoration-[#B42318]/75 underline underline-offset-4 bg-[#B42318]/8 hover:bg-[#B42318]/14',
  },
  boilerplate: {
    label: 'Possible boilerplate',
    colorClass: 'text-[#9A5A13]',
    underlineClass:
      'decoration-[#9A5A13]/65 underline underline-offset-4 bg-[#9A5A13]/6 hover:bg-[#9A5A13]/12',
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
  const checkSeqRef = useRef(0);

  useEffect(() => {
    setReport(initialReport);
    setSelectedId(initialReport?.sentences[0]?.id || null);
    if (initialReport?.rawTextPreview) {
      setText(initialReport.rawTextPreview);
    }
    if (initialReport?.sourceLabel) {
      setSourceLabel(initialReport.sourceLabel);
    }
  }, [initialReport?.id]);

  const selectedSentence: SentenceAnalysis | null =
    report?.sentences.find((s) => s.id === selectedId) || report?.sentences[0] || null;

  const runCheck = async (overrideText?: string, overrideLabel?: string) => {
    const seq = ++checkSeqRef.current;
    const content = (overrideText ?? text).trim();
    setReport(null);
    setSelectedId(null);
    if (content.length < 40) {
      setError('Paste at least 40 characters of prose to run the originality check.');
      return;
    }

    setError(null);
    setIsLoading(true);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 30_000) : undefined;
    try {
      const res = await fetch('/api/plagiarism', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: content,
          sourceLabel: (overrideLabel ?? sourceLabel).trim() || 'Pasted Copy',
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (seq !== checkSeqRef.current) return;
      const rawText = await res.text();
      if (seq !== checkSeqRef.current) return;
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        if (data && typeof data.error === 'string') {
          throw new Error(data.error);
        }
        throw new Error(`Originality check failed (HTTP ${res.status}). Please try again.`);
      }
      if (!data) {
        throw new Error(`Unexpected non-JSON response (HTTP ${res.status}).`);
      }
      const reportData = data as unknown as OriginalityReport;
      setReport(reportData);
      setSelectedId(reportData.sentences?.[0]?.id || null);
      onReportGenerated(reportData);
    } catch (err) {
      if (seq !== checkSeqRef.current) return;
      setError(
        err instanceof Error && err.name === 'AbortError'
          ? 'The originality check timed out. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Originality check failed.',
      );
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
      if (seq === checkSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handleCopyRewrite = async (sentence: SentenceAnalysis) => {
    try {
      await navigator.clipboard.writeText(sentence.rewrite);
      setCopiedId(sentence.id);
      onCopySuccess('Copied suggested rewrite');
      setTimeout(() => setCopiedId((curr) => (curr === sentence.id ? null : curr)), 1800);
    } catch {
      onCopySuccess('Could not access clipboard');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5D8CE] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#241016]">
            Originality & Web Passage Checker
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#5E4B50]">
            Deterministic linguistic scoring using MATTR-100 lexical diversity, burstiness variation, refined phrase checks, optional live web overlap search, and verified verbatim sentence quotes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[#7A6369]">Load sample</span>
          <button
            type="button"
            onClick={() => {
              const s = SAMPLE_SITES[0];
              setText(s.copyText);
              setSourceLabel(`${s.name} Copy`);
              runCheck(s.copyText, `${s.name} Copy`);
            }}
            className="font-medium text-[#059669] hover:underline underline-offset-4 cursor-pointer"
          >
            Human craft sample
          </button>
          <span className="text-[#D6C2B8]">·</span>
          <button
            type="button"
            onClick={() => {
              const s = SAMPLE_SITES[2];
              setText(s.copyText);
              setSourceLabel(`${s.name} Copy`);
              runCheck(s.copyText, `${s.name} Copy`);
            }}
            className="font-medium text-[#B42318] hover:underline underline-offset-4 cursor-pointer"
          >
            Template-heavy sample
          </button>
        </div>
      </div>

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCheck();
        }}
        className="rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5 space-y-4"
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
              className="w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3.5 py-2 text-sm text-[#241016] placeholder-[#948E86] focus:border-[#241016] focus:outline-none"
            />
          </div>
          <span className="font-mono text-xs text-[#7A6369] tabular-nums">
            {text.trim() ? text.trim().split(/\s+/).length : 0} words
          </span>
        </div>

        <label htmlFor="orig-textarea" className="sr-only">
          Text to analyze for originality and web passage matches
        </label>
        <textarea
          id="orig-textarea"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste at least two or three sentences here to compute MATTR-100 diversity, burstiness, web overlap matches, and verified sentence highlights..."
          className="w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] p-3.5 text-sm leading-relaxed text-[#241016] placeholder-[#948E86] focus:border-[#241016] focus:outline-none"
        />

        {error && (
          <div
            className="flex items-start gap-2 rounded-lg border border-[#B42318]/30 bg-[#B42318]/8 p-3 text-xs text-[#B42318]"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#7A6369]">
            Originality checks are kept separate from 5-pillar site grades in History.
          </span>
          <MagneticButton
            type="submit"
            disabled={isLoading}
            className="flex items-center gap-2 rounded-lg bg-[#241016] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {isLoading ? (
              <>
                <RotateCw className="h-4 w-4 animate-spin" />
                <span>Analyzing...</span>
              </>
            ) : (
              <span>Run Originality Check</span>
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
            {/* False-positive disclaimer */}
            <div className="flex items-start gap-2.5 rounded-xl border border-[#D6C2B8] bg-[#F3ECE2] px-4 py-3 text-xs text-[#5E4B50]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#5E4B50]" />
              <span>
                {report.disclaimer ||
                  'Heuristic estimate — not proof of plagiarism or AI authorship. Non-native phrasing, technical documentation, and legal boilerplate can trigger false positives.'}
              </span>
            </div>

            {/* Score Summary Strip */}
            <div className="grid gap-6 rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-6 md:grid-cols-[auto_1fr_auto] md:items-center">
              <LuminousDial
                score={report.originalityScore}
                label="Heuristic"
                size={112}
                strokeWidth={8}
                subtitle={report.verdict}
              />

              <div className="space-y-2">
                <div className={`text-xs font-semibold ${toneTextClass(report.originalityScore)}`}>
                  {report.verdict} · {report.aiProbability}% possible synthetic signal
                </div>
                <h2 className="font-display text-xl font-semibold text-[#241016]">
                  {report.sourceLabel}
                </h2>
                <p className="text-sm leading-relaxed text-[#5E4B50]">{report.summary}</p>
                {report.clicheHits.length > 0 && (
                  <p className="text-xs font-medium text-[#9A5A13]">
                    Matched phrases: {report.clicheHits.join(' · ')}
                  </p>
                )}
                {typeof report.droppedUnverifiedSentences === 'number' &&
                  report.droppedUnverifiedSentences > 0 && (
                    <p className="text-[11px] text-[#7A6369]">
                      Quote verification removed {report.droppedUnverifiedSentences} unverified quote(s) that did not appear verbatim in your source text.
                    </p>
                  )}
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-[#E5D8CE] pt-4 md:grid-cols-1 md:border-t-0 md:border-l md:pl-6 md:pt-0">
                <div>
                  <div className="text-xs text-[#7A6369]">Burstiness</div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#241016]">
                    {report.burstinessScore}/100
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#7A6369]">
                    {report.lexicalDiversityMethod || 'MATTR-100'}
                  </div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#241016]">
                    {report.lexicalDiversity}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#7A6369]">Repeated 3-grams</div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#241016]">
                    {report.repeatedPhraseCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Web Passage Overlap Matches */}
            <div className="overflow-hidden rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5D8CE] bg-[#F3ECE2] px-5 py-3 text-xs">
                <span className="font-medium text-[#4A1A26]">Web Passage Overlap Search</span>
                <span className="font-mono text-[#7A6369]">
                  {report.searchProvider === 'tavily'
                    ? 'Tavily Search'
                    : report.searchProvider === 'serper'
                      ? 'Serper (Google)'
                      : report.searchProvider === 'google-cse'
                        ? 'Google Programmable Search'
                        : report.searchProvider === 'brave'
                          ? 'Brave Search'
                          : 'Not configured (set SEARCH_API_KEY)'}
                </span>
              </div>
              {report.webMatches && report.webMatches.length > 0 ? (
                <ul className="divide-y divide-[#EFECE6]">
                  {report.webMatches.map((m) => (
                    <li key={m.matchedUrl} className="space-y-1 px-5 py-3.5 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <a
                          href={m.matchedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-[#241016] hover:text-[#5C1025]"
                        >
                          <span>{m.title}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#B42318]">
                          {m.similarityPct}% similarity
                        </span>
                      </div>
                      <p className="text-xs text-[#5E4B50]">{m.snippet}</p>
                      <div className="truncate font-mono text-[11px] text-[#7A6369]">
                        {m.matchedUrl}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-5 py-4 text-xs text-[#7A6369]">
                  {report.searchProvider === 'none'
                    ? 'No external search API key configured yet. Add SEARCH_API_KEY (and optional SEARCH_ENGINE_ID for Google CSE) in environment variables to compare passages against live web results.'
                    : 'No external web pages crossed the 30% passage overlap threshold for the sampled phrases.'}
                </div>
              )}
            </div>

            {/* Sentence Highlighter + Inspector Split */}
            <div className="grid gap-6 lg:grid-cols-12 items-stretch">
              <div className="flex flex-col overflow-hidden rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5D8CE] bg-[#F3ECE2] px-5 py-3 text-xs">
                  <span className="font-medium text-[#4A1A26]">Verified Verbatim Sentences</span>
                  <span className="text-[#7A6369]">
                    Click a sentence to inspect reasoning & rewrite
                  </span>
                </div>

                <div className="flex-1 p-5 space-y-2.5">
                  {report.sentences.length === 0 ? (
                    <p className="text-sm text-[#7A6369]">
                      No verbatim sentence matches passed quote verification for this input.
                    </p>
                  ) : (
                    report.sentences.map((s) => {
                      const meta = FLAG_META[s.flag];
                      const active = selectedSentence?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedId(s.id)}
                          className={`block w-full rounded-lg border px-3.5 py-2.5 text-left text-sm leading-relaxed transition-colors cursor-pointer ${
                            active
                              ? 'border-[#241016] bg-[#FBF7F2] text-[#241016]'
                              : `border-transparent text-[#4A1A26] ${meta.underlineClass}`
                          }`}
                        >
                          <span>{s.text}</span>
                          <span className={`ml-2 font-mono text-[11px] tabular-nums ${meta.colorClass}`}>
                            · {meta.label} ({s.confidence}%)
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex flex-col rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5 lg:col-span-5">
                <div className="text-xs font-medium text-[#7A6369]">Sentence Inspector</div>
                {selectedSentence ? (
                  <div className="mt-4 flex flex-1 flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div>
                        <div className={`text-xs font-semibold ${FLAG_META[selectedSentence.flag].colorClass}`}>
                          {FLAG_META[selectedSentence.flag].label} ·{' '}
                          <span className="font-mono tabular-nums">{selectedSentence.confidence}%</span> heuristic confidence
                        </div>
                        <p className="mt-2 rounded-lg border border-[#E5D8CE] bg-[#FBF7F2] p-3 text-sm leading-relaxed text-[#241016]">
                          {selectedSentence.text}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-medium text-[#5E4B50]">Observation</div>
                        <p className="mt-1 text-sm leading-relaxed text-[#4A1A26]">
                          {selectedSentence.reason}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-[#5C1025]">
                          Suggested rewrite
                        </div>
                        <p className="mt-1.5 rounded-lg border border-[#D6C2B8] bg-[#F3ECE2] p-3 text-sm leading-relaxed text-[#241016]">
                          {selectedSentence.rewrite}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyRewrite(selectedSentence)}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#241016] py-2.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] cursor-pointer"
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
                  <p className="mt-4 text-sm text-[#7A6369]">
                    Select a verified sentence on the left to inspect its notes and rewrite.
                  </p>
                )}
              </div>
            </div>

            {/* Signal Diagnostics Table */}
            {report.signals.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-[#E5D8CE] bg-[#FFFFFF]">
                <div className="border-b border-[#E5D8CE] bg-[#F3ECE2] px-5 py-3 text-xs font-medium text-[#5E4B50]">
                  Linguistic Signals Breakdown
                </div>
                <div className="divide-y divide-[#EFECE6]">
                  {report.signals.map((sig) => (
                    <div
                      key={sig.label}
                      className="grid gap-2 px-5 py-3 text-sm sm:grid-cols-[220px_120px_1fr] sm:items-center"
                    >
                      <span className="font-medium text-[#241016]">{sig.label}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#5C1025]">
                        {sig.value}
                      </span>
                      <span className="text-[#5E4B50]">{sig.interpretation}</span>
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
