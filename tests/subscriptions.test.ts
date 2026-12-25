import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SendMailInput, setTestMailSender } from '../server/mailer.ts';
import {
  assertValidCronSecret,
  confirmSubscriptionByToken,
  createOrRenewSubscription,
  DAILY_EMAIL_QUOTA_CAP,
  type EmailSubscriptionRow,
  evaluateScoreDrop,
  runScheduledReportsCron,
  unsubscribeByToken,
} from '../server/subscriptions.ts';
import { type AuditRecord, type PillarId, type PillarResult, SCORING_VERSION } from '../src/types/audit.ts';

interface DeliveryLogRow {
  id: string;
  subscription_id: string | null;
  recipient_email: string;
  email_type: string;
  period_key: string | null;
  status: string;
  sent_at: string;
}

function makePillar(id: PillarId, name: string, score: number): PillarResult {
  return {
    id,
    name,
    shortName: name,
    score,
    grade: score >= 80 ? 'A-' : score >= 70 ? 'B-' : 'C',
    summary: `${name} summary`,
    checks: [
      {
        id: `${id}-check`,
        label: `${name} core check`,
        weight: 10,
        passed: score >= 70,
        status: score >= 70 ? 'pass' : 'fail',
        evidence: 'Measured in test',
        pointsEarned: score >= 70 ? 10 : 4,
      },
    ],
    calculationNote: 'Test formula',
    source: 'measured',
    metrics: [],
    findings: [],
  };
}

function makeAuditRecord(overrides: Partial<AuditRecord> = {}): AuditRecord {
  const score = overrides.overallScore === undefined ? 84 : overrides.overallScore;
  const s = score ?? 84;
  return {
    id: 'audit-1',
    type: 'full',
    status: 'complete',
    scoringVersion: overrides.scoringVersion ?? SCORING_VERSION,
    createdAt: '2026-12-25T08:00:00.000Z',
    inputMode: 'url',
    targetUrl: overrides.targetUrl ?? 'https://example.com',
    title: 'Example Domain',
    overallScore: score,
    overallGrade: s >= 80 ? 'A-' : s >= 70 ? 'B-' : 'C',
    verdictTitle: 'Solid page baseline',
    executiveSummary: 'Good semantic structure and fast loading.',
    quickWins: ['Add descriptive alt text to hero graphics'],
    pillars: {
      uiux: makePillar('uiux', 'UX/UI', s),
      practicality: makePillar('practicality', 'Practicality', s),
      aesthetics: makePillar('aesthetics', 'Aesthetics', s),
      performance: makePillar('performance', 'Performance', s),
      accessibility: makePillar('accessibility', 'Accessibility', s),
    },
    originality: {
      id: 'orig-1',
      createdAt: '2026-12-25T08:00:00.000Z',
      sourceLabel: 'https://example.com',
      wordCount: 180,
      originalityScore: 82,
      verdict: 'Varied Writing Style',
      summary: 'Balanced sentence rhythm.',
      burstinessScore: 70,
      lexicalDiversity: 75,
      lexicalDiversityMethod: 'MATTR-100',
      repeatedPhraseCount: 0,
      clicheHits: [],
      webMatches: [],
      searchProvider: 'none',
      droppedUnverifiedSentences: 0,
      disclaimer: 'These describe writing style. They cannot tell who or what wrote the text.',
      signals: [],
      sentences: [],
      rawTextPreview: 'Example text.',
    },
    commentarySource: 'fallback',
    ...overrides,
  };
}

function createInMemorySupabaseMock() {
  const subscriptions: EmailSubscriptionRow[] = [];
  const deliveryLogs: DeliveryLogRow[] = [];

  const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const parsed = new URL(urlStr);

    if (!parsed.pathname.startsWith('/rest/v1/')) {
      return new Response(JSON.stringify({ error: 'Unexpected URL' }), { status: 404 });
    }

    const table = parsed.pathname.replace('/rest/v1/', '');

    if (table === 'email_subscriptions') {
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as Partial<EmailSubscriptionRow>;
        const row: EmailSubscriptionRow = {
          id: body.id || `sub-${subscriptions.length + 1}`,
          email: body.email || '',
          target_url: body.target_url || '',
          normalized_url: body.normalized_url || '',
          frequency: (body.frequency as 'daily' | 'weekly') || 'weekly',
          status: (body.status as EmailSubscriptionRow['status']) || 'pending',
          confirm_token: body.confirm_token ?? null,
          unsubscribe_token: body.unsubscribe_token || '',
          confirmed_at: body.confirmed_at ?? null,
          unsubscribed_at: body.unsubscribed_at ?? null,
          next_run_at: body.next_run_at ?? null,
          last_run_at: body.last_run_at ?? null,
          last_sent_period: body.last_sent_period ?? null,
          processing_until: body.processing_until ?? null,
          baseline_score: body.baseline_score ?? null,
          baseline_scoring_version: body.baseline_scoring_version ?? null,
          last_score: body.last_score ?? null,
          last_scoring_version: body.last_scoring_version ?? null,
          created_at: body.created_at || new Date().toISOString(),
          updated_at: body.updated_at || new Date().toISOString(),
        };
        subscriptions.push(row);
        return new Response(JSON.stringify([row]), { status: 201 });
      }

      if (method === 'PATCH') {
        const patch = JSON.parse(String(init?.body || '{}')) as Partial<EmailSubscriptionRow>;
        const idFilter = parsed.searchParams.get('id')?.replace(/^eq\./, '');
        const updated: EmailSubscriptionRow[] = [];
        for (let i = 0; i < subscriptions.length; i++) {
          if (!idFilter || subscriptions[i].id === idFilter) {
            subscriptions[i] = { ...subscriptions[i], ...patch };
            updated.push(subscriptions[i]);
          }
        }
        return new Response(JSON.stringify(updated), { status: 200 });
      }

      if (method === 'GET') {
        let rows = [...subscriptions];
        const emailEq = parsed.searchParams.get('email')?.replace(/^eq\./, '');
        const normEq = parsed.searchParams.get('normalized_url')?.replace(/^eq\./, '');
        const confirmEq = parsed.searchParams.get('confirm_token')?.replace(/^eq\./, '');
        const unsubEq = parsed.searchParams.get('unsubscribe_token')?.replace(/^eq\./, '');
        const statusEq = parsed.searchParams.get('status')?.replace(/^eq\./, '');
        const nextRunLte = parsed.searchParams.get('next_run_at')?.replace(/^lte\./, '');

        if (emailEq) rows = rows.filter((r) => r.email === emailEq);
        if (normEq) rows = rows.filter((r) => r.normalized_url === normEq);
        if (confirmEq) rows = rows.filter((r) => r.confirm_token === confirmEq);
        if (unsubEq) rows = rows.filter((r) => r.unsubscribe_token === unsubEq);
        if (statusEq) rows = rows.filter((r) => r.status === statusEq);
        if (nextRunLte) {
          const cutoffMs = Date.parse(nextRunLte);
          rows = rows.filter((r) => r.next_run_at && Date.parse(r.next_run_at) <= cutoffMs);
          rows = rows.filter((r) => !r.processing_until || Date.parse(r.processing_until) < Date.now());
        }

        const limit = Number(parsed.searchParams.get('limit') || '50');
        return new Response(JSON.stringify(rows.slice(0, limit)), { status: 200 });
      }
    }

    if (table === 'email_delivery_logs') {
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as DeliveryLogRow;
        deliveryLogs.push(body);
        return new Response(JSON.stringify([body]), { status: 201 });
      }

      if (method === 'GET') {
        let rows = [...deliveryLogs];
        const statusEq = parsed.searchParams.get('status')?.replace(/^eq\./, '');
        const sentAtGte = parsed.searchParams.get('sent_at')?.replace(/^gte\./, '');
        const subEq = parsed.searchParams.get('subscription_id')?.replace(/^eq\./, '');
        const typeEq = parsed.searchParams.get('email_type')?.replace(/^eq\./, '');
        const periodEq = parsed.searchParams.get('period_key')?.replace(/^eq\./, '');

        if (statusEq) rows = rows.filter((r) => r.status === statusEq);
        if (sentAtGte) {
          const cutoff = Date.parse(sentAtGte);
          rows = rows.filter((r) => Date.parse(r.sent_at) >= cutoff);
        }
        if (subEq) rows = rows.filter((r) => r.subscription_id === subEq);
        if (typeEq) rows = rows.filter((r) => r.email_type === typeEq);
        if (periodEq) rows = rows.filter((r) => r.period_key === periodEq);

        return new Response(JSON.stringify(rows.slice(0, 1)), {
          status: 200,
          headers: {
            'content-range': `0-0/${rows.length}`,
          },
        });
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  });

  return { subscriptions, deliveryLogs, mockFetch };
}

describe('Email monitoring subscriptions & cron', () => {
  const originalEnv = { ...process.env };
  const sentEmails: SendMailInput[] = [];

  beforeEach(() => {
    sentEmails.length = 0;
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_key';
    process.env.APP_URL = 'https://pagelens.example.com';
    process.env.CRON_SECRET = 'super-secret-cron-token-123';
    setTestMailSender(async (mail) => {
      sentEmails.push(mail);
      return { messageId: `msg-${sentEmails.length}` };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    setTestMailSender(null);
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });

  it('requires Supabase configuration with no in-memory fallback', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    await expect(
      createOrRenewSubscription({
        email: 'user@example.com',
        url: 'https://example.com',
        frequency: 'weekly',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'SUPABASE_REQUIRED',
    });
  });

  it('rejects private/localhost URLs and verifies cron bearer secret', async () => {
    const db = createInMemorySupabaseMock();
    vi.stubGlobal('fetch', db.mockFetch);

    await expect(
      createOrRenewSubscription({
        email: 'user@example.com',
        url: 'http://127.0.0.1/admin',
        frequency: 'daily',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(() => assertValidCronSecret(undefined)).toThrowError();
    expect(() => assertValidCronSecret('Bearer wrong-token')).toThrowError();
    expect(() => assertValidCronSecret('Bearer super-secret-cron-token-123')).not.toThrow();
  });

  it('enforces double opt-in, scanner-safe confirm links, and one-click unsubscribe headers', async () => {
    const db = createInMemorySupabaseMock();
    vi.stubGlobal('fetch', db.mockFetch);

    const created = await createOrRenewSubscription({
      email: 'Monitor@Example.com',
      url: 'example.com/pricing',
      frequency: 'daily',
    });

    expect(created.status).toBe('pending_confirmation');
    expect(db.subscriptions).toHaveLength(1);
    const sub = db.subscriptions[0];
    expect(sub.status).toBe('pending');
    expect(sub.confirm_token).toMatch(/^[a-f0-9]{64}$/);
    expect(sub.unsubscribe_token).toMatch(/^[a-f0-9]{64}$/);
    expect(sub.confirm_token).not.toBe(sub.unsubscribe_token);

    expect(sentEmails).toHaveLength(1);
    const confirmMail = sentEmails[0];
    expect(confirmMail.to).toBe('monitor@example.com');
    expect(confirmMail.oneClickUnsubscribeUrl).toBe(
      `https://pagelens.example.com/api/subscriptions/unsubscribe?token=${sub.unsubscribe_token}`,
    );
    expect(confirmMail.html).toContain(
      `https://pagelens.example.com/?view=subscribe&amp;action=confirm&amp;token=${sub.confirm_token}`,
    );

    // Pending subscription must NEVER receive scheduled reports before confirmation
    const cronWhilePending = await runScheduledReportsCron({
      gradeUrlFn: async () => makeAuditRecord(),
      now: new Date('2026-12-25T08:00:00Z'),
    });
    expect(cronWhilePending.processed).toBe(0);
    expect(cronWhilePending.reportsSent).toBe(0);

    // Confirm subscription -> activates + sends welcome email
    const confirmed = await confirmSubscriptionByToken({ token: sub.confirm_token });
    expect(confirmed.status).toBe('active');
    expect(confirmed.welcomeSent).toBe(true);
    expect(db.subscriptions[0].status).toBe('active');
    expect(db.subscriptions[0].confirm_token).toBeNull();
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1].subject).toContain('monitoring active');

    // Unsubscribe stops future reports
    const unsub = await unsubscribeByToken({ token: sub.unsubscribe_token });
    expect(unsub.status).toBe('unsubscribed');
    expect(db.subscriptions[0].status).toBe('unsubscribed');
  });

  it('sets baseline on first audit, attaches PDF, warns only on 10+ drop with matching scoringVersion, and deduplicates periods', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T08:00:00.000Z'));

    const db = createInMemorySupabaseMock();
    vi.stubGlobal('fetch', db.mockFetch);

    await createOrRenewSubscription({
      email: 'alerts@example.com',
      url: 'https://example.com',
      frequency: 'daily',
    });
    await confirmSubscriptionByToken({ token: db.subscriptions[0].confirm_token });
    sentEmails.length = 0;

    // 1st scheduled run: score 85 sets baseline, no score-drop warning
    const run1 = await runScheduledReportsCron({
      gradeUrlFn: async () => makeAuditRecord({ overallScore: 85, scoringVersion: '2.1.0' }),
    });
    expect(run1.reportsSent).toBe(1);
    expect(run1.warningsSent).toBe(0);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].attachments?.[0]?.contentType).toBe('application/pdf');
    expect(sentEmails[0].attachments?.[0]?.content.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(db.subscriptions[0].baseline_score).toBe(85);
    expect(db.subscriptions[0].last_score).toBe(85);

    // Same UTC day re-run must skip duplicate report
    vi.setSystemTime(new Date('2026-12-25T10:00:00.000Z'));
    db.subscriptions[0].next_run_at = '2026-12-25T08:00:00.000Z';
    const dupRun = await runScheduledReportsCron({
      gradeUrlFn: async () => makeAuditRecord({ overallScore: 70, scoringVersion: '2.1.0' }),
    });
    expect(dupRun.skippedDuplicate).toBe(1);
    expect(dupRun.reportsSent).toBe(0);

    // Next day with DIFFERENT scoringVersion: drop >= 10 must NOT trigger score-drop warning
    sentEmails.length = 0;
    vi.setSystemTime(new Date('2026-12-26T08:00:00.000Z'));
    const versionMismatchRun = await runScheduledReportsCron({
      gradeUrlFn: async () => makeAuditRecord({ overallScore: 68, scoringVersion: '3.0.0' }),
    });
    expect(versionMismatchRun.reportsSent).toBe(1);
    expect(versionMismatchRun.warningsSent).toBe(0);

    // Next day with SAME scoringVersion ('3.0.0') and drop of 12 (68 -> 56): MUST warn
    sentEmails.length = 0;
    vi.setSystemTime(new Date('2026-12-27T08:00:00.000Z'));
    const dropRun = await runScheduledReportsCron({
      gradeUrlFn: async () => makeAuditRecord({ overallScore: 56, scoringVersion: '3.0.0' }),
    });
    expect(dropRun.reportsSent).toBe(1);
    expect(dropRun.warningsSent).toBe(1);
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1].subject).toContain('Score Drop Alert -12 pts');
  });

  it('stops cleanly before 450 emails in any 24h window and leaves remaining sites queued', async () => {
    const db = createInMemorySupabaseMock();
    vi.stubGlobal('fetch', db.mockFetch);

    // Seed 445 sent logs inside last 24h
    const now = new Date('2026-12-25T08:00:00Z');
    for (let i = 0; i < DAILY_EMAIL_QUOTA_CAP; i++) {
      db.deliveryLogs.push({
        id: `log-${i}`,
        subscription_id: null,
        recipient_email: `u${i}@example.com`,
        email_type: 'report',
        period_key: 'daily:2026-12-25',
        status: 'sent',
        sent_at: new Date(now.getTime() - 60_000).toISOString(),
      });
    }

    db.subscriptions.push({
      id: 'sub-queued',
      email: 'queued@example.com',
      target_url: 'https://example.com',
      normalized_url: 'https://example.com',
      frequency: 'daily',
      status: 'active',
      confirm_token: null,
      unsubscribe_token: 'a'.repeat(64),
      confirmed_at: '2026-12-24T00:00:00.000Z',
      unsubscribed_at: null,
      next_run_at: '2026-12-25T00:00:00.000Z',
      last_run_at: null,
      last_sent_period: null,
      processing_until: null,
      baseline_score: null,
      baseline_scoring_version: null,
      last_score: null,
      last_scoring_version: null,
      created_at: '2026-12-24T00:00:00.000Z',
      updated_at: '2026-12-24T00:00:00.000Z',
    });

    const cron = await runScheduledReportsCron({
      now,
      gradeUrlFn: async () => makeAuditRecord(),
    });
    expect(cron.reportsSent).toBe(0);
    expect(cron.queuedByQuota).toBeGreaterThanOrEqual(1);
    expect(sentEmails).toHaveLength(0);
    // Subscription remains due for next run once rolling 24h window frees capacity
    expect(db.subscriptions[0].last_sent_period).toBeNull();
  });

  it('evaluates score drops strictly for >=10 points on matching scoring versions', () => {
    expect(
      evaluateScoreDrop({
        previousScore: 80,
        previousScoringVersion: '2.1.0',
        currentScore: 71,
        currentScoringVersion: '2.1.0',
      }).shouldWarn,
    ).toBe(false);

    expect(
      evaluateScoreDrop({
        previousScore: 80,
        previousScoringVersion: '2.1.0',
        currentScore: 70,
        currentScoringVersion: '2.1.0',
      }),
    ).toEqual({
      shouldWarn: true,
      previousScore: 80,
      currentScore: 70,
      drop: 10,
    });

    expect(
      evaluateScoreDrop({
        previousScore: 80,
        previousScoringVersion: '2.0.0',
        currentScore: 60,
        currentScoringVersion: '2.1.0',
      }).shouldWarn,
    ).toBe(false);
  });
});
