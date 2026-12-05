import { HttpError } from './http.js';

const enc = new TextEncoder();
const b64u = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (str) => {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function hmac(env, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function signSession(env, email, ttlDays = 30, now = Date.now()) {
  const body = `${b64u(enc.encode(email))}.${now + ttlDays * 86400000}`;
  return `${body}.${b64u(await hmac(env, body))}`;
}

export async function verifySession(env, token, now = Date.now()) {
  try {
    if (typeof token !== 'string' || !env.SESSION_SECRET) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [emailPart, expPart, sigPart] = parts;
    const expected = await hmac(env, `${emailPart}.${expPart}`);
    if (!safeEqual(expected, unb64u(sigPart))) return null;
    if (!/^\d+$/.test(expPart) || Number(expPart) < now) return null;
    return new TextDecoder().decode(unb64u(emailPart));
  } catch {
    return null;
  }
}

export async function requireSession(request, env, now = Date.now()) {
  const h = request.headers.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  const email = m ? await verifySession(env, m[1].trim(), now) : null;
  if (!email) throw new HttpError(401, 'unauthorized', 'Please check in again');
  // A signed token outlives its recruiter if the row is deleted (data wipe, admin clean-up):
  // without a profile they must check in again, not carry on as a ghost.
  const known = await env.DB.prepare('SELECT 1 FROM recruiters WHERE email=?').bind(email).first();
  if (!known) throw new HttpError(401, 'unauthorized', 'Please check in again');
  return email;
}
