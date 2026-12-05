// POST /api/submissions/:id/message: a note for Nick left with Milo in the Mailroom after The
// Verdict, for a submission that went in without one. One note per submission, never edited.
import { json, readJson, requestNow, HttpError } from './http.js';
import { requireSession } from './session.js';
import { hit, refund } from './ratelimit.js';
import { multiline } from './text.js';
import { validateStation } from '../public/shared/criteria.js';
import { getSubmission, getRecruiter } from './store.js';
import { sendEmail } from './email.js';
import { lateNoteEmail } from './templates.js';
import { UUID_RE } from './drafts.js';

export const LATE_NOTE_PATH = /^\/api\/submissions\/([^/]+)\/message$/;
const alreadySent = () => new HttpError(409, 'already_sent', "Nick already has a note from you for this one");

export async function lateNote(request, env, ctx, id) {
  const now = requestNow(request, env);
  const email = await requireSession(request, env, now);
  const body = await readJson(request);

  const sub = UUID_RE.test(id) ? await getSubmission(env.DB, id) : null;
  if (!sub || sub.deleted_at) throw new HttpError(404, 'not_found', 'We could not find that visit');
  if (sub.email !== email) throw new HttpError(403, 'not_yours', 'That visit belongs to someone else');
  if (sub.message !== null && sub.message !== undefined) throw alreadySent();

  // Same rules as the Mailroom field (trim, max LIMITS.message), on text with control chars dropped.
  const raw = body && typeof body.message === 'string' ? multiline(body.message) : body?.message;
  const v = validateStation('mailroom', { message: raw });
  const fields = v.ok ? (v.clean.message ? null : { message: 'Please write a little something first.' }) : v.errors;
  if (fields) return json({ error: { code: 'invalid', message: 'Please check the highlighted fields', fields } }, 400);
  const message = v.clean.message;

  const rl = await hit(env, `late_note:${email}`, 5, 86400, now);
  if (!rl.allowed) return json({ error: { code: 'slow_down', message: 'That is a lot of notes for one day' } }, 429, { 'retry-after': String(rl.retryAfter) });

  // Atomic: only the first note lands, however many arrive at once.
  const row = await env.DB.prepare(
    'UPDATE submissions SET message=? WHERE id=? AND email=? AND message IS NULL AND deleted_at IS NULL RETURNING nick_notified_at'
  ).bind(message, id, email).first();
  if (!row) { await refund(env, `late_note:${email}`); throw alreadySent(); }

  // Not yet announced: the digest (or the instant notice's cron sweep) reads submissions.message
  // when it runs, so the note goes out with it. Already announced: Nick gets a short follow-up.
  if (row.nick_notified_at !== null && env.NICK_EMAIL) {
    const mail = (async () => {
      const recruiter = await getRecruiter(env.DB, email);
      await sendEmail(env, { to: env.NICK_EMAIL, ...lateNoteEmail({ submission: sub, recruiter, message }), kind: 'late_note', ref: id });
    })().catch((e) => console.error('late note email failed', e));
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(mail);
    else await mail;
  }
  return json({ ok: true, has_message: true });
}
