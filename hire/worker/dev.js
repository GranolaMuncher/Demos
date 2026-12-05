import { json, error } from './http.js';
import { listOutbox } from './store.js';

// Dev-only helpers (DEV=1, never in production): /api/dev/outbox shows logged emails so the
// e2e tests can read the check-in code.
export async function handleDev(request, env) {
  if (env.DEV !== '1') return error(404, 'not_found', 'Not found');
  const url = new URL(request.url);
  if (url.pathname === '/api/dev/outbox' && request.method === 'GET') {
    const to = (url.searchParams.get('to') || '').trim().toLowerCase();
    const rows = (await listOutbox(env.DB)).filter((r) => !to || r.to_addr === to);
    return json({ messages: rows.map((r) => ({ to: r.to_addr, kind: r.kind, subject: r.subject, text: r.text, created_at: r.created_at })) });
  }
  return error(404, 'not_found', 'Not found');
}
