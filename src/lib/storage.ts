import type { AuditRecord, BatchSession, OriginalityReport } from '../types/audit';
import { scoreToGrade } from '../types/audit';

const HISTORY_KEY = 'pagelens_audit_history_v1';
const SOUND_KEY = 'pagelens_sound_enabled_v2';
const BATCH_KEY = 'pagelens_batch_session_v1';

export type HistoryItem = AuditRecord;

export function loadHistory(): AuditRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: AuditRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function appendAuditToHistory(record: AuditRecord): AuditRecord[] {
  const existing = loadHistory().filter((item) => item.id !== record.id);
  const next = [record, ...existing].slice(0, 50);
  saveHistory(next);
  return next;
}

export function wrapOriginalityAsRecord(report: OriginalityReport): AuditRecord {
  const grade = scoreToGrade(report.originalityScore);

  const stubPillar = (id: 'uiux' | 'practicality' | 'aesthetics' | 'performance' | 'accessibility', name: string, shortName: string) => ({
    id,
    name,
    shortName,
    score: report.originalityScore,
    grade,
    summary: 'Originality-only scan. Run a full site audit for page metrics.',
    metrics: [],
    findings: [],
  });

  return {
    id: report.id,
    type: 'originality',
    createdAt: report.createdAt,
    inputMode: 'copy',
    targetUrl: report.sourceUrl,
    title: report.sourceLabel,
    overallScore: report.originalityScore,
    overallGrade: grade,
    verdictTitle: report.verdict,
    executiveSummary: report.summary,
    quickWins: [],
    pillars: {
      uiux: stubPillar('uiux', 'UI / UX Clarity', 'UI/UX'),
      practicality: stubPillar('practicality', 'Practicality', 'Practicality'),
      aesthetics: stubPillar('aesthetics', 'Aesthetics', 'Aesthetics'),
      performance: stubPillar('performance', 'Performance', 'Performance'),
      accessibility: stubPillar('accessibility', 'Accessibility', 'Accessibility'),
    },
    originality: report,
  };
}

export function removeHistoryItem(id: string): AuditRecord[] {
  const next = loadHistory().filter((item) => item.id !== id);
  saveHistory(next);
  return next;
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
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

export function exportAuditAsMarkdown(record: AuditRecord): string {
  const lines: string[] = [
    `# PageLens Report — ${record.title}`,
    ``,
    `- **Type**: ${record.type === 'full' ? 'Full Website Grade + AI Originality' : 'AI Originality Check'}`,
    record.targetUrl ? `- **URL**: ${record.targetUrl}` : '',
    `- **Date**: ${new Date(record.createdAt).toLocaleString()}`,
    `- **Overall Score**: ${record.overallScore}/100 (${record.overallGrade})`,
    `- **Verdict**: ${record.verdictTitle}`,
    ``,
    `> ${record.executiveSummary}`,
    ``,
  ].filter((l) => l !== '');

  if (record.type === 'full') {
    lines.push('## Pillar Breakdown', '');
    (['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'] as const).forEach(
      (id) => {
        const p = record.pillars[id];
        lines.push(`### ${p.name} — ${p.score}/100 (${p.grade})`, '', p.summary, '');
        p.findings.forEach((f) => {
          lines.push(`- **[${f.status.toUpperCase()}] ${f.title}**: ${f.detail} _Fix: ${f.fix}_`);
        });
        lines.push('');
      },
    );
  }

  lines.push(
    `## AI Originality & Plagiarism Audit`,
    '',
    `- **Originality Score**: ${record.originality.originalityScore}%`,
    `- **AI Likelihood**: ${record.originality.aiProbability}%`,
    `- **Verdict**: ${record.originality.verdict}`,
    `- **Burstiness**: ${record.originality.burstinessScore}/100`,
    `- **Lexical Diversity**: ${record.originality.lexicalDiversity}%`,
    '',
    record.originality.summary,
    '',
  );

  if (record.originality.sentences.length) {
    lines.push('### Sentence Highlights', '');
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
