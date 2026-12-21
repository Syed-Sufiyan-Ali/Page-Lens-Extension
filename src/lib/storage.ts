import type {
  AuditRecord,
  BatchSession,
  OriginalityOnlyRecord,
  OriginalityReport,
  TrendsResponse,
} from '../types/audit';
import { SCORING_VERSION } from '../types/audit';
import { buildAuthHeaders } from './auth';

export interface ClientAuditLogEntry {
  id: string;
  orgId: string;
  actor: string;
  action: string;
  target?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

const HISTORY_KEY = 'pagelens_audit_history_v2';
const LEGACY_HISTORY_KEY = 'pagelens_audit_history_v1';
const SOUND_KEY = 'pagelens_sound_enabled_v2';
const BATCH_KEY = 'pagelens_batch_session_v1';

export type StoredHistoryItem = AuditRecord | OriginalityOnlyRecord;
export type HistoryItem = StoredHistoryItem;

function sanitizeStoredItem(raw: unknown): StoredHistoryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.originality) return null;

  if (obj.type === 'originality') {
    const orig = obj.originality as OriginalityReport;
    return {
      id: obj.id,
      type: 'originality',
      scoringVersion:
        typeof obj.scoringVersion === 'string' ? obj.scoringVersion : SCORING_VERSION,
      createdAt:
        typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
      targetUrl: typeof obj.targetUrl === 'string' ? obj.targetUrl : orig.sourceUrl,
      title: typeof obj.title === 'string' ? obj.title : orig.sourceLabel,
      originality: orig,
      source: obj.source === 'extension' ? 'extension' : 'web',
    };
  }

  // Ensure legacy full audits loaded from localStorage don't crash on newly added check fields
  const full = obj as unknown as AuditRecord;
  if (!full.pillars) return null;
  const pillarIds = ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'] as const;
  for (const pid of pillarIds) {
    const p = full.pillars[pid];
    if (p) {
      if (!Array.isArray(p.checks)) p.checks = [];
      if (!p.calculationNote) p.calculationNote = 'Legacy audit loaded from browser storage.';
      if (!p.source) p.source = 'estimated';
    }
  }
  if (!full.scoringVersion) {
    full.scoringVersion = '1.0.0';
  }
  return full;
}

export function loadHistory(): StoredHistoryItem[] {
  try {
    const raw =
      localStorage.getItem(HISTORY_KEY) ?? localStorage.getItem(LEGACY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeStoredItem)
      .filter((item): item is StoredHistoryItem => item !== null);
  } catch {
    return [];
  }
}

export function saveHistory(items: StoredHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function appendAuditToHistory(record: StoredHistoryItem): StoredHistoryItem[] {
  const existing = loadHistory().filter((item) => item.id !== record.id);
  const next = [record, ...existing].slice(0, 60);
  saveHistory(next);
  return next;
}

/**
 * Keeps originality-only checks strictly separate from full 5-pillar site audits.
 * Never copies originalityScore into uiux/practicality/aesthetics/performance/accessibility.
 */
export function createOriginalityRecord(report: OriginalityReport): OriginalityOnlyRecord {
  return {
    id: report.id,
    type: 'originality',
    scoringVersion: SCORING_VERSION,
    createdAt: report.createdAt,
    targetUrl: report.sourceUrl,
    title: report.sourceLabel,
    originality: report,
    source: 'web',
  };
}

export function mergeHistoryLists(
  localItems: StoredHistoryItem[],
  serverItems: StoredHistoryItem[],
): StoredHistoryItem[] {
  const byId = new Map<string, StoredHistoryItem>();
  for (const item of serverItems) {
    const cleaned = sanitizeStoredItem(item);
    if (cleaned) byId.set(cleaned.id, cleaned);
  }
  for (const item of localItems) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 60);
}

export async function fetchServerHistory(limit = 50): Promise<{
  items: StoredHistoryItem[];
  storageBackend: 'supabase' | 'memory' | 'offline';
  retentionDays?: number;
  unauthorized?: boolean;
}> {
  try {
    const res = await fetch(`/api/history?limit=${encodeURIComponent(String(limit))}`, {
      headers: buildAuthHeaders(),
    });
    if (res.status === 401) {
      return { items: [], storageBackend: 'offline', unauthorized: true };
    }
    if (!res.ok) return { items: [], storageBackend: 'offline' };
    const json = (await res.json()) as {
      items?: unknown[];
      storageBackend?: 'supabase' | 'memory';
      retentionDays?: number;
    };
    const items = Array.isArray(json.items)
      ? json.items
          .map(sanitizeStoredItem)
          .filter((item): item is StoredHistoryItem => item !== null)
      : [];
    return {
      items,
      storageBackend: json.storageBackend ?? 'memory',
      retentionDays: json.retentionDays,
    };
  } catch {
    return { items: [], storageBackend: 'offline' };
  }
}

export async function fetchTrendsForUrl(
  url: string,
  scoringVersion = SCORING_VERSION,
): Promise<TrendsResponse | null> {
  try {
    const params = new URLSearchParams({ url, scoringVersion });
    const res = await fetch(`/api/trends?${params.toString()}`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as TrendsResponse;
  } catch {
    return null;
  }
}

export async function fetchAuditLogs(limit = 50): Promise<{
  items: ClientAuditLogEntry[];
  storageBackend: 'supabase' | 'memory' | 'offline';
}> {
  try {
    const res = await fetch(`/api/audit-log?limit=${encodeURIComponent(String(limit))}`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return { items: [], storageBackend: 'offline' };
    const json = (await res.json()) as {
      items?: ClientAuditLogEntry[];
      storageBackend?: 'supabase' | 'memory';
    };
    return {
      items: Array.isArray(json.items) ? json.items : [],
      storageBackend: json.storageBackend ?? 'memory',
    };
  } catch {
    return { items: [], storageBackend: 'offline' };
  }
}

export async function triggerRetentionCleanup(retentionDays?: number): Promise<{
  deletedCount: number;
  retentionDays: number;
  cutoffIso: string;
}> {
  const res = await fetch('/api/retention', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(retentionDays ? { retentionDays } : {}),
  });
  const data = (await res.json()) as {
    deletedCount?: number;
    retentionDays?: number;
    cutoffIso?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not run retention cleanup.');
  }
  return {
    deletedCount: data.deletedCount ?? 0,
    retentionDays: data.retentionDays ?? 90,
    cutoffIso: data.cutoffIso ?? new Date().toISOString(),
  };
}

export function removeHistoryItem(id: string): StoredHistoryItem[] {
  const next = loadHistory().filter((item) => item.id !== id);
  saveHistory(next);
  return next;
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
    localStorage.removeItem(LEGACY_HISTORY_KEY);
  } catch {
    // ignore
  }
}

export function loadSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export function loadBatchSession(): BatchSession | null {
  try {
    const raw = localStorage.getItem(BATCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BatchSession;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveBatchSession(session: BatchSession): void {
  try {
    localStorage.setItem(BATCH_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function clearBatchSession(): void {
  try {
    localStorage.removeItem(BATCH_KEY);
  } catch {
    // ignore
  }
}

export function exportAuditAsMarkdown(record: StoredHistoryItem): string {
  const lines: string[] = [
    `# PageLens Report — ${record.title}`,
    ``,
    `- **Type**: ${record.type === 'full' ? 'Full Website Grade + AI Originality' : 'AI Originality Check Only'}`,
    `- **Scoring Version**: ${record.scoringVersion}`,
    record.targetUrl ? `- **URL**: ${record.targetUrl}` : '',
    `- **Date**: ${new Date(record.createdAt).toLocaleString()}`,
    ``,
  ].filter((l) => l !== '');

  if (record.type === 'full') {
    lines.push(
      `- **Overall Score**: ${record.overallScore}/100 (${record.overallGrade})`,
      `- **Verdict**: ${record.verdictTitle}`,
      ``,
      `> ${record.executiveSummary}`,
      ``,
      '## Pillar Breakdown',
      '',
    );
    (['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'] as const).forEach(
      (id) => {
        const p = record.pillars[id];
        lines.push(
          `### ${p.name} — ${p.score}/100 (${p.grade}) [${p.source}]`,
          '',
          p.summary,
          '',
          `_${p.calculationNote}_`,
          '',
        );
        if (p.checks?.length) {
          p.checks.forEach((c) => {
            lines.push(
              `- **[${c.passed ? 'PASS' : c.status.toUpperCase()}] ${c.label}** (${c.pointsEarned}/${c.weight}): ${c.evidence}`,
            );
          });
          lines.push('');
        }
        p.findings.forEach((f) => {
          lines.push(`- **[${f.status.toUpperCase()}] ${f.title}**: ${f.detail} _Fix: ${f.fix}_`);
        });
        lines.push('');
      },
    );

    if (record.diagnostics) {
      const d = record.diagnostics;
      lines.push(
        '## Technical Diagnostics',
        '',
        `### Rendering Speed — ${d.renderingSpeed.score}/100 (${d.renderingSpeed.grade}) [${d.renderingSpeed.source}]`,
        d.renderingSpeed.summary,
        `- TTFB: ${d.renderingSpeed.ttfbMs}ms · FCP: ${d.renderingSpeed.fcpMs}ms · LCP: ${d.renderingSpeed.lcpMs}ms · ${d.renderingSpeed.metricType}: ${d.renderingSpeed.inpOrTbtMs}ms · CLS: ${d.renderingSpeed.cls}`,
        '',
        `### Rendering Quality — ${d.renderingQuality.score}/100 (${d.renderingQuality.grade}) [${d.renderingQuality.source}]`,
        d.renderingQuality.summary,
        '',
        `### RAM Consumption — ${d.memory.pressureLevel} pressure [${d.memory.source}]`,
        d.memory.summary,
        ...d.memory.breakdown.map((s) => `- **${s.label}**: ${s.mb.toFixed(2)} MB (${s.sharePct}%) — ${s.detail}`),
        '',
        `### Passive Security & Threat Posture — ${d.security.score}/100 (${d.security.riskLevel} risk) [${d.security.source}]`,
        d.security.summary,
        ...d.security.vulnerabilities.map(
          (v) => `- **[${v.severity.toUpperCase()}] ${v.title}** (${v.reference}): ${v.evidence} _Fix: ${v.fix}_`,
        ),
        '',
      );
    }
  }

  lines.push(
    `## AI Originality & Plagiarism Heuristic`,
    '',
    `- **Originality Score**: ${record.originality.originalityScore}%`,
    `- **Possible AI Signal**: ${record.originality.aiProbability}%`,
    `- **Verdict**: ${record.originality.verdict}`,
    `- **Burstiness**: ${record.originality.burstinessScore}/100`,
    `- **Lexical Diversity (${record.originality.lexicalDiversityMethod || 'MATTR-100'})**: ${record.originality.lexicalDiversity}%`,
    '',
    `> ${record.originality.disclaimer || 'Heuristic estimate — review highlighted passages in context.'}`,
    '',
    record.originality.summary,
    '',
  );

  if (record.originality.webMatches?.length) {
    lines.push('### Web Passage Matches', '');
    record.originality.webMatches.forEach((m) => {
      lines.push(`- **${m.similarityPct}% overlap** — [${m.title}](${m.matchedUrl})`);
    });
    lines.push('');
  }

  if (record.originality.sentences.length) {
    lines.push('### Verified Sentence Highlights', '');
    record.originality.sentences.forEach((s) => {
      lines.push(`- **[${s.flag} · ${s.confidence}%]** "${s.text}" — ${s.reason}`);
      if (s.rewrite && s.flag !== 'original') {
        lines.push(`  - Suggested rewrite: "${s.rewrite}"`);
      }
    });
  }

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
