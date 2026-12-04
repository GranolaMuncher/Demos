import { checkinStart, checkinVerify } from './checkin.js';
import { draftGet, draftPut } from './drafts.js';
import { submit } from './submit.js';
import { runScheduled } from './cron.js';
import { json, error, withNoindex, HttpError } from './http.js';

// Placeholder: the real Durable Object is implemented in Task 6.
export class Room {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async fetch() {
    return new Response('room not implemented', { status: 501 });
  }
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/api/health') return json({ ok: true });
  if (pathname === '/api/checkin/start' && request.method === 'POST') return checkinStart(request, env);
  if (pathname === '/api/checkin/verify' && request.method === 'POST') return checkinVerify(request, env);
  if (pathname === '/api/draft' && request.method === 'GET') return draftGet(request, env);
  if (pathname === '/api/draft' && request.method === 'PUT') return draftPut(request, env);
  if (pathname === '/api/submit' && request.method === 'POST') return submit(request, env);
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
