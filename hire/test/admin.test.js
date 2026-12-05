import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';
import { handleAdmin, requireAccess, csvCell } from '../worker/admin.js';
import { insertSubmission, upsertNote } from '../worker/store.js';
import { rankedPool } from '../worker/leaderboard.js';
import { HttpError } from '../worker/http.js';
import { noteIdFor } from '../public/shared/protocol.js';

const ISS = `https://${env.ACCESS_TEAM_DOMAIN}`;
const { publicKey, privateKey } = await generateKeyPair('RS256');
const other = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const jwks = () => createLocalJWKSet({ keys: [jwk] });

const token = (o = {}, key = privateKey) => new SignJWT({ email: o.email ?? env.NICK_EMAIL })
  .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(o.iss ?? ISS).setAudience(o.aud ?? env.ACCESS_AUD)
  .setIssuedAt().setExpirationTime(o.exp ?? '5m').sign(key);

async function admin(path, { method = 'GET', jwt, now } = {}) {
  const headers = {};
  if (jwt !== null) headers['Cf-Access-Jwt-Assertion'] = jwt ?? await token();
  if (now) headers['X-Test-Now'] = String(now);
  try {
    return await handleAdmin(new Request(`https://hire.test${path}`, { method, headers }), env, jwks);
  } catch (e) {
    if (e instanceof HttpError) return new Response(null, { status: e.status }); // index.js does this mapping
    throw e;
  }
}

let n = 0;
const sub = (o = {}) => insertSubmission(env.DB, { id: `a${++n}`, draft_id: `ad${n}`, email: `e${n}@x.com`, first_name: 'Rita',
  hiring_company: 'Acme', confidential: 0, role_title: 'R', answers_json: JSON.stringify({ base_min: 1, systems: '=HYPERLINK("http://x","y")' }),
  message: 'hello, "world"', score: 70, breakdown_json: '{"pay":5}', tier: 'contender', disqualifiers_json: '[]',
  created_at: Date.now(), ...o }).then(() => `a${n}`);

beforeEach(async () => {
  for (const t of ['notes', 'submissions']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('requireAccess', () => {
  const req = (jwt) => new Request('https://hire.test/api/admin/submissions', { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });
  const status = (p) => p.then(() => 200, (e) => e.status);
  it('accepts a valid token and returns the email', async () => {
    expect(await requireAccess(req(await token()), env, jwks)).toBe('me@nick.day');
  });
  it('403s: no header, wrong aud, wrong issuer, wrong email, wrong key, expired', async () => {
    expect(await status(requireAccess(req(), env, jwks))).toBe(403);
    expect(await status(requireAccess(req(await token({ aud: 'nope' })), env, jwks))).toBe(403);
    expect(await status(requireAccess(req(await token({ iss: 'https://evil.example' })), env, jwks))).toBe(403);
    expect(await status(requireAccess(req(await token({ email: 'eve@x.com' })), env, jwks))).toBe(403);
    expect(await status(requireAccess(req(await token({}, other.privateKey)), env, jwks))).toBe(403);
    expect(await status(requireAccess(req(await token({ exp: Math.floor(Date.now() / 1000) - 60 })), env, jwks))).toBe(403);
  });
  it('rejects alg:none and an HS256 token signed with the public JWK', async () => {
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const claims = { email: env.NICK_EMAIL, iss: ISS, aud: env.ACCESS_AUD, exp: Math.floor(Date.now() / 1000) + 300 };
    const none = `${b64({ alg: 'none', typ: 'JWT', kid: 'k1' })}.${b64(claims)}.`;
    expect(await status(requireAccess(req(none), env, jwks))).toBe(403);
    const hs = await new SignJWT({ email: env.NICK_EMAIL }).setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .setIssuer(ISS).setAudience(env.ACCESS_AUD).setExpirationTime('5m').sign(new TextEncoder().encode(JSON.stringify(jwk)));
    expect(await status(requireAccess(req(hs), env, jwks))).toBe(403);
  });
  it('rejects a token with no exp claim', async () => {
    const noExp = await new SignJWT({ email: env.NICK_EMAIL }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(ISS).setAudience(env.ACCESS_AUD).setIssuedAt().sign(privateKey);
    expect(await status(requireAccess(req(noExp), env, jwks))).toBe(403);
  });
  describe('X-Test-Admin bypass', () => {
    const bypass = () => new Request('https://hire.test/api/admin/submissions', { headers: { 'X-Test-Admin': '1' } });
    it('is honoured when DEV=1', async () => {
      expect(await requireAccess(bypass(), { ...env, DEV: '1' }, jwks)).toBe('me@nick.day');
    });
    it('is ignored when DEV is unset or not 1', async () => {
      const { DEV, ...noDev } = env;
      expect(await status(requireAccess(bypass(), noDev, jwks))).toBe(403);
      expect(await status(requireAccess(bypass(), { ...env, DEV: '0' }, jwks))).toBe(403);
      expect(await status(requireAccess(bypass(), { ...env, DEV: 'true' }, jwks))).toBe(403);
    });
    it('only counts the exact value 1', async () => {
      const r = new Request('https://hire.test/api/admin/submissions', { headers: { 'X-Test-Admin': '0' } });
      expect(await status(requireAccess(r, { ...env, DEV: '1' }, jwks))).toBe(403);
    });
  });
  it('denies when Access is not configured', async () => {
    const jwt = await token();
    expect(await status(requireAccess(req(jwt), { ...env, ACCESS_AUD: '' }, jwks))).toBe(403);
    expect(await status(requireAccess(req(jwt), { ...env, ACCESS_TEAM_DOMAIN: '' }, jwks))).toBe(403);
  });
});

describe('admin routes', () => {
  it('403 without a JWT through the real worker, for API and HTML', async () => {
    expect((await SELF.fetch('https://hire.test/api/admin/submissions')).status).toBe(403);
    expect((await SELF.fetch('https://hire.test/api/admin/export.csv')).status).toBe(403);
    expect((await SELF.fetch('https://hire.test/admin')).status).toBe(403);
    expect((await SELF.fetch('https://hire.test/admin/admin.js')).status).toBe(403);
  });
  it('403 through the real worker for a present-but-invalid JWT', async () => {
    const bad = await token({}, other.privateKey);
    const res = await SELF.fetch('https://hire.test/api/admin/submissions', { headers: { 'Cf-Access-Jwt-Assertion': bad } });
    expect(res.status).toBe(403);
    expect((await SELF.fetch('https://hire.test/admin', { headers: { 'Cf-Access-Jwt-Assertion': 'garbage' } })).status).toBe(403);
  });
  it('/admin with a valid JWT is delegated to ASSETS and serves the page', async () => {
    const res = await admin('/admin');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('noindex');
  });
  it('submissions carry the recruiter linkedin and last name when known', async () => {
    const id = await sub({ email: 'li@x.com' });
    await env.DB.prepare(`INSERT INTO recruiters (email, first_name, last_name, linkedin, recruiter_type, agency, created_at, updated_at)
      VALUES ('li@x.com','Rita','Recruiter','https://www.linkedin.com/in/rita','in_house',NULL,1,1)`).run();
    await sub({ email: 'none@x.com' });
    const { submissions } = await (await admin('/api/admin/submissions')).json();
    const mine = submissions.find((s) => s.id === id);
    expect(mine).toMatchObject({ linkedin: 'https://www.linkedin.com/in/rita', last_name: 'Recruiter' });
    expect(submissions.find((s) => s.email === 'none@x.com').linkedin).toBeNull();
  });
  it('lists ranked submissions with breakdown, message, day2_sent', async () => {
    const now = Date.now();
    await sub({ score: 50, created_at: now - 1000 });
    await sub({ score: 90, created_at: now - 2000, day2_sent_at: 5 });
    await sub({ score: 10, tier: 'not_this_time', created_at: now - 3000 });
    await sub({ score: 10, tier: 'not_this_time', created_at: now - 500 });
    const { submissions } = await (await admin('/api/admin/submissions')).json();
    expect(submissions.map((s) => [s.score, s.rank])).toEqual([[90, 1], [50, 2], [10, null], [10, null]]);
    expect(submissions[0]).toMatchObject({ message: 'hello, "world"', breakdown: { pay: 5 }, day2_sent: true, email: expect.any(String) });
    expect(submissions[1].day2_sent).toBe(false);
  });
  it('DELETE removes a submission from the pool and the list; 404 when unknown', async () => {
    const id = await sub();
    expect((await rankedPool(env)).map((p) => p.id)).toContain(id);
    expect((await admin(`/api/admin/submissions/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await rankedPool(env)).map((p) => p.id)).not.toContain(id);
    expect((await (await admin('/api/admin/submissions')).json()).submissions).toHaveLength(0);
    expect((await admin('/api/admin/submissions/nope', { method: 'DELETE' })).status).toBe(404);
  });
  it('lists notes with email; deleting one removes it and broadcasts note_removed', async () => {
    await upsertNote(env.DB, { email: 'n@x.com', first_name: 'N', company: 'C', text: 'hi', show_tier: 1, tier: 'contender', created_at: 1, updated_at: 1 });
    const noteId = await noteIdFor('n@x.com');
    const { notes } = await (await admin('/api/admin/notes')).json();
    expect(notes[0]).toMatchObject({ email: 'n@x.com', noteId });

    const res = await SELF.fetch('https://hire.test/api/room/room-1/ws', { headers: { Upgrade: 'websocket' } });
    const ws = res.webSocket; ws.accept();
    const msgs = [];
    ws.addEventListener('message', (e) => msgs.push(JSON.parse(e.data)));
    expect((await admin(`/api/admin/notes/${noteId}`, { method: 'DELETE' })).status).toBe(200);
    let m;
    for (let i = 0; i < 600 && !(m = msgs.find((x) => x.t === 'note_removed')); i++) await new Promise((r) => setTimeout(r, 5));
    expect(m).toEqual({ t: 'note_removed', noteId });
    expect((await (await admin('/api/admin/notes')).json()).notes).toHaveLength(0);
    expect((await admin(`/api/admin/notes/${noteId}`, { method: 'DELETE' })).status).toBe(404);
  });
  it('CSV: header, quoting, and formula-injection prefix', async () => {
    await sub();
    const res = await admin('/api/admin/export.csv');
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toMatch(/attachment; filename="hire-submissions-\d{4}-\d{2}-\d{2}\.csv"/);
    const text = await res.text();
    const [header, row] = text.split('\r\n');
    expect(header.split(',')).toEqual(expect.arrayContaining(['id', 'email', 'tier', 'rank', 'base_min', 'systems', 'message']));
    expect(row).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(row).toContain('"hello, ""world"""');
  });
  it('csvCell handles prefixes and quoting', () => {
    for (const c of ['=1', '+1', '-1', '@a']) expect(csvCell(c)).toBe(`'${c}`);
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(-5)).toBe("'-5"); // non-strings are prefixed too
    expect(csvCell('5')).toBe('5');
  });
});
