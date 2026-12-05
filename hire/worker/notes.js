import { HttpError, json, readJson, requestNow } from './http.js';
import { requireSession } from './session.js';
import { hit } from './ratelimit.js';
import { line, charLen } from './text.js';
import { clean } from './profanity.js';
import { broadcastAll } from './rooms.js';
import { getRecruiter, getNote, upsertNote, deleteNote, listNotes, latestSubmissionFor } from './store.js';
import { noteIdFor } from './noteid.js';
import { TIERS, LIMITS } from '../public/shared/criteria.js';

export async function publicNote(env, row) {
  return {
    noteId: await noteIdFor(env, row.email),
    first_name: row.first_name,
    company: row.company,
    text: row.text,
    emoji: row.show_tier ? TIERS[row.tier]?.emoji ?? null : null,
    updated_at: row.updated_at,
  };
}

export async function notesGet(request, env) {
  const rows = await listNotes(env.DB, 50);
  return json({ notes: await Promise.all(rows.map((r) => publicNote(env, r))) });
}

export async function notesPut(request, env) {
  const now = requestNow(request, env);
  const email = await requireSession(request, env, now);
  const body = await readJson(request);
  const sub = await latestSubmissionFor(env.DB, email);
  if (!sub) throw new HttpError(403, 'submit_first', 'Finish your visit first, then pin a note to the board');

  const text = line(body.text);
  if (!text || charLen(text) > LIMITS.note) {
    throw new HttpError(400, 'invalid', `Notes are 1 to ${LIMITS.note} characters`);
  }
  if (!clean(text).ok) throw new HttpError(400, 'not_allowed', 'Let\'s keep the board friendly: no swearing or links, please');

  const rl = await hit(env, `note:${email}`, 10, 3600, now);
  if (!rl.allowed) {
    return json({ error: { code: 'slow_down', message: 'Lots of notes lately, please wait a little' } }, 429, { 'retry-after': String(rl.retryAfter) });
  }

  const recruiter = await getRecruiter(env.DB, email);
  const existing = await getNote(env.DB, email);
  await upsertNote(env.DB, {
    email, first_name: recruiter?.first_name || '', company: sub.confidential ? 'Stealth company' : sub.hiring_company,
    text, show_tier: body.show_tier === true, tier: sub.tier, created_at: existing?.created_at ?? now, updated_at: now,
  });
  const note = await publicNote(env, await getNote(env.DB, email));
  await broadcastAll(env, { t: 'note', note });
  return json({ note });
}

export async function notesDelete(request, env) {
  const email = await requireSession(request, env, requestNow(request, env));
  await deleteNote(env.DB, email);
  await broadcastAll(env, { t: 'note_removed', noteId: await noteIdFor(env, email) });
  return json({ ok: true });
}
