import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { checkin, post } from './helpers.js';
import { IDEAL } from './fixtures.js';
import { insertSubmission } from '../worker/store.js';
import { noteIdFor } from '../worker/noteid.js';

const call = (method, token, body) => SELF.fetch('https://hire.test/api/notes', {
  method, headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined });
const list = async () => (await (await call('GET')).json()).notes;

let n = 0;
async function recruiter(sub = {}) {
  const c = await checkin();
  if (sub !== null) {
    n++;
    await insertSubmission(env.DB, { id: `nt${n}`, draft_id: `ntd${n}`, email: c.email, first_name: 'x', hiring_company: 'Acme', confidential: 0,
      role_title: 'R', answers_json: '{}', score: 80, breakdown_json: '{}', tier: 'front_runner', disqualifiers_json: '[]',
      created_at: Date.now(), ...sub });
  }
  return c;
}

beforeEach(async () => {
  for (const t of ['notes', 'submissions', 'rate_limits']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('notes API', () => {
  it('needs a session and a submission', async () => {
    expect((await call('PUT', null, { text: 'hi' })).status).toBe(401);
    const c = await recruiter(null);
    const r = await call('PUT', c.token, { text: 'hi', show_tier: true });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('submit_first');
  });
  it('a deleted-only submission still gets submit_first', async () => {
    const c = await recruiter({ deleted_at: 5 });
    expect((await call('PUT', c.token, { text: 'hi' })).status).toBe(403);
  });
  it('pins a note, public view has no email or last name, noteId is 12 hex', async () => {
    const c = await recruiter();
    const r = await call('PUT', c.token, { text: '  Hello   board ', show_tier: true });
    expect(r.status).toBe(200);
    const notes = await list();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ first_name: 'Rita', company: 'Acme', text: 'Hello board', emoji: '🔥' });
    expect(notes[0].noteId).toMatch(/^[0-9a-f]{12}$/);
    expect(notes[0].noteId).toBe(await noteIdFor(env, c.email));
    const raw = JSON.stringify(notes);
    expect(raw).not.toContain(c.email);
    expect(raw).not.toContain('Recruiter');
  });
  it('a second PUT replaces the note', async () => {
    const c = await recruiter();
    await call('PUT', c.token, { text: 'one', show_tier: true });
    await call('PUT', c.token, { text: 'two', show_tier: true });
    const notes = await list();
    expect(notes.map((x) => x.text)).toEqual(['two']);
  });
  it('show_tier false gives null emoji', async () => {
    const c = await recruiter();
    await call('PUT', c.token, { text: 'quiet', show_tier: false });
    expect((await list())[0].emoji).toBeNull();
  });
  it('confidential shows Stealth company', async () => {
    const c = await recruiter({ confidential: 1, hiring_company: 'RealName' });
    await call('PUT', c.token, { text: 'shh', show_tier: true });
    const notes = await list();
    expect(notes[0].company).toBe('Stealth company');
    expect(JSON.stringify(notes)).not.toContain('RealName');
  });
  it('length limit counts characters, not code units', async () => {
    const c = await recruiter();
    expect((await call('PUT', c.token, { text: 'a'.repeat(141) })).status).toBe(400);
    expect((await call('PUT', c.token, { text: '😀'.repeat(140) })).status).toBe(200);
    expect((await call('PUT', c.token, { text: '😀'.repeat(141) })).status).toBe(400);
    expect((await call('PUT', c.token, { text: '   ' })).status).toBe(400);
    expect((await call('PUT', c.token, {})).status).toBe(400);
  });
  it('rejects profanity, leetspeak, stretched words and URLs', async () => {
    const c = await recruiter();
    for (const text of ['this is shit', 'sh1t', 'SH!T'.replace('!', 'i'), 'shiiit', 's h1t'.replace(' ', ''), 'see http://x.io', 'go to www.x.io', 'x.com/spam']) {
      const r = await call('PUT', c.token, { text });
      expect(r.status, text).toBe(400);
      expect((await r.json()).error.code).toBe('not_allowed');
    }
    expect((await call('PUT', c.token, { text: 'Great classic assessment, thanks!' })).status).toBe(200);
  });
  it('stores markup as typed and returns it as a plain string', async () => {
    const c = await recruiter();
    const text = '<img src=x onerror=alert(1)>';
    expect((await call('PUT', c.token, { text })).status).toBe(200);
    expect((await list())[0].text).toBe(text);
  });
  it('rate limits to 10 per hour', async () => {
    const c = await recruiter();
    for (let i = 0; i < 10; i++) expect((await call('PUT', c.token, { text: `n${i}` })).status).toBe(200);
    expect((await call('PUT', c.token, { text: 'n11' })).status).toBe(429);
  });
  it('DELETE removes only your own note', async () => {
    const a = await recruiter(), b = await recruiter();
    await call('PUT', a.token, { text: 'a' });
    await call('PUT', b.token, { text: 'b' });
    expect((await call('DELETE')).status).toBe(401);
    expect((await call('DELETE', a.token)).status).toBe(200);
    expect((await list()).map((x) => x.text)).toEqual(['b']);
  });
  it('lists newest first, at most 50', async () => {
    for (let i = 0; i < 52; i++) {
      await env.DB.prepare('INSERT INTO notes (email,first_name,company,text,show_tier,tier,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(`e${i}@x.com`, 'F', 'C', `t${i}`, 0, 'contender', i, i).run();
    }
    const notes = await list();
    expect(notes).toHaveLength(50);
    expect(notes[0].text).toBe('t51');
  });
  it('broadcasts note and note_removed to connected sockets', async () => {
    const res = await SELF.fetch('https://hire.test/api/room/room-1/ws', { headers: { Upgrade: 'websocket' } });
    const ws = res.webSocket; ws.accept();
    const msgs = [];
    ws.addEventListener('message', (e) => { msgs.push(JSON.parse(e.data)); });
    const until = async (p) => { for (let i = 0; i < 600; i++) { const m = msgs.find(p); if (m) return m; await new Promise((r) => setTimeout(r, 5)); } throw new Error(JSON.stringify(msgs)); };
    const c = await recruiter();
    await call('PUT', c.token, { text: 'live!' });
    const m = await until((x) => x.t === 'note');
    expect(m.note).toMatchObject({ text: 'live!', first_name: 'Rita' });
    expect(JSON.stringify(m)).not.toContain(c.email);
    await call('DELETE', c.token);
    expect((await until((x) => x.t === 'note_removed')).noteId).toBe(m.note.noteId);
    ws.close(1000, 'bye');
  });
});

describe('note ids', () => {
  it('are a keyed HMAC: not SHA-256(email), stable per secret, different under another secret', async () => {
    const { createHash } = await import('node:crypto');
    const id = await noteIdFor(env, 'a@x.com');
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(id).not.toBe(createHash('sha256').update('a@x.com').digest('hex').slice(0, 12));
    expect(await noteIdFor(env, 'a@x.com')).toBe(id);
    expect(await noteIdFor(env, 'b@x.com')).not.toBe(id);
    expect(await noteIdFor({ SESSION_SECRET: 'another-secret' }, 'a@x.com')).not.toBe(id);
    await expect(noteIdFor({}, 'a@x.com')).rejects.toThrow();
  });
});
