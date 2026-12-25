import type {
  BatchJobItem,
  BatchSession,
  LetterGrade,
  PillarId,
  SitemapParseResult,
} from '../types/audit';
import { scoreToGrade } from '../types/audit';
import { normalizeUrlInput } from './urlUtils';

export const MAX_BATCH_URLS = 25;

const SKIP_EXTENSION_RE =
  /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|wav|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;

export function normalizeUrlCandidate(raw: string): string | null {
  return normalizeUrlInput(raw, { stripHash: true, allowLocalhost: false });
}

export function parseUrlListInput(rawText: string, maxUrls = 100): {
  urls: string[];
  invalidLines: string[];
} {
  const tokens = rawText
    .split(/[\n\r,;\t ]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const urls: string[] = [];
  const invalidLines: string[] = [];

  for (const token of tokens) {
    const normalized = normalizeUrlCandidate(token);
    if (!normalized) {
      if (invalidLines.length < 6) invalidLines.push(token);
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
      if (urls.length >= maxUrls) break;
    }
  }

  return { urls, invalidLines };
}

export function parseSitemapXmlClient(
  xmlText: string,
  source = 'Uploaded Sitemap',
  maxUrls = 100,
): SitemapParseResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = doc.querySelector('parsererror');

  const pageUrlSet = new Set<string>();
  const childSitemapSet = new Set<string>();

  if (!parseError) {
    const collectLocs = (selector: string, target: Set<string>, filterAssets: boolean) => {
      doc.querySelectorAll(selector).forEach((el) => {
        const text = el.textContent?.trim() || '';
        const norm = normalizeUrlCandidate(text);
        if (norm && (!filterAssets || !SKIP_EXTENSION_RE.test(norm))) {
          target.add(norm);
        }
      });
    };

    // Match XML tags safely regardless of XML namespaces
    const allElements = Array.from(doc.getElementsByTagName('*'));
    for (const el of allElements) {
      const localName = (el.localName || el.tagName).toLowerCase();
      if (localName !== 'loc') continue;
      const parentName = (el.parentElement?.localName || el.parentElement?.tagName || '').toLowerCase();
      const norm = normalizeUrlCandidate(el.textContent?.trim() || '');
      if (!norm) continue;
      if (parentName === 'sitemap') {
        childSitemapSet.add(norm);
      } else if (!SKIP_EXTENSION_RE.test(norm)) {
        pageUrlSet.add(norm);
      }
    }

    if (pageUrlSet.size === 0 && childSitemapSet.size === 0) {
      collectLocs('loc', pageUrlSet, true);
    }
  } else {
    // Regex fallback for mildly malformed XML files
    const matches = xmlText.matchAll(/<loc[^>]*>\s*([^<\s]+)\s*<\/loc>/gi);
    for (const match of matches) {
      const norm = normalizeUrlCandidate(match[1]);
      if (norm && !SKIP_EXTENSION_RE.test(norm)) {
        pageUrlSet.add(norm);
      }
    }
  }

  const allUrls = Array.from(pageUrlSet);
  const childSitemaps = Array.from(childSitemapSet);

  return {
    source,
    urls: allUrls.slice(0, maxUrls),
    totalFound: allUrls.length,
    isIndex: childSitemaps.length > 0 && allUrls.length === 0,
    childSitemaps: childSitemaps.slice(0, 10),
  };
}

export interface SiteAggregateSummary {
  total: number;
  done: number;
  errors: number;
  needsRendering: number;
  queued: number;
  scanning: number;
  cancelled: number;
  avgOverallScore: number | null;
  avgOverallGrade: LetterGrade | 'N/A';
  avgOriginalityScore: number | null;
  pillarAverages: Record<PillarId, number | null>;
  weakestPillar: { id: PillarId; label: string; score: number } | null;
  strongPages: number;
  needsWorkPages: number;
  criticalPages: number;
}

const PILLAR_LABELS: Record<PillarId, string> = {
  uiux: 'UI / UX',
  practicality: 'Practicality',
  aesthetics: 'Aesthetics',
  performance: 'Performance',
  accessibility: 'Accessibility',
};

const PILLAR_IDS: PillarId[] = [
  'uiux',
  'practicality',
  'aesthetics',
  'performance',
  'accessibility',
];

export function computeSiteSummary(items: BatchJobItem[]): SiteAggregateSummary {
  const doneItems = items.filter((item) => item.status === 'done' && item.audit);
  const errors = items.filter((item) => item.status === 'error').length;
  const needsRendering = items.filter((item) => item.status === 'needs-rendering').length;
  const queued = items.filter((item) => item.status === 'queued').length;
  const scanning = items.filter((item) => item.status === 'scanning').length;
  const cancelled = items.filter((item) => item.status === 'cancelled').length;

  const pillarAverages: Record<PillarId, number | null> = {
    uiux: null,
    practicality: null,
    aesthetics: null,
    performance: null,
    accessibility: null,
  };

  if (doneItems.length === 0) {
    return {
      total: items.length,
      done: 0,
      errors,
      needsRendering,
      queued,
      scanning,
      cancelled,
      avgOverallScore: null,
      avgOverallGrade: 'N/A',
      avgOriginalityScore: null,
      pillarAverages,
      weakestPillar: null,
      strongPages: 0,
      needsWorkPages: 0,
      criticalPages: 0,
    };
  }

  let overallSum = 0;
  let overallCount = 0;
  let originalitySum = 0;
  let originalityCount = 0;
  let strongPages = 0;
  let needsWorkPages = 0;
  let criticalPages = 0;
  const pillarSums: Record<PillarId, number> = {
    uiux: 0,
    practicality: 0,
    aesthetics: 0,
    performance: 0,
    accessibility: 0,
  };
  const pillarCounts: Record<PillarId, number> = {
    uiux: 0,
    practicality: 0,
    aesthetics: 0,
    performance: 0,
    accessibility: 0,
  };

  for (const item of doneItems) {
    const audit = item.audit!;
    if (typeof audit.overallScore === 'number') {
      overallSum += audit.overallScore;
      overallCount++;
      if (audit.overallScore >= 78) strongPages++;
      else if (audit.overallScore >= 58) needsWorkPages++;
      else criticalPages++;
    }
    if (typeof audit.originality.originalityScore === 'number') {
      originalitySum += audit.originality.originalityScore;
      originalityCount++;
    }

    for (const id of PILLAR_IDS) {
      const s = audit.pillars[id].score;
      if (typeof s === 'number') {
        pillarSums[id] += s;
        pillarCounts[id]++;
      }
    }
  }

  const avgOverallScore = overallCount > 0 ? Math.round(overallSum / overallCount) : null;
  const avgOriginalityScore = originalityCount > 0 ? Math.round(originalitySum / originalityCount) : null;

  let weakest: { id: PillarId; label: string; score: number } | null = null;
  for (const id of PILLAR_IDS) {
    if (pillarCounts[id] > 0) {
      const avg = Math.round(pillarSums[id] / pillarCounts[id]);
      pillarAverages[id] = avg;
      if (!weakest || avg < weakest.score) {
        weakest = { id, label: PILLAR_LABELS[id], score: avg };
      }
    }
  }

  return {
    total: items.length,
    done: doneItems.length,
    errors,
    needsRendering,
    queued,
    scanning,
    cancelled,
    avgOverallScore,
    avgOverallGrade: scoreToGrade(avgOverallScore),
    avgOriginalityScore,
    pillarAverages,
    weakestPillar: weakest,
    strongPages,
    needsWorkPages,
    criticalPages,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null ? 'N/A' : String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBatchAsCsv(session: BatchSession): string {
  const headers = [
    'URL',
    'Status',
    'Title',
    'Overall Score',
    'Grade',
    'UI/UX',
    'Practicality',
    'Aesthetics',
    'Performance',
    'Accessibility',
    'Writing Style %',
    'Writing Style Verdict',
    'Word Count',
    'Fetch ms',
    'Top Quick Fix / Error',
  ];

  const rows = session.items.map((item) => {
    if (!item.audit) {
      return [
        item.url,
        item.status,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        item.error || '',
      ];
    }
    const a = item.audit;
    return [
      item.url,
      item.status,
      a.title,
      a.overallScore,
      a.overallGrade,
      a.pillars.uiux.score,
      a.pillars.practicality.score,
      a.pillars.aesthetics.score,
      a.pillars.performance.score,
      a.pillars.accessibility.score,
      a.originality.originalityScore,
      a.originality.verdict,
      a.pageMetrics?.wordCount ?? '',
      a.pageMetrics?.fetchTimeMs ?? '',
      a.quickWins[0] || '',
    ];
  });

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function buildBatchSummaryText(session: BatchSession): string {
  const summary = computeSiteSummary(session.items);
  const fmt = (val: number | null) => (val === null ? 'N/A' : String(val));
  const lines: string[] = [
    `PageLens Site Batch Audit — ${session.label}`,
    `Pages Graded: ${summary.done}/${summary.total} (${summary.errors} failed)`,
    `Average Site Score: ${summary.avgOverallScore === null ? 'N/A' : `${summary.avgOverallScore}/100`} (${summary.avgOverallGrade})`,
    `Average Writing Style: ${summary.avgOriginalityScore === null ? 'N/A' : `${summary.avgOriginalityScore}%`}`,
    `Pillar Averages: UI/UX ${fmt(summary.pillarAverages.uiux)} · Practicality ${fmt(summary.pillarAverages.practicality)} · Aesthetics ${fmt(summary.pillarAverages.aesthetics)} · Performance ${fmt(summary.pillarAverages.performance)} · Accessibility ${fmt(summary.pillarAverages.accessibility)}`,
    '',
  ];

  if (summary.weakestPillar) {
    lines.push(
      `Weakest Pillar Site-Wide: ${summary.weakestPillar.label} (${summary.weakestPillar.score}/100)`,
      '',
    );
  }

  const graded = session.items
    .filter((i) => i.status === 'done' && i.audit)
    .sort((a, b) => (a.audit!.overallScore ?? 999) - (b.audit!.overallScore ?? 999));

  if (graded.length > 0) {
    lines.push('PAGES (LOWEST SCORE FIRST):');
    graded.forEach((item, idx) => {
      const a = item.audit!;
      const overallLabel = a.overallScore === null ? 'N/A' : `${a.overallScore}/100`;
      lines.push(`${idx + 1}. ${overallLabel} (${a.overallGrade}) — ${item.url}`);
      if (a.quickWins[0]) {
        lines.push(`   Top fix: ${a.quickWins[0]}`);
      }
    });
  }

  return lines.join('\n');
}

export function formatShortPath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search}`;
    return path === '/' ? `${parsed.hostname} (Home)` : path;
  } catch {
    return rawUrl;
  }
}
