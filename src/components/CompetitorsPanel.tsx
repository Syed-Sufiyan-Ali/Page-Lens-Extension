import { ArrowUpRight, Compass, Globe2, Loader2, RefreshCw, Search, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { buildAuthHeaders } from '../lib/auth';
import { normalizeUrlInput } from '../lib/urlUtils';
import type { CompetitorsResponse } from '../types/audit';

interface CompetitorsPanelProps {
  targetUrl: string;
  targetTitle?: string;
  isGrading?: boolean;
  onGradeCompetitor: (url: string) => void;
}

export const CompetitorsPanel: React.FC<CompetitorsPanelProps> = ({
  targetUrl,
  targetTitle,
  isGrading = false,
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
    <section className="rounded-xl border border-[#D6C2B8] bg-[#FFFFFF] shadow-[0_14px_34px_-22px_rgba(59,10,22,0.16)] overflow-hidden">
      <div className="border-b border-[#EADFD7] bg-[#FBF7F2] px-5 py-4 sm:px-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#F6ECE7] border border-[#E7D8CF] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5C1025]">
              <Compass className="h-3.5 w-3.5" />
              Real-Time Competitor Radar
            </span>
            <span className="text-xs font-mono text-[#7C636B]">{displayHost}</span>
          </div>
          <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#241016]">
            Competitors &amp; Similar Websites
          </h2>
          <p className="text-xs sm:text-sm text-[#5E464D] max-w-2xl">
            Searches live web results for active competitors and similar sites in the same space — completely separate from your page grade.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="text"
            value={nicheHint}
            onChange={(e) => setNicheHint(e.target.value)}
            placeholder="Optional niche focus (e.g. SaaS analytics, dev portfolio)"
            aria-label="Optional niche focus"
            className="w-full sm:w-64 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3 py-2 text-xs text-[#241016] placeholder-[#9D858D] focus:border-[#5C1025] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleFindCompetitors()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#5C1025] px-4 py-2 text-xs font-semibold text-[#FFFDFB] shadow-sm transition hover:bg-[#440B1B] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Searching Live Web...
              </>
            ) : report ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Competitors
              </>
            ) : (
              <>
                <Search className="h-3.5 w-3.5" />
                Find Real-Time Competitors
              </>
            )}
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-6">
        {loading && (
          <div className="rounded-lg border border-[#EADFD7] bg-[#FBF7F2] px-4 py-5 flex items-center gap-3 text-sm text-[#5E464D]">
            <Loader2 className="h-4 w-4 animate-spin text-[#5C1025] shrink-0" />
            <div>
              <p className="font-medium text-[#241016]">Querying live search results for {displayHost}…</p>
              <p className="text-xs text-[#7C636B] mt-0.5">
                Discovering verified competitor domains, matching niche overlap, and excluding directories.
              </p>
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void handleFindCompetitors()}
              className="self-start sm:self-auto rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 cursor-pointer"
            >
              Retry Search
            </button>
          </div>
        )}

        {!loading && !error && !report && (
          <div className="rounded-lg border border-dashed border-[#D6C2B8] bg-[#FBF7F2]/60 px-4 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <Globe2 className="h-5 w-5 text-[#5C1025] mt-0.5 shrink-0" />
              <div className="text-xs sm:text-sm text-[#5E464D]">
                <p className="font-medium text-[#241016]">
                  Ready to discover real-time competitors for <span className="font-mono">{displayHost}</span>
                </p>
                <p className="text-xs text-[#7C636B] mt-0.5">
                  Click &ldquo;Find Real-Time Competitors&rdquo; to inspect similar live websites and benchmark any of them with one click.
                </p>
              </div>
            </div>
          </div>
        )}

        {!loading && !error && report && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border border-[#EADFD7] bg-[#FBF7F2] px-4 py-3">
              <p className="text-xs sm:text-sm text-[#3E272E] leading-relaxed">
                <span className="font-semibold text-[#241016]">Detected Niche: </span>
                {report.nicheSummary}
              </p>
              <span className="inline-flex items-center gap-1 self-start sm:self-auto rounded-md border border-[#D6C2B8] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#5C1025] whitespace-nowrap">
                <Sparkles className="h-3 w-3" />
                {providerLabel} · {report.competitors.length} found
              </span>
            </div>

            {report.competitors.length === 0 ? (
              <div className="rounded-lg border border-[#EADFD7] bg-[#FBF7F2] px-4 py-5 text-sm text-[#5E464D]">
                No direct competitor websites matched cleanly for <span className="font-mono">{report.targetDomain}</span>. Try adding a short niche hint above (for example, your industry or product type) and click Refresh Competitors.
              </div>
            ) : (
              <div className="grid gap-3.5 md:grid-cols-2">
                {report.competitors.map((item) => (
                  <article
                    key={item.url}
                    className="rounded-xl border border-[#EADFD7] bg-[#FFFDFB] p-4 flex flex-col justify-between gap-3 transition hover:border-[#C2A496]"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm text-[#241016] truncate">{item.name}</h3>
                          <p className="text-xs font-mono text-[#7C636B] truncate">{item.domain}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.category && (
                            <span className="rounded-md bg-[#F6ECE7] border border-[#E7D8CF] px-2 py-0.5 text-[10px] font-semibold text-[#5C1025]">
                              {item.category}
                            </span>
                          )}
                          {item.verified && (
                            <span
                              title="Verified via live search results"
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              Live
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#4A333A] leading-relaxed">{item.summary}</p>
                      <p className="text-[11px] text-[#7C636B] leading-relaxed">
                        <span className="font-semibold text-[#5C1025]">Why similar:</span> {item.whySimilar}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0E6DF]">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#5C1025] hover:underline"
                      >
                        Visit Site
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => onGradeCompetitor(item.url)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#D6C2B8] bg-[#FBF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#241016] hover:border-[#5C1025] hover:bg-[#F6ECE7] disabled:opacity-50 cursor-pointer"
                      >
                        Grade Competitor
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
