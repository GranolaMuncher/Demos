// The room client: one WebSocket to the live office, reconnecting on its own.
//
// connectRoom({token, look, onMessage, onStatus?}) -> {sendMove(x, z, ry, moving), hello(), close()}
//   token, look: values or getters, read each time hello is sent.
//   onMessage(msg): every server message ({t:'welcome'|'join'|'move'|'leave'|'count'|'note'|'note_removed', ...}).
//   onStatus(online): true once a socket opens, false when it drops (before the retry).
//   hello(): re-sends hello if the token changed since the last one on this socket. Call it after
//     check-in: the room then turns this spectator into a visible avatar (a fresh welcome follows).
//   sendMove: call it every frame while walking; it sends at most ~10 moves a second, always sends
//     a change of `moving`, and the single moving:false on stop.
// Reconnects with backoff: 1s, 2s, 5s, then every 10s. The room is picked again on each attempt.
import { api as defaultApi } from './api.js';

export const BACKOFF_MS = [1000, 2000, 5000, 10000];
export const MOVE_EVERY_MS = 100;

const value = (v) => (typeof v === 'function' ? v() : v);

export function connectRoom({
  token = null, look = null, onMessage = () => {}, onStatus = () => {},
  api = defaultApi, WebSocketImpl = globalThis.WebSocket, loc = globalThis.location, now = () => Date.now(),
} = {}) {
  let ws = null;
  let closed = false;
  let attempt = 0;
  let timer = 0;
  let sentToken; // token in the last hello on the current socket (undefined = none sent yet)
  let lastMoveAt = 0;
  let lastMoving = false;

  const isOpen = () => !!ws && ws.readyState === 1;
  const send = (msg) => {
    if (!isOpen()) return false;
    try { ws.send(JSON.stringify(msg)); return true; } catch { return false; }
  };

  function sendHello(force = false) {
    const t = value(token) || null;
    if (!force && t === sentToken) return;
    if (send({ t: 'hello', token: t || undefined, look: value(look) || {} })) sentToken = t;
  }

  function retry() {
    if (closed || timer) return;
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    attempt++;
    timer = setTimeout(() => { timer = 0; open(); }, delay);
  }

  async function open() {
    if (closed) return;
    let room;
    try {
      room = (await api.room()).room;
    } catch {
      retry();
      return;
    }
    if (closed || typeof room !== 'string') { if (!closed) retry(); return; }
    const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    let sock;
    try {
      sock = new WebSocketImpl(`${proto}//${loc.host}/api/room/${encodeURIComponent(room)}/ws`);
    } catch {
      retry();
      return;
    }
    ws = sock;
    sentToken = undefined;
    sock.addEventListener('open', () => {
      if (ws !== sock) return;
      attempt = 0;
      lastMoving = false;
      onStatus(true);
      sendHello(true);
    });
    sock.addEventListener('message', (e) => {
      if (ws !== sock || typeof e.data !== 'string') return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg && typeof msg === 'object' && typeof msg.t === 'string') onMessage(msg);
    });
    const dropped = () => {
      if (ws !== sock) return;
      ws = null;
      onStatus(false);
      retry();
    };
    sock.addEventListener('close', dropped);
    sock.addEventListener('error', () => { try { sock.close(); } catch { /* already closing */ } dropped(); });
  }

  open();

  return {
    hello: () => sendHello(false),
    sendMove(x, z, ry, moving) {
      moving = !!moving;
      const t = now();
      const flip = moving !== lastMoving;
      if (moving && !flip && t - lastMoveAt < MOVE_EVERY_MS) return;
      if (send({ t: 'move', x, z, ry, moving })) {
        lastMoveAt = t;
        lastMoving = moving;
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      timer = 0;
      const s = ws;
      ws = null;
      try { s?.close(1000, 'bye'); } catch { /* ignore */ }
    },
  };
}
