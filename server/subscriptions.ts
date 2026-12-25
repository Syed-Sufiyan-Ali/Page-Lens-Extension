import crypto from 'node:crypto';
import net from 'node:net';
import { z } from 'zod';
import { normalizeAuditHistoryKey, normalizeUrlInput } from '../src/lib/urlUtils.ts';
import type { AuditRecord } from '../src/types/audit.ts';
import { executeGradePipeline } from './auditPipeline.ts';
import {
  buildActionLinks,
  buildConfirmEmail,
  buildReportEmail,
  buildScoreDropEmail,
  buildWelcomeEmail,
  getAppBaseUrl,
} from './emailTemplates.ts';
import { AppHttpError, badGateway, badRequest, notFound, scrubSensitiveErrorText, unauthorized } from './errors.ts';
import { sendMail } from './mailer.ts';
import { buildAuditReportPdfBuffer } from './reportPdf.ts';
import { isBlockedIp } from './security.ts';
import { parseOrThrow } from './validation.ts';

export type MonitoringFrequency = 'daily' | 'weekly';
export type SubscriptionStatus = 'pending' | 'active' | 'unsubscribed';
export type EmailDeliveryType = 'confirm' | 'welcome' | 'report' | 'score_drop';

export interface EmailSubscriptionRow {
  id: string;
  email: string;
  target_url: string;
  normalized_url: string;
  frequency: MonitoringFrequency;
  status: SubscriptionStatus;
  confirm_token: string | null;
  unsubscribe_token: string;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
  next_run_at: string | null;
  last_run_at: string | null;
  last_sent_period: string | null;
  processing_until: string | null;
  baseline_score: number | null;
  baseline_scoring_version: string | null;
  last_score: number | null;
  last_scoring_version: string | null;
  created_at: string;
  updated_at: string;
}

export const DAILY_EMAIL_QUOTA_CAP = 445; // Strictly stops before 450 emails in any 24h window
export const SCORE_DROP_THRESHOLD = 10;
const CRON_TIME_BUDGET_MS = 21_000;
const CRON_BATCH_LIMIT = 4;
const CRON_MAX_CONTINUATION_HOPS = 15;

export const subscribeRequestSchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    url: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return val;
        const trimmed = val.trim();
        if (!trimmed) return '';
        return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
      },
      z
        .string()
        .trim()
        .min(3, 'Enter a public website URL to monitor.')
        .max(2048)
        .refine(
          (val) => {
            const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
            if (!norm) return false;
            try {
              const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, '').toLowerCase();
              if (bareHost === 'localhost' || bareHost.endsWith('.localhost')) return false;
              if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
              return true;
            } catch {
              return false;
            }
          },
          { message: 'Must be a valid public http or https URL.' },
        ),
    ),
    frequency: z.enum(['daily', 'weekly']).default('weekly'),
  })
  .strict();

export const tokenActionSchema = z
  .object({
    token: z.string().trim().min(16, 'Invalid or missing verification token.').max(256),
  })
  .strict();

function requireSupabaseConfig(): { url: string; key: string } {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !key) {
    throw new AppHttpError(
      503,
      'Email monitoring requires Supabase to be configured (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).',
      'SUPABASE_REQUIRED',
    );
  }
  const candidate = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  let origin: string;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('bad protocol');
    }
    origin = parsed.origin;
  } catch {
    throw new AppHttpError(503, 'SUPABASE_URL is invalid.', 'SUPABASE_REQUIRED');
  }
  return { url: origin, key };
}

async function supabaseRest<T>(
  pathAndQuery: string,
  init: RequestInit = {},
): Promise<{ data: T; headers: Headers }> {
  const cfg = requireSupabaseConfig();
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
      Prefer: 'return=representation',
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw badGateway(
      `Subscription database error (${res.status}): ${scrubSensitiveErrorText(body).slice(0, 160)}`,
      'SUPABASE_ERROR',
    );
  }

  const text = await res.text();
  const data = text ? (JSON.parse(text) as T) : (undefined as T);
  return { data, headers: res.headers };
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function getPeriodKey(date: Date, frequency: MonitoringFrequency): string {
  const utcYear = date.getUTCFullYear();
  const utcMonth = String(date.getUTCMonth() + 1).padStart(2, '0');
  const utcDay = String(date.getUTCDate()).padStart(2, '0');
  if (frequency === 'daily') {
    return `daily:${utcYear}-${utcMonth}-${utcDay}`;
  }
  // ISO week calculation in UTC
  const target = new Date(Date.UTC(utcYear, date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `weekly:${target.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

export function computeNextRunAt(fromDate: Date, frequency: MonitoringFrequency): string {
  const next = new Date(
    Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate(), 0, 0, 0, 0),
  );
  next.setUTCDate(next.getUTCDate() + (frequency === 'daily' ? 1 : 7));
  return next.toISOString();
}

export function evaluateScoreDrop(params: {
  previousScore: number | null;
  previousScoringVersion: string | null;
  currentScore: number | null;
  currentScoringVersion: string;
}): { shouldWarn: boolean; previousScore?: number; currentScore?: number; drop?: number } {
  const { previousScore, previousScoringVersion, currentScore, currentScoringVersion } = params;
  if (
    typeof previousScore !== 'number' ||
    typeof currentScore !== 'number' ||
    !previousScoringVersion ||
    previousScoringVersion !== currentScoringVersion
  ) {
    return { shouldWarn: false };
  }
  const drop = previousScore - currentScore;
  if (drop >= SCORE_DROP_THRESHOLD) {
    return {
      shouldWarn: true,
      previousScore,
      currentScore,
      drop,
    };
  }
  return { shouldWarn: false };
}

export async function countSentEmailsLast24Hours(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const { data, headers } = await supabaseRest<Array<{ id: string }>>(
    `email_delivery_logs?select=id&status=eq.sent&sent_at=gte.${encodeURIComponent(cutoff)}`,
    {
      method: 'GET',
      headers: {
        Prefer: 'count=exact',
        Range: '0-0',
      },
    },
  );
  const contentRange = headers.get('content-range');
  if (contentRange) {
    const match = /\/(\d+)$/.exec(contentRange.trim());
    if (match) {
      return Number(match[1]);
    }
  }
  return Array.isArray(data) ? data.length : 0;
}

async function recordEmailDelivery(params: {
  subscriptionId: string | null;
  recipientEmail: string;
  emailType: EmailDeliveryType;
  periodKey?: string | null;
  status?: 'sent' | 'failed';
}): Promise<void> {
  await supabaseRest<unknown>('email_delivery_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      subscription_id: params.subscriptionId,
      recipient_email: params.recipientEmail,
      email_type: params.emailType,
      period_key: params.periodKey ?? null,
      status: params.status ?? 'sent',
      sent_at: new Date().toISOString(),
    }),
  });
}

async function hasSentReportForPeriod(subscriptionId: string, periodKey: string): Promise<boolean> {
  const { data } = await supabaseRest<Array<{ id: string }>>(
    `email_delivery_logs?select=id&subscription_id=eq.${encodeURIComponent(subscriptionId)}&email_type=eq.report&period_key=eq.${encodeURIComponent(periodKey)}&status=eq.sent&limit=1`,
    { method: 'GET' },
  );
  return Array.isArray(data) && data.length > 0;
}

export async function createOrRenewSubscription(rawInput: unknown): Promise<{
  status: 'pending_confirmation';
  email: string;
  targetUrl: string;
  frequency: MonitoringFrequency;
  message: string;
}> {
  const parsed = parseOrThrow(subscribeRequestSchema, rawInput);
  const email = parsed.email.toLowerCase();
  const targetUrl = parsed.url;
  const normalizedUrl = normalizeAuditHistoryKey(targetUrl) || targetUrl.toLowerCase();

  // Enforce 450/24h safety cap before sending confirmation email
  const sentLast24h = await countSentEmailsLast24Hours();
  if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
    throw new AppHttpError(
      429,
      'Daily email quota reached. Please try again in a few hours.',
      'EMAIL_QUOTA_REACHED',
    );
  }

  // Ensure APP_URL is configured before persisting/emailing
  getAppBaseUrl();

  const { data: existingRows } = await supabaseRest<EmailSubscriptionRow[]>(
    `email_subscriptions?select=*&email=eq.${encodeURIComponent(email)}&normalized_url=eq.${encodeURIComponent(normalizedUrl)}&limit=1`,
    { method: 'GET' },
  );

  const existing = Array.isArray(existingRows) ? existingRows[0] : undefined;
  const confirmToken = generateOpaqueToken();
  const unsubscribeToken = existing?.unsubscribe_token || generateOpaqueToken();
  const nowIso = new Date().toISOString();

  let subId: string;
  if (existing) {
    subId = existing.id;
    await supabaseRest<unknown>(
      `email_subscriptions?id=eq.${encodeURIComponent(existing.id)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          target_url: targetUrl,
          frequency: parsed.frequency,
          status: 'pending',
          confirm_token: confirmToken,
          unsubscribe_token: unsubscribeToken,
          unsubscribed_at: null,
          processing_until: null,
          updated_at: nowIso,
        }),
      },
    );
  } else {
    subId = crypto.randomUUID();
    await supabaseRest<unknown>('email_subscriptions', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: subId,
        email,
        target_url: targetUrl,
        normalized_url: normalizedUrl,
        frequency: parsed.frequency,
        status: 'pending',
        confirm_token: confirmToken,
        unsubscribe_token: unsubscribeToken,
        created_at: nowIso,
        updated_at: nowIso,
      }),
    });
  }

  const links = buildActionLinks({
    confirmToken,
    unsubscribeToken,
  });
  const mail = buildConfirmEmail({
    targetUrl,
    frequency: parsed.frequency,
    confirmPageUrl: links.confirmPageUrl!,
    unsubscribePageUrl: links.unsubscribePageUrl,
  });

  await sendMail({
    to: email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
  });

  await recordEmailDelivery({
    subscriptionId: subId,
    recipientEmail: email,
    emailType: 'confirm',
  });

  return {
    status: 'pending_confirmation',
    email,
    targetUrl,
    frequency: parsed.frequency,
    message: 'Confirmation email sent. Open the link in your inbox and click Confirm to start monitoring.',
  };
}

export async function confirmSubscriptionByToken(rawInput: unknown): Promise<{
  status: 'active';
  targetUrl: string;
  frequency: MonitoringFrequency;
  welcomeSent: boolean;
}> {
  const { token } = parseOrThrow(tokenActionSchema, rawInput);
  const { data: rows } = await supabaseRest<EmailSubscriptionRow[]>(
    `email_subscriptions?select=*&confirm_token=eq.${encodeURIComponent(token)}&limit=1`,
    { method: 'GET' },
  );

  const sub = Array.isArray(rows) ? rows[0] : undefined;
  if (!sub) {
    throw notFound('Confirmation link is invalid, expired, or already used.', 'INVALID_CONFIRM_TOKEN');
  }

  const nowIso = new Date().toISOString();
  await supabaseRest<unknown>(
    `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        status: 'active',
        confirm_token: null,
        confirmed_at: nowIso,
        next_run_at: sub.next_run_at || nowIso,
        processing_until: null,
        updated_at: nowIso,
      }),
    },
  );

  let welcomeSent = false;
  const sentLast24h = await countSentEmailsLast24Hours();
  if (sentLast24h < DAILY_EMAIL_QUOTA_CAP) {
    const links = buildActionLinks({ unsubscribeToken: sub.unsubscribe_token });
    const mail = buildWelcomeEmail({
      targetUrl: sub.target_url,
      frequency: sub.frequency,
      appUrl: links.appUrl,
      unsubscribePageUrl: links.unsubscribePageUrl,
    });
    await sendMail({
      to: sub.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
    });
    await recordEmailDelivery({
      subscriptionId: sub.id,
      recipientEmail: sub.email,
      emailType: 'welcome',
    });
    welcomeSent = true;
  }

  return {
    status: 'active',
    targetUrl: sub.target_url,
    frequency: sub.frequency,
    welcomeSent,
  };
}

export async function unsubscribeByToken(rawInput: unknown): Promise<{
  status: 'unsubscribed';
  targetUrl: string;
}> {
  const { token } = parseOrThrow(tokenActionSchema, rawInput);
  const { data: rows } = await supabaseRest<EmailSubscriptionRow[]>(
    `email_subscriptions?select=*&unsubscribe_token=eq.${encodeURIComponent(token)}&limit=1`,
    { method: 'GET' },
  );

  const sub = Array.isArray(rows) ? rows[0] : undefined;
  if (!sub) {
    throw notFound('Unsubscribe token is invalid.', 'INVALID_UNSUBSCRIBE_TOKEN');
  }

  if (sub.status !== 'unsubscribed') {
    const nowIso = new Date().toISOString();
    await supabaseRest<unknown>(
      `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          status: 'unsubscribed',
          confirm_token: null,
          unsubscribed_at: nowIso,
          next_run_at: null,
          processing_until: null,
          updated_at: nowIso,
        }),
      },
    );
  }

  return {
    status: 'unsubscribed',
    targetUrl: sub.target_url,
  };
}

export function assertValidCronSecret(authHeader: string | undefined): void {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    throw unauthorized('CRON_SECRET is not configured.', 'CRON_SECRET_MISSING');
  }
  const match = /^Bearer\s+(.+)$/i.exec((authHeader || '').trim());
  const provided = match ? match[1].trim() : '';
  if (!provided) {
    throw unauthorized('Missing Authorization Bearer token.', 'UNAUTHORIZED_CRON');
  }
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw unauthorized('Invalid cron authorization token.', 'UNAUTHORIZED_CRON');
  }
}

export interface CronRunResult {
  processed: number;
  reportsSent: number;
  warningsSent: number;
  skippedDuplicate: number;
  queuedByQuota: number;
  errors: number;
  hasMore: boolean;
  continuationDispatched: boolean;
  sentLast24h: number;
}

export async function runScheduledReportsCron(opts: {
  hop?: number;
  gradeUrlFn?: (url: string) => Promise<AuditRecord>;
  now?: Date;
} = {}): Promise<CronRunResult> {
  const startedAt = Date.now();
  const hop = Math.max(0, opts.hop ?? 0);
  const now = opts.now ?? new Date();
  const appUrl = getAppBaseUrl();

  const gradeUrl =
    opts.gradeUrlFn ??
    (async (targetUrl: string) => executeGradePipeline({ mode: 'url', url: targetUrl }, null));

  let sentLast24h = await countSentEmailsLast24Hours(now);
  let processed = 0;
  let reportsSent = 0;
  let warningsSent = 0;
  let skippedDuplicate = 0;
  let queuedByQuota = 0;
  let errors = 0;
  let hasMore = false;
  let continuationDispatched = false;

  const auditCache = new Map<string, AuditRecord>();

  while (Date.now() - startedAt < CRON_TIME_BUDGET_MS) {
    if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
      queuedByQuota += 1;
      break;
    }

    const nowIso = new Date().toISOString();
    const { data: dueRows } = await supabaseRest<EmailSubscriptionRow[]>(
      `email_subscriptions?select=*&status=eq.active&next_run_at=lte.${encodeURIComponent(nowIso)}&or=(processing_until.is.null,processing_until.lt.${encodeURIComponent(nowIso)})&order=next_run_at.asc&limit=${CRON_BATCH_LIMIT}`,
      { method: 'GET' },
    );

    if (!Array.isArray(dueRows) || dueRows.length === 0) {
      hasMore = false;
      break;
    }

    for (const sub of dueRows) {
      if (Date.now() - startedAt >= CRON_TIME_BUDGET_MS) {
        hasMore = true;
        break;
      }
      if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
        queuedByQuota += 1;
        hasMore = true;
        break;
      }

      // Lease lock for 90s to prevent concurrent cron runners from picking up the same row
      const lockUntil = new Date(Date.now() + 90_000).toISOString();
      await supabaseRest<unknown>(
        `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ processing_until: lockUntil }),
        },
      );

      processed += 1;
      const periodKey = getPeriodKey(now, sub.frequency);
      const nextRunAt = computeNextRunAt(now, sub.frequency);

      try {
        // Never send the same report twice for the same period
        const alreadySent =
          sub.last_sent_period === periodKey || (await hasSentReportForPeriod(sub.id, periodKey));
        if (alreadySent) {
          skippedDuplicate += 1;
          await supabaseRest<unknown>(
            `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
            {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({
                next_run_at: nextRunAt,
                processing_until: null,
                updated_at: new Date().toISOString(),
              }),
            },
          );
          continue;
        }

        let audit = auditCache.get(sub.normalized_url);
        if (!audit) {
          audit = await gradeUrl(sub.target_url);
          auditCache.set(sub.normalized_url, audit);
        }

        const isBaseline = sub.baseline_score === null || sub.last_score === null;
        const dropEval = evaluateScoreDrop({
          previousScore: sub.last_score,
          previousScoringVersion: sub.last_scoring_version,
          currentScore: audit.overallScore,
          currentScoringVersion: audit.scoringVersion,
        });

        const links = buildActionLinks({ unsubscribeToken: sub.unsubscribe_token });
        const pdfBuffer = buildAuditReportPdfBuffer(
          audit,
          dropEval.shouldWarn
            ? {
                previousScore: dropEval.previousScore!,
                currentScore: dropEval.currentScore!,
                drop: dropEval.drop!,
              }
            : undefined,
        );

        const reportMail = buildReportEmail({
          audit,
          frequency: sub.frequency,
          isBaseline,
          previousScore:
            sub.last_scoring_version === audit.scoringVersion ? sub.last_score : null,
          appUrl,
          unsubscribePageUrl: links.unsubscribePageUrl,
        });

        await sendMail({
          to: sub.email,
          subject: reportMail.subject,
          html: reportMail.html,
          text: reportMail.text,
          oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
          attachments: [
            {
              filename: `pagelens-report-${periodKey.replace(':', '-')}.pdf`,
              content: pdfBuffer,
              contentType: 'application/pdf',
            },
          ],
        });

        await recordEmailDelivery({
          subscriptionId: sub.id,
          recipientEmail: sub.email,
          emailType: 'report',
          periodKey,
        });
        sentLast24h += 1;
        reportsSent += 1;

        if (dropEval.shouldWarn && sentLast24h < DAILY_EMAIL_QUOTA_CAP) {
          const dropMail = buildScoreDropEmail({
            audit,
            previousScore: dropEval.previousScore!,
            currentScore: dropEval.currentScore!,
            drop: dropEval.drop!,
            appUrl,
            unsubscribePageUrl: links.unsubscribePageUrl,
          });
          await sendMail({
            to: sub.email,
            subject: dropMail.subject,
            html: dropMail.html,
            text: dropMail.text,
            oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
          });
          await recordEmailDelivery({
            subscriptionId: sub.id,
            recipientEmail: sub.email,
            emailType: 'score_drop',
            periodKey,
          });
          sentLast24h += 1;
          warningsSent += 1;
        }

        const updatedAt = new Date().toISOString();
        await supabaseRest<unknown>(
          `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              baseline_score: isBaseline ? audit.overallScore : sub.baseline_score,
              baseline_scoring_version: isBaseline
                ? audit.scoringVersion
                : sub.baseline_scoring_version,
              last_score: audit.overallScore,
              last_scoring_version: audit.scoringVersion,
              last_run_at: updatedAt,
              last_sent_period: periodKey,
              next_run_at: nextRunAt,
              processing_until: null,
              updated_at: updatedAt,
            }),
          },
        );
      } catch (err) {
        errors += 1;
        const code = err instanceof AppHttpError ? err.code : 'CRON_ITEM_ERROR';
        console.warn(
          `[cron/reports] Subscription ${sub.id} failed (${code}):`,
          scrubSensitiveErrorText(err instanceof Error ? err.message : String(err)),
        );
        // For non-scorable pages (SPA shell / blank), advance next_run_at so they don't block the queue
        const advanceOnUnscorable =
          err instanceof AppHttpError &&
          (err.code === 'NEEDS_RENDERING' || err.code === 'INSUFFICIENT_CONTENT');
        await supabaseRest<unknown>(
          `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              ...(advanceOnUnscorable ? { next_run_at: nextRunAt } : {}),
              processing_until: null,
              updated_at: new Date().toISOString(),
            }),
          },
        ).catch(() => {});
      }
    }

    if (hasMore) {
      break;
    }
  }

  // Trigger safe self-continuation if time budget ran out while eligible work and quota remain
  if (hasMore && sentLast24h < DAILY_EMAIL_QUOTA_CAP && hop < CRON_MAX_CONTINUATION_HOPS) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (cronSecret) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1500);
      try {
        await fetch(`${appUrl}/api/cron/reports?hop=${hop + 1}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cronSecret}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        });
        continuationDispatched = true;
      } catch {
        // Dispatch fire-and-forget; next scheduled run or worker continues cleanly
        continuationDispatched = true;
      } finally {
        clearTimeout(t);
      }
    }
  }

  return {
    processed,
    reportsSent,
    warningsSent,
    skippedDuplicate,
    queuedByQuota,
    errors,
    hasMore,
    continuationDispatched,
    sentLast24h,
  };
}
