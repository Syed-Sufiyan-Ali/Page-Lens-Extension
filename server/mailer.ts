import nodemailer, { type Transporter } from 'nodemailer';
import { badGateway, scrubSensitiveErrorText } from './errors.ts';

export interface SendMailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  oneClickUnsubscribeUrl?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType: string;
  }>;
}

export type MailSenderFn = (mail: SendMailInput) => Promise<{ messageId: string }>;

let testMailSender: MailSenderFn | null = null;
let cachedTransporter: Transporter | null = null;
let cachedUser: string | null = null;

export function setTestMailSender(fn: MailSenderFn | null): void {
  testMailSender = fn;
}

function getGmailCredentials(): { user: string; pass: string } {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) {
    throw badGateway(
      'Gmail SMTP delivery is not configured (GMAIL_USER and GMAIL_APP_PASSWORD are required).',
      'MAILER_NOT_CONFIGURED',
    );
  }
  return { user, pass };
}

function getTransporter(): { transporter: Transporter; fromAddress: string } {
  const { user, pass } = getGmailCredentials();
  if (!cachedTransporter || cachedUser !== user) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });
    cachedUser = user;
  }
  return {
    transporter: cachedTransporter,
    fromAddress: `PageLens Monitor <${user}>`,
  };
}

export async function sendMail(input: SendMailInput): Promise<{ messageId: string }> {
  if (testMailSender) {
    return testMailSender(input);
  }

  const { transporter, fromAddress } = getTransporter();
  const headers: Record<string, string> = {};
  if (input.oneClickUnsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${input.oneClickUnsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      headers,
      attachments: input.attachments?.map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType,
      })),
    });
    return { messageId: info.messageId || 'sent' };
  } catch (err) {
    const msg = scrubSensitiveErrorText(err instanceof Error ? err.message : String(err));
    throw badGateway(`Unable to deliver email (${msg}).`, 'EMAIL_DELIVERY_FAILED');
  }
}
