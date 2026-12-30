import { createHash } from 'node:crypto';
import type { StoreDb } from './store.ts';
import { parsePositiveIntEnv } from './httpSecurity.ts';

let sharedEmailDb: StoreDb | null = null;

/** Enables the shared store-backed email queue when the database is configured. */
export function configureSharedEmailQueue(db: StoreDb | null): void {
  sharedEmailDb = db;
}

export type EmailEventType =
  | 'integration_import'
  | 'ai_analyst_failure'
  | 'admin_action'
  | 'billing_event'
  | 'notifier_retry';

export type EmailEventStatus = 'pending' | 'sent' | 'failed';

export interface EmailEvent {
  id: string;
  type: EmailEventType;
  createdAt: string;
  summary: string;
  recipient: string | null;
  correlationId?: string | null;
  status: EmailEventStatus;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  sentAt: string | null;
}

export interface EmailNotifierStatus {
  configured: boolean;
  misconfiguredReason: string | null;
  paused: boolean;
  events: { pending: number; sent: number; failed: number };
  recent: EmailEvent[];
  lastSendAt: string | null;
  lastSendOk: boolean | null;
  sendsInWindow: number;
  maxPerHour: number;
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

function readEnv(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export interface EmailNotifier {
  enqueue(
    type: EmailEventType,
    summary: string,
    recipient?: string | null,
    correlationId?: string | null,
  ): EmailEvent;
  start(): void;
  stop(): void;
  flushOnce(): Promise<{ attempted: number; sent: number; failed: number; skipped: number }>;
  resend(eventIds?: string[]): Promise<{ queued: string[]; attempted: number; paused: boolean }>;
  pause(): boolean;
  resume(): boolean;
  status(): EmailNotifierStatus;
}

export function createEmailNotifier(): EmailNotifier {
  const events: EmailEvent[] = [];
  const sendTimes: number[] = [];
  let paused = false;
  let flushing = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastSendAt: string | null = null;
  let lastSendOk: boolean | null = null;

  const from = readEnv('RESEND_FROM') ?? 'THREADGLASS <onboarding@resend.dev>';
  const tickMs = parsePositiveIntEnv('EMAIL_TICK_MS', 30_000, { min: 1000, max: 3_600_000 });
  const maxPerHour = parsePositiveIntEnv('EMAIL_MAX_PER_HOUR', 10, { min: 1, max: 1000 });
  const maxAttempts = parsePositiveIntEnv('EMAIL_MAX_ATTEMPTS', 3, { min: 1, max: 20 });
  const sendTimeoutMs = parsePositiveIntEnv('EMAIL_SEND_TIMEOUT_MS', 10_000, { min: 1000, max: 60_000 });
  const batchCap = 5;

  const apiKey = (): string | undefined => readEnv('RESEND_API_KEY');
  const defaultRecipient = (): string | undefined => readEnv('EMAIL_TO');

  const misconfiguredReason = (): string | null => {
    if (!apiKey()) return 'RESEND_API_KEY is not configured.';
    if (!defaultRecipient()) return 'EMAIL_TO (notification recipient) is not configured.';
    return null;
  };

  function pruneSendWindow(now: number): void {
    while (sendTimes.length > 0 && sendTimes[0] <= now - 3_600_000) sendTimes.shift();
  }

  function truncate(text: string, max = 200): string {
    return text.length > max ? `${text.slice(0, max)}\u2026` : text;
  }

  function isoNow(): string {
    return new Date().toISOString();
  }

  function humanTime(iso: string): string {
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return iso;
      return new Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      }).format(dt);
    } catch {
      return iso;
    }
  }

  async function sendOne(event: EmailEvent): Promise<boolean> {
    const recipient = event.recipient ?? defaultRecipient() ?? '';
    if (!recipient) return false;
    const subject = `THREADGLASS ${event.type.replace(/_/g, ' ')} event ${event.id}`;
    const html = [
      '<html><body style="font-family:sans-serif">',
      `<p><strong>THREADGLASS security event: ${escapeHtml(event.type)}</strong></p>`,
      `<p>${escapeHtml(truncate(event.summary, 2000))}</p>`,
      `<p>Event id: ${escapeHtml(event.id)}<br/>Recorded at (UTC): ${escapeHtml(humanTime(event.createdAt))}</p>`,
      '<p>This is an automated security notification. Do not reply.</p>',
      '</body></html>',
    ].join('\n');
    const body = { from, to: recipient, subject, html };
    try {
      const res = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(sendTimeoutMs),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(
          `Resend API responded ${res.status}${detail ? `: ${truncate(detail, 160)}` : ''}`,
        );
      }
      await res.json().catch(() => undefined);
      return true;
    } catch (err) {
      event.lastError = err instanceof Error ? truncate(err.message, 200) : String(err);
      return false;
    }
  }

  async function reserveSharedSend(db: StoreDb, now: number): Promise<boolean> {
    const ref = db.collection('emailState').doc('budget');
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() : undefined;
      let windowStart = typeof data?.windowStart === 'number' ? data.windowStart : 0;
      let count = typeof data?.count === 'number' ? data.count : 0;
      if (now - windowStart >= 3_600_000) {
        windowStart = now;
        count = 0;
      }
      if (count >= maxPerHour) return false;
      count += 1;
      await tx.set(ref, { windowStart, count, updatedAt: now });
      return true;
    });
  }

  async function sharedFlushOnce() {
    const db = sharedEmailDb;
    const result = { attempted: 0, sent: 0, failed: 0, skipped: 0 };
    if (!db || flushing) return result;
    flushing = true;
    try {
      // F14: only a missing API key blocks delivery outright; a missing ops
      // fallback recipient must not block customer-addressed billing mail.
      const reason = apiKey() ? null : 'RESEND_API_KEY is not configured.';
      const controlSnap = await db.collection('emailState').doc('control').get();
      const sharedPaused = paused || controlSnap.data()?.paused === true;
      if (sharedPaused) {
        const pending = await db.collection('emailEvents').where('status', '==', 'pending').limit(50).get();
        result.skipped = pending.size;
        return result;
      }
      const pendingSnap = await db
        .collection('emailEvents')
        .where('status', '==', 'pending')
        .limit(25)
        .get();
      const docs = pendingSnap.docs
        .slice()
        .sort((a, b) => Number(a.data()?.createdAtMs ?? 0) - Number(b.data()?.createdAtMs ?? 0))
        .slice(0, batchCap);
      for (const docSnap of docs) {
        const ref = docSnap.ref;
        const eventId = docSnap.id;
        if (reason) {
          await ref.update({ lastError: reason, lastAttemptAt: isoNow() });
          result.skipped += 1;
          continue;
        }
        if (!(await reserveSharedSend(db, Date.now()))) {
          result.skipped += docs.length - result.attempted;
          break;
        }
        const current = await ref.get();
        const data = current.data();
        if (!current.exists || data?.status !== 'pending') continue;
        const attempts = Number(data.attempts ?? 0) + 1;
        const event: EmailEvent = {
          id: eventId,
          type: (data.type ?? 'admin_action') as EmailEventType,
          createdAt: String(data.createdAt ?? isoNow()),
          summary: String(data.summary ?? ''),
          recipient: typeof data.recipient === 'string' ? data.recipient : null,
          status: 'pending',
          attempts,
          lastError: null,
          lastAttemptAt: isoNow(),
          sentAt: null,
        };
        await ref.update({ status: 'sending', attempts, lastAttemptAt: event.lastAttemptAt });
        result.attempted += 1;
        const ok = await sendOne(event);
        if (ok) {
          const sentAt = isoNow();
          await ref.update({
            status: 'sent',
            attempts,
            sentAt,
            lastSendAt: sentAt,
            lastError: null,
          });
          lastSendAt = sentAt;
          lastSendOk = true;
          result.sent += 1;
        } else {
          const failedFinal = attempts >= maxAttempts;
          await ref.update({
            status: failedFinal ? 'failed' : 'pending',
            attempts,
            lastError: event.lastError,
            sentAt: null,
          });
          if (failedFinal) result.failed += 1;
          else result.skipped += 1;
        }
      }
      return result;
    } finally {
      flushing = false;
    }
  }

  async function flushOnce() {
    if (sharedEmailDb) return sharedFlushOnce();
    let attempted = 0;
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    if (paused) {
      skipped = events.filter((e) => e.status === 'pending').length;
      return { attempted, sent, failed, skipped };
    }
    if (flushing) {
      skipped = events.filter((e) => e.status === 'pending').length;
      return { attempted, sent, failed, skipped };
    }
    flushing = true;
    try {
      // F14: only a missing API key blocks delivery outright; a missing ops
      // fallback recipient must not block customer-addressed billing mail.
      const reason = apiKey() ? null : 'RESEND_API_KEY is not configured.';
      const pending = events.filter((e) => e.status === 'pending');
      const pendingTotal = pending.length;
      for (const event of pending.slice(0, batchCap)) {
        if (paused) {
          skipped += pending.filter((e) => e.status === 'pending').length;
          break;
        }
        if (reason) {
          event.lastError = reason;
          event.lastAttemptAt = isoNow();
          skipped += 1;
          continue;
        }
        const now = Date.now();
        pruneSendWindow(now);
        if (sendTimes.length >= maxPerHour) {
          skipped += pendingTotal - attempted;
          break;
        }
        event.attempts += 1;
        event.lastAttemptAt = isoNow();
        // Reserve an hourly send slot per attempt so failing upstream requests
        // cannot bypass the send budget with unthrottled retries.
        sendTimes.push(now);
        const ok = await sendOne(event);
        attempted += 1;
        if (ok) {
          event.status = 'sent';
          event.sentAt = isoNow();
          event.lastError = null;
          lastSendAt = isoNow();
          lastSendOk = true;
          sent += 1;
        } else {
          lastSendAt = isoNow();
          lastSendOk = false;
          if (event.attempts >= maxAttempts) event.status = 'failed';
          failed += 1;
        }
      }
      skipped += Math.max(0, pendingTotal - attempted - skipped);
      return { attempted, sent, failed, skipped };
    } finally {
      flushing = false;
    }
  }

  return {
    enqueue(type, summary, recipient, correlationId) {
      const event: EmailEvent = {
        id: `evt-${createHash('sha256')
          .update(`${type}:${summary}:${isoNow()}:${Math.random()}`)
          .digest('hex')
          .slice(0, 16)}`,
        type,
        createdAt: isoNow(),
        summary: truncate(summary, 2000),
        recipient: recipient ?? null,
        correlationId: correlationId ?? null,
        status: 'pending',
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        sentAt: null,
      };
      events.push(event);
      if (events.length > 500) events.splice(0, events.length - 500);
      if (sharedEmailDb) {
        // Multi-instance queue: persist the event so any instance can deliver it.
        void sharedEmailDb
          .collection('emailEvents')
          .doc(event.id)
          .set({ ...event, createdAtMs: Date.now() })
          .catch((err) => console.warn('[tg-email-queue-write]', err instanceof Error ? err.message : String(err)));
      }
      return event;
    },
    start() {
      if (timer) return;
      timer = setInterval(() => {
        flushOnce().catch(() => undefined);
      }, tickMs);
      if (typeof (timer as { unref?: () => void }).unref === 'function') {
        (timer as { unref: () => void }).unref();
      }
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    async flushOnce() {
      return flushOnce();
    },
    async resend(eventIds) {
      if (sharedEmailDb) {
        const snap = await sharedEmailDb.collection('emailEvents').limit(100).get();
        const queued: string[] = [];
        for (const docSnap of snap.docs) {
          const data = docSnap.data();
          if (!data) continue;
          if (data.status !== 'failed' && data.status !== 'pending' && data.status !== 'sending') continue;
          if (eventIds && eventIds.length > 0 && !eventIds.includes(docSnap.id)) continue;
          await docSnap.ref.update({ status: 'pending', attempts: 0, lastError: null });
          queued.push(docSnap.id);
        }
        const outcome = await flushOnce();
        return { queued, attempted: outcome.attempted, paused };
      }
      const targets = events.filter(
        (e) =>
          (e.status === 'failed' || e.status === 'pending') &&
          (!eventIds || eventIds.length === 0 || eventIds.includes(e.id)),
      );
      for (const e of targets) {
        e.status = 'pending';
        e.attempts = 0;
        e.lastError = null;
      }
      const result = await flushOnce();
      return { queued: targets.map((e) => e.id), attempted: result.attempted, paused };
    },
    pause() {
      paused = true;
      if (sharedEmailDb) {
        void sharedEmailDb.collection('emailState').doc('control').set({ paused: true }, { merge: true }).catch(() => undefined);
      }
      return true;
    },
    resume() {
      paused = false;
      if (sharedEmailDb) {
        void sharedEmailDb.collection('emailState').doc('control').set({ paused: false }, { merge: true }).catch(() => undefined);
      }
      return true;
    },
    status() {
      pruneSendWindow(Date.now());
      const counts = { pending: 0, sent: 0, failed: 0 };
      for (const e of events) {
        if (e.status === 'sent') counts.sent += 1;
        else if (e.status === 'failed') counts.failed += 1;
        else counts.pending += 1;
      }
      return {
        configured: misconfiguredReason() === null,
        misconfiguredReason: misconfiguredReason(),
        paused,
        events: counts,
        recent: events.slice(-10).map((e) => ({ ...e })),
        lastSendAt,
        lastSendOk,
        sendsInWindow: sendTimes.length,
        maxPerHour,
      };
    },
  };
}

export const emailNotifier = createEmailNotifier();
