import type { AiStudioOriginCheck, AuditRecord, PillarId } from '../types/audit';

export const AI_STUDIO_CHAT_URL = 'https://aistudio.google.com/prompts/new_chat';

const PILLAR_ORDER: PillarId[] = [
  'uiux',
  'practicality',
  'aesthetics',
  'performance',
  'accessibility',
];

export function resolveAiStudioOrigin(audit: AuditRecord): AiStudioOriginCheck {
  const existing = audit.pageMetrics?.aiStudioCheck;
  if (existing) {
    return existing;
  }

  const rawUrl = (audit.targetUrl || '').trim();
  if (rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      if (/^ais-(dev|pre)-[a-z0-9-]+\.run\.app$/i.test(host)) {
        return {
          status: 'detected',
          label: 'Built with Google AI Studio',
          signals: [`Hosted on Google AI Studio preview domain (${host})`],
        };
      }
      if (
        host === 'aistudio.google.com' ||
        host.endsWith('.aistudio.google.com') ||
        host.endsWith('.ai.studio')
      ) {
        return {
          status: 'detected',
          label: 'Built with Google AI Studio',
          signals: [`Served from Google AI Studio domain (${host})`],
        };
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  return {
    status: 'not-detected',
    label: 'Not confirmed as an AI Studio website',
    signals: [
      rawUrl
        ? 'No Google AI Studio domain or HTML fingerprint was recorded for this scan.'
        : 'This snapshot does not contain Google AI Studio build markers.',
    ],
  };
}

export function buildQuickFixPrompt(
  audit: AuditRecord,
  focusPillar: PillarId,
  originCheck: AiStudioOriginCheck,
): string {
  const lines: string[] = [];

  lines.push(`Please apply these PageLens quick fixes to my website: ${audit.title}`);
  if (audit.targetUrl) {
    lines.push(`URL: ${audit.targetUrl}`);
  }
  const overallStr = audit.overallScore === null ? 'N/A' : `${audit.overallScore}/100 (${audit.overallGrade})`;
  lines.push(
    `Current Grade: ${overallStr} — ${audit.verdictTitle}`,
  );
  lines.push(
    `AI Studio Origin Check: ${originCheck.label} (${originCheck.status})`,
  );
  lines.push('');

  if (audit.quickWins.length > 0) {
    lines.push('PRIORITY QUICK FIXES:');
    audit.quickWins.forEach((win, idx) => {
      lines.push(`${idx + 1}. ${win}`);
    });
    lines.push('');
  }

  const orderedPillars: PillarId[] = [
    focusPillar,
    ...PILLAR_ORDER.filter((id) => id !== focusPillar),
  ];

  const issueSections: string[] = [];
  for (const id of orderedPillars) {
    const pillar = audit.pillars[id];
    const issues = pillar.findings.filter((f) => f.status === 'fail' || f.status === 'warn');
    if (issues.length === 0) continue;

    const pillarStr = pillar.score === null ? 'N/A' : `${pillar.score}/100 (${pillar.grade})`;
    issueSections.push(
      `[${pillar.name} — ${pillarStr}]`,
    );
    issues.forEach((finding, idx) => {
      const severity = finding.status === 'fail' ? 'HIGH' : 'MEDIUM';
      issueSections.push(`  ${idx + 1}. [${severity}] ${finding.title}`);
      issueSections.push(`     Why: ${finding.detail}`);
      issueSections.push(`     Fix: ${finding.fix}`);
    });
    issueSections.push('');
  }

  if (issueSections.length > 0) {
    lines.push('DETAILED FIX CHECKLIST BY PILLAR:');
    lines.push(...issueSections);
  }

  const styleScore = audit.originality.originalityScore;
  if (
    (styleScore !== null && styleScore < 72) ||
    audit.originality.clicheHits.length > 0
  ) {
    lines.push(
      `WRITING STYLE SIGNALS (${styleScore === null ? 'N/A' : `${styleScore}%`} — ${audit.originality.verdict}):`,
    );
    if (audit.originality.clicheHits.length > 0) {
      lines.push(
        `- Replace stock or formulaic phrases: ${audit.originality.clicheHits.slice(0, 6).join(', ')}`,
      );
    }
    const flagged = audit.originality.sentences
      .filter((s) => s.flag !== 'original')
      .slice(0, 3);
    flagged.forEach((s, idx) => {
      lines.push(`${idx + 1}. Replace: "${s.text}"`);
      lines.push(`   With: "${s.rewrite}"`);
    });
    lines.push('');
  }

  lines.push('INSTRUCTIONS:');
  lines.push(
    '- Inspect the relevant files first and implement these fixes cleanly while preserving the existing visual layout and working features.',
  );
  lines.push(
    '- Keep changes minimal and explain each fix briefly after applying them.',
  );

  return lines.join('\n');
}
