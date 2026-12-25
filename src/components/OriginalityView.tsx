import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Copy, ExternalLink, Info, RotateCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { SAMPLE_SITES } from '../data/samples';
import { buildAuthHeaders } from '../lib/auth';
import type { OriginalityReport, SentenceAnalysis, SpanFlag } from '../types/audit';
import { MetricBar } from './DashboardCharts';
import { LuminousDial, MagneticButton, SPRING_CRISP, toneHex, toneTextClass } from './LensMotion';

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
    label: 'Varied natural phrasing',
    colorClass: 'text-[#059669]',
    underlineClass: 'decoration-[#059669]/45 hover:bg-[#059669]/8',
  },
  generic: {
    label: 'Possible generic phrasing',
    colorClass: 'text-[#B45309]',
    underlineClass:
      'decoration-[#B45309]/65 underline underline-offset-4 bg-[#B45309]/6 hover:bg-[#B45309]/12',
  },
  'ai-pattern': {
    label: 'Stock or formulaic phrasing',
    colorClass: 'text-[#BE123C]',
    underlineClass:
      'decoration-[#BE123C]/75 underline underline-offset-4 bg-[#BE123C]/8 hover:bg-[#BE123C]/14',
  },
  boilerplate: {
    label: 'Possible boilerplate',
    colorClass: 'text-[#B45309]',
    underlineClass:
      'decoration-[#B45309]/65 underline underline-offset-4 bg-[#B45309]/6 hover:bg-[#B45309]/12',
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD0C2] pb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#241016]">
            Writing Style Signals &amp; Web Passage Checker
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#5A3F47]">
            Deterministic writing style signals covering sentence variety, vocabulary variety, stock phrases, repeated phrases, optional live web overlap search, and verified verbatim sentence quotes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono text-[#785B63]">Load sample</span>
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
            Editorial craft sample
          </button>
          <span className="text-[#DDD0C2]">·</span>
          <button
            type="button"
            onClick={() => {
              const s = SAMPLE_SITES[2];
              setText(s.copyText);
              setSourceLabel(`${s.name} Copy`);
              runCheck(s.copyText, `${s.name} Copy`);
            }}
            className="font-medium text-[#BE123C] hover:underline underline-offset-4 cursor-pointer"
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
        className="rounded-2xl surface-plate p-5 sm:p-6 space-y-4"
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
              className="w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2 text-sm text-[#241016] placeholder-[#9D858D] focus:border-[#521B29] focus:outline-none"
            />
          </div>
          <span className="font-mono text-xs text-[#785B63] tabular-nums">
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
          className="w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-3.5 text-sm leading-relaxed text-[#241016] placeholder-[#9D858D] focus:border-[#521B29] focus:outline-none"
        />

        {error && (
          <div
            className="flex items-start gap-2 rounded-lg border border-[#BE123C]/30 bg-[#FFF5F6] p-3 text-xs text-[#BE123C]"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#785B63]">
            Writing style checks are kept separate from 5-pillar site grades in History.
          </span>
          <MagneticButton
            type="submit"
            disabled={isLoading}
            className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-5 py-2.5 text-sm font-semibold text-[#FFF9F0] shadow-[0_14px_28px_-14px_rgba(82,27,41,0.55)] transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {isLoading ? (
              <>
                <RotateCw className="h-4 w-4 animate-spin" />
                <span>Analyzing...</span>
              </>
            ) : (
              <span>Run Writing Style Check</span>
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
            {report.commentarySource === 'fallback' && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl border border-[#B45309]/35 bg-[#FFF9F0] px-4 py-3 text-xs text-[#4A3828]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                <span>
                  AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.
                </span>
              </div>
            )}

            {/* Writing style scope note */}
            <div className="flex items-start gap-2.5 rounded-xl surface-recessed px-4 py-3 text-xs text-[#5A3F47]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[#241016]">
                  {report.writingStyleNote || 'These describe writing style. They cannot tell who or what wrote the text.'}
                </p>
                <p>
                  {report.disclaimer ||
                    'Writing style heuristic only — technical documentation, non-native phrasing, and standard disclaimers can lower variety scores.'}
                </p>
              </div>
            </div>

            {/* Score Summary Strip */}
            <div className="relative grid gap-6 rounded-2xl surface-plate p-6 md:grid-cols-[auto_1fr_220px] md:items-center">
              <span className="pointer-events-none absolute top-2.5 left-2.5 h-2.5 w-2.5 border-t border-l border-[#521B29]/30" />
              <span className="pointer-events-none absolute right-2.5 bottom-2.5 h-2.5 w-2.5 border-r border-b border-[#521B29]/30" />

              <LuminousDial
                score={report.originalityScore}
                grade={report.originalityScore === null ? 'N/A' : undefined}
                label="Style Score"
                size={112}
                strokeWidth={8}
                subtitle={report.verdict}
              />

              <div className="space-y-2">
                <div className={`font-mono text-xs font-semibold ${toneTextClass(report.originalityScore)}`}>
                  Writing style signals · {report.verdict}
                  {report.originalityScore === null ? ' (too little text to score)' : ''}
                </div>
                <h2 className="font-display text-xl font-semibold text-[#241016]">
                  {report.sourceLabel}
                </h2>
                <p className="text-sm leading-relaxed text-[#5A3F47]">{report.summary}</p>
                {report.clicheHits?.length > 0 && (
                  <p className="text-xs font-medium text-[#B45309]">
                    Stock phrases: {report.clicheHits.join(' · ')}
                  </p>
                )}
                {typeof report.droppedUnverifiedSentences === 'number' &&
                  report.droppedUnverifiedSentences > 0 && (
                    <p className="text-[11px] text-[#785B63]">
                      Quote verification removed {report.droppedUnverifiedSentences} unverified quote(s) that did not appear verbatim in your source text.
                    </p>
                  )}
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-[#DDD0C2] pt-4 md:grid-cols-1 md:border-t-0 md:border-l md:pl-6 md:pt-0">
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-[#785B63]">Sentence variety</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#241016]">
                      {report.burstinessScore}/100
                    </span>
                  </div>
                  <MetricBar value={report.burstinessScore} color={toneHex(report.burstinessScore)} />
                </div>
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-[#785B63]">
                      Vocabulary ({report.lexicalDiversityMethod || 'MATTR-100'})
                    </span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#241016]">
                      {report.lexicalDiversity}%
                    </span>
                  </div>
                  <MetricBar value={report.lexicalDiversity} color={toneHex(report.lexicalDiversity)} delay={0.06} />
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="text-[#785B63]">Stock / repeated / overlap</div>
                  <div className="font-mono text-sm font-semibold tabular-nums text-[#241016]">
                    {report.clicheHits?.length ?? 0} stock · {report.repeatedPhraseCount ?? 0} repeated ·{' '}
                    {report.webMatches?.length
                      ? `${Math.max(...report.webMatches.map((m) => m.similarityPct))}% web`
                      : '0% web'}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Web Passage Overlap Matches */}
            <div className="overflow-hidden rounded-2xl surface-plate">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs">
                <span className="font-semibold text-[#241016]">Web Passage Overlap Search</span>
                <span className="font-mono text-[#785B63]">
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
                <ul className="divide-y divide-[#EAE1D3]">
                  {report.webMatches.map((m) => (
                    <li key={m.matchedUrl} className="space-y-1 px-5 py-3.5 text-sm transition-colors hover:bg-[#F3EDE2]/65">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <a
                          href={m.matchedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-[#241016] hover:text-[#521B29]"
                        >
                          <span>{m.title}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#BE123C]">
                          {m.similarityPct}% similarity
                        </span>
                      </div>
                      <p className="text-xs text-[#5A3F47]">{m.snippet}</p>
                      <div className="truncate font-mono text-[11px] text-[#785B63]">
                        {m.matchedUrl}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-5 py-4 text-xs text-[#785B63]">
                  {report.searchProvider === 'none'
                    ? 'No external search API key configured yet. Add SEARCH_API_KEY (and optional SEARCH_ENGINE_ID for Google CSE) in environment variables to compare passages against live web results.'
                    : 'No external web pages crossed the 30% passage overlap threshold for the sampled phrases.'}
                </div>
              )}
            </div>

            {/* Sentence Highlighter + Inspector Split */}
            <div className="grid gap-6 lg:grid-cols-12 items-stretch">
              <div className="flex flex-col overflow-hidden rounded-2xl surface-plate lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs">
                  <span className="font-semibold text-[#241016]">Verified Verbatim Sentences</span>
                  <span className="text-[#785B63]">
                    Click a sentence to inspect reasoning & rewrite
                  </span>
                </div>

                <div className="flex-1 p-5 space-y-2.5">
                  {report.sentences.length === 0 ? (
                    <p className="text-sm text-[#785B63]">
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
                              ? 'border-[#521B29] bg-[#FFF9F0] text-[#241016] shadow-[0_8px_20px_-14px_rgba(82,27,41,0.35)]'
                              : `border-transparent text-[#4A2530] ${meta.underlineClass}`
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

              <div className="flex flex-col rounded-2xl surface-plate p-5 sm:p-6 lg:col-span-5">
                <div className="text-xs font-semibold text-[#5A3F47]">Sentence Inspector</div>
                {selectedSentence ? (
                  <div className="mt-4 flex flex-1 flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div>
                        <div className={`text-xs font-semibold ${FLAG_META[selectedSentence.flag].colorClass}`}>
                          {FLAG_META[selectedSentence.flag].label} ·{' '}
                          <span className="font-mono tabular-nums">{selectedSentence.confidence}%</span> heuristic confidence
                        </div>
                        <p className="mt-2 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-3 text-sm leading-relaxed text-[#241016]">
                          {selectedSentence.text}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-medium text-[#5A3F47]">Observation</div>
                        <p className="mt-1 text-sm leading-relaxed text-[#4A2530]">
                          {selectedSentence.reason}
                        </p>
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-[#521B29]">
                          Suggested rewrite
                        </div>
                        <p className="mt-1.5 rounded-lg surface-recessed p-3 text-sm leading-relaxed text-[#241016]">
                          {selectedSentence.rewrite}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyRewrite(selectedSentence)}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] py-2.5 text-xs font-semibold text-[#FFF9F0] transition-all hover:brightness-110 cursor-pointer"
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
                  <p className="mt-4 text-sm text-[#785B63]">
                    Select a verified sentence on the left to inspect its notes and rewrite.
                  </p>
                )}
              </div>
            </div>

            {/* Writing Style Signals Breakdown */}
            {report.signals && report.signals.length > 0 && (
              <div className="overflow-hidden rounded-2xl surface-plate">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs">
                  <span className="font-semibold text-[#241016]">Writing style signals</span>
                  <span className="text-[#5A3F47]">
                    {report.writingStyleNote || 'These describe writing style. They cannot tell who or what wrote the text.'}
                  </span>
                </div>
                <div className="divide-y divide-[#EAE1D3]">
                  {report.signals.map((sig) => (
                    <div
                      key={sig.label}
                      className="grid gap-2 px-5 py-3 text-sm transition-colors hover:bg-[#F3EDE2]/65 sm:grid-cols-[220px_120px_1fr] sm:items-center"
                    >
                      <span className="font-medium text-[#241016]">{sig.label}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#521B29]">
                        {sig.value}
                      </span>
                      <span className="text-[#5A3F47]">{sig.interpretation}</span>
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
