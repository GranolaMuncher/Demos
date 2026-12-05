import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { submit } from '../worker/submit.js';
import { listOutbox, getSubmission } from '../worker/store.js';
import { STATIONS } from '../public/shared/criteria.js';
import { IDEAL } from './fixtures.js';
import { checkin, post, uniq, codeFor } from './helpers.js';

const call = (method, path, token, body, headers = {}) => SELF.fetch(`https://hire.test${path}`, {
  method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `7.7.${uniq()}.${uniq()}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  body: body === undefined ? undefined : JSON.stringify(body) });

const META = { hiring_company: 'Acme Corp', confidential: false, role_title: 'Head of RevOps', posting_url: 'https://acme.example/jobs/1' };
const stationAnswers = (id, a = IDEAL) => Object.fromEntries(STATIONS.find((s) => s.id === id).fields.filter((f) => f.id in a).map((f) => [f.id, a[f.id]]));
const putStation = (token, draft_id, id, a, meta) => call('PUT', '/api/draft', token, { draft_id, station: id, answers: stationAnswers(id, a), ...(meta ? { meta } : {}) });
async function fillDraft(token, a = IDEAL, skip = []) {
  const draft_id = crypto.randomUUID();
  let first = true;
  for (const s of STATIONS) {
    if (s.id === 'mailroom' || skip.includes(s.id)) continue;
    const r = await putStation(token, draft_id, s.id, a, first ? META : undefined);
    expect(r.status).toBe(200);
    first = false;
  }
  return draft_id;
}
// Submit's emails run under ctx.waitUntil, after the response: wait for them to land.
async function emailsDone(submissionId) {
  for (let i = 0; i < 100; i++) {
    const sub = await getSubmission(env.DB, submissionId);
    const rc = await env.DB.prepare("SELECT 1 FROM outbox WHERE kind='recruiter_confirm' AND ref=?").bind(submissionId).first();
    if (sub && rc && (!['front_runner', 'contender'].includes(sub.tier) || sub.nick_notified_at)) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`emails for ${submissionId} never landed`);
}
const mail = async (to, kind) => (await listOutbox(env.DB)).filter((r) => r.to_addr === to && r.kind === kind);

describe('drafts', () => {
  it('PUT several stations; GET returns merged answers; a second session sees the same draft', async () => {
    const { token, email, body } = await checkin();
    expect(await (await call('GET', '/api/draft', token)).json()).toEqual({ draft: null });
    const draft_id = crypto.randomUUID();
    let r = await putStation(token, draft_id, 'payroll', IDEAL, META);
    expect(await r.json()).toEqual({ done_stations: ['payroll'] });
    r = await putStation(token, draft_id, 'travel', IDEAL);
    expect((await r.json()).done_stations).toEqual(['payroll', 'travel']);
    // another device: fresh code, fresh session
    await post('/api/checkin/start', body);
    const v = await post('/api/checkin/verify', { email, code: await codeFor(email) });
    const token2 = (await v.json()).token;
    const g = await (await call('GET', '/api/draft', token2)).json();
    expect(g.draft_id).toBe(draft_id);
    expect(g.meta).toEqual(META);
    expect(g.done_stations).toEqual(['payroll', 'travel']);
    expect(g.answers).toMatchObject({ base_min: 200000, remote: 'remote', quota: false });
    expect(g.answers.lane).toBeUndefined();
  });

  it('validates only the posted station and rejects bad data', async () => {
    const { token } = await checkin();
    const draft_id = crypto.randomUUID();
    let r = await call('PUT', '/api/draft', token, { draft_id, station: 'payroll', answers: { ...stationAnswers('payroll'), base_min: 'lots' } });
    expect(r.status).toBe(400);
    expect((await r.json()).error.fields.base_min).toBeTruthy();
    r = await call('PUT', '/api/draft', token, { draft_id, station: 'nowhere', answers: {} });
    expect(r.status).toBe(400);
    r = await call('PUT', '/api/draft', token, { draft_id: 'not-a-uuid', station: 'payroll', answers: stationAnswers('payroll') });
    expect(r.status).toBe(400);
    r = await call('PUT', '/api/draft', token, { draft_id, station: 'payroll', answers: stationAnswers('payroll'), meta: { ...META, hiring_company: 'x'.repeat(81) } });
    expect(r.status).toBe(400);
    // conditional field belongs to its station
    r = await call('PUT', '/api/draft', token, { draft_id, station: 'travel', answers: { ...stationAnswers('travel'), remote: 'hybrid' } });
    expect(r.status).toBe(400);
    expect((await r.json()).error.fields.onsite_days).toBeTruthy();
  });

  it("someone else's draft_id is 403 not_yours; no session is 401", async () => {
    const a = await checkin(), b = await checkin();
    const draft_id = crypto.randomUUID();
    expect((await putStation(a.token, draft_id, 'payroll', IDEAL, META)).status).toBe(200);
    const r = await putStation(b.token, draft_id, 'payroll', IDEAL);
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('not_yours');
    expect((await call('GET', '/api/draft', null)).status).toBe(401);
    expect((await call('PUT', '/api/draft', null, {})).status).toBe(401);
    expect((await call('POST', '/api/submit', null, { draft_id })).status).toBe(401);
  });
});

describe('submit', () => {
  it('missing travel is 409 incomplete', async () => {
    const { token } = await checkin();
    const draft_id = await fillDraft(token, IDEAL, ['travel']);
    const r = await call('POST', '/api/submit', token, { draft_id });
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.error.code).toBe('incomplete');
    expect(j.error.missing).toEqual(['travel']);
  });

  it('ideal answers submit as front_runner; one recruiter_confirm and one nick_instant', async () => {
    const { token, email } = await checkin();
    const draft_id = await fillDraft(token);
    await call('PUT', '/api/draft', token, { draft_id, station: 'mailroom', answers: { message: 'Happy to chat <b>anytime</b>' } });
    const r = await call('POST', '/api/submit', token, { draft_id });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ tier: 'front_runner', stamp: 'FAST-TRACKED' });
    expect(j.line).toContain('top of Nick');
    expect(Object.keys(j).sort()).toEqual(['line', 'stamp', 'submission_id', 'tier']);
    await emailsDone(j.submission_id);
    const rc = await mail(email, 'recruiter_confirm');
    expect(rc).toHaveLength(1);
    expect(rc[0].text).toContain('leaderboard drops tomorrow');
    expect(rc[0].text).toContain('Front-runner');
    expect(rc[0].text).not.toMatch(/\b100\b/);
    const ni = await env.DB.prepare("SELECT * FROM outbox WHERE kind='nick_instant' AND ref=?").bind(j.submission_id).all();
    expect(ni.results).toHaveLength(1);
    const m = ni.results[0];
    expect(m.to_addr).toBe('me@nick.day');
    expect(m.subject).toBe('🔥 Front-runner · Acme Corp · Head of RevOps');
    expect(m.html).toContain('https://hire.nick.day/admin');
    expect(m.html).toContain('&lt;b&gt;anytime&lt;/b&gt;');
    expect(m.html).not.toContain('<b>anytime');
    expect(m.text).toContain('Base salary, low end');
    expect(m.text).toContain('linkedin.com/in/rita');
    expect((await getSubmission(env.DB, j.submission_id)).nick_notified_at).toBeTruthy();
  });

  it('3 concurrent submits: one row, one of each email, identical responses', async () => {
    const { token, email } = await checkin();
    const draft_id = await fillDraft(token);
    const rs = await Promise.all([1, 2, 3].map(() => call('POST', '/api/submit', token, { draft_id })));
    const js = await Promise.all(rs.map((r) => { expect(r.status).toBe(200); return r.json(); }));
    expect(js[1]).toEqual(js[0]);
    expect(js[2]).toEqual(js[0]);
    const rows = await env.DB.prepare('SELECT id FROM submissions WHERE draft_id=?').bind(draft_id).all();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0].id).toBe(js[0].submission_id);
    await emailsDone(js[0].submission_id);
    expect(await mail(email, 'recruiter_confirm')).toHaveLength(1);
    expect((await env.DB.prepare("SELECT id FROM outbox WHERE kind='nick_instant' AND ref=?").bind(js[0].submission_id).all()).results).toHaveLength(1);
    // and a later repeat is the same
    expect(await (await call('POST', '/api/submit', token, { draft_id })).json()).toEqual(js[0]);
  });

  it('long_shot sends no nick_instant', async () => {
    const { token, email } = await checkin();
    const weak = { ...IDEAL, base_min: 120000, base_max: 130000, equity: 'none', health: false, employment: 'c2h', bonus_pct: 40,
      lane: 'other', lane_other: 'Something', scope: 'maintain', leads_team: false, remote: 'hybrid', onsite_days: 3,
      travel_pct: '25_50', stage: 'enterprise', ai_posture: 'early' };
    const draft_id = await fillDraft(token, weak);
    const j = await (await call('POST', '/api/submit', token, { draft_id })).json();
    expect(j.tier).toBe('long_shot');
    await emailsDone(j.submission_id);
    expect(await mail(email, 'recruiter_confirm')).toHaveLength(1);
    expect((await env.DB.prepare("SELECT id FROM outbox WHERE kind='nick_instant' AND ref=?").bind(j.submission_id).all()).results).toHaveLength(0);
    expect((await getSubmission(env.DB, j.submission_id)).nick_notified_at).toBeNull();
  });

  it('not_this_time line names the disqualifier', async () => {
    const { token } = await checkin();
    const draft_id = await fillDraft(token, { ...IDEAL, quota: true });
    const j = await (await call('POST', '/api/submit', token, { draft_id })).json();
    expect(j.tier).toBe('not_this_time');
    expect(j.line).toContain('a sales quota');
  });

  it('1001-char message is 400; 20KB body is 413; unknown draft is 404', async () => {
    const { token } = await checkin();
    const draft_id = await fillDraft(token);
    let r = await call('PUT', '/api/draft', token, { draft_id, station: 'mailroom', answers: { message: 'x'.repeat(1001) } });
    expect(r.status).toBe(400);
    r = await call('PUT', '/api/draft', token, { draft_id, station: 'mailroom', answers: { message: 'x'.repeat(20 * 1024) } });
    expect(r.status).toBe(413);
    r = await call('POST', '/api/submit', token, { draft_id: crypto.randomUUID() });
    expect(r.status).toBe(404);
  });

  it("can't submit someone else's draft; hostile company is escaped in email", async () => {
    const a = await checkin(), b = await checkin();
    const draft_id = crypto.randomUUID();
    for (const s of STATIONS.filter((x) => x.id !== 'mailroom')) {
      await putStation(a.token, draft_id, s.id, IDEAL, s.id === 'payroll' ? { ...META, hiring_company: '<script>alert(1)</script>', role_title: 'R\r\nBcc: x@y.z' } : undefined);
    }
    expect((await call('POST', '/api/submit', b.token, { draft_id })).status).toBe(403);
    const j = await (await call('POST', '/api/submit', a.token, { draft_id })).json();
    expect(j.submission_id).toBeTruthy();
    await emailsDone(j.submission_id);
    const m = (await env.DB.prepare("SELECT * FROM outbox WHERE kind='nick_instant' AND ref=?").bind(j.submission_id).first());
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
});

describe('submit rate limit', () => {
  it('11th submit from one IP in a day is 429', async () => {
    const { token } = await checkin();
    const ip = { 'CF-Connecting-IP': '8.8.8.8' };
    let last;
    for (let i = 0; i < 11; i++) last = await call('POST', '/api/submit', token, { draft_id: crypto.randomUUID() }, ip);
    expect(last.status).toBe(429);
  });
});

describe('submit emails survive a disconnect', () => {
  it('the emails are handed to ctx.waitUntil and land after the response', async () => {
    const { token, email } = await checkin();
    const draft_id = await fillDraft(token);
    const pending = [];
    const ctx = { waitUntil: (p) => pending.push(p) };
    const req = new Request('https://hire.test/api/submit', { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'CF-Connecting-IP': `6.6.${uniq()}.1` },
      body: JSON.stringify({ draft_id }) });
    const res = await submit(req, env, ctx);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.tier).toBe('front_runner');
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(await mail(email, 'recruiter_confirm')).toHaveLength(1);
    expect((await env.DB.prepare("SELECT id FROM outbox WHERE kind='nick_instant' AND ref=?").bind(j.submission_id).all()).results).toHaveLength(1);
    expect((await getSubmission(env.DB, j.submission_id)).nick_notified_at).toBeTruthy();
  });
});

describe('submit repeat vs rate limit', () => {
  it('a repeat of a stored submission returns its result even when the IP is out of submits', async () => {
    const { token } = await checkin();
    const ip = { 'CF-Connecting-IP': `5.5.${uniq()}.${uniq()}` };
    const draft_id = await fillDraft(token);
    const first = await call('POST', '/api/submit', token, { draft_id }, ip);
    expect(first.status).toBe(200);
    const j = await first.json();
    await emailsDone(j.submission_id);
    for (let i = 0; i < 10; i++) await call('POST', '/api/submit', token, { draft_id: crypto.randomUUID() }, ip);
    expect((await call('POST', '/api/submit', token, { draft_id: crypto.randomUUID() }, ip)).status).toBe(429);
    const again = await call('POST', '/api/submit', token, { draft_id }, ip);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(j);
  });
});
