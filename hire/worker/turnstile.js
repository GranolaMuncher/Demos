import { HttpError } from './http.js';

export async function verifyTurnstile(env, token, ip) {
  if (env.DEV === '1' && token === 'dev-pass') return true;
  if (!token || typeof token !== 'string') return false;
  let res;
  try {
    res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
    });
  } catch {
    throw new HttpError(503, 'turnstile_unavailable', 'Verification is unavailable, please try again');
  }
  if (!res.ok) throw new HttpError(503, 'turnstile_unavailable', 'Verification is unavailable, please try again');
  try {
    return (await res.json()).success === true;
  } catch {
    throw new HttpError(503, 'turnstile_unavailable', 'Verification is unavailable, please try again');
  }
}
