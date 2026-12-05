import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { stripJsonc, parseWranglerConfig, checkProdConfig } from '../scripts/deploy-guard.mjs';

const REAL_ID = '3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const safe = (o = {}) => ({
  main: 'main' in o ? o.main : 'worker/prod.js',
  ...(o.assets ? { assets: o.assets } : {}),
  vars: { TURNSTILE_SITEKEY: '0x4AAAAAAAbcdEFghIJklMNo', EMAIL_MODE: 'resend', NICK_EMAIL: 'me@nick.day', ...(o.vars || {}) },
  d1_databases: o.d1_databases || [{ binding: 'DB', database_name: 'hire', database_id: REAL_ID }],
  env: o.env || { test: { d1_databases: [{ binding: 'DB', database_name: 'hire-test-local', database_id: '00000000-0000-0000-0000-000000000000' }] } },
});
const repoConfig = () => parseWranglerConfig(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));

describe('stripJsonc', () => {
  it('drops comments and trailing commas but keeps // inside strings', () => {
    const t = '{\n  // c\n  "u": "https://x.y/z", /* block */ "a": [1, 2,],\n}';
    expect(JSON.parse(stripJsonc(t))).toEqual({ u: 'https://x.y/z', a: [1, 2] });
  });
  it('handles escaped quotes in strings', () => {
    expect(JSON.parse(stripJsonc('{"a": "q\\"//not a comment"}'))).toEqual({ a: 'q"//not a comment' });
  });
});

describe('checkProdConfig', () => {
  it('a safe config passes', () => {
    expect(checkProdConfig(safe())).toEqual([]);
  });
  it('refuses a production entry that does not bundle public/', () => {
    expect(checkProdConfig(safe({ main: 'worker/index.js' })).join()).toMatch(/main/);
    expect(checkProdConfig(safe({ assets: { directory: './public' } })).join()).toMatch(/assets/);
  });
  it('refuses DEV in top-level vars', () => {
    expect(checkProdConfig(safe({ vars: { DEV: '1' } })).join()).toMatch(/DEV/);
  });
  it('refuses EMAIL_MODE other than resend', () => {
    expect(checkProdConfig(safe({ vars: { EMAIL_MODE: 'log' } })).join()).toMatch(/EMAIL_MODE/);
    expect(checkProdConfig(safe({ vars: { EMAIL_MODE: undefined } })).join()).toMatch(/EMAIL_MODE/);
  });
  it('refuses Turnstile test keys and placeholders', () => {
    for (const k of ['1x00000000000000000000AA', '2x00000000000000000000AB', '3x00000000000000000000FF', 'REPLACE_AT_DEPLOY', '', '<sitekey>']) {
      expect(checkProdConfig(safe({ vars: { TURNSTILE_SITEKEY: k } })).join()).toMatch(/TURNSTILE_SITEKEY/);
    }
  });
  it('refuses a placeholder or all-zero D1 id, and a test env sharing the prod id', () => {
    for (const id of ['<filled at deploy>', '', '00000000-0000-0000-0000-000000000000']) {
      expect(checkProdConfig(safe({ d1_databases: [{ binding: 'DB', database_id: id }] })).join()).toMatch(/database_id/);
    }
    const shared = safe({ env: { test: { d1_databases: [{ binding: 'DB', database_id: REAL_ID }] } } });
    expect(checkProdConfig(shared).join()).toMatch(/env\.test/);
  });
  it('refuses secrets committed as vars', () => {
    expect(checkProdConfig(safe({ vars: { SESSION_SECRET: 'x' } })).join()).toMatch(/SESSION_SECRET/);
  });
});

describe('the committed wrangler.jsonc', () => {
  it('production config passes the deploy guard', () => {
    const cfg = repoConfig();
    expect(cfg.vars.EMAIL_MODE).toBe('resend');
    expect(cfg.vars.DEV).toBeUndefined();
    const problems = checkProdConfig(cfg);
    expect(problems).toEqual([]);
    expect(cfg.vars.ACCESS_TEAM_DOMAIN).toMatch(/\.cloudflareaccess\.com$/);
    expect(cfg.vars.ACCESS_AUD).toMatch(/^[0-9a-f]{64}$/);
    expect(cfg.routes).toEqual([{ pattern: 'hire.nick.day', custom_domain: true }]);
  });
  it('env.test is local only: fake D1, no workers.dev, no routes', () => {
    const t = repoConfig().env.test;
    expect(t.workers_dev).toBe(false);
    expect(t.routes).toBeUndefined();
    expect(t.route).toBeUndefined();
    const db = t.d1_databases.find((d) => d.binding === 'DB');
    expect(db.database_name).not.toBe('hire');
    expect(db.database_id).toBe('00000000-0000-0000-0000-000000000000');
    expect(t.vars.EMAIL_MODE).toBe('log');
  });
});
