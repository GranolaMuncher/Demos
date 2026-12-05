// Public board-note ids. An HMAC keyed by SESSION_SECRET (with its own "note-id:" label, so it can
// never equal a session signature), so a guessed email cannot be checked against a public note id.
// Server only: the client learns its own note id from /api/me.
const enc = new TextEncoder();
const keys = new Map();

function keyFor(secret) {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    keys.set(secret, k);
  }
  return k;
}

export async function noteIdFor(env, email) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set'); // fail closed, as sessions do
  const sig = await crypto.subtle.sign('HMAC', await keyFor(env.SESSION_SECRET), enc.encode(`note-id:${String(email)}`));
  return Array.from(new Uint8Array(sig).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}
