import type {
  AuditRecord,
  OriginalityOnlyRecord,
  PillarId,
  TrendPoint,
  TrendsResponse,
} from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';

export type StoredRecord = AuditRecord | OriginalityOnlyRecord;

const PILLAR_IDS: PillarId[] = [
  'uiux',
  'practicality',
  'aesthetics',
  'performance',
  'accessibility',
];

export function normalizeAuditUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.hash = '';
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${host}${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function normalizeSupabaseOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Always use origin only so values copied from Supabase's "Data API" page
    // (which end in /rest/v1 or /rest/v1/) never produce /rest/v1/rest/v1/... (PGRST125).
    return parsed.origin;
  } catch {
    return null;
  }
}

function getSupabaseConfig(): { url: string; key: string } | null {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !key) return null;
  const url = normalizeSupabaseOrigin(rawUrl);
  if (!url) return null;
  return { url, key };
}

async function supabaseFetch<T>(
  cfg: { url: string; key: string },
  pathAndQuery: string,
  init: RequestInit = {},
): Promise<T> {
  const isOpaqueSecretKey = cfg.key.startsWith('sb_secret_');
  const authHeaders: Record<string, string> = isOpaqueSecretKey
    ? { apikey: cfg.key }
    : { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };

  const cleanPath = pathAndQuery.replace(/^\/+/, '');
  const res = await fetch(`${cfg.url}/rest/v1/${cleanPath}`, {
    ...init,
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const hint = body.includes('42501')
      ? ' (Run the GRANT statements at the bottom of sql/schema.sql in the Supabase SQL Editor.)'
      : '';
    throw new Error(`Supabase REST error (${res.status}): ${body.slice(0, 240)}${hint}`);
  }

  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return undefined as T;
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

// In-memory store fallback when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured.
// Uses globalThis so dev reloads retain recent history cleanly within the process.
const globalKey = '__pagelens_memory_store_v2__';
const g = globalThis as typeof globalThis & {
  [globalKey]?: StoredRecord[];
};
function getMemoryStore(): StoredRecord[] {
  if (!g[globalKey]) g[globalKey] = [];
  return g[globalKey]!;
}

export function getStorageBackendName(): 'supabase' | 'memory' {
  return getSupabaseConfig() ? 'supabase' : 'memory';
}

export async function saveAuditRecord(record: StoredRecord): Promise<void> {
  const cfg = getSupabaseConfig();
  const normalizedUrl = normalizeAuditUrl(record.targetUrl);

  if (!cfg) {
    const store = getMemoryStore();
    const idx = store.findIndex((item) => item.id === record.id);
    if (idx >= 0) store.splice(idx, 1);
    store.unshift(record);
    if (store.length > 250) store.length = 250;
    return;
  }

  try {
    const isFull = record.type === 'full';
    await supabaseFetch(cfg, 'audits', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: record.id,
        audit_type: record.type,
        scoring_version: record.scoringVersion,
        created_at: record.createdAt,
        input_mode: isFull ? record.inputMode : 'copy',
        source: record.source ?? 'web',
        target_url: record.targetUrl ?? null,
        normalized_url: normalizedUrl,
        title: record.title,
        overall_score: isFull ? record.overallScore : null,
        overall_grade: isFull ? record.overallGrade : null,
        verdict_title: isFull ? record.verdictTitle : record.originality.verdict,
        executive_summary: isFull ? record.executiveSummary : record.originality.summary,
        originality_score: record.originality.originalityScore,
        ai_probability: record.originality.aiProbability,
        originality_verdict: record.originality.verdict,
        report_json: record,
      }),
    });

    if (isFull) {
      const pillarRows = PILLAR_IDS.map((pillarId) => {
        const p = record.pillars[pillarId];
        return {
          audit_id: record.id,
          pillar_id: pillarId,
          score: p.score,
          grade: p.grade,
          source: p.source,
          calculation_note: p.calculationNote,
        };
      });

      await supabaseFetch(cfg, 'pillar_scores?on_conflict=audit_id,pillar_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(pillarRows),
      });

      const checkRows = PILLAR_IDS.flatMap((pillarId) =>
        record.pillars[pillarId].checks.map((c) => ({
          audit_id: record.id,
          pillar_id: pillarId,
          check_id: c.id,
          label: c.label,
          weight: c.weight,
          points_earned: c.pointsEarned,
          passed: c.passed,
          status: c.status,
          evidence: c.evidence,
        })),
      );

      if (checkRows.length > 0) {
        await supabaseFetch(cfg, 'checks', {
          method: 'POST',
          body: JSON.stringify(checkRows),
        });
      }

      await supabaseFetch(cfg, 'metrics_raw?on_conflict=audit_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          audit_id: record.id,
          page_metrics: record.pageMetrics ?? null,
          pagespeed: record.pageSpeed ?? null,
          axe_violations: record.axeViolations ?? null,
          rendered_metrics: record.renderedMetrics ?? null,
          web_matches: record.originality.webMatches ?? [],
        }),
      });
    } else {
      await supabaseFetch(cfg, 'metrics_raw?on_conflict=audit_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          audit_id: record.id,
          page_metrics: null,
          pagespeed: null,
          axe_violations: null,
          rendered_metrics: null,
          web_matches: record.originality.webMatches ?? [],
        }),
      });
    }
  } catch (err) {
    console.warn(
      '[db] Supabase write failed, keeping record in process memory:',
      err instanceof Error ? err.message : String(err),
    );
    const store = getMemoryStore();
    store.unshift(record);
    if (store.length > 250) store.length = 250;
  }
}

export async function listAuditHistory(opts: {
  limit?: number;
  type?: 'full' | 'originality' | 'all';
  url?: string;
} = {}): Promise<{ items: StoredRecord[]; storageBackend: 'supabase' | 'memory' }> {
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));
  const filterType = opts.type && opts.type !== 'all' ? opts.type : undefined;
  const normalizedFilterUrl = opts.url ? normalizeAuditUrl(opts.url) : null;
  const cfg = getSupabaseConfig();

  if (!cfg) {
    let items = getMemoryStore();
    if (filterType) items = items.filter((item) => item.type === filterType);
    if (normalizedFilterUrl) {
      items = items.filter((item) => normalizeAuditUrl(item.targetUrl) === normalizedFilterUrl);
    }
    return { items: items.slice(0, limit), storageBackend: 'memory' };
  }

  try {
    const params = new URLSearchParams();
    params.set('select', 'report_json');
    params.set('order', 'created_at.desc');
    params.set('limit', String(limit));
    if (filterType) params.set('audit_type', `eq.${filterType}`);
    if (normalizedFilterUrl) params.set('normalized_url', `eq.${normalizedFilterUrl}`);

    const rows = await supabaseFetch<Array<{ report_json: StoredRecord }>>(
      cfg,
      `audits?${params.toString()}`,
    );
    return {
      items: (rows || []).map((r) => r.report_json),
      storageBackend: 'supabase',
    };
  } catch (err) {
    console.warn(
      '[db] Supabase read failed, falling back to memory:',
      err instanceof Error ? err.message : String(err),
    );
    return { items: getMemoryStore().slice(0, limit), storageBackend: 'memory' };
  }
}

export async function getTrendsForUrl(
  rawUrl: string,
  scoringVersion = SCORING_VERSION,
): Promise<TrendsResponse> {
  const normalizedUrl = normalizeAuditUrl(rawUrl) || rawUrl.trim();
  const cfg = getSupabaseConfig();
  let matchingFullAudits: AuditRecord[] = [];
  let storageBackend: 'supabase' | 'memory' = 'memory';

  if (!cfg) {
    matchingFullAudits = getMemoryStore()
      .filter(
        (r): r is AuditRecord =>
          r.type === 'full' &&
          r.scoringVersion === scoringVersion &&
          normalizeAuditUrl(r.targetUrl) === normalizedUrl,
      )
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else {
    storageBackend = 'supabase';
    try {
      const params = new URLSearchParams();
      params.set('select', 'report_json');
      params.set('audit_type', 'eq.full');
      params.set('normalized_url', `eq.${normalizedUrl}`);
      params.set('scoring_version', `eq.${scoringVersion}`);
      params.set('order', 'created_at.asc');
      params.set('limit', '100');

      const rows = await supabaseFetch<Array<{ report_json: AuditRecord }>>(
        cfg,
        `audits?${params.toString()}`,
      );
      matchingFullAudits = (rows || []).map((r) => r.report_json);
    } catch (err) {
      console.warn(
        '[db] Supabase trends read failed, falling back to memory:',
        err instanceof Error ? err.message : String(err),
      );
      storageBackend = 'memory';
      matchingFullAudits = getMemoryStore()
        .filter(
          (r): r is AuditRecord =>
            r.type === 'full' &&
            r.scoringVersion === scoringVersion &&
            normalizeAuditUrl(r.targetUrl) === normalizedUrl,
        )
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
  }

  const scans: TrendPoint[] = matchingFullAudits.map((a) => ({
    auditId: a.id,
    createdAt: a.createdAt,
    scoringVersion: a.scoringVersion,
    overallScore: a.overallScore,
    overallGrade: a.overallGrade,
    pillars: {
      uiux: a.pillars.uiux.score,
      practicality: a.pillars.practicality.score,
      aesthetics: a.pillars.aesthetics.score,
      performance: a.pillars.performance.score,
      accessibility: a.pillars.accessibility.score,
    },
    originalityScore: a.originality.originalityScore,
  }));

  const latest = scans.length >= 1 ? scans[scans.length - 1] : undefined;
  const previous = scans.length >= 2 ? scans[scans.length - 2] : undefined;

  const delta = (curr?: number, prev?: number): number | null =>
    typeof curr === 'number' && typeof prev === 'number' ? curr - prev : null;

  const failureMap = new Map<
    string,
    { checkId: string; label: string; pillarId: PillarId; failCount: number }
  >();

  for (const audit of matchingFullAudits) {
    for (const pillarId of PILLAR_IDS) {
      const checks = audit.pillars[pillarId]?.checks ?? [];
      for (const c of checks) {
        if (c.passed) continue;
        const key = `${pillarId}:${c.id}`;
        const existing = failureMap.get(key);
        if (existing) existing.failCount++;
        else {
          failureMap.set(key, {
            checkId: c.id,
            label: c.label,
            pillarId,
            failCount: 1,
          });
        }
      }
    }
  }

  const topRecurringFailures = Array.from(failureMap.values())
    .sort((a, b) => b.failCount - a.failCount)
    .slice(0, 6);

  return {
    url: normalizedUrl,
    scoringVersion,
    scanCount: scans.length,
    scans,
    deltas: {
      overall: delta(latest?.overallScore, previous?.overallScore),
      uiux: delta(latest?.pillars.uiux, previous?.pillars.uiux),
      practicality: delta(latest?.pillars.practicality, previous?.pillars.practicality),
      aesthetics: delta(latest?.pillars.aesthetics, previous?.pillars.aesthetics),
      performance: delta(latest?.pillars.performance, previous?.pillars.performance),
      accessibility: delta(latest?.pillars.accessibility, previous?.pillars.accessibility),
      originality: delta(latest?.originalityScore, previous?.originalityScore),
    },
    topRecurringFailures,
    storageBackend,
  };
}
