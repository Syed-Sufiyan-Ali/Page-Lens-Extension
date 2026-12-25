import { normalizeAuditHistoryKey, normalizeUrlInput } from './urlUtils';
import type { AuditRecord, LetterGrade, PillarId } from '../types/audit';
import { SCORING_VERSION } from '../types/audit';

export type MonitorFrequency = 'daily' | 'weekly';

export interface MonitorSnapshot {
  id: string;
  checkedAt: string;
  overallScore: number | null;
  overallGrade: LetterGrade | 'N/A';
  scoringVersion: string;
  pillars: Record<PillarId, number | null>;
}

export interface MonitoredSite {
  id: string;
  url: string;
  normalizedKey: string;
  title: string;
  frequency: MonitorFrequency;
  paused: boolean;
  createdAt: string;
  lastCheckedAt: string | null;
  nextCheckAt: string;
  baselineScore: number | null;
  baselineScoringVersion: string | null;
  lastScore: number | null;
  lastGrade: LetterGrade | 'N/A' | null;
  lastScoringVersion: string | null;
  lastError: string | null;
  snapshots: MonitorSnapshot[];
  latestAudit?: AuditRecord;
}

export interface PillarDelta {
  id: PillarId;
  name: string;
  previous: number | null;
  current: number | null;
  delta: number | null;
}

export interface ScoreDropAlert {
  id: string;
  siteId: string;
  url: string;
  title: string;
  previousScore: number;
  currentScore: number;
  drop: number;
  scoringVersion: string;
  createdAt: string;
  acknowledged: boolean;
  pillarDeltas: PillarDelta[];
}

export interface NativeMonitorSettings {
  autoCheckOnOpen: boolean;
  browserNotifications: boolean;
}

const MONITORS_KEY = 'pagelens_native_monitors_v1';
const ALERTS_KEY = 'pagelens_native_alerts_v1';
const SETTINGS_KEY = 'pagelens_native_monitor_settings_v1';

export const SCORE_DROP_THRESHOLD = 10;
const MAX_SNAPSHOTS_PER_SITE = 24;
const MAX_ALERTS = 40;

const PILLAR_META: Array<{ id: PillarId; name: string }> = [
  { id: 'uiux', name: 'UX/UI' },
  { id: 'practicality', name: 'Practicality' },
  { id: 'aesthetics', name: 'Aesthetics' },
  { id: 'performance', name: 'Performance' },
  { id: 'accessibility', name: 'Accessibility' },
];

export function computeNextCheckAt(fromDate: Date, frequency: MonitorFrequency): string {
  const next = new Date(fromDate.getTime());
  next.setDate(next.getDate() + (frequency === 'daily' ? 1 : 7));
  return next.toISOString();
}

export function isSiteDue(site: MonitoredSite, now = new Date()): boolean {
  if (site.paused) return false;
  const dueMs = Date.parse(site.nextCheckAt);
  if (!Number.isFinite(dueMs)) return true;
  return dueMs <= now.getTime();
}

export function evaluateNativeScoreDrop(params: {
  previousScore: number | null;
  previousScoringVersion: string | null;
  currentScore: number | null;
  currentScoringVersion: string;
}): { shouldAlert: boolean; previousScore?: number; currentScore?: number; drop?: number } {
  const { previousScore, previousScoringVersion, currentScore, currentScoringVersion } = params;
  if (
    typeof previousScore !== 'number' ||
    typeof currentScore !== 'number' ||
    !previousScoringVersion ||
    previousScoringVersion !== currentScoringVersion
  ) {
    return { shouldAlert: false };
  }
  const drop = previousScore - currentScore;
  if (drop >= SCORE_DROP_THRESHOLD) {
    return {
      shouldAlert: true,
      previousScore,
      currentScore,
      drop,
    };
  }
  return { shouldAlert: false };
}

export function loadMonitoredSites(): MonitoredSite[] {
  try {
    const raw = localStorage.getItem(MONITORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MonitoredSite =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.url === 'string'),
    );
  } catch {
    return [];
  }
}

export function saveMonitoredSites(sites: MonitoredSite[]): void {
  try {
    localStorage.setItem(MONITORS_KEY, JSON.stringify(sites.slice(0, 25)));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function loadScoreDropAlerts(): ScoreDropAlert[] {
  try {
    const raw = localStorage.getItem(ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ScoreDropAlert =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.drop === 'number'),
    );
  } catch {
    return [];
  }
}

export function saveScoreDropAlerts(alerts: ScoreDropAlert[]): void {
  try {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts.slice(0, MAX_ALERTS)));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function getUnreadAlertCount(): number {
  return loadScoreDropAlerts().filter((a) => !a.acknowledged).length;
}

export function loadMonitorSettings(): NativeMonitorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { autoCheckOnOpen: true, browserNotifications: false };
    const parsed = JSON.parse(raw) as Partial<NativeMonitorSettings>;
    return {
      autoCheckOnOpen: parsed.autoCheckOnOpen !== false,
      browserNotifications: Boolean(parsed.browserNotifications),
    };
  } catch {
    return { autoCheckOnOpen: true, browserNotifications: false };
  }
}

export function saveMonitorSettings(settings: NativeMonitorSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

function buildSnapshot(audit: AuditRecord): MonitorSnapshot {
  return {
    id: audit.id,
    checkedAt: audit.createdAt,
    overallScore: audit.overallScore,
    overallGrade: audit.overallGrade,
    scoringVersion: audit.scoringVersion || SCORING_VERSION,
    pillars: {
      uiux: audit.pillars.uiux?.score ?? null,
      practicality: audit.pillars.practicality?.score ?? null,
      aesthetics: audit.pillars.aesthetics?.score ?? null,
      performance: audit.pillars.performance?.score ?? null,
      accessibility: audit.pillars.accessibility?.score ?? null,
    },
  };
}

function buildPillarDeltas(
  prevSnapshot: MonitorSnapshot | undefined,
  audit: AuditRecord,
): PillarDelta[] {
  return PILLAR_META.map(({ id, name }) => {
    const previous = prevSnapshot?.pillars?.[id] ?? null;
    const current = audit.pillars[id]?.score ?? null;
    const delta =
      typeof previous === 'number' && typeof current === 'number' ? current - previous : null;
    return { id, name, previous, current, delta };
  });
}

export function applyAuditToSite(params: {
  site: MonitoredSite;
  audit: AuditRecord;
  now?: Date;
}): {
  updatedSite: MonitoredSite;
  newAlert: ScoreDropAlert | null;
} {
  const { site, audit, now = new Date() } = params;
  const checkedAtIso = now.toISOString();
  const nextSnapshot = buildSnapshot(audit);
  const prevSnapshot = site.snapshots[0];
  const isBaseline = site.baselineScore === null || site.lastScore === null;

  const dropEval = evaluateNativeScoreDrop({
    previousScore: site.lastScore,
    previousScoringVersion: site.lastScoringVersion,
    currentScore: audit.overallScore,
    currentScoringVersion: audit.scoringVersion || SCORING_VERSION,
  });

  const newAlert: ScoreDropAlert | null = dropEval.shouldAlert
    ? {
        id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        siteId: site.id,
        url: site.url,
        title: audit.title || site.title,
        previousScore: dropEval.previousScore!,
        currentScore: dropEval.currentScore!,
        drop: dropEval.drop!,
        scoringVersion: audit.scoringVersion || SCORING_VERSION,
        createdAt: checkedAtIso,
        acknowledged: false,
        pillarDeltas: buildPillarDeltas(prevSnapshot, audit),
      }
    : null;

  const snapshots = [nextSnapshot, ...site.snapshots].slice(0, MAX_SNAPSHOTS_PER_SITE);

  const updatedSite: MonitoredSite = {
    ...site,
    title: audit.title || site.title,
    lastCheckedAt: checkedAtIso,
    nextCheckAt: computeNextCheckAt(now, site.frequency),
    baselineScore: isBaseline ? audit.overallScore : site.baselineScore,
    baselineScoringVersion: isBaseline
      ? audit.scoringVersion || SCORING_VERSION
      : site.baselineScoringVersion,
    lastScore: audit.overallScore,
    lastGrade: audit.overallGrade,
    lastScoringVersion: audit.scoringVersion || SCORING_VERSION,
    lastError: null,
    snapshots,
    latestAudit: audit,
  };

  return { updatedSite, newAlert };
}

export function createNewMonitoredSite(params: {
  rawUrl: string;
  frequency: MonitorFrequency;
  audit: AuditRecord;
  now?: Date;
}): MonitoredSite {
  const now = params.now ?? new Date();
  const normalized =
    normalizeUrlInput(params.rawUrl, { stripHash: true, allowLocalhost: false }) || params.rawUrl;
  const normalizedKey = normalizeAuditHistoryKey(normalized) || normalized.toLowerCase();

  const blank: MonitoredSite = {
    id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    url: normalized,
    normalizedKey,
    title: params.audit.title || normalized,
    frequency: params.frequency,
    paused: false,
    createdAt: now.toISOString(),
    lastCheckedAt: null,
    nextCheckAt: computeNextCheckAt(now, params.frequency),
    baselineScore: null,
    baselineScoringVersion: null,
    lastScore: null,
    lastGrade: null,
    lastScoringVersion: null,
    lastError: null,
    snapshots: [],
  };

  return applyAuditToSite({ site: blank, audit: params.audit, now }).updatedSite;
}

export async function runLiveMonitorAudit(
  targetUrl: string,
  options: { allowHeadlessSpaFallback?: boolean } = {},
): Promise<AuditRecord> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 32_000) : undefined;

  try {
    const res = await fetch('/api/grade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'url',
        url: targetUrl,
        source: 'web',
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    const rawText = await res.text();
    let payload: Record<string, unknown> | null = null;
    try {
      payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const msg =
        payload && typeof payload.error === 'string'
          ? payload.error
          : `Audit check failed (HTTP ${res.status}).`;
      throw new Error(msg);
    }

    if (!payload) {
      throw new Error('Unexpected empty response from audit service.');
    }

    if (payload.status === 'needs-rendering') {
      if (!options.allowHeadlessSpaFallback) {
        throw new Error(
          'This site uses client-side rendering (SPA). Enable headless SPA check or open it in the Live Grader.',
        );
      }

      const renderRes = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, permissionGranted: true }),
      });
      const renderRaw = await renderRes.text();
      const renderData = renderRaw ? (JSON.parse(renderRaw) as Record<string, unknown>) : null;
      if (!renderRes.ok || !renderData || typeof renderData.html !== 'string') {
        const msg =
          (renderData && typeof renderData.error === 'string' && renderData.error) ||
          `Headless rendering failed (HTTP ${renderRes.status}).`;
        throw new Error(msg);
      }

      const gradeRes = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'html',
          url: typeof renderData.finalUrl === 'string' ? renderData.finalUrl : targetUrl,
          title: typeof renderData.title === 'string' ? renderData.title : undefined,
          html: renderData.html,
          renderedMetrics: renderData.renderedMetrics,
          source: 'web',
        }),
      });
      const gradeRaw = await gradeRes.text();
      const gradeData = gradeRaw ? (JSON.parse(gradeRaw) as Record<string, unknown>) : null;
      if (!gradeRes.ok || !gradeData) {
        const msg =
          (gradeData && typeof gradeData.error === 'string' && gradeData.error) ||
          `Rendered audit failed (HTTP ${gradeRes.status}).`;
        throw new Error(msg);
      }
      return gradeData as unknown as AuditRecord;
    }

    return payload as unknown as AuditRecord;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Audit check timed out while loading the target page.');
    }
    throw err;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export function triggerDesktopDropNotification(alert: ScoreDropAlert): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    new Notification(`PageLens Score Drop (-${alert.drop} pts)`, {
      body: `${alert.title} dropped from ${alert.previousScore} to ${alert.currentScore}.`,
    });
  } catch {
    // Ignore restricted notification environments cleanly
  }
}
