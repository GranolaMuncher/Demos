// One multiplayer room. Uses WebSocket hibernation: all per-socket state lives in the socket
// attachment {id, shown, player, pending, lastMove, lastMoving, bypassAt, pos, gone}, so nothing is lost when the object sleeps.
import { DurableObject } from 'cloudflare:workers';
import { encode, decodeClient, MOVE_INTERVAL_MS } from '../public/shared/protocol.js';
import { verifySession } from './session.js';
import { playerIdentity } from './store.js';

const OPEN = 1;
const NAME_MAX = 40;
const COMPANY_MAX = 80;
const BROADCAST_MAX_BYTES = 8192;

const cap = (s, n) => Array.from(String(s ?? '').trim()).slice(0, n).join('');

// Short random player id (never derived from the email).
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

export function nameTag(ident) {
  const company = ident.hiring_company ? (ident.confidential ? 'Stealth' : ident.hiring_company) : ident.agency || '';
  return { name: cap(ident.first_name, NAME_MAX), company: cap(company, COMPANY_MAX) };
}

const read = (ws) => {
  try { return ws.deserializeAttachment() || null; } catch { return null; }
};

export class Room extends DurableObject {
  // Client message type -> handler. A new type (e.g. 'punch') is one line here plus its decoder in protocol.js.
  static HANDLERS = {
    hello: (room, ws, msg) => room.onHello(ws, msg),
    move: (room, ws, msg) => room.onMove(ws, msg),
  };

  async fetch(request) {
    const url = new URL(request.url);
    if ((request.headers.get('Upgrade') || '').toLowerCase() === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ id: newId(), shown: false, player: null, pending: false, lastMove: 0, lastMoving: null, bypassAt: 0, pos: null });
      this.broadcast({ t: 'count', n: this.count() });
      return new Response(null, { status: 101, webSocket: client });
    }
    // /count and /broadcast are internal: only the worker's own stub calls reach them, because the
    // one public route into a room (/api/room/<name>/ws in index.js) requires a WebSocket upgrade.
    if (url.pathname === '/count') return Response.json({ n: this.count() });
    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const text = await request.text();
      if (text.length > BROADCAST_MAX_BYTES) return new Response('too large', { status: 413 });
      let msg;
      try { msg = JSON.parse(text); } catch { return new Response('bad json', { status: 400 }); }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return new Response('bad message', { status: 400 });
      this.broadcast(msg);
      return new Response(null, { status: 204 });
    }
    return new Response('not found', { status: 404 });
  }

  // Live sockets, optionally excluding one (identity) that is closing.
  sockets(except = null) {
    return this.ctx.getWebSockets().filter((s) => s !== except && s.readyState === OPEN);
  }

  count(except = null) {
    return this.sockets(except).length;
  }

  broadcast(msg, except = null) {
    const text = encode(msg);
    for (const s of this.sockets(except)) {
      try { s.send(text); } catch { /* socket went away mid-loop */ }
    }
  }

  players() {
    const out = [];
    for (const s of this.sockets()) {
      const a = read(s);
      if (a && a.shown && a.player) out.push(a.pos ? { ...a.player, pos: a.pos } : a.player);
    }
    return out;
  }

  async webSocketMessage(ws, raw) {
    const msg = decodeClient(raw);
    if (!msg) return;
    const handler = Room.HANDLERS[msg.t];
    if (handler) await handler(this, ws, msg);
  }

  // hello may be repeated until the socket is shown (e.g. a spectator who then checks in, or a
  // lookup that failed transiently). `pending` stops lookups from overlapping; once shown, hello is ignored.
  async onHello(ws, msg) {
    const att = read(ws);
    if (!att || att.shown || att.pending) return;
    att.pending = true;
    ws.serializeAttachment(att);

    let player = null;
    try {
      const email = msg.token ? await verifySession(this.env, msg.token) : null;
      const ident = email ? await playerIdentity(this.env.DB, email) : null;
      if (ident) player = { id: att.id, ...nameTag(ident), look: msg.look };
    } catch (e) {
      console.error('room hello lookup failed', e);
    }
    // The socket may have closed while we were looking things up; then nobody should see it join.
    if (ws.readyState !== OPEN) return;

    const now = read(ws) || att;
    now.pending = false;
    now.shown = !!player;
    now.player = player;
    ws.serializeAttachment(now);
    ws.send(encode({ t: 'welcome', you: now.id, players: this.players(), count: this.count() }));
    if (player) this.broadcast({ t: 'join', player }, ws);
  }

  // At most 12 moves/s. A change of `moving` (e.g. the trailing stop) skips the throttle so avatars
  // never get stuck walking. A flip to moving:false is always accepted (a stop can't be lost);
  // flips to moving:true are limited to one bypass per interval so alternating can't dodge the throttle.
  onMove(ws, msg) {
    const att = read(ws);
    if (!att || !att.shown) return;
    const t = Date.now();
    if (t - att.lastMove < MOVE_INTERVAL_MS) {
      const changed = msg.moving !== att.lastMoving;
      if (!changed) return;
      if (msg.moving) {
        if (t - (att.bypassAt || 0) < MOVE_INTERVAL_MS) return;
        att.bypassAt = t;
      }
    }
    att.lastMove = t;
    att.lastMoving = msg.moving;
    att.pos = { x: msg.x, z: msg.z, ry: msg.ry };
    ws.serializeAttachment(att);
    this.broadcast({ t: 'move', id: att.id, x: msg.x, z: msg.z, ry: msg.ry, moving: msg.moving }, ws);
  }

  async webSocketClose(ws, code) {
    this.gone(ws);
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }

  async webSocketError(ws) {
    this.gone(ws);
  }

  gone(ws) {
    const att = read(ws);
    if (att && att.gone) return;
    if (att) {
      att.gone = true;
      try { ws.serializeAttachment(att); } catch { /* closed sockets may refuse */ }
    }
    if (att && att.shown) this.broadcast({ t: 'leave', id: att.id }, ws);
    this.broadcast({ t: 'count', n: this.count(ws) }, ws);
  }
}
