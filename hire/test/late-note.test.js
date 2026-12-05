// POST /api/submissions/:id/message: Milo takes a note after The Verdict.
import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { insertSubmission, getSubmission, listOutbox, markSubmission } from '../worker/store.js';
import { runScheduled } from '../worker/cron.js';
import { LIMITS } from '../public/shared/criteria.js';
import { checkin, uniq } from './helpers.js';

const call = (method, path, token, body) => SELF.fetch(`https://hire.test${path}`, {
  method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `9.9.${uniq()}.${uniq()}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body) });
const send = (token, id, message) => call('POST', `/api/submissions/${id}/message`, token, { message });

const sub = async (email, o = {}) => {
  const row = {
    id: crypto.randomUUID(), draft_id: crypto.randomUUID(), email, first_name: 'Rita', hiring_company: 'Acme Robotics', confidential: 0,
    role_title: 'Head of RevOps', answers_json: '{}', message: null, score: 90, breakdown_json: '{}', tier: 'front_runner',
    disqualifiers_json: '[]', created_at: Date.now(), nick_notified_at: null, ...o };
  await insertSubmission(env.DB, row);
  return row;
};
const lateMail = async (ref) => (await listOutbox(env.DB)).filter((r) => r.kind === 'late_note' && r.ref === ref);
// The email runs under ctx.waitUntil, after the response.
async function waitForLateMail(ref) {
  for (let i = 0; i < 100; i++) {
    const m = await lateMail(ref);
    if (m.length) return m;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`late note for ${ref} never landed`);
}

describe('POST /api/submissions/:id/message', () => {
  it('stores the note once, cleaned, and Nick gets a late-note email when he already heard about the visit', async () => {
    const { token, email } = await checkin({ first_name: 'Rita' });
    const s = await sub(email, { nick_notified_at: 123, hiring_company: 'Acme <Robotics>' });
    const r = await send(token, s.id, '  Thanks for the tour!\r\nLoved the <b>lounge</b>.\u0007  ');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, has_message: true });
    expect((await getSubmission(env.DB, s.id)).message).toBe('Thanks for the tour!\nLoved the <b>lounge</b>.');

    const [m] = await waitForLateMail(s.id);
    expect(m.to_addr).toBe(env.NICK_EMAIL);
    expect(m.subject).toBe('📮 Late note from Rita (Acme <Robotics> — Head of RevOps)');
    expect(m.text).toContain('Thanks for the tour!\nLoved the <b>lounge</b>.');
    expect(m.text).toContain('🔥 Front-runner · FAST-TRACKED');
    expect(m.text).toContain('https://hire.nick.day/admin');
    expect(m.html).toContain('Loved the &lt;b&gt;lounge&lt;/b&gt;.');
    expect(m.html).toContain('Acme &lt;Robotics&gt;');
    expect(m.html).not.toContain('<b>lounge');

    // A second note is refused, and the first one stays.
    const again = await send(token, s.id, 'Changed my mind');
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe('already_sent');
    expect((await getSubmission(env.DB, s.id)).message).toBe('Thanks for the tour!\nLoved the <b>lounge</b>.');
    expect(await lateMail(s.id)).toHaveLength(1);
  });

  it('a submission that already had a Mailroom note is 409 already_sent', async () => {
    const { token, email } = await checkin();
    const s = await sub(email, { message: 'Said hi on the way in' });
    const r = await send(token, s.id, 'And again');
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('already_sent');
  });

  it("someone else's submission is 403 not_yours; no session is 401", async () => {
    const a = await checkin(), b = await checkin();
    const s = await sub(a.email);
    const r = await send(b.token, s.id, 'Sneaky');
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('not_yours');
    expect((await send(null, s.id, 'Hi')).status).toBe(401);
    expect((await getSubmission(env.DB, s.id)).message).toBeNull();
  });

  it('an unknown, malformed or deleted submission is 404', async () => {
    const { token, email } = await checkin();
    expect((await send(token, crypto.randomUUID(), 'Hi')).status).toBe(404);
    expect((await send(token, 'not-a-uuid', 'Hi')).status).toBe(404);
    const s = await sub(email);
    await markSubmission(env.DB, s.id, { deleted_at: 5 });
    const r = await send(token, s.id, 'Hi');
    expect(r.status).toBe(404);
    expect((await r.json()).error.code).toBe('not_found');
  });

  it('validates like the Mailroom field: not empty, not too long, text only', async () => {
    const { token, email } = await checkin();
    const s = await sub(email);
    for (const bad of ['', '   ', '\u0000\u0007', 'x'.repeat(LIMITS.message + 1), 42, null]) {
      const r = await send(token, s.id, bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
      const e = (await r.json()).error;
      expect(e.code).toBe('invalid');
      expect(e.fields.message).toBeTruthy();
    }
    expect((await getSubmission(env.DB, s.id)).message).toBeNull();
    // Exactly the limit is fine.
    expect((await send(token, s.id, 'x'.repeat(LIMITS.message))).status).toBe(200);
  });

  it('is rate limited per email', async () => {
    const { token, email } = await checkin();
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push((await sub(email)).id);
    for (const id of ids.slice(0, 5)) expect((await send(token, id, 'Hello')).status).toBe(200);
    const r = await send(token, ids[5], 'Hello');
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe('slow_down');
  });

  it('sends Nick nothing while the visit is still waiting for the digest, and the digest carries the note', async () => {
    const { token, email } = await checkin({ first_name: 'Lena' });
    const s = await sub(email, { tier: 'long_shot', score: 40, hiring_company: `Digest Co ${uniq()}` });
    expect((await send(token, s.id, 'Late, but <keen>!')).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100)); // anything waitUntil would have sent has landed
    expect(await lateMail(s.id)).toHaveLength(0);

    // 18:00 America/Los_Angeles (PST) on a January evening.
    const at18 = Date.UTC(2026, 0, 11, 2, 0);
    await runScheduled(env, at18);
    const digest = (await listOutbox(env.DB)).filter((o) => o.kind === 'nick_digest' && o.html.includes(s.hiring_company)).pop();
    expect(digest).toBeTruthy();
    expect(digest.text).toContain('📮 Late, but <keen>!');
    expect(digest.html).toContain('📮 Late, but &lt;keen&gt;!');
    expect((await getSubmission(env.DB, s.id)).nick_notified_at).toBe(at18);
    expect(await lateMail(s.id)).toHaveLength(0);
  });

  it('a good fit whose instant notice is still pending gets the note in that notice instead', async () => {
    const { token, email } = await checkin();
    const now = Date.now();
    const s = await sub(email, { created_at: now - 20 * 60 * 1000 });
    expect((await send(token, s.id, 'Caught you late')).status).toBe(200);
    await runScheduled(env, now);
    const instant = (await listOutbox(env.DB)).filter((o) => o.kind === 'nick_instant' && o.ref === s.id);
    expect(instant).toHaveLength(1);
    expect(instant[0].text).toContain('MESSAGE\nCaught you late');
    expect(await lateMail(s.id)).toHaveLength(0);
  });
});

describe('GET /api/me has_message', () => {
  it('says which of their own submissions already hold a note', async () => {
    const { token, email } = await checkin();
    const a = await sub(email, { created_at: 10 });
    const b = await sub(email, { created_at: 20, message: 'Hi Nick' });
    await sub('someone-else@example.com', { created_at: 30, message: 'Not yours' });
    const get = async () => (await (await call('GET', '/api/me', token)).json()).submissions;
    expect((await get()).map((s) => [s.id, s.has_message])).toEqual([[b.id, true], [a.id, false]]);
    expect((await send(token, a.id, 'Me too')).status).toBe(200);
    expect((await get()).map((s) => [s.id, s.has_message])).toEqual([[b.id, true], [a.id, true]]);
    // Never the note itself.
    expect(JSON.stringify(await get())).not.toContain('Hi Nick');
  });
});
