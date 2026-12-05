// All D1 reads/writes. Times are epoch ms integers.
const nz = (v) => (v === undefined ? null : v);

export async function upsertRecruiter(db, r, now = Date.now()) {
  await db.prepare(
    `INSERT INTO recruiters (email, first_name, last_name, linkedin, recruiter_type, agency, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?7)
     ON CONFLICT(email) DO UPDATE SET first_name=?2, last_name=?3, linkedin=?4, recruiter_type=?5, agency=?6, updated_at=?7`
  ).bind(r.email, nz(r.first_name), nz(r.last_name), nz(r.linkedin), nz(r.recruiter_type), nz(r.agency), now).run();
}

export const getRecruiter = (db, email) =>
  db.prepare('SELECT * FROM recruiters WHERE email=?').bind(email).first();

export async function saveCode(db, email, codeHash, expiresAt, profileJson = null) {
  await db.prepare(
    `INSERT INTO codes (email, code_hash, expires_at, attempts, profile_json) VALUES (?,?,?,0,?)
     ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0,
       profile_json=excluded.profile_json`
  ).bind(email, codeHash, expiresAt, profileJson).run();
}

// Atomically spends one of the attempts; null when no code exists or the attempts are used up.
export async function claimCodeAttempt(db, email, maxAttempts = 5) {
  return (await db.prepare(
    `UPDATE codes SET attempts = attempts + 1 WHERE email=? AND attempts < ?
     RETURNING code_hash, expires_at, profile_json`
  ).bind(email, maxAttempts).first()) || null;
}

// Atomically consumes the code if the hash matches; returns the row (single use) or null.
export async function consumeCode(db, email, codeHash) {
  return (await db.prepare(
    'DELETE FROM codes WHERE email=? AND code_hash=? RETURNING profile_json'
  ).bind(email, codeHash).first()) || null;
}

export async function takeCode(db, email) {
  return (await db.prepare('SELECT code_hash, expires_at, attempts FROM codes WHERE email=?').bind(email).first()) || null;
}

export async function bumpCodeAttempts(db, email) {
  await db.prepare('UPDATE codes SET attempts = attempts + 1 WHERE email=?').bind(email).run();
}

export async function deleteCode(db, email) {
  await db.prepare('DELETE FROM codes WHERE email=?').bind(email).run();
}

export const getDraft = (db, email, draftId) =>
  db.prepare('SELECT * FROM drafts WHERE email=? AND draft_id=?').bind(email, draftId).first();

export async function putDraft(db, d) {
  await db.prepare(
    `INSERT INTO drafts (draft_id, email, meta_json, answers_json, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(draft_id) DO UPDATE SET meta_json=excluded.meta_json, answers_json=excluded.answers_json, updated_at=excluded.updated_at
     WHERE drafts.email = excluded.email`
  ).bind(d.draft_id, d.email, d.meta_json, d.answers_json, d.updated_at).run();
}

export const latestDraft = (db, email) =>
  db.prepare('SELECT * FROM drafts WHERE email=? ORDER BY updated_at DESC LIMIT 1').bind(email).first();

const SUB_COLS = ['id', 'draft_id', 'email', 'first_name', 'hiring_company', 'confidential', 'role_title', 'posting_url',
  'answers_json', 'message', 'score', 'breakdown_json', 'tier', 'disqualifiers_json', 'created_at',
  'nick_notified_at', 'day2_sent_at', 'deleted_at'];

export async function insertSubmission(db, row) {
  const res = await db.prepare(
    `INSERT OR IGNORE INTO submissions (${SUB_COLS.join(',')}) VALUES (${SUB_COLS.map(() => '?').join(',')})`
  ).bind(...SUB_COLS.map((c) => nz(row[c]))).run();
  return { inserted: (res.meta.changes || 0) > 0 };
}

export const getSubmission = (db, id) =>
  db.prepare('SELECT * FROM submissions WHERE id=?').bind(id).first();

export async function listSubmissions(db, { includeDeleted = false } = {}) {
  const sql = `SELECT * FROM submissions ${includeDeleted ? '' : 'WHERE deleted_at IS NULL'} ORDER BY created_at DESC`;
  return (await db.prepare(sql).all()).results;
}

export async function markSubmission(db, id, fields) {
  const cols = ['nick_notified_at', 'day2_sent_at', 'deleted_at'].filter((c) => fields[c] !== undefined);
  if (!cols.length) return;
  await db.prepare(`UPDATE submissions SET ${cols.map((c) => `${c}=?`).join(',')} WHERE id=?`)
    .bind(...cols.map((c) => fields[c]), id).run();
}

// Atomically claims un-announced submissions for Nick: stamps nick_notified_at where it is still NULL and
// returns the rows as they are NOW (message included). A note stored after this sees a non-null stamp and
// sends its own late_note email; one stored before is in the returned row. Claim first, then email.
export async function claimForNick(db, where, binds, now) {
  const { results } = await db.prepare(
    `UPDATE submissions SET nick_notified_at=? WHERE nick_notified_at IS NULL AND deleted_at IS NULL AND ${where} RETURNING *`
  ).bind(now, ...binds).all();
  return results.sort((a, b) => a.created_at - b.created_at);
}

// Undoes a claim when the email could not even be queued, so the sweep (instant) or the next
// run (digest) tries again. Only rows still stamped with this claim's time are released.
export async function releaseClaim(db, ids, now) {
  if (!ids.length) return;
  await db.prepare(
    `UPDATE submissions SET nick_notified_at=NULL WHERE nick_notified_at=? AND id IN (${ids.map(() => '?').join(',')})`
  ).bind(now, ...ids).run();
}

export const getNote = (db, email) => db.prepare('SELECT * FROM notes WHERE email=?').bind(email).first();

export async function upsertNote(db, n) {
  await db.prepare(
    `INSERT INTO notes (email, first_name, company, text, show_tier, tier, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(email) DO UPDATE SET first_name=excluded.first_name, company=excluded.company, text=excluded.text,
       show_tier=excluded.show_tier, tier=excluded.tier, updated_at=excluded.updated_at`
  ).bind(n.email, nz(n.first_name), nz(n.company), nz(n.text), n.show_tier ? 1 : 0, nz(n.tier),
    n.created_at ?? n.updated_at ?? Date.now(), n.updated_at ?? n.created_at ?? Date.now()).run();
}

export async function deleteNote(db, email) {
  await db.prepare('DELETE FROM notes WHERE email=?').bind(email).run();
}

export async function listNotes(db, limit = 50) {
  return (await db.prepare('SELECT * FROM notes ORDER BY updated_at DESC LIMIT ?').bind(limit).all()).results;
}

export async function insertOutbox(db, m, now = Date.now()) {
  const res = await db.prepare(
    `INSERT INTO outbox (to_addr, subject, html, text, kind, ref, status, attempts, created_at) VALUES (?,?,?,?,?,?,?,0,?)`
  ).bind(m.to, m.subject, nz(m.html), nz(m.text), nz(m.kind), nz(m.ref), m.status || 'queued', now).run();
  return res.meta.last_row_id;
}

export async function updateOutbox(db, id, { status, error, sent_at } = {}) {
  await db.prepare(
    `UPDATE outbox SET status=COALESCE(?,status), error=COALESCE(?,error), sent_at=COALESCE(?,sent_at),
       attempts = attempts + 1 WHERE id=?`
  ).bind(nz(status), nz(error), nz(sent_at), id).run();
}

export async function listOutbox(db, { status } = {}) {
  const q = status
    ? db.prepare('SELECT * FROM outbox WHERE status=? ORDER BY id').bind(status)
    : db.prepare('SELECT * FROM outbox ORDER BY id');
  return (await q.all()).results;
}

export const getDraftById = (db, draftId) =>
  db.prepare('SELECT * FROM drafts WHERE draft_id=?').bind(draftId).first();

// The newest draft that has not been submitted yet.
export const latestOpenDraft = (db, email) => db.prepare(
  `SELECT d.* FROM drafts d WHERE d.email=? AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.draft_id=d.draft_id)
   ORDER BY d.updated_at DESC LIMIT 1`
).bind(email).first();

export const getSubmissionByDraft = (db, draftId) =>
  db.prepare('SELECT * FROM submissions WHERE draft_id=?').bind(draftId).first();

// What a shown player's name tag is built from: the recruiter, plus the hiring company of their
// newest draft (with meta) or live submission, whichever is more recent.
export async function playerIdentity(db, email) {
  const [r, d, s] = await db.batch([
    db.prepare('SELECT first_name, agency FROM recruiters WHERE email=?').bind(email),
    db.prepare(
      `SELECT json_extract(meta_json,'$.meta.hiring_company') AS hiring_company,
              json_extract(meta_json,'$.meta.confidential') AS confidential, updated_at AS at
       FROM drafts WHERE email=? AND json_valid(meta_json)
         AND json_extract(meta_json,'$.meta.hiring_company') IS NOT NULL
       ORDER BY updated_at DESC LIMIT 1`).bind(email),
    db.prepare(
      `SELECT hiring_company, confidential, created_at AS at FROM submissions
       WHERE email=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`).bind(email),
  ]);
  const recruiter = r.results[0];
  if (!recruiter) return null;
  const draft = d.results[0], sub = s.results[0];
  const latest = draft && sub ? (sub.at >= draft.at ? sub : draft) : draft || sub || null;
  return {
    first_name: recruiter.first_name || '', agency: recruiter.agency || null,
    hiring_company: latest ? latest.hiring_company : null, confidential: latest ? !!latest.confidential : false,
  };
}

export const latestSubmissionFor = (db, email) =>
  db.prepare('SELECT * FROM submissions WHERE email=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1').bind(email).first();

// A recruiter's live (non-deleted) submissions, newest first.
export const listSubmissionsFor = async (db, email) => (await db.prepare(
  `SELECT id, tier, disqualifiers_json, hiring_company, role_title, created_at, message IS NOT NULL AS has_message FROM submissions
   WHERE email=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 50`
).bind(email).all()).results;
