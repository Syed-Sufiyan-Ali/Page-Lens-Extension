import type { AuditRecord, PillarId } from '../src/types/audit.ts';
import { badGateway } from './errors.ts';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getAppBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (!raw) {
    throw badGateway(
      'APP_URL is not configured on the server; cannot generate email action links.',
      'APP_URL_MISSING',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw badGateway('APP_URL is not a valid URL.', 'APP_URL_INVALID');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badGateway('APP_URL must use http or https.', 'APP_URL_INVALID');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

export function buildActionLinks(params: {
  confirmToken?: string | null;
  unsubscribeToken: string;
}): {
  appUrl: string;
  confirmPageUrl?: string;
  unsubscribePageUrl: string;
  oneClickUnsubscribeUrl: string;
} {
  const appUrl = getAppBaseUrl();
  return {
    appUrl,
    ...(params.confirmToken
      ? {
          confirmPageUrl: `${appUrl}/?view=subscribe&action=confirm&token=${encodeURIComponent(params.confirmToken)}`,
        }
      : {}),
    unsubscribePageUrl: `${appUrl}/?view=subscribe&action=unsubscribe&token=${encodeURIComponent(params.unsubscribeToken)}`,
    oneClickUnsubscribeUrl: `${appUrl}/api/subscriptions/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`,
  };
}

function wrapEmailLayout(params: {
  heading: string;
  preheader: string;
  bodyHtml: string;
  unsubscribePageUrl: string;
  accentBg?: string;
}): string {
  const bg = params.accentBg || '#521B29';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background:#F3EDE2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#241016;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFF9F0;border:1px solid #DDD0C2;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="background:${bg};padding:20px 24px;color:#FFF9F0;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">PageLens Monitoring</div>
        <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;font-weight:700;color:#FFF9F0;">${escapeHtml(params.heading)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:1.6;color:#241016;">
        ${params.bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 24px;background:#EAE1D3;border-top:1px solid #DDD0C2;font-size:12px;color:#5A3F47;">
        You are receiving this email because you requested PageLens monitoring alerts.
        <a href="${escapeHtml(params.unsubscribePageUrl)}" style="color:#521B29;font-weight:600;">Unsubscribe anytime</a>.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildConfirmEmail(params: {
  targetUrl: string;
  frequency: 'daily' | 'weekly';
  confirmPageUrl: string;
  unsubscribePageUrl: string;
}): { subject: string; html: string; text: string } {
  const safeUrl = escapeHtml(params.targetUrl);
  const safeConfirm = escapeHtml(params.confirmPageUrl);
  const subject = `Confirm your ${params.frequency} PageLens monitoring for ${params.targetUrl}`;

  const bodyHtml = `
    <p style="margin-top:0;">Please confirm that you want to receive <strong>${params.frequency}</strong> PageLens PDF audit reports and score-drop warnings for:</p>
    <p style="padding:10px 14px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:8px;font-family:monospace;font-size:13px;word-break:break-all;">${safeUrl}</p>
    <p style="margin:22px 0;">
      <a href="${safeConfirm}" style="display:inline-block;padding:12px 20px;background:#521B29;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Review &amp; Confirm Subscription</a>
    </p>
    <p style="font-size:12px;color:#5A3F47;">No reports will be sent until you open this link and click Confirm. If you did not request monitoring, you can safely ignore this message.</p>
  `;

  const text = [
    `Confirm your ${params.frequency} PageLens monitoring for ${params.targetUrl}`,
    '',
    `Open this page and click Confirm to activate alerts:`,
    params.confirmPageUrl,
    '',
    `No reports will be sent until you confirm.`,
    `Unsubscribe: ${params.unsubscribePageUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapEmailLayout({
      heading: 'Confirm your PageLens subscription',
      preheader: `Confirm ${params.frequency} audit monitoring for ${params.targetUrl}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl,
    }),
    text,
  };
}

export function buildWelcomeEmail(params: {
  targetUrl: string;
  frequency: 'daily' | 'weekly';
  appUrl: string;
  unsubscribePageUrl: string;
}): { subject: string; html: string; text: string } {
  const safeUrl = escapeHtml(params.targetUrl);
  const subject = `PageLens monitoring active (${params.frequency}) — ${params.targetUrl}`;

  const bodyHtml = `
    <p style="margin-top:0;">Your <strong>${params.frequency}</strong> website monitoring is now confirmed for:</p>
    <p style="padding:10px 14px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:8px;font-family:monospace;font-size:13px;word-break:break-all;">${safeUrl}</p>
    <ul style="padding-left:18px;color:#4A2530;">
      <li>Your first scheduled audit establishes your baseline score.</li>
      <li>Each ${params.frequency} run includes a full 5-pillar PDF report attached to your email.</li>
      <li>If your overall score drops by <strong>10 or more points</strong> under the same scoring version, we send an immediate warning email.</li>
    </ul>
    <p style="margin:20px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#762B3C;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Open PageLens Workbench</a>
    </p>
  `;

  const text = [
    `PageLens ${params.frequency} monitoring is now active for ${params.targetUrl}.`,
    `Your first audit sets the baseline. Each ${params.frequency} report includes a PDF, and drops of 10+ points trigger a warning.`,
    `Open PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapEmailLayout({
      heading: 'Monitoring is now active',
      preheader: `${params.frequency} reports and score-drop alerts enabled`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl,
    }),
    text,
  };
}

export function buildReportEmail(params: {
  audit: AuditRecord;
  frequency: 'daily' | 'weekly';
  isBaseline: boolean;
  previousScore?: number | null;
  appUrl: string;
  unsubscribePageUrl: string;
}): { subject: string; html: string; text: string } {
  const { audit } = params;
  const target = audit.targetUrl || audit.title;
  const scoreDisplay = audit.overallScore === null ? 'N/A' : `${audit.overallScore}/100 (${audit.overallGrade})`;
  const subject = `[PageLens ${params.frequency === 'daily' ? 'Daily' : 'Weekly'}] ${target} — Score ${scoreDisplay}`;

  const pillarIds: PillarId[] = ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'];
  const pillarRowsHtml = pillarIds
    .map((id) => {
      const p = audit.pillars[id];
      const val = p.score === null ? 'N/A' : `${p.score}/100 (${p.grade})`;
      return `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #EAE1D3;font-weight:600;">${escapeHtml(p.name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EAE1D3;text-align:right;font-family:monospace;">${escapeHtml(val)}</td>
      </tr>`;
    })
    .join('');

  const deltaLine = params.isBaseline
    ? 'Baseline scan recorded for future comparisons.'
    : typeof params.previousScore === 'number' && typeof audit.overallScore === 'number'
      ? `Change vs previous scan: ${audit.overallScore - params.previousScore >= 0 ? '+' : ''}${audit.overallScore - params.previousScore} pts.`
      : '';

  const fallbackHtml =
    audit.commentarySource === 'fallback'
      ? `<p style="padding:10px 12px;background:#FFF4E5;border:1px solid #E5A93C;border-radius:8px;font-size:12px;color:#6E4108;">AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.</p>`
      : '';

  const bodyHtml = `
    <p style="margin-top:0;">Here is your scheduled <strong>${params.frequency}</strong> audit for <strong>${escapeHtml(target)}</strong> (Rubric v${escapeHtml(audit.scoringVersion)}).</p>
    <div style="padding:14px 16px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:10px;margin:14px 0;">
      <div style="font-size:12px;color:#5A3F47;">Overall Score</div>
      <div style="font-size:26px;font-weight:700;color:#521B29;">${escapeHtml(scoreDisplay)}</div>
      ${deltaLine ? `<div style="font-size:12px;color:#4A2530;margin-top:4px;">${escapeHtml(deltaLine)}</div>` : ''}
    </div>
    ${fallbackHtml}
    <p>${escapeHtml(audit.executiveSummary)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:14px 0;font-size:13px;">
      ${pillarRowsHtml}
    </table>
    <p style="font-size:12px;color:#5A3F47;">Your full PDF report is attached to this email.</p>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#521B29;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Run Live Check in PageLens</a>
    </p>
  `;

  const text = [
    `PageLens ${params.frequency} report for ${target}`,
    `Overall Score: ${scoreDisplay} (Rubric v${audit.scoringVersion})`,
    deltaLine,
    '',
    audit.executiveSummary,
    '',
    ...pillarIds.map((id) => {
      const p = audit.pillars[id];
      return `- ${p.name}: ${p.score === null ? 'N/A' : `${p.score}/100 (${p.grade})`}`;
    }),
    '',
    `Full PDF report attached.`,
    `Open PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    subject,
    html: wrapEmailLayout({
      heading: `Score ${scoreDisplay} — ${audit.title || target}`,
      preheader: `${params.frequency} PageLens PDF report for ${target}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl,
    }),
    text,
  };
}

export function buildScoreDropEmail(params: {
  audit: AuditRecord;
  previousScore: number;
  currentScore: number;
  drop: number;
  appUrl: string;
  unsubscribePageUrl: string;
}): { subject: string; html: string; text: string } {
  const target = params.audit.targetUrl || params.audit.title;
  const subject = `[Score Drop Alert -${params.drop} pts] ${target} fell from ${params.previousScore} to ${params.currentScore}`;

  const topWins = (params.audit.quickWins || []).slice(0, 4);
  const winsHtml = topWins.length
    ? `<ul style="padding-left:18px;color:#4A2530;">${topWins.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
    : '';

  const bodyHtml = `
    <p style="margin-top:0;">PageLens detected a score drop of <strong>${params.drop} points</strong> for <strong>${escapeHtml(target)}</strong> under Rubric v${escapeHtml(params.audit.scoringVersion)}:</p>
    <div style="padding:14px 16px;background:#FFF1F2;border:1px solid #FECDD3;border-radius:10px;margin:14px 0;">
      <div style="font-size:13px;color:#9F1239;font-weight:700;">Score fell ${params.previousScore} &rarr; ${params.currentScore} (-${params.drop} pts)</div>
    </div>
    ${topWins.length ? `<div style="font-weight:600;margin-bottom:6px;">Top recommended fixes:</div>${winsHtml}` : ''}
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#9F1239;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Inspect Issues in PageLens</a>
    </p>
  `;

  const text = [
    `SCORE DROP ALERT: ${target}`,
    `Overall score fell ${params.drop} points (${params.previousScore} -> ${params.currentScore}) on Rubric v${params.audit.scoringVersion}.`,
    '',
    ...(topWins.length ? ['Top recommendations:', ...topWins.map((w, i) => `${i + 1}. ${w}`), ''] : []),
    `Inspect in PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapEmailLayout({
      heading: `Score Drop Warning (-${params.drop} pts)`,
      preheader: `${target} dropped from ${params.previousScore} to ${params.currentScore}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl,
      accentBg: '#9F1239',
    }),
    text,
  };
}
