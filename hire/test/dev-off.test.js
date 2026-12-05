// Production has no DEV var. These prove every DEV-only bypass is closed when DEV is absent,
// by calling the real worker entry point with DEV removed from the env.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, vi, afterEach } from 'vitest';
import worker from '../worker/index.js';
import { requestNow } from '../worker/http.js';
import { verifyTurnstile } from '../worker/turnstile.js';
import { base, uniq } from './helpers.js';

const { DEV, ...prodEnv } = env;

async function call(path, init = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`https://hire.test${path}`, init), prodEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => vi.unstubAllGlobals());

describe('without DEV', () => {
  it('the env under test really has DEV=1, and prodEnv does not', () => {
    expect(env.DEV).toBe('1');
    expect(prodEnv.DEV).toBeUndefined();
  });

  it('Turnstile token "dev-pass" is sent to siteverify and rejected', async () => {
    const seen = [];
    vi.stubGlobal('fetch', async (url, init) => {
      seen.push([String(url), JSON.parse(init.body)]);
      return new Response(JSON.stringify({ success: false }), { status: 200 });
    });
    expect(await verifyTurnstile(prodEnv, 'dev-pass', '1.2.3.4')).toBe(false);
    expect(seen[0][0]).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(seen[0][1].response).toBe('dev-pass');
    const r = await call('/api/checkin/start', {
      method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `10.9.0.${uniq()}` },
      body: JSON.stringify(base({ turnstile: 'dev-pass' })),
    });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('turnstile');
  });

  it('X-Test-Now is ignored', () => {
    const req = new Request('https://hire.test/', { headers: { 'X-Test-Now': '1000' } });
    expect(requestNow(req, env)).toBe(1000);
    const t = requestNow(req, prodEnv);
    expect(Math.abs(t - Date.now())).toBeLessThan(5000);
  });

  it('X-Test-Admin is ignored: admin API is 403', async () => {
    for (const path of ['/api/admin/submissions', '/api/admin/export.csv', '/admin']) {
      const r = await call(path, { headers: { 'X-Test-Admin': '1' } });
      expect(r.status).toBe(403);
    }
  });

  it('/api/dev/outbox is 404', async () => {
    const r = await call('/api/dev/outbox');
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('messages');
  });

  it('/api/config reports dev:false', async () => {
    expect(await (await call('/api/config')).json()).toMatchObject({ dev: false });
  });
});
