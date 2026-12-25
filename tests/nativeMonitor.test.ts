import { describe, expect, it } from 'vitest';
import {
  applyAuditToSite,
  computeNextCheckAt,
  createNewMonitoredSite,
  evaluateNativeScoreDrop,
  isSiteDue,
} from '../src/lib/nativeMonitor.ts';
import { type AuditRecord, type PillarId, type PillarResult, SCORING_VERSION } from '../src/types/audit.ts';

function makePillar(id: PillarId, name: string, score: number): PillarResult {
  return {
    id,
    name,
    shortName: name,
    score,
    grade: score >= 80 ? 'A-' : score >= 70 ? 'B-' : 'C',
    summary: `${name} summary`,
    checks: [],
    calculationNote: 'Test',
    source: 'measured',
    metrics: [],
    findings: [],
  };
}

function makeAudit(score: number, scoringVersion = SCORING_VERSION): AuditRecord {
  return {
    id: `audit-${score}-${scoringVersion}`,
    type: 'full',
    status: 'complete',
    scoringVersion,
    createdAt: '2026-12-25T12:00:00.000Z',
    inputMode: 'url',
    targetUrl: 'https://example.com',
    title: 'Example Domain',
    overallScore: score,
    overallGrade: score >= 80 ? 'A-' : score >= 70 ? 'B-' : 'C',
    verdictTitle: 'Solid baseline',
    executiveSummary: 'Summary text.',
    quickWins: [],
    pillars: {
      uiux: makePillar('uiux', 'UX/UI', score),
      practicality: makePillar('practicality', 'Practicality', score),
      aesthetics: makePillar('aesthetics', 'Aesthetics', score),
      performance: makePillar('performance', 'Performance', score - 2),
      accessibility: makePillar('accessibility', 'Accessibility', score),
    },
    originality: {
      id: 'orig-1',
      createdAt: '2026-12-25T12:00:00.000Z',
      sourceLabel: 'https://example.com',
      wordCount: 140,
      originalityScore: 80,
      verdict: 'Varied Writing Style',
      summary: 'Balanced',
      burstinessScore: 70,
      lexicalDiversity: 74,
      lexicalDiversityMethod: 'MATTR-100',
      repeatedPhraseCount: 0,
      clicheHits: [],
      webMatches: [],
      searchProvider: 'none',
      droppedUnverifiedSentences: 0,
      disclaimer: 'These describe writing style. They cannot tell who or what wrote the text.',
      signals: [],
      sentences: [],
      rawTextPreview: 'Preview',
    },
  };
}

describe('Native in-app site monitor', () => {
  it('establishes baseline on first check without creating a score-drop alert', () => {
    const day1 = new Date('2026-12-25T12:00:00.000Z');
    const site = createNewMonitoredSite({
      rawUrl: 'example.com',
      frequency: 'daily',
      audit: makeAudit(86, '2.1.0'),
      now: day1,
    });

    expect(site.url).toBe('https://example.com/');
    expect(site.baselineScore).toBe(86);
    expect(site.lastScore).toBe(86);
    expect(site.snapshots).toHaveLength(1);
    expect(isSiteDue(site, day1)).toBe(false);
    expect(isSiteDue(site, new Date('2026-12-26T12:00:00.000Z'))).toBe(true);
  });

  it('triggers a score-drop alert only when drop >= 10 AND scoringVersion matches', () => {
    const day1 = new Date('2026-12-25T12:00:00.000Z');
    const site = createNewMonitoredSite({
      rawUrl: 'https://example.com',
      frequency: 'weekly',
      audit: makeAudit(88, '2.1.0'),
      now: day1,
    });

    // Different scoring version: large drop must NOT trigger false alert
    const day8 = new Date('2027-01-01T12:00:00.000Z');
    const versionChange = applyAuditToSite({
      site,
      audit: makeAudit(72, '3.0.0'),
      now: day8,
    });
    expect(versionChange.newAlert).toBeNull();
    expect(versionChange.updatedSite.lastScore).toBe(72);

    // Same scoring version ('3.0.0') and 11-point drop (72 -> 61): MUST alert
    const day15 = new Date('2027-01-08T12:00:00.000Z');
    const dropResult = applyAuditToSite({
      site: versionChange.updatedSite,
      audit: makeAudit(61, '3.0.0'),
      now: day15,
    });
    expect(dropResult.newAlert).not.toBeNull();
    expect(dropResult.newAlert?.drop).toBe(11);
    expect(dropResult.newAlert?.previousScore).toBe(72);
    expect(dropResult.newAlert?.currentScore).toBe(61);
    expect(dropResult.newAlert?.acknowledged).toBe(false);
    expect(dropResult.updatedSite.snapshots).toHaveLength(3);
  });

  it('respects daily/weekly scheduling and paused state', () => {
    const now = new Date('2026-12-25T00:00:00.000Z');
    expect(computeNextCheckAt(now, 'daily')).toBe('2026-12-26T00:00:00.000Z');
    expect(computeNextCheckAt(now, 'weekly')).toBe('2027-01-01T00:00:00.000Z');

    const site = createNewMonitoredSite({
      rawUrl: 'https://example.com',
      frequency: 'daily',
      audit: makeAudit(80),
      now,
    });
    const pausedSite = { ...site, paused: true, nextCheckAt: '2026-12-20T00:00:00.000Z' };
    expect(isSiteDue(pausedSite, now)).toBe(false);

    expect(
      evaluateNativeScoreDrop({
        previousScore: 90,
        previousScoringVersion: '2.1.0',
        currentScore: 81,
        currentScoringVersion: '2.1.0',
      }).shouldAlert,
    ).toBe(false);
  });
});
