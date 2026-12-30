/**
 * Transactional email delivery (account verification, password reset).
 *
 * Sends directly through Resend's HTTP API using the deployment's
 * RESEND_API_KEY / RESEND_FROM. Delivery to arbitrary customer inboxes
 * requires a verified sender domain in Resend (RESEND_FROM set to an address
 * on that domain). Until that is configured, verification is auto-completed
 * and password reset links are logged server-side only in non-production.
 */
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

export function emailSender(): string {
  return env('RESEND_FROM') ?? 'THREADGLASS <onboarding@resend.dev>';
}

/**
 * True when the deployment can actually deliver transactional mail to
 * arbitrary users (API key + a verified, non-test sender address).
 */
export function canDeliverToUsers(): boolean {
  if (!env('RESEND_API_KEY')) return false;
  const from = emailSender();
  const addressMatch = from.match(/<([^>]+)>/);
  const address = (addressMatch ? addressMatch[1] : from).trim().toLowerCase();
  return Boolean(address) && !address.endsWith('@resend.dev');
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SendEmailResult {
  sent: boolean;
  error?: string;
}

export async function sendTransactionalEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const apiKey = env('RESEND_API_KEY');
  if (!apiKey) return { sent: false, error: 'email_not_configured' };
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: emailSender(),
        to: [input.to],
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return { sent: false, error: `resend_http_${response.status}: ${body.slice(0, 200)}` };
    }
    return { sent: true };
  } catch (error) {
    return {
      sent: false,
      error: error instanceof Error ? error.message : 'email_send_failed',
    };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildVerificationEmail(link: string, displayName: string): { subject: string; text: string; html: string } {
  const safeLink = escapeHtml(link);
  return {
    subject: 'Verify your THREADGLASS email address',
    text: `Hello ${displayName || 'there'},\n\nConfirm your email address to activate cloud workspaces, billing and audit features:\n${link}\n\nThis link expires in 24 hours. If you did not create this account, ignore this email.`,
    html: `<p>Hello ${escapeHtml(displayName || 'there')},</p><p>Confirm your email address to activate cloud workspaces, billing and audit features:</p><p><a href="${safeLink}">Verify my email</a></p><p>This link expires in 24 hours. If you did not create this account, ignore this email.</p>`,
  };
}

export function buildPasswordResetEmail(link: string, displayName: string): { subject: string; text: string; html: string } {
  const safeLink = escapeHtml(link);
  return {
    subject: 'Reset your THREADGLASS password',
    text: `Hello ${displayName || 'there'},\n\nReset your password using this link (valid for 60 minutes):\n${link}\n\nIf you did not request a password reset, you can ignore this email.`,
    html: `<p>Hello ${escapeHtml(displayName || 'there')},</p><p>Reset your password using the link below (valid for 60 minutes):</p><p><a href="${safeLink}">Reset my password</a></p><p>If you did not request a password reset, you can ignore this email.</p>`,
  };
}
