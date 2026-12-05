import { insertOutbox, updateOutbox } from './store.js';

const FROM = "Nick's Reception <reception@hire.nick.day>";

// Performs the Resend call for an existing outbox row and records the outcome.
// updateOutbox bumps attempts, so the first send is attempt 1. Never throws.
export async function deliverOutboxRow(env, row) {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [row.to_addr], subject: row.subject, html: row.html, text: row.text }),
    });
    if (!res.ok) {
      // Keep Resend's reason (e.g. "domain is not verified") so failures can be diagnosed from the outbox.
      let reason = '';
      try { reason = (await res.text()).slice(0, 300); } catch { /* body unreadable: status alone */ }
      await updateOutbox(env.DB, row.id, { status: 'failed', error: `resend ${res.status}${reason ? `: ${reason}` : ''}` });
      return false;
    }
    await updateOutbox(env.DB, row.id, { status: 'sent', sent_at: Date.now() });
    return true;
  } catch (e) {
    try {
      await updateOutbox(env.DB, row.id, { status: 'failed', error: String(e && e.message || e).slice(0, 300) });
    } catch (e2) { console.error('outbox update failed', e2); }
    return false;
  }
}

// Always records to the outbox first. Never throws.
export async function sendEmail(env, { to, subject, html, text, kind, ref }) {
  let outboxId = null;
  try {
    const live = env.EMAIL_MODE === 'resend';
    outboxId = await insertOutbox(env.DB, { to, subject, html, text, kind, ref, status: live ? 'queued' : 'logged' });
    if (!live) return { ok: true, outboxId };
    const ok = await deliverOutboxRow(env, { id: outboxId, to_addr: to, subject, html, text });
    return { ok, outboxId };
  } catch (e) {
    console.error('sendEmail failed', e);
    return { ok: false, outboxId };
  }
}
