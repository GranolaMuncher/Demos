import { env } from 'cloudflare:test';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { insertSubmission, listOutbox, getSubmission, insertOutbox } from '../worker/store.js';
import { rankedPool, rankOf } from '../worker/leaderboard.js';
import { runScheduled } from '../worker/cron.js';
import { hit } from '../worker/ratelimit.js';

const H = 3600 * 1000;
const DAY = 24 * H;
let n = 0;
const sub = (o = {}) => {
  n++;
  return { id: `lb${n}`, draft_id: `lbd${n}`, email: `lb${n}@x.com`, first_name: `First${n}`, hiring_company: `Co${n}`,
    confidential: 0, role_title: 'R', posting_url: null, answers_json: '{}', message: 'secret message', score: 50,
    breakdown_json: '{}', tier: 'contender', disqualifiers_json: '[]', created_at: 1_000_000, nick_notified_at: 1, ...o };
};
const add = async (o) => { const s = sub(o); await insertSubmission(env.DB, s); return s; };

beforeEach(async () => {
  for (const t of ['submissions', 'outbox', 'rate_limits']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});
afterEach(() => vi.unstubAllGlobals());

describe('leaderboard', () => {
  const now = 100 * DAY;
  it('excludes not_this_time, deleted and 31-day-old rows; orders by score then earlier row', async () => {
    const a = await add({ score: 80, created_at: now - H });
    const b = await add({ score: 90, created_at: now - 2 * H });
    const c = await add({ score: 80, created_at: now - 3 * H });
    await add({ score: 99, tier: 'not_this_time', created_at: now - H });
    await add({ score: 99, deleted_at: 5, created_at: now - H });
    await add({ score: 99, created_at: now - 31 * DAY });
    const pool = await rankedPool(env, now);
    expect(pool.map((p) => p.id)).toEqual([b.id, c.id, a.id]);
    expect(pool[0]).toMatchObject({ company_display: b.hiring_company, tier: 'contender', emoji: '👀', score: 90 });
    expect(await rankOf(env, c.id, now)).toEqual({ rank: 2, of: 3 });
    expect(await rankOf(env, 'nope', now)).toBeNull();
  });
  it('confidential shows Stealth company', async () => {
    const a = await add({ confidential: 1, hiring_company: 'RealName', created_at: now - H });
    expect((await rankedPool(env, now))[0]).toMatchObject({ id: a.id, company_display: 'Stealth company' });
  });
});

describe('day-2', () => {
  it('sends nothing at 23h, one at 25h, none on rerun, never for not_this_time; leaks nothing', async () => {
    const t0 = Date.UTC(2026, 0, 10, 12, 0);
    const mine = await add({ created_at: t0, email: 'me@x.com', first_name: 'Mina', score: 41, hiring_company: 'MyCo' });
    const nt = await add({ created_at: t0, tier: 'not_this_time', score: 3, nick_notified_at: 1 });
    const others = [];
    for (let i = 0; i < 6; i++) others.push(await add({ created_at: t0 + 1000 + i, score: 77 + i, first_name: `Zed${i}`, email: `o${i}@x.com`, hiring_company: `Other${i}`, day2_sent_at: 1 }));
    const priv = await add({ created_at: t0, confidential: 1, hiring_company: 'LeakyName', score: 85, day2_sent_at: 1 });

    let r = await runScheduled(env, t0 + 23 * H);
    expect(r.day2).toBe(0);
    r = await runScheduled(env, t0 + 25 * H);
    expect(r.day2).toBe(1);
    r = await runScheduled(env, t0 + 26 * H);
    expect(r.day2).toBe(0);
    const out = (await listOutbox(env.DB)).filter((o) => o.kind === 'day2');
    expect(out).toHaveLength(1);
    expect(out[0].to_addr).toBe('me@x.com');
    expect((await getSubmission(env.DB, mine.id)).day2_sent_at).toBe(t0 + 25 * H);
    expect((await getSubmission(env.DB, nt.id)).day2_sent_at).toBeNull();
    const body = out[0].html + out[0].text + out[0].subject;
    expect(body).toContain('#8 of 8');
    expect(body).toContain('MyCo');
    expect(body).toContain('Other5');
    expect(body).toContain('Stealth company');
    for (const o of others) { expect(body).not.toContain(o.first_name); expect(body).not.toContain(o.email); }
    expect(body).not.toContain('LeakyName');
    expect(body).not.toMatch(/\b(77|78|79|80|81|82|85|41)\b/);
  });
});

describe('day-2 counts', () => {
  it('counts distinct recruiters, not roles', async () => {
    const t0 = Date.UTC(2026, 0, 12, 12, 0);
    await add({ created_at: t0, email: 'solo@x.com', score: 60 });
    await add({ created_at: t0 + 1, email: 'multi@x.com', score: 70, day2_sent_at: 1 });
    await add({ created_at: t0 + 2, email: 'multi@x.com', score: 80, day2_sent_at: 1 });
    expect((await runScheduled(env, t0 + 25 * H)).day2).toBe(1);
    const m = (await listOutbox(env.DB)).find((o) => o.kind === 'day2');
    expect(m.to_addr).toBe('solo@x.com');
    expect(m.text).toContain('#3 of 3 in the running, from 2 recruiters competing for Nick');
    expect(m.html).toContain('from 2 recruiters');
    expect(m.text).not.toMatch(/of 3 recruiters/);
  });
});

describe('un-notified good fits (submit cut off before its emails)', () => {
  const t0 = Date.UTC(2026, 2, 3, 10, 0);
  const M = 60_000;
  it('sends the instant notice once, only after 10 minutes, only for front-runners and contenders', async () => {
    const fr = await add({ tier: 'front_runner', nick_notified_at: null, created_at: t0, hiring_company: 'LostCo', role_title: 'Head of X' });
    const ct = await add({ tier: 'contender', nick_notified_at: null, created_at: t0 });
    const ls = await add({ tier: 'long_shot', nick_notified_at: null, created_at: t0 });
    const gone = await add({ tier: 'front_runner', nick_notified_at: null, created_at: t0, deleted_at: t0 + M });
    const done = await add({ tier: 'front_runner', created_at: t0 }); // nick_notified_at already set
    const nick = async () => (await listOutbox(env.DB)).filter((o) => o.kind === 'nick_instant');

    expect((await runScheduled(env, t0 + 9 * M)).notified).toBe(0);
    expect(await nick()).toHaveLength(0);

    expect((await runScheduled(env, t0 + 11 * M)).notified).toBe(2);
    const out = await nick();
    expect(out.map((o) => o.ref).sort()).toEqual([fr.id, ct.id].sort());
    expect(out.every((o) => o.to_addr === env.NICK_EMAIL)).toBe(true);
    expect(out.find((o) => o.ref === fr.id).subject).toContain('LostCo');
    expect((await getSubmission(env.DB, fr.id)).nick_notified_at).toBe(t0 + 11 * M);
    expect((await getSubmission(env.DB, ls.id)).nick_notified_at).toBeNull();
    expect((await getSubmission(env.DB, gone.id)).nick_notified_at).toBeNull();
    expect((await getSubmission(env.DB, done.id)).nick_notified_at).toBe(1);

    expect((await runScheduled(env, t0 + 71 * M)).notified).toBe(0);
    expect(await nick()).toHaveLength(2);
  });
  it('a row whose notice already went out (mark lost) is only marked, not re-sent', async () => {
    const fr = await add({ tier: 'front_runner', nick_notified_at: null, created_at: t0 });
    await insertOutbox(env.DB, { to: env.NICK_EMAIL, subject: 's', kind: 'nick_instant', ref: fr.id, status: 'logged' });
    expect((await runScheduled(env, t0 + 20 * M)).notified).toBe(0);
    expect((await listOutbox(env.DB)).filter((o) => o.kind === 'nick_instant')).toHaveLength(1);
    expect((await getSubmission(env.DB, fr.id)).nick_notified_at).toBe(t0 + 20 * M);
  });
});

describe('digest', () => {
  const day = Date.UTC(2026, 0, 10);
  // 18:00 America/Los_Angeles in January = 02:00 UTC next day (PST, UTC-8)
  const at18 = Date.UTC(2026, 0, 11, 2, 0);
  it('sends one digest at 18:00 LA, marks both, nothing next day or at 17:00', async () => {
    const a = await add({ tier: 'long_shot', nick_notified_at: null, created_at: day });
    const b = await add({ tier: 'not_this_time', nick_notified_at: null, created_at: day });
    expect((await runScheduled(env, at18 - H)).digest).toBe(0);
    expect((await listOutbox(env.DB)).filter((o) => o.kind === 'nick_digest')).toHaveLength(0);
    expect((await runScheduled(env, at18)).digest).toBe(2);
    const out = (await listOutbox(env.DB)).filter((o) => o.kind === 'nick_digest');
    expect(out).toHaveLength(1);
    expect(out[0].to_addr).toBe(env.NICK_EMAIL);
    expect(out[0].html).toContain(a.hiring_company);
    expect(out[0].html).toContain(b.hiring_company);
    expect((await getSubmission(env.DB, a.id)).nick_notified_at).toBe(at18);
    expect((await getSubmission(env.DB, b.id)).nick_notified_at).toBe(at18);
    expect((await runScheduled(env, at18 + DAY)).digest).toBe(0);
    expect((await listOutbox(env.DB)).filter((o) => o.kind === 'nick_digest')).toHaveLength(1);
  });
});

describe('retries and housekeeping', () => {
  it('retries failed rows (attempts < 5) and marks sent on 200', async () => {
    const live = { ...env, EMAIL_MODE: 'resend' };
    const id = await insertOutbox(env.DB, { to: 'x@y.com', subject: 's', html: '<p>h</p>', text: 't', kind: 'k', status: 'failed' });
    await env.DB.prepare('UPDATE outbox SET attempts=1 WHERE id=?').bind(id).run();
    const exhausted = await insertOutbox(env.DB, { to: 'x@y.com', subject: 's2', kind: 'k', status: 'failed' });
    await env.DB.prepare('UPDATE outbox SET attempts=5 WHERE id=?').bind(exhausted).run();
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await runScheduled(live, 5 * DAY);
    expect(r.retried).toBe(1);
    expect(f).toHaveBeenCalledTimes(1);
    const rows = await listOutbox(env.DB);
    expect(rows.find((x) => x.id === id)).toMatchObject({ status: 'sent', attempts: 2 });
    expect(rows.find((x) => x.id === exhausted).status).toBe('failed');
    expect((await runScheduled(live, 5 * DAY)).retried).toBe(0);
  });
  it('a still-failing retry stays failed and counts the attempt', async () => {
    const live = { ...env, EMAIL_MODE: 'resend' };
    const id = await insertOutbox(env.DB, { to: 'x@y.com', subject: 's', kind: 'k', status: 'failed' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    await runScheduled(live, 5 * DAY);
    expect((await listOutbox(env.DB)).find((x) => x.id === id)).toMatchObject({ status: 'failed', attempts: 1 });
  });
  it('never retries a failed code email (a late code is a wrong code)', async () => {
    const live = { ...env, EMAIL_MODE: 'resend' };
    const id = await insertOutbox(env.DB, { to: 'x@y.com', subject: 'code', text: '123456', kind: 'code', status: 'failed' }, 5 * DAY - 60_000);
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    expect((await runScheduled(live, 5 * DAY)).retried).toBe(0);
    expect(f).not.toHaveBeenCalled();
    expect((await listOutbox(env.DB)).find((x) => x.id === id)).toMatchObject({ status: 'failed', attempts: 0 });
  });
  it('prunes outbox rows older than 30 days, and code rows once the code has expired', async () => {
    const now = 60 * DAY;
    const old = await insertOutbox(env.DB, { to: 'a@x.com', subject: 'old', kind: 'recruiter_confirm', status: 'sent' }, now - 31 * DAY);
    const recent = await insertOutbox(env.DB, { to: 'a@x.com', subject: 'recent', kind: 'recruiter_confirm', status: 'sent' }, now - 29 * DAY);
    const staleCode = await insertOutbox(env.DB, { to: 'a@x.com', subject: 'c1', text: '111111', kind: 'code', status: 'sent' }, now - 16 * 60_000);
    const liveCode = await insertOutbox(env.DB, { to: 'a@x.com', subject: 'c2', text: '222222', kind: 'code', status: 'logged' }, now - 5 * 60_000);
    await runScheduled(env, now);
    const ids = (await listOutbox(env.DB)).map((r) => r.id);
    expect(ids).not.toContain(old);
    expect(ids).not.toContain(staleCode);
    expect(ids).toContain(recent);
    expect(ids).toContain(liveCode);
  });
  it('prunes rate_limits windows that ended over a day ago', async () => {
    const now = 50 * DAY;
    await hit(env, 'old', 5, 60, now - 2 * DAY);
    await hit(env, 'fresh', 5, 60, now - 1000);
    await runScheduled(env, now);
    const keys = (await env.DB.prepare('SELECT key FROM rate_limits').all()).results.map((r) => r.key);
    expect(keys).toEqual(['fresh']);
  });
});
