import crypto from 'node:crypto';
import type {
  AuditRecord,
  OriginalityOnlyRecord,
  PillarId,
  TrendPoint,
  TrendsResponse,
} from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';
import { redactObjectStrings, redactUrlSecrets } from './redact.ts';

export type StoredRecord = AuditRecord | OriginalityOnlyRecord;

export interface AuditLogEntry {
  id: string;
  orgId: string;
  actor: string;
  action: string;
  target?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface StoredOrgAccount {
  id: string;
  orgId: string;
  email: string;
  passwordHash: string;
  role: 'admin' | 'member';
  createdAt: string;
}

interface ScopedRecord {
  orgId: string;
  record: StoredRecord;
}

const PILLAR_IDS: PillarId[] = [
  'uiux',
  'practicality',
  'aesthetics',
  'performance',
  'accessibility',
];

export function getRetentionDays(): number {
  const raw = Number(process.env.AUDIT_RETENTION_DAYS ?? 90);
  if (!Number.isFinite(raw)) return 90;
  return Math.max(1, Math.min(3650, Math.round(raw)));
}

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
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getSupabaseConfig(): { url: string; key: string } | null {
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

// Scoped in-memory fallback store used when Supabase env vars are not configured.
const globalKey = '__pagelens_memory_store_v3__';
const logGlobalKey = '__pagelens_audit_logs_v1__';
const accountGlobalKey = '__pagelens_org_accounts_v1__';

const g = globalThis as typeof globalThis & {
  [globalKey]?: ScopedRecord[];
  [logGlobalKey]?: AuditLogEntry[];
  [accountGlobalKey]?: StoredOrgAccount[];
};

function getMemoryStore(): ScopedRecord[] {
  if (!g[globalKey]) g[globalKey] = [];
  return g[globalKey]!;
}

function getAuditLogStore(): AuditLogEntry[] {
  if (!g[logGlobalKey]) g[logGlobalKey] = [];
  return g[logGlobalKey]!;
}

function getAccountStore(): StoredOrgAccount[] {
  if (!g[accountGlobalKey]) g[accountGlobalKey] = [];
  return g[accountGlobalKey]!;
}

export function _resetDbMemoryForTests(): void {
  g[globalKey] = [];
  g[logGlobalKey] = [];
  g[accountGlobalKey] = [];
}

export function getStorageBackendName(): 'supabase' | 'memory' {
  return getSupabaseConfig() ? 'supabase' : 'memory';
}

function sanitizeRecordForStorage<T extends StoredRecord>(record: T): T {
  const safeTargetUrl = record.targetUrl ? redactUrlSecrets(record.targetUrl) : undefined;
  const cleaned = redactObjectStrings({
    ...record,
    targetUrl: safeTargetUrl,
  });
  return cleaned;
}

/**
 * Deletes audit records older than the configured retention window (default 90 days).
 * Runs automatically on reads/writes and can also be invoked on demand via /api/retention.
 */
export async function purgeExpiredAudits(
  orgId?: string,
  retentionDaysOverride?: number,
): Promise<{
  deletedCount: number;
  retentionDays: number;
  cutoffIso: string;
  storageBackend: 'supabase' | 'memory';
}> {
  const retentionDays =
    typeof retentionDaysOverride === 'number' && Number.isFinite(retentionDaysOverride)
      ? Math.max(1, Math.min(3650, Math.round(retentionDaysOverride)))
      : getRetentionDays();
  const cutoffMs = Date.now() - retentionDays * 86_400_000;
  const cutoffIso = new Date(cutoffMs).toISOString();

  // Always prune in-memory fallback too
  const store = getMemoryStore();
  let memoryDeleted = 0;
  for (let i = store.length - 1; i >= 0; i--) {
    const entry = store[i];
    if (orgId && entry.orgId !== orgId) continue;
    const ts = new Date(entry.record.createdAt).getTime();
    if (!Number.isNaN(ts) && ts < cutoffMs) {
      store.splice(i, 1);
      memoryDeleted++;
    }
  }

  const cfg = getSupabaseConfig();
  if (!cfg) {
    return {
      deletedCount: memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: 'memory',
    };
  }

  try {
    const params = new URLSearchParams();
    params.set('created_at', `lt.${cutoffIso}`);
    if (orgId) params.set('org_id', `eq.${orgId}`);

    const deleted = await supabaseFetch<Array<{ id: string }>>(
      cfg,
      `audits?${params.toString()}`,
      {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      },
    );

    return {
      deletedCount: (Array.isArray(deleted) ? deleted.length : 0) + memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: 'supabase',
    };
  } catch (err) {
    console.warn(
      '[db] Retention purge against Supabase failed:',
      err instanceof Error ? err.message : String(err),
    );
    return {
      deletedCount: memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: 'memory',
    };
  }
}

export async function saveAuditRecord(record: StoredRecord, orgId: string): Promise<void> {
  if (!orgId || !orgId.trim()) {
    throw new Error('Organization scope (orgId) is required to persist audit records.');
  }
  const safeOrgId = orgId.trim();
  const safeRecord = sanitizeRecordForStorage(record);
  const cfg = getSupabaseConfig();
  const normalizedUrl = normalizeAuditUrl(safeRecord.targetUrl);

  // Best-effort retention pruning on writes (non-blocking for memory)
  purgeExpiredAudits(safeOrgId).catch(() => {});

  if (!cfg) {
    const store = getMemoryStore();
    const idx = store.findIndex((item) => item.orgId === safeOrgId && item.record.id === safeRecord.id);
    if (idx >= 0) store.splice(idx, 1);
    store.unshift({ orgId: safeOrgId, record: safeRecord });
    if (store.length > 500) store.length = 500;
    return;
  }

  try {
    const isFull = safeRecord.type === 'full';
    await supabaseFetch(cfg, 'audits', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: safeRecord.id,
        org_id: safeOrgId,
        audit_type: safeRecord.type,
        scoring_version: safeRecord.scoringVersion,
        created_at: safeRecord.createdAt,
        input_mode: isFull ? safeRecord.inputMode : 'copy',
        source: safeRecord.source ?? 'web',
        target_url: safeRecord.targetUrl ?? null,
        normalized_url: normalizedUrl,
        title: safeRecord.title,
        overall_score: isFull ? safeRecord.overallScore : null,
        overall_grade: isFull ? safeRecord.overallGrade : null,
        verdict_title: isFull ? safeRecord.verdictTitle : safeRecord.originality.verdict,
        executive_summary: isFull ? safeRecord.executiveSummary : safeRecord.originality.summary,
        originality_score: safeRecord.originality.originalityScore,
        ai_probability: safeRecord.originality.aiProbability,
        originality_verdict: safeRecord.originality.verdict,
        report_json: safeRecord,
      }),
    });

    if (isFull) {
      const pillarRows = PILLAR_IDS.map((pillarId) => {
        const p = safeRecord.pillars[pillarId];
        return {
          audit_id: safeRecord.id,
          org_id: safeOrgId,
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
        safeRecord.pillars[pillarId].checks.map((c) => ({
          audit_id: safeRecord.id,
          org_id: safeOrgId,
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
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          page_metrics: safeRecord.pageMetrics ?? null,
          pagespeed: safeRecord.pageSpeed ?? null,
          axe_violations: safeRecord.axeViolations ?? null,
          rendered_metrics: safeRecord.renderedMetrics ?? null,
          web_matches: safeRecord.originality.webMatches ?? [],
        }),
      });
    } else {
      await supabaseFetch(cfg, 'metrics_raw?on_conflict=audit_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          page_metrics: null,
          pagespeed: null,
          axe_violations: null,
          rendered_metrics: null,
          web_matches: safeRecord.originality.webMatches ?? [],
        }),
      });
    }
  } catch (err) {
    console.warn(
      '[db] Supabase write failed, keeping scoped record in process memory:',
      err instanceof Error ? err.message : String(err),
    );
    const store = getMemoryStore();
    store.unshift({ orgId: safeOrgId, record: safeRecord });
    if (store.length > 500) store.length = 500;
  }
}

export async function listAuditHistory(opts: {
  orgId: string;
  limit?: number;
  type?: 'full' | 'originality' | 'all';
  url?: string;
}): Promise<{
  items: StoredRecord[];
  storageBackend: 'supabase' | 'memory';
  retentionDays: number;
}> {
  const safeOrgId = opts.orgId.trim();
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));
  const filterType = opts.type && opts.type !== 'all' ? opts.type : undefined;
  const normalizedFilterUrl = opts.url ? normalizeAuditUrl(opts.url) : null;
  const retentionDays = getRetentionDays();

  // Automatically enforce retention policy before returning history
  await purgeExpiredAudits(safeOrgId, retentionDays);

  const cfg = getSupabaseConfig();
  if (!cfg) {
    let items = getMemoryStore()
      .filter((entry) => entry.orgId === safeOrgId)
      .map((entry) => entry.record);
    if (filterType) items = items.filter((item) => item.type === filterType);
    if (normalizedFilterUrl) {
      items = items.filter((item) => normalizeAuditUrl(item.targetUrl) === normalizedFilterUrl);
    }
    return { items: items.slice(0, limit), storageBackend: 'memory', retentionDays };
  }

  try {
    const params = new URLSearchParams();
    params.set('select', 'report_json');
    params.set('org_id', `eq.${safeOrgId}`);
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
      retentionDays,
    };
  } catch (err) {
    console.warn(
      '[db] Supabase read failed, falling back to scoped memory:',
      err instanceof Error ? err.message : String(err),
    );
    const items = getMemoryStore()
      .filter((entry) => entry.orgId === safeOrgId)
      .map((entry) => entry.record);
    return { items: items.slice(0, limit), storageBackend: 'memory', retentionDays };
  }
}

export async function getTrendsForUrl(
  rawUrl: string,
  orgId: string,
  scoringVersion = SCORING_VERSION,
): Promise<TrendsResponse> {
  const safeOrgId = orgId.trim();
  const normalizedUrl = normalizeAuditUrl(rawUrl) || rawUrl.trim();
  await purgeExpiredAudits(safeOrgId);

  const cfg = getSupabaseConfig();
  let matchingFullAudits: AuditRecord[] = [];
  let storageBackend: 'supabase' | 'memory' = 'memory';

  if (!cfg) {
    matchingFullAudits = getMemoryStore()
      .filter((entry) => entry.orgId === safeOrgId)
      .map((entry) => entry.record)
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
      params.set('org_id', `eq.${safeOrgId}`);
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
        '[db] Supabase trends read failed, falling back to scoped memory:',
        err instanceof Error ? err.message : String(err),
      );
      storageBackend = 'memory';
      matchingFullAudits = getMemoryStore()
        .filter((entry) => entry.orgId === safeOrgId)
        .map((entry) => entry.record)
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

export async function recordAuditEvent(
  input: Omit<AuditLogEntry, 'id' | 'createdAt'>,
): Promise<AuditLogEntry> {
  const entry: AuditLogEntry = {
    id: crypto.randomUUID(),
    orgId: input.orgId.trim(),
    actor: input.actor.trim().slice(0, 200),
    action: input.action.trim().slice(0, 100),
    target: input.target ? redactUrlSecrets(input.target).slice(0, 400) : undefined,
    metadata: input.metadata ? redactObjectStrings(input.metadata) : undefined,
    createdAt: new Date().toISOString(),
  };

  const logs = getAuditLogStore();
  logs.unshift(entry);
  if (logs.length > 500) logs.length = 500;

  const cfg = getSupabaseConfig();
  if (!cfg) return entry;

  try {
    await supabaseFetch(cfg, 'audit_logs', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: entry.id,
        org_id: entry.orgId,
        actor: entry.actor,
        action: entry.action,
        target: entry.target ?? null,
        metadata: entry.metadata ?? null,
        created_at: entry.createdAt,
      }),
    });
  } catch (err) {
    console.warn(
      '[db] Audit log Supabase write failed (kept in memory):',
      err instanceof Error ? err.message : String(err),
    );
  }
  return entry;
}

export async function listAuditLogs(
  orgId: string,
  limit = 50,
): Promise<{ items: AuditLogEntry[]; storageBackend: 'supabase' | 'memory' }> {
  const safeOrgId = orgId.trim();
  const capped = Math.max(1, Math.min(200, limit));
  const cfg = getSupabaseConfig();

  if (!cfg) {
    return {
      items: getAuditLogStore()
        .filter((item) => item.orgId === safeOrgId)
        .slice(0, capped),
      storageBackend: 'memory',
    };
  }

  try {
    const params = new URLSearchParams();
    params.set('select', 'id,org_id,actor,action,target,metadata,created_at');
    params.set('org_id', `eq.${safeOrgId}`);
    params.set('order', 'created_at.desc');
    params.set('limit', String(capped));

    const rows = await supabaseFetch<
      Array<{
        id: string;
        org_id: string;
        actor: string;
        action: string;
        target: string | null;
        metadata: Record<string, unknown> | null;
        created_at: string;
      }>
    >(cfg, `audit_logs?${params.toString()}`);

    return {
      items: (rows || []).map((row) => ({
        id: row.id,
        orgId: row.org_id,
        actor: row.actor,
        action: row.action,
        target: row.target ?? undefined,
        metadata: row.metadata ?? undefined,
        createdAt: row.created_at,
      })),
      storageBackend: 'supabase',
    };
  } catch (err) {
    console.warn(
      '[db] Audit log Supabase read failed, falling back to memory:',
      err instanceof Error ? err.message : String(err),
    );
    return {
      items: getAuditLogStore()
        .filter((item) => item.orgId === safeOrgId)
        .slice(0, capped),
      storageBackend: 'memory',
    };
  }
}

export async function findOrgAccountByEmail(email: string): Promise<StoredOrgAccount | null> {
  const normalized = email.trim().toLowerCase();
  const cfg = getSupabaseConfig();

  if (cfg) {
    try {
      const params = new URLSearchParams();
      params.set('select', 'id,org_id,email,password_hash,role,created_at');
      params.set('email', `eq.${normalized}`);
      params.set('limit', '1');
      const rows = await supabaseFetch<
        Array<{
          id: string;
          org_id: string;
          email: string;
          password_hash: string;
          role: 'admin' | 'member';
          created_at: string;
        }>
      >(cfg, `org_accounts?${params.toString()}`);
      if (rows && rows[0]) {
        const r = rows[0];
        return {
          id: r.id,
          orgId: r.org_id,
          email: r.email,
          passwordHash: r.password_hash,
          role: r.role,
          createdAt: r.created_at,
        };
      }
    } catch {
      // Fall back to in-memory store if org_accounts table isn't migrated yet
    }
  }

  return getAccountStore().find((a) => a.email === normalized) ?? null;
}

export async function countOrgAccounts(): Promise<number> {
  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      const rows = await supabaseFetch<Array<{ id: string }>>(
        cfg,
        'org_accounts?select=id&limit=1',
      );
      if (Array.isArray(rows) && rows.length > 0) return rows.length;
    } catch {
      // Fall back to memory count
    }
  }
  return getAccountStore().length;
}

export async function createOrgAccount(account: StoredOrgAccount): Promise<StoredOrgAccount> {
  const normalized: StoredOrgAccount = {
    ...account,
    email: account.email.trim().toLowerCase(),
  };
  const accounts = getAccountStore();
  accounts.push(normalized);

  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      await supabaseFetch(cfg, 'org_accounts', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: normalized.id,
          org_id: normalized.orgId,
          email: normalized.email,
          password_hash: normalized.passwordHash,
          role: normalized.role,
          created_at: normalized.createdAt,
        }),
      });
    } catch (err) {
      console.warn(
        '[db] org_accounts Supabase write failed (kept in memory):',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return normalized;
}
