import { json, readJson, requestNow, HttpError } from './http.js';
import { requireSession } from './session.js';
import { STATIONS, validateStation } from '../public/shared/criteria.js';
import { getDraftById, putDraft, latestOpenDraft, getSubmissionByDraft } from './store.js';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REQUIRED_STATIONS = STATIONS.filter((s) => !s.optional).map((s) => s.id);

// Single-line text: control chars and newlines become spaces, whitespace collapsed.
const line = (v) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();

export function validateMeta(m) {
  const fields = {};
  const src = m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  const hiring_company = line(src.hiring_company), role_title = line(src.role_title);
  const posting_url = line(src.posting_url);
  if (!hiring_company || hiring_company.length > 80) fields.hiring_company = 'required, max 80 characters';
  if (!role_title || role_title.length > 100) fields.role_title = 'required, max 100 characters';
  if (typeof src.confidential !== 'boolean') fields.confidential = 'yes or no';
  if (posting_url && (posting_url.length > 300 || !/^https?:\/\/\S+$/i.test(posting_url))) fields.posting_url = 'must be an http(s) link, max 300 characters';
  const meta = { hiring_company, confidential: src.confidential === true, role_title };
  if (posting_url) meta.posting_url = posting_url;
  return { ok: Object.keys(fields).length === 0, fields, meta };
}

const parse = (s, fallback) => { try { return JSON.parse(s) ?? fallback; } catch { return fallback; } };

// meta_json holds {meta, done}; answers_json is the flat merged answers.
export function readDraft(row) {
  const m = parse(row.meta_json, {});
  return { meta: m.meta || null, done: Array.isArray(m.done) ? m.done : [], answers: parse(row.answers_json, {}) };
}

const ordered = (done) => STATIONS.map((s) => s.id).filter((id) => done.includes(id));

export async function draftGet(request, env) {
  const email = await requireSession(request, env, requestNow(request, env));
  const row = await latestOpenDraft(env.DB, email);
  if (!row) return json({ draft: null });
  const d = readDraft(row);
  return json({ draft_id: row.draft_id, meta: d.meta, answers: d.answers, done_stations: ordered(d.done) });
}

export async function draftPut(request, env) {
  const now = requestNow(request, env);
  const email = await requireSession(request, env, now);
  const body = await readJson(request);
  const draftId = body && body.draft_id;
  if (typeof draftId !== 'string' || !UUID_RE.test(draftId)) throw new HttpError(400, 'invalid', 'draft_id must be a UUID');
  const hasMeta = body.meta !== undefined && body.meta !== null;
  if (!hasMeta && body.station === undefined) throw new HttpError(400, 'invalid', 'Nothing to save');

  let meta = null, stationId = null, clean = null;
  if (hasMeta) {
    const v = validateMeta(body.meta);
    if (!v.ok) return json({ error: { code: 'invalid', message: 'Please check the highlighted fields', fields: v.fields } }, 400);
    meta = v.meta;
  }
  if (body.station !== undefined) {
    stationId = body.station;
    const v = validateStation(stationId, body.answers);
    if (!v.ok) return json({ error: { code: 'invalid', message: 'Please check the highlighted fields', fields: v.errors } }, 400);
    clean = v.clean;
  }

  const existing = await getDraftById(env.DB, draftId);
  if (existing && existing.email !== email) throw new HttpError(403, 'not_yours', 'That draft belongs to someone else');
  if (existing && (await getSubmissionByDraft(env.DB, draftId))) throw new HttpError(409, 'already_submitted', 'That one has already been handed in');

  const d = existing ? readDraft(existing) : { meta: null, done: [], answers: {} };
  if (meta) d.meta = meta;
  if (stationId) {
    // Replace the station's fields wholesale so cleared optional/conditional answers disappear.
    for (const f of STATIONS.find((s) => s.id === stationId).fields) delete d.answers[f.id];
    Object.assign(d.answers, clean);
    if (!d.done.includes(stationId)) d.done.push(stationId);
  }
  await putDraft(env.DB, { draft_id: draftId, email, meta_json: JSON.stringify({ meta: d.meta, done: d.done }),
    answers_json: JSON.stringify(d.answers), updated_at: now });
  return json({ done_stations: ordered(d.done) });
}
