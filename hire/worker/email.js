import { insertOutbox, updateOutbox } from './store.js';

const FROM = "Nick's Reception <reception@hire.nick.day>";

// Always records to the outbox first. Never throws.
export async function sendEmail(env, { to, subject, html, text, kind, ref }) {
  let outboxId = null;
  try {
    const live = env.EMAIL_MODE === 'resend';
    outboxId = await insertOutbox(env.DB, { to, subject, html, text, kind, ref, status: live ? 'queued' : 'logged' });
    if (!live) return { ok: true, outboxId };
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
      });
      if (!res.ok) {
        await updateOutbox(env.DB, outboxId, { status: 'failed', error: `resend ${res.status}` });
        return { ok: false, outboxId };
      }
      await updateOutbox(env.DB, outboxId, { status: 'sent', sent_at: Date.now() });
      return { ok: true, outboxId };
    } catch (e) {
      await updateOutbox(env.DB, outboxId, { status: 'failed', error: String(e && e.message || e).slice(0, 300) });
      return { ok: false, outboxId };
    }
  } catch (e) {
    console.error('sendEmail failed', e);
    return { ok: false, outboxId };
  }
}
