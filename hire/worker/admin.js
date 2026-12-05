// Admin API. Every route (and the /admin HTML) passes requireAccess first: a Cloudflare Access JWT
// whose email is NICK_EMAIL. This is defence in depth on top of the Access application itself.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError, json, requestNow } from './http.js';
import { rankedPool } from './leaderboard.js';
import { listSubmissions, getSubmission, markSubmission, listNotes, deleteNote } from './store.js';
import { broadcastAll } from './rooms.js';
import { noteIdFor } from '../public/shared/protocol.js';
import { STATIONS } from '../public/shared/criteria.js';

const forbidden = () => new HttpError(403, 'forbidden', 'Forbidden');

const jwksCache = new Map();
function remoteJwks(teamDomain) {
  let jwks = jwksCache.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksCache.set(teamDomain, jwks);
  }
  return jwks;
}

// Returns the verified email, or throws 403. getJwks(teamDomain) may be injected (tests).
export async function requireAccess(request, env, getJwks = remoteJwks) {
  const domain = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  const nick = (env.NICK_EMAIL || '').trim().toLowerCase();
  if (!domain || !aud || !nick) throw forbidden(); // unconfigured must never mean open
  // Test bypass: honoured only in DEV (never set in production).
  if (env.DEV === '1' && request.headers.get('X-Test-Admin') === '1') return nick;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw forbidden();
  let payload;
  try {
    ({ payload } = await jwtVerify(token, getJwks(domain), {
      audience: aud, issuer: `https://${domain}`, algorithms: ['RS256'], requiredClaims: ['exp'],
    }));
  } catch {
    throw forbidden();
  }
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || email !== nick) throw forbidden();
  return email;
}

const parse = (s, fallback) => {
  try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
};

async function ranked(env, now) {
  const pool = await rankedPool(env, now);
  return new Map(pool.map((p, i) => [p.id, i + 1]));
}

async function view(env, now) {
  const ranks = await ranked(env, now);
  const people = new Map(((await env.DB.prepare('SELECT email, last_name, linkedin FROM recruiters').all()).results)
    .map((p) => [p.email, p]));
  const rows = (await listSubmissions(env.DB)).map((r) => ({
    ...r,
    last_name: people.get(r.email)?.last_name ?? null,
    linkedin: people.get(r.email)?.linkedin ?? null,
    rank: r.tier === 'not_this_time' ? null : ranks.get(r.id) ?? null,
    day2_sent: r.day2_sent_at != null,
  }));
  // Rank ascending (unranked last), then newest first.
  rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.created_at - a.created_at);
  return rows;
}

async function submissionsList(env, now) {
  const rows = await view(env, now);
  return json({
    submissions: rows.map(({ answers_json, breakdown_json, disqualifiers_json, ...r }) => ({
      ...r,
      answers: parse(answers_json, {}),
      breakdown: parse(breakdown_json, {}),
      disqualifiers: parse(disqualifiers_json, []),
    })),
  });
}

async function submissionDelete(env, id, now) {
  const sub = await getSubmission(env.DB, id);
  if (!sub) throw new HttpError(404, 'not_found', 'No such submission');
  await markSubmission(env.DB, id, { deleted_at: sub.deleted_at ?? now });
  return json({ ok: true });
}

async function notesList(env) {
  const rows = await listNotes(env.DB, 100000);
  return json({
    notes: await Promise.all(rows.map(async (n) => ({ ...n, noteId: await noteIdFor(n.email) }))),
  });
}

async function noteDelete(env, noteId) {
  for (const n of await listNotes(env.DB, 100000)) {
    if ((await noteIdFor(n.email)) === noteId) {
      await deleteNote(env.DB, n.email);
      await broadcastAll(env, { t: 'note_removed', noteId });
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'not_found', 'No such note');
}

// CSV: RFC 4180 quoting, plus a leading ' on cells a spreadsheet would run as a formula.
export function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const META = ['id', 'created_at', 'email', 'first_name', 'hiring_company', 'confidential', 'role_title', 'posting_url',
  'tier', 'score', 'rank', 'day2_sent', 'message', 'breakdown', 'disqualifiers'];
const FIELD_IDS = STATIONS.flatMap((s) => s.fields.map((f) => f.id)).filter((id) => id !== 'message');

async function exportCsv(env, now) {
  const rows = await view(env, now);
  const lines = [[...META, ...FIELD_IDS].map(csvCell).join(',')];
  for (const r of rows) {
    const answers = parse(r.answers_json, {});
    const cells = [
      r.id, new Date(r.created_at).toISOString(), r.email, r.first_name, r.hiring_company, r.confidential ? 'yes' : 'no',
      r.role_title, r.posting_url, r.tier, r.score, r.rank, r.day2_sent ? 'yes' : 'no', r.message,
      r.breakdown_json, r.disqualifiers_json,
      ...FIELD_IDS.map((id) => answers[id]),
    ];
    lines.push(cells.map(csvCell).join(','));
  }
  const day = new Date(now).toISOString().slice(0, 10);
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="hire-submissions-${day}.csv"`,
      'cache-control': 'no-store',
    },
  });
}

// Handles /admin, /admin/* and /api/admin/*. Returns a Response (throws HttpError on failure).
export async function handleAdmin(request, env, getJwks) {
  await requireAccess(request, env, getJwks);
  const { pathname } = new URL(request.url);
  const now = requestNow(request, env);
  const m = request.method;
  if (!pathname.startsWith('/api/admin/')) return env.ASSETS.fetch(request);
  if (pathname === '/api/admin/submissions' && m === 'GET') return submissionsList(env, now);
  if (pathname === '/api/admin/notes' && m === 'GET') return notesList(env);
  if (pathname === '/api/admin/export.csv' && m === 'GET') return exportCsv(env, now);
  const sub = /^\/api\/admin\/submissions\/([^/]+)$/.exec(pathname);
  if (sub && m === 'DELETE') return submissionDelete(env, decodeURIComponent(sub[1]), now);
  const note = /^\/api\/admin\/notes\/([^/]+)$/.exec(pathname);
  if (note && m === 'DELETE') return noteDelete(env, decodeURIComponent(note[1]));
  throw new HttpError(404, 'not_found', 'Not found');
}
