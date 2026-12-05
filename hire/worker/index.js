import { checkinStart, checkinVerify } from './checkin.js';
import { draftGet, draftPut } from './drafts.js';
import { submit } from './submit.js';
import { lateNote, LATE_NOTE_PATH } from './latenote.js';
import { meGet, configGet } from './me.js';
import { handleDev } from './dev.js';
import { notesGet, notesPut, notesDelete } from './notes.js';
import { handleAdmin } from './admin.js';
import { runScheduled } from './cron.js';
import { json, error, withNoindex, HttpError } from './http.js';
import { pickRoom, roomStub, ROOM_NAMES } from './rooms.js';

export { Room } from './room.js';

const ROOM_WS = /^\/api\/room\/([^/]+)\/ws$/;

async function roomSocket(request, env, name) {
  if (!ROOM_NAMES.includes(name)) throw new HttpError(400, 'bad_room', 'Unknown room');
  if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') throw new HttpError(426, 'upgrade_required', 'Expected a WebSocket');
  return roomStub(env, name).fetch(request);
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/')) return handleAdmin(request, env);
  if (pathname === '/api/health') return json({ ok: true });
  if (pathname === '/api/config' && request.method === 'GET') return configGet(request, env);
  if (pathname === '/api/me' && request.method === 'GET') return meGet(request, env);
  if (pathname.startsWith('/api/dev/')) return handleDev(request, env);
  if (pathname === '/api/checkin/start' && request.method === 'POST') return checkinStart(request, env);
  if (pathname === '/api/checkin/verify' && request.method === 'POST') return checkinVerify(request, env);
  if (pathname === '/api/draft' && request.method === 'GET') return draftGet(request, env);
  if (pathname === '/api/draft' && request.method === 'PUT') return draftPut(request, env);
  if (pathname === '/api/submit' && request.method === 'POST') return submit(request, env, ctx);
  const lateMatch = LATE_NOTE_PATH.exec(pathname);
  if (lateMatch && request.method === 'POST') return lateNote(request, env, ctx, lateMatch[1]);
  if (pathname === '/api/notes' && request.method === 'GET') return notesGet(request, env);
  if (pathname === '/api/notes' && request.method === 'PUT') return notesPut(request, env);
  if (pathname === '/api/notes' && request.method === 'DELETE') return notesDelete(request, env);
  if (pathname === '/api/room' && request.method === 'GET') return json({ room: await pickRoom(env) });
  const roomMatch = ROOM_WS.exec(pathname);
  if (roomMatch && request.method === 'GET') return roomSocket(request, env, roomMatch[1]);
  if (pathname.startsWith('/api/')) return error(404, 'not_found', 'Not found');
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return withNoindex(await route(request, env, ctx));
    } catch (e) {
      if (e instanceof HttpError) return withNoindex(error(e.status, e.code, e.message));
      console.error(e);
      return withNoindex(error(500, 'internal', 'Something went wrong'));
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env, Date.now()));
  },
};
