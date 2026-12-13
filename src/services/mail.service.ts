import { fetchJson } from '../lib/http';
import { logger } from '../lib/logger';
import type { AppConfig } from '../env';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** Marketing mail is routed to SendPulse, transactional mail to Mailrelay. */
  marketing?: boolean;
}

export interface SentMail extends MailMessage {
  sentAt: Date;
}

/**
 * In-memory transport for tests (`MAIL_PROVIDER=memory`). It is the only way to
 * read a generated OTP, because the code itself is never logged.
 */
const outbox: SentMail[] = [];

export function mailbox(): SentMail[] {
  return outbox;
}

export function clearMailbox(): void {
  outbox.length = 0;
}

/**
 * Transactional email goes through Mailrelay; marketing email through SendPulse.
 * Without credentials every message is logged (development), never silently dropped.
 */
export async function sendMail(config: AppConfig, message: MailMessage): Promise<void> {
  if (message.marketing) {
    if (config.mail.provider === 'sendpulse') return sendViaSendPulse(config, message);
    logger.info('mail.marketing.skipped', { to: maskEmail(message.to), subject: message.subject });
    return;
  }
  if (config.mail.provider === 'mailrelay') return sendViaMailrelay(config, message);
  if (config.mail.provider === 'memory') {
    outbox.push({ ...message, sentAt: new Date() });
    return;
  }
  // The body (and therefore any OTP) is printed only when development explicitly
  // opts in with MAIL_DEBUG_BODY=true; production refuses the console provider.
  logger.info('mail.console', {
    to: maskEmail(message.to),
    subject: message.subject,
    text: config.environment === 'development' && config.mail.debugBody ? message.text : undefined,
  });
}

async function sendViaMailrelay(config: AppConfig, message: MailMessage): Promise<void> {
  const token = config.mail.mailrelay.token;
  if (!token) {
    logger.warn('mail.mailrelay.missing_token', { subject: message.subject });
    return;
  }
  const from = parseFrom(config.mail.from);
  try {
    const response = await fetchJson(config.mail.mailrelay.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AUTH-TOKEN': token },
      body: JSON.stringify({
        emails: [
          {
            subject: message.subject,
            html: `<p>${escapeHtml(message.text).replace(/\n/g, '<br>')}</p>`,
            text: message.text,
            from,
            to: [{ email: message.to }],
          },
        ],
      }),
      timeoutMs: config.mail.timeoutMs,
    });
    if (response.status < 200 || response.status >= 300) {
      logger.error('mail.mailrelay.failed', { status: response.status, subject: message.subject });
    }
  } catch {
    // A timeout or network failure must never hold up sign-in, and the log
    // carries no message body, token, OTP or magic link.
    logger.error('mail.mailrelay.failed', { status: 0, reason: 'timeout_or_network', subject: message.subject });
  }
}

let sendPulseToken: { value: string; expiresAt: number } | undefined;

async function sendViaSendPulse(config: AppConfig, message: MailMessage): Promise<void> {
  const { clientId, clientSecret } = config.mail.sendpulse;
  if (!clientId || !clientSecret) {
    logger.warn('mail.sendpulse.missing_credentials', { subject: message.subject });
    return;
  }
  if (!sendPulseToken || sendPulseToken.expiresAt < Date.now()) {
    const tokenResponse = await fetch('https://api.sendpulse.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    });
    if (!tokenResponse.ok) {
      logger.error('mail.sendpulse.token_failed', { status: tokenResponse.status });
      return;
    }
    const payload = (await tokenResponse.json()) as { access_token?: string; expires_in?: number };
    if (!payload.access_token) return;
    sendPulseToken = { value: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 900 };
  }

  const from = parseFrom(config.mail.from);
  const response = await fetch('https://api.sendpulse.com/smtp/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sendPulseToken.value}` },
    body: JSON.stringify({
      email: {
        subject: message.subject,
        text: message.text,
        html: `<p>${escapeHtml(message.text).replace(/\n/g, '<br>')}</p>`,
        from,
        to: [{ email: message.to }],
      },
    }),
  });
  if (!response.ok) logger.error('mail.sendpulse.failed', { status: response.status, subject: message.subject });
}

function parseFrom(value: string): { name: string; email: string } {
  const match = /^(.*)<(.+)>$/.exec(value);
  return match ? { name: match[1]!.trim(), email: match[2]!.trim() } : { name: '', email: value };
}

function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
