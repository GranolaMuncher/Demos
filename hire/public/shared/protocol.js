// Room wire protocol, shared by the Worker (Durable Object) and the browser.
// Plain ES module: no Node or Worker APIs (crypto.subtle exists in both).
//
// Client -> server
//   {t:'hello', token?: string, look: {shirt, pants, hair, skin, hairStyle}}
//   {t:'move', x, z, ry, moving: bool}
// Server -> client
//   {t:'welcome', you: id, players: Player[], count}
//   {t:'join', player: Player}
//   {t:'move', id, x, z, ry, moving}
//   {t:'leave', id}
//   {t:'count', n}
//   {t:'note', note: PublicNote}
//   {t:'note_removed', noteId}
// Types
//   Player = {id, name, company, look, pos?: {x, z, ry}}   (pos: last known position, once the player has moved)
//   PublicNote = {noteId, first_name, company, text, emoji|null, updated_at}
//   noteId = first 12 hex chars of SHA-256(email). Never the email itself.
//
// To add a message type (e.g. a future 'punch'), add a decoder to CLIENT_TYPES here
// and a handler to the Room's handler map.

export const ROOM_NAMES = ['room-1', 'room-2', 'room-3', 'room-4', 'room-5'];
export const ROOM_CAPACITY = 30;
export const MAX_COORD = 40;
export const MOVES_PER_SECOND = 12;
export const MOVE_INTERVAL_MS = 1000 / MOVES_PER_SECOND;
export const MAX_FRAME_CHARS = 4096;
export const MAX_TOKEN_CHARS = 2048;

export const HAIR_STYLES = ['short', 'messy', 'bald', 'cap'];
const COLOR_KEYS = ['shirt', 'pants', 'hair', 'skin'];
export const DEFAULT_LOOK = Object.freeze({ shirt: 0x5b7fa6, pants: 0x3a3f4b, hair: 0x2b2118, skin: 0xc68e6b, hairStyle: 'short' });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isColor = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffff;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Keep only known look fields with valid values; anything else falls back to the default.
export function sanitizeLook(look) {
  const src = isObj(look) ? look : {};
  const out = {};
  for (const k of COLOR_KEYS) out[k] = isColor(src[k]) ? src[k] : DEFAULT_LOOK[k];
  out.hairStyle = HAIR_STYLES.includes(src.hairStyle) ? src.hairStyle : DEFAULT_LOOK.hairStyle;
  if (isColor(src.capColor)) out.capColor = src.capColor;
  return out;
}

// Decoders for client -> server messages: return a clean message or null to drop it.
export const CLIENT_TYPES = Object.freeze({
  hello(m) {
    if (m.token !== undefined && m.token !== null && typeof m.token !== 'string') return null;
    if (typeof m.token === 'string' && m.token.length > MAX_TOKEN_CHARS) return null;
    return { t: 'hello', token: m.token || null, look: sanitizeLook(m.look) };
  },
  move(m) {
    if (!isNum(m.x) || !isNum(m.z) || !isNum(m.ry) || typeof m.moving !== 'boolean') return null;
    return { t: 'move', x: clamp(m.x, -MAX_COORD, MAX_COORD), z: clamp(m.z, -MAX_COORD, MAX_COORD), ry: m.ry, moving: m.moving };
  },
});

export function encode(msg) {
  return JSON.stringify(msg);
}

export function decodeClient(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_FRAME_CHARS) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!isObj(m) || typeof m.t !== 'string' || !Object.hasOwn(CLIENT_TYPES, m.t)) return null;
  return CLIENT_TYPES[m.t](m);
}

export async function noteIdFor(email) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email)));
  return Array.from(new Uint8Array(digest).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}
