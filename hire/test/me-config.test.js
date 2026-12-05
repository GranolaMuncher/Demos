import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { insertSubmission, markSubmission, upsertNote } from '../worker/store.js';
import { noteIdFor } from '../worker/noteid.js';
import { checkin, post, uniq } from './helpers.js';

const get = (path, token) => SELF.fetch(`https://hire.test${path}`, {
  headers: token ? { authorization: `Bearer ${token}` } : {} });

let n = 0;
const sub = (email, o = {}) => insertSubmission(env.DB, {
  id: `me${++n}`, draft_id: `med${n}`, email, first_name: 'Rita', hiring_company: 'Acme', confidential: 0,
  role_title: 'Head of RevOps', answers_json: '{}', score: 90, breakdown_json: '{}', tier: 'front_runner',
  disqualifiers_json: '[]', created_at: 1000 + n, ...o });

describe('GET /api/config', () => {
  it('returns the Turnstile sitekey and whether this is a dev server', async () => {
    const r = await get('/api/config');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ turnstileSitekey: '1x00000000000000000000AA', dev: true });
  });
});

describe('GET /api/me', () => {
  it('needs a session', async () => {
    expect((await get('/api/me')).status).toBe(401);
  });

  it('a signed token whose recruiter was deleted (data wipe) must check in again', async () => {
    const { token, email } = await checkin();
    expect((await get('/api/me', token)).status).toBe(200);
    await env.DB.prepare('DELETE FROM recruiters WHERE email=?').bind(email).run();
    expect((await get('/api/me', token)).status).toBe(401);
    expect((await get('/api/draft', token)).status).toBe(401);
  });

  it('returns the recruiter and their live submissions, newest first, with the tier line', async () => {
    const { token, email } = await checkin({ first_name: 'Rita', last_name: 'R', recruiter_type: 'agency', agency: 'Hire Co' });
    let me = await (await get('/api/me', token)).json();
    expect(me).toEqual({ recruiter: { first_name: 'Rita', last_name: 'R', agency: 'Hire Co', recruiter_type: 'agency' }, submissions: [], note: null });

    await sub(email, { id: 'old1', tier: 'not_this_time', disqualifiers_json: '["quota","onsite"]', hiring_company: 'Old Co', created_at: 10 });
    await sub(email, { id: 'new1', tier: 'contender', created_at: 20 });
    await sub(email, { id: 'gone1', created_at: 30 });
    await markSubmission(env.DB, 'gone1', { deleted_at: 31 });
    await sub('someone-else@example.com', { id: 'other1', created_at: 40 });

    me = await (await get('/api/me', token)).json();
    expect(me.submissions.map((s) => s.id)).toEqual(['new1', 'old1']);
    expect(me.submissions[0]).toEqual({ id: 'new1', tier: 'contender', stamp: 'UNDER REVIEW',
      line: expect.stringContaining('Lots here Nick will like'), hiring_company: 'Acme', role_title: 'Head of RevOps', created_at: 20, has_message: false });
    expect(me.submissions[1].line).toContain('a sales quota and a couple of other things');
    // Never the score.
    expect(JSON.stringify(me)).not.toContain('score');
  });

  it("returns the recruiter's own board note, so any device can edit or remove it", async () => {
    const { token, email } = await checkin();
    await upsertNote(env.DB, { email, first_name: 'Rita', company: 'Acme', text: 'hello <b>you</b>', show_tier: true, tier: 'contender', created_at: 5, updated_at: 6 });
    await upsertNote(env.DB, { email: `other${uniq()}@example.com`, first_name: 'O', company: 'X', text: 'not mine', show_tier: false, tier: 'contender', created_at: 7, updated_at: 7 });
    const me = await (await get('/api/me', token)).json();
    expect(me.note).toEqual({ noteId: await noteIdFor(env, email), text: 'hello <b>you</b>', show_tier: true });
    expect(JSON.stringify(me.note)).not.toContain(email);
  });
});

describe('GET /api/dev/outbox', () => {
  it('lists logged emails for one address when DEV=1', async () => {
    const email = `dev${uniq()}@example.com`;
    await post('/api/checkin/start', { first_name: 'D', last_name: 'V', email, linkedin: 'https://linkedin.com/in/d',
      recruiter_type: 'founder', turnstile: 'dev-pass' });
    const r = await get(`/api/dev/outbox?to=${encodeURIComponent(email)}`);
    expect(r.status).toBe(200);
    const { messages } = await r.json();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'code', to: email });
    expect(messages[0].text).toMatch(/\b\d{6}\b/);
  });

  it('is not there without DEV', async () => {
    const { handleDev } = await import('../worker/dev.js');
    const res = await handleDev(new Request('https://hire.test/api/dev/outbox'), { ...env, DEV: undefined });
    expect(res.status).toBe(404);
  });
});
