#!/usr/bin/env node
// `npm run deploy`: refuses to publish unless the top-level (production) config in wrangler.jsonc is
// safe, then runs `wrangler deploy` for the top-level environment only (never `--env test`).
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { embedAssets } from './embed-assets.mjs';
import path from 'node:path';

// Removes // and /* */ comments and trailing commas outside strings, so JSON.parse can read JSONC.
export function stripJsonc(text) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') { out += n ?? ''; i++; } else if (c === '"') inStr = false;
    } else if (c === '"') { inStr = true; out += c; }
    else if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; }
    else if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; }
    else out += c;
  }
  // Trailing commas before } or ] (strings are already intact, and a comma never ends a string).
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export const parseWranglerConfig = (text) => JSON.parse(stripJsonc(text));

// Cloudflare's published Turnstile test sitekeys are 1x/2x/3x followed by zeros and AA/AB/BB.
const TEST_SITEKEY = /^[123]x0{10,}[A-Z]{2}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const looksPlaceholder = (s) => !s || /[<>]|replace|filled|placeholder|todo|changeme/i.test(s);

// Returns a list of human-readable problems with the production (top-level) config; empty means safe.
export function checkProdConfig(cfg) {
  const problems = [];
  const vars = cfg.vars || {};
  if (vars.DEV !== undefined && String(vars.DEV) !== '' && String(vars.DEV) !== '0') {
    problems.push('top-level vars.DEV is set: DEV must never ship to production');
  }
  if (vars.EMAIL_MODE !== 'resend') problems.push(`top-level vars.EMAIL_MODE must be "resend" (is ${JSON.stringify(vars.EMAIL_MODE)})`);
  const sitekey = String(vars.TURNSTILE_SITEKEY ?? '');
  if (looksPlaceholder(sitekey) || TEST_SITEKEY.test(sitekey)) {
    problems.push('top-level vars.TURNSTILE_SITEKEY is a placeholder or a Cloudflare test key: set the real sitekey');
  }
  for (const k of ['SESSION_SECRET', 'RESEND_API_KEY', 'TURNSTILE_SECRET']) {
    if (vars[k] !== undefined) problems.push(`top-level vars.${k} must be a Worker secret, not a committed var`);
  }
  const dbs = cfg.d1_databases || [];
  const db = dbs.find((d) => d.binding === 'DB');
  if (!db) problems.push('top-level d1_databases has no DB binding');
  else if (!UUID.test(String(db.database_id || '')) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(db.database_id)) {
    problems.push('top-level DB database_id is a placeholder: put the real production D1 id in');
  }
  const testDb = cfg.env?.test?.d1_databases?.find((d) => d.binding === 'DB');
  if (db && testDb && testDb.database_id === db.database_id) {
    problems.push('env.test DB shares the production database_id: the test env must stay local-only');
  }
  if (cfg.main !== 'worker/prod.js') problems.push('main must be worker/prod.js (bundles public/ into the script)');
  if (cfg.assets) problems.push('top-level "assets" must be absent: production serves public/ from the bundled script');
  return problems;
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '..');
  const extra = process.argv.slice(2);
  if (extra.some((a) => a === '--env' || a.startsWith('--env=') || a === '-e')) {
    console.error('deploy-guard: refusing --env; `npm run deploy` only ever publishes the production config.');
    process.exit(1);
  }
  let cfg;
  try {
    cfg = parseWranglerConfig(readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'));
  } catch (e) {
    console.error(`deploy-guard: could not read wrangler.jsonc: ${e.message}`);
    process.exit(1);
  }
  const problems = checkProdConfig(cfg);
  if (problems.length) {
    console.error('deploy-guard: refusing to deploy:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`deploy-guard: production config looks safe; embedded ${embedAssets(root).length} files; running wrangler deploy`);
  // CLOUDFLARE_ENV would also select a wrangler environment; drop it so only the top level deploys.
  const { CLOUDFLARE_ENV, ...childEnv } = process.env;
  const r = spawnSync('npx', ['wrangler', 'deploy', ...extra], { cwd: root, stdio: 'inherit', env: childEnv });
  process.exit(r.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
