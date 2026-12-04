import { env, SELF } from 'cloudflare:test';
import { listOutbox } from '../worker/store.js';

let n = 0;
export const uniq = () => ++n;
export const lc = (e) => e.trim().toLowerCase();

export const base = (o = {}) => ({ first_name: 'Rita', last_name: 'Recruiter', email: `r${uniq()}@Example.com`,
  linkedin: 'https://linkedin.com/in/rita', recruiter_type: 'in_house', turnstile: 'dev-pass', ...o });

export const post = (path, body, headers = {}) => SELF.fetch(`https://hire.test${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `10.0.0.${uniq()}`, ...headers },
  body: JSON.stringify(body) });

export const codeFor = async (email) => {
  const rows = (await listOutbox(env.DB)).filter((r) => r.to_addr === email && r.kind === 'code');
  return /\b\d{6}\b/.exec(rows[rows.length - 1].text)[0];
};

// Full check-in through the real routes: returns a session token for the (normalised) email.
export async function checkin(o = {}) {
  const b = base(o);
  const email = lc(b.email);
  await post('/api/checkin/start', b);
  const v = await post('/api/checkin/verify', { email, code: await codeFor(email) });
  return { token: (await v.json()).token, email, body: b };
}
