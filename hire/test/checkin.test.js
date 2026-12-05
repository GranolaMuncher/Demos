import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { listOutbox } from '../worker/store.js';
import { verifySession, signSession } from '../worker/session.js';
import { sendEmail } from '../worker/email.js';
import { checkinStart } from '../worker/checkin.js';
import { escapeHtml } from '../worker/templates.js';
import { uniq, lc, base, post, codeFor } from './helpers.js';

afterEach(() => vi.unstubAllGlobals());

describe('checkin', () => {
  it('start + verify returns a token mapping back to the (normalised) email', async () => {
    const b = base();
    const s = await post('/api/checkin/start', b);
    expect(s.status).toBe(200);
    expect(await s.json()).toEqual({ sent: true });
    const code = await codeFor(lc(b.email));
    const v = await post('/api/checkin/verify', { email: b.email.toUpperCase(), code });
    expect(v.status).toBe(200);
    const j = await v.json();
    expect(j.recruiter.first_name).toBe('Rita');
    expect(await verifySession(env, j.token)).toBe(lc(b.email));
    // code is single use
    expect((await post('/api/checkin/verify', { email: b.email, code })).status).toBe(410);
  });

  it('stores only a hash of the code', async () => {
    const b = base();
    await post('/api/checkin/start', b);
    const code = await codeFor(lc(b.email));
    const row = await env.DB.prepare('SELECT code_hash FROM codes WHERE email=?').bind(lc(b.email)).first();
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.code_hash).not.toContain(code);
  });

  it('wrong code is 401; five wrong burn the code (410 even with the right one)', async () => {
    const b = base();
    await post('/api/checkin/start', b);
    const code = await codeFor(lc(b.email));
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await post('/api/checkin/verify', { email: b.email, code: wrong });
      expect(r.status).toBe(401);
      expect((await r.json()).error.code).toBe('wrong_code');
    }
    const r = await post('/api/checkin/verify', { email: b.email, code });
    expect(r.status).toBe(410);
    expect((await r.json()).error.code).toBe('expired');
  });

  it('expires after 15 minutes (X-Test-Now)', async () => {
    const b = base();
    const t0 = Date.now();
    await post('/api/checkin/start', b, { 'X-Test-Now': String(t0) });
    const code = await codeFor(lc(b.email));
    const r = await post('/api/checkin/verify', { email: b.email, code }, { 'X-Test-Now': String(t0 + 15 * 60 * 1000 + 1000) });
    expect(r.status).toBe(410);
  });

  it('4th start for the same email within 15 minutes is 429', async () => {
    const b = base();
    for (let i = 0; i < 3; i++) expect((await post('/api/checkin/start', b)).status).toBe(200);
    const r = await post('/api/checkin/start', b);
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe('slow_down');
  });

  it('validates fields', async () => {
    for (const bad of [{ email: 'nope' }, { linkedin: 'https://example.com/x' }, { first_name: 'x'.repeat(61) },
      { recruiter_type: 'wizard' }, { recruiter_type: 'agency', agency: 'x'.repeat(81) }]) {
      const r = await post('/api/checkin/start', base(bad));
      expect(r.status).toBe(400);
      const j = await r.json();
      expect(j.error.code).toBe('invalid');
      expect(Object.keys(j.error.fields).length).toBeGreaterThan(0);
    }
  });

  it('bad Turnstile token is 403; Turnstile fetch throwing is 503', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    let r = await post('/api/checkin/start', base({ turnstile: 'bad' }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('turnstile');
    vi.stubGlobal('fetch', async () => { throw new Error('boom'); });
    r = await post('/api/checkin/start', base({ turnstile: 'bad' }));
    expect(r.status).toBe(503);
    expect((await r.json()).error.code).toBe('turnstile_unavailable');
    vi.stubGlobal('fetch', async () => new Response('no', { status: 500 }));
    r = await post('/api/checkin/start', base({ turnstile: 'bad' }));
    expect(r.status).toBe(503);
  });

  it('hostile first name stored as typed, escaped in email html', async () => {
    const b = base({ first_name: '<script>alert(1)</script>' });
    expect((await post('/api/checkin/start', b)).status).toBe(200);
    const pend = await env.DB.prepare('SELECT profile_json FROM codes WHERE email=?').bind(lc(b.email)).first();
    expect(JSON.parse(pend.profile_json).first_name).toBe('<script>alert(1)</script>');
    const row = (await listOutbox(env.DB)).filter((r) => r.to_addr === lc(b.email))[0];
    expect(row.html).toContain('&lt;script&gt;');
    expect(row.html).not.toContain('<script>');
    expect(escapeHtml(`a&"'<`)).toBe('a&amp;&quot;&#39;&lt;');
  });

  it('EMAIL_MODE=resend with Resend 500: outbox failed, sendEmail reports not ok', async () => {
    const calls = [];
    vi.stubGlobal('fetch', async (url, init) => { calls.push([String(url), JSON.parse(init.body)]); return new Response('err', { status: 500 }); });
    const b = base();
    const r = await sendEmail({ ...env, EMAIL_MODE: 'resend' }, { to: lc(b.email), subject: 's', html: 'h', text: 't', kind: 'code', ref: 'x' });
    expect(r.ok).toBe(false);
    expect(calls[0][0]).toBe('https://api.resend.com/emails');
    expect(calls[0][1].from).toBe("Nick's Reception <reception@hire.nick.day>");
    const row = (await listOutbox(env.DB, { status: 'failed' })).find((x) => x.id === r.outboxId);
    expect(row.status).toBe('failed');
  });

  it('/start with a failed code email is 503 email_unavailable, not sent:true, and refunds the rate limit', async () => {
    vi.stubGlobal('fetch', async () => new Response('err', { status: 500 }));
    const b = base();
    const live = { ...env, EMAIL_MODE: 'resend' };
    const req = () => new Request('https://hire.test/api/checkin/start', { method: 'POST',
      headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' }, body: JSON.stringify(b) });
    for (let i = 0; i < 4; i++) {
      const res = await checkinStart(req(), live);
      expect(res.status).toBe(503);
      const j = await res.json();
      expect(j.sent).toBeUndefined();
      expect(j.error.code).toBe('email_unavailable');
      expect(j.error.message).toMatch(/try again/);
    }
    // Four failures did not use up the 3-per-15-minutes allowance: once Resend is back, it sends.
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 200 }));
    const ok = await checkinStart(req(), live);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ sent: true });
  });

  it('sendEmail marks sent on success and never throws', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 200 }));
    const r = await sendEmail({ ...env, EMAIL_MODE: 'resend' }, { to: 'a@b.com', subject: 's', text: 't' });
    expect(r.ok).toBe(true);
    expect((await listOutbox(env.DB, { status: 'sent' })).some((x) => x.id === r.outboxId)).toBe(true);
    vi.stubGlobal('fetch', async () => { throw new Error('net'); });
    expect((await sendEmail({ ...env, EMAIL_MODE: 'resend' }, { to: 'a@b.com', subject: 's' })).ok).toBe(false);
  });
});

describe('checkin hardening', () => {
  it('20 parallel wrong verifies evaluate at most 5 guesses', async () => {
    const b = base();
    await post('/api/checkin/start', b);
    const code = await codeFor(lc(b.email));
    const wrong = code === '000000' ? '111111' : '000000';
    const rs = await Promise.all(Array.from({ length: 20 }, () => post('/api/checkin/verify', { email: b.email, code: wrong })));
    const statuses = rs.map((r) => r.status);
    expect(statuses.filter((x) => x === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.every((x) => x === 401 || x === 410)).toBe(true);
    expect((await post('/api/checkin/verify', { email: b.email, code })).status).toBe(410);
  });

  it('an unverified /start does not overwrite a confirmed profile', async () => {
    const b = base({ first_name: 'Alice' });
    await post('/api/checkin/start', b);
    const code = await codeFor(lc(b.email));
    expect((await post('/api/checkin/verify', { email: b.email, code })).status).toBe(200);
    expect((await post('/api/checkin/start', { ...b, first_name: 'Mallory', linkedin: 'https://linkedin.com/in/evil' })).status).toBe(200);
    const rec = await env.DB.prepare('SELECT first_name, linkedin FROM recruiters WHERE email=?').bind(lc(b.email)).first();
    expect(rec).toEqual({ first_name: 'Alice', linkedin: 'https://linkedin.com/in/rita' });
    // verifying the second code applies the new profile
    const code2 = await codeFor(lc(b.email));
    const v = await post('/api/checkin/verify', { email: b.email, code: code2 });
    expect((await v.json()).recruiter.first_name).toBe('Mallory');
  });

  it('strips control characters and newlines from names and agency', async () => {
    const b = base({ first_name: 'Ri\r\nBcc: x@y.com\u0000ta', last_name: ' A\tB ', recruiter_type: 'agency', agency: 'Foo\n\nBar' });
    expect((await post('/api/checkin/start', b)).status).toBe(200);
    const row = await env.DB.prepare('SELECT profile_json FROM codes WHERE email=?').bind(lc(b.email)).first();
    const p = JSON.parse(row.profile_json);
    expect(p).toMatchObject({ first_name: 'Ri Bcc: x@y.com ta', last_name: 'A B', agency: 'Foo Bar' });
    const mail = (await listOutbox(env.DB)).filter((r) => r.to_addr === lc(b.email))[0];
    expect(mail.text).not.toMatch(/Bcc: x@y.com\n/);
    expect(mail.text.split('\n')[0]).toBe('Hello Ri Bcc: x@y.com ta,');
  });
});

describe('session', () => {
  it('tampered, malformed and expired tokens are rejected', async () => {
    const t = await signSession(env, 'a@b.com');
    expect(await verifySession(env, t)).toBe('a@b.com');
    const [e, x, s] = t.split('.');
    // Flip the FIRST signature char: the last base64 char carries unused padding bits, so flipping it can be a no-op.
    const flipped = `${e}.${x}.${s[0] === 'A' ? 'B' : 'A'}${s.slice(1)}`;
    expect(await verifySession(env, flipped)).toBeNull();
    expect(await verifySession(env, `${e}.${Number(x) + 1}.${s}`)).toBeNull();
    expect(await verifySession(env, 'garbage')).toBeNull();
    expect(await verifySession(env, t, Date.now() + 31 * 86400000)).toBeNull();
  });
});
