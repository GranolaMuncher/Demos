import { json, requestNow } from './http.js';
import { requireSession } from './session.js';
import { TIERS, formatTierLine } from '../public/shared/criteria.js';
import { getRecruiter, listSubmissionsFor, getNote } from './store.js';
import { noteIdFor } from './noteid.js';

const parse = (s) => { try { return JSON.parse(s) || []; } catch { return []; } };

// GET /api/me: who the session is, and their own submissions (never the score). The client uses it
// to restore The Verdict after a reload, and to know whether they may pin a board note. `note` is
// their own board note ({noteId, text, show_tier} or null), so any device can edit or take it down.
// has_message says whether Milo already holds a note for that submission.
export async function meGet(request, env) {
  const email = await requireSession(request, env, requestNow(request, env));
  const r = await getRecruiter(env.DB, email);
  const rows = await listSubmissionsFor(env.DB, email);
  const note = await getNote(env.DB, email);
  return json({
    recruiter: r ? { first_name: r.first_name, last_name: r.last_name, agency: r.agency, recruiter_type: r.recruiter_type } : null,
    submissions: rows.filter((s) => TIERS[s.tier]).map((s) => ({
      id: s.id, tier: s.tier, stamp: TIERS[s.tier].stamp, line: formatTierLine(s.tier, parse(s.disqualifiers_json)),
      hiring_company: s.hiring_company, role_title: s.role_title, created_at: s.created_at, has_message: !!s.has_message,
    })),
    note: note ? { noteId: await noteIdFor(env, email), text: note.text, show_tier: !!note.show_tier } : null,
  });
}

// GET /api/config: public client settings.
export function configGet(request, env) {
  return json({ turnstileSitekey: env.TURNSTILE_SITEKEY || '', dev: env.DEV === '1' });
}
