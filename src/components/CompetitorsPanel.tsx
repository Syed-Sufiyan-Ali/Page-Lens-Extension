import { motion } from 'framer-motion';
import { ArrowUpRight, Compass, Globe2, Loader2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { buildAuthHeaders } from '../lib/auth';
import { normalizeUrlInput } from '../lib/urlUtils';
import type { CompetitorsResponse } from '../types/audit';
import { EASE_EDITORIAL, MagneticButton } from './LensMotion';

interface CompetitorsPanelProps {
  targetUrl: string;
  targetTitle?: string;
  isGrading?: boolean;
  competitorGradeError?: { url: string; message: string } | null;
  onGradeCompetitor: (url: string) => void;
}

export const CompetitorsPanel: React.FC<CompetitorsPanelProps> = ({
  targetUrl,
  targetTitle,
  isGrading = false,
  competitorGradeError = null,
  onGradeCompetitor,
}) => {
  const [nicheHint, setNicheHint] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<CompetitorsResponse | null>(null);
  const [searchedForUrl, setSearchedForUrl] = useState<string | null>(null);

  const normalizedTarget = normalizeUrlInput(targetUrl, {
    stripHash: true,
    allowLocalhost: false,
  });

  // Reset stale competitor results immediately whenever the pasted/audited URL changes
  useEffect(() => {
    if (!normalizedTarget || (searchedForUrl && normalizedTarget !== searchedForUrl)) {
      setReport(null);
      setError(null);
      setSearchedForUrl(null);
    }
  }, [normalizedTarget, searchedForUrl]);

  const handleFindCompetitors = async () => {
    if (!normalizedTarget || loading) return;

    setLoading(true);
    setError(null);
    setReport(null);
    setSearchedForUrl(normalizedTarget);

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), 28_000) : undefined;

    try {
      const res = await fetch('/api/competitors', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          url: normalizedTarget,
          ...(targetTitle && targetTitle.trim() ? { title: targetTitle.trim().slice(0, 280) } : {}),
          ...(nicheHint.trim() ? { nicheHint: nicheHint.trim().slice(0, 180) } : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });

      const raw = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok || !parsed || !Array.isArray(parsed.competitors)) {
        const msg =
          (parsed && typeof parsed.error === 'string' && parsed.error) ||
          `Unable to search competitors right now (HTTP ${res.status}).`;
        throw new Error(msg);
      }

      setReport(parsed as unknown as CompetitorsResponse);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Live competitor search timed out after 28 seconds. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to find real-time competitors right now.';
      setError(msg);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  if (!normalizedTarget) {
    return null;
  }

  let displayHost = normalizedTarget;
  try {
    displayHost = new URL(normalizedTarget).hostname.replace(/^www\./i, '');
  } catch {
    displayHost = normalizedTarget;
  }

  const providerLabel =
    report?.provider === 'hybrid'
      ? 'Google Search + Live Web Index'
      : report?.provider === 'gemini-google-search'
        ? 'Google Search Grounded'
        : report?.provider
          ? `Live Search (${report.provider})`
          : 'Real-Time Search';

  return (
    <section className="overflow-hidden rounded-2xl surface-plate">
      <div className="flex flex-col gap-4 border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A3F47]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#521B29]">
              <Compass className="h-3.5 w-3.5" />
              <span>Real-Time Competitor Radar</span>
            </span>
            <span aria-hidden="true" className="text-[#C7B0A5]">·</span>
            <span className="font-mono text-[#785B63]">{displayHost}</span>
          </div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#241016] sm:text-2xl">
            Competitors &amp; Similar Websites
          </h2>
          <p className="max-w-2xl text-xs leading-relaxed text-[#5A3F47] sm:text-sm">
            Searches live web results for active competitors and similar sites in the same space — separate from your page grade.
          </p>
        </div>

        <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center">
          <input
            type="text"
            value={nicheHint}
            onChange={(e) => setNicheHint(e.target.value)}
            placeholder="Optional niche focus (e.g. SaaS analytics)"
            aria-label="Optional niche focus"
            className="w-full rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2.5 text-xs text-[#241016] placeholder-[#9D858D] transition-colors focus:border-[#521B29] focus:outline-none sm:w-64"
          />
          <MagneticButton
            type="button"
            onClick={() => void handleFindCompetitors()}
            disabled={loading}
            className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-4 py-2.5 text-xs font-semibold text-[#FFF9F0] shadow-[0_12px_26px_-12px_rgba(82,27,41,0.55)] hover:brightness-110 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Searching Live Web...</span>
              </>
            ) : report ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh Competitors</span>
              </>
            ) : (
              <>
                <Search className="h-3.5 w-3.5" />
                <span>Find Real-Time Competitors</span>
              </>
            )}
          </MagneticButton>
        </div>
      </div>

      <div className="bg-[#F3EDE2]/45 p-5 sm:p-6">
        {loading && (
          <div className="flex items-center gap-3 rounded-xl surface-recessed px-4 py-5 text-sm text-[#5A3F47]">
            <Loader2 className="h-4 w-4 animate-spin text-[#521B29] shrink-0" />
            <div>
              <p className="font-medium text-[#241016]">Querying live search results for {displayHost}…</p>
              <p className="mt-0.5 text-xs text-[#785B63]">
                Discovering verified competitor domains, matching niche overlap, and excluding directories.
              </p>
            </div>
          </div>
        )}

        {competitorGradeError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-[#BE123C]/35 bg-[#FFF5F6] px-4 py-3 text-xs leading-relaxed text-[#521B29]"
          >
            <span className="font-semibold text-[#BE123C]">Could not grade competitor ({competitorGradeError.url}): </span>
            <span>{competitorGradeError.message}</span>
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col gap-3 rounded-xl border border-[#BE123C]/30 bg-[#FFF5F6] px-4 py-3.5 text-sm text-[#521B29] sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void handleFindCompetitors()}
              className="self-start rounded-lg border border-[#BE123C]/35 bg-[#FFF9F0] px-3 py-1.5 text-xs font-semibold text-[#521B29] transition-colors hover:bg-[#FAF1EE] cursor-pointer sm:self-auto"
            >
              Retry Search
            </button>
          </div>
        )}

        {!loading && !error && !report && (
          <div className="flex flex-col gap-3 rounded-xl border border-dashed border-[#DDD0C2] bg-[#FFF9F0]/75 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Globe2 className="mt-0.5 h-5 w-5 shrink-0 text-[#521B29]" />
              <div className="text-xs sm:text-sm text-[#5A3F47]">
                <p className="font-medium text-[#241016]">
                  Ready to discover real-time competitors for <span className="font-mono">{displayHost}</span>
                </p>
                <p className="mt-0.5 text-xs text-[#785B63]">
                  Click “Find Real-Time Competitors” to inspect similar live websites and benchmark any of them with one click.
                </p>
              </div>
            </div>
          </div>
        )}

        {!loading && !error && report && (
          <div className="space-y-5">
            <div className="flex flex-col gap-2 rounded-xl surface-recessed px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs sm:text-sm leading-relaxed text-[#4A2530]">
                <span className="font-semibold text-[#241016]">Detected niche: </span>
                {report.nicheSummary}
              </p>
              <span className="font-mono text-xs text-[#521B29] whitespace-nowrap">
                {providerLabel} · {report.competitors.length} found
              </span>
            </div>

            {report.competitors.length === 0 ? (
              <div className="rounded-xl surface-recessed px-5 py-5 text-sm text-[#5A3F47]">
                No direct competitor websites matched cleanly for <span className="font-mono">{report.targetDomain}</span>. Try adding a short niche hint above and click Refresh Competitors.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {report.competitors.map((item, idx) => (
                  <motion.article
                    key={item.url}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: idx * 0.04, ease: EASE_EDITORIAL }}
                    className="relative flex flex-col justify-between gap-3 rounded-xl surface-plate-interactive p-5"
                  >
                    <span className="pointer-events-none absolute top-2 left-2 h-2 w-2 border-t border-l border-[#521B29]/25" />
                    <span className="pointer-events-none absolute right-2 bottom-2 h-2 w-2 border-r border-b border-[#521B29]/25" />

                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-base font-semibold text-[#241016]">
                            {item.name}
                          </h3>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#785B63]">
                            <span className="truncate font-mono">{item.domain}</span>
                            {item.category && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#5A3F47]">{item.category}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {item.verified && (
                          <span
                            title="Verified via live search results"
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#059669]"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Live</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs leading-relaxed text-[#4A2530]">{item.summary}</p>
                      <p className="text-[11px] leading-relaxed text-[#785B63]">
                        <span className="font-semibold text-[#521B29]">Why similar:</span> {item.whySimilar}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#EAE1D3] pt-3">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#521B29] hover:underline underline-offset-4"
                      >
                        <span>Visit Site</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => onGradeCompetitor(item.url)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-semibold text-[#241016] transition-colors hover:border-[#521B29] hover:bg-[#FAF1EE] disabled:opacity-50 cursor-pointer"
                      >
                        Grade Competitor
                      </button>
                    </div>
                  </motion.article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

