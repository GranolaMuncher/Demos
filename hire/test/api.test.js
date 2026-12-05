import { describe, it, expect, vi } from 'vitest';
import { createApi, ApiError } from '../public/app/api.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('api client', () => {
  it('stores the token from verify and sends it as a bearer header', async () => {
    const storage = memStorage();
    const fetch = vi.fn(async (url) => (url.endsWith('/verify') ? res(200, { token: 'tok', recruiter: { first_name: 'R' } }) : res(200, { draft: null })));
    const api = createApi({ fetch, storage });
    expect(api.hasToken()).toBe(false);
    await api.checkinVerify('a@b.co', '123456');
    expect(storage.getItem('hire.token')).toBe('tok');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'a@b.co', code: '123456' });
    await api.getDraft();
    expect(fetch.mock.calls[1][0]).toBe('/api/draft');
    expect(fetch.mock.calls[1][1].headers.authorization).toBe('Bearer tok');
  });

  it('maps error bodies to ApiError with status, code and fields', async () => {
    const api = createApi({ storage: memStorage(), fetch: async () => res(400, { error: { code: 'invalid', message: 'Check', fields: { email: 'invalid email' } } }) });
    const e = await api.checkinStart({}).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 400, code: 'invalid', fields: { email: 'invalid email' } });
  });

  it('turns a network failure into code "network"', async () => {
    const api = createApi({ storage: memStorage(), fetch: async () => { throw new TypeError('Failed to fetch'); } });
    await expect(api.getNotes()).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('routes every call to the right endpoint', async () => {
    const fetch = vi.fn(async () => res(200, {}));
    const api = createApi({ fetch, storage: memStorage() });
    await api.putDraft({ draft_id: 'x' });
    await api.submit('x');
    await api.getNotes();
    await api.putNote({ text: 'hi' });
    await api.room();
    await api.me();
    await api.config();
    expect(fetch.mock.calls.map(([u, o]) => `${o.method} ${u}`)).toEqual([
      'PUT /api/draft', 'POST /api/submit', 'GET /api/notes', 'PUT /api/notes', 'GET /api/room', 'GET /api/me', 'GET /api/config',
    ]);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ draft_id: 'x' });
  });
});
