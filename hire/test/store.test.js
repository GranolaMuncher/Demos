import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { insertSubmission, upsertNote, listNotes, getNote, insertOutbox, updateOutbox, listOutbox,
  saveCode, takeCode, bumpCodeAttempts, deleteCode, putDraft, latestDraft, getDraft,
  upsertRecruiter, getRecruiter, getSubmission, listSubmissions, markSubmission } from '../worker/store.js';
import { hit } from '../worker/ratelimit.js';

const sub = (o = {}) => ({ id: 's1', draft_id: 'd1', email: 'a@x.com', first_name: 'A', hiring_company: 'Acme',
  confidential: 0, role_title: 'R', posting_url: null, answers_json: '{}', message: 'hi', score: 50,
  breakdown_json: '{}', tier: 'contender', disqualifiers_json: '[]', created_at: 1000, ...o });

describe('store', () => {
  it('insertSubmission is idempotent on draft_id', async () => {
    expect(await insertSubmission(env.DB, sub())).toEqual({ inserted: true });
    expect(await insertSubmission(env.DB, sub({ id: 's2' }))).toEqual({ inserted: false });
    expect((await listSubmissions(env.DB)).filter((s) => s.draft_id === 'd1')).toHaveLength(1);
    await markSubmission(env.DB, 's1', { nick_notified_at: 5 });
    expect((await getSubmission(env.DB, 's1')).nick_notified_at).toBe(5);
    await markSubmission(env.DB, 's1', { deleted_at: 9 });
    expect((await listSubmissions(env.DB)).find((s) => s.id === 's1')).toBeUndefined();
    expect((await listSubmissions(env.DB, { includeDeleted: true })).find((s) => s.id === 's1')).toBeTruthy();
  });

  it('upsertNote replaces the earlier note for the same email; listNotes newest first', async () => {
    await upsertNote(env.DB, { email: 'n@x.com', first_name: 'N', company: 'C', text: 'one', show_tier: 0, tier: null, created_at: 10, updated_at: 10 });
    await upsertNote(env.DB, { email: 'n@x.com', first_name: 'N', company: 'C', text: 'two', show_tier: 1, tier: 'contender', created_at: 20, updated_at: 20 });
    await upsertNote(env.DB, { email: 'm@x.com', first_name: 'M', company: 'D', text: 'older', show_tier: 0, tier: null, created_at: 15, updated_at: 15 });
    expect((await getNote(env.DB, 'n@x.com')).text).toBe('two');
    const notes = await listNotes(env.DB);
    expect(notes.map((n) => n.email)).toEqual(['n@x.com', 'm@x.com']);
  });

  it('codes, drafts, recruiters, outbox round trip', async () => {
    await saveCode(env.DB, 'c@x.com', 'h', 100);
    await bumpCodeAttempts(env.DB, 'c@x.com');
    expect(await takeCode(env.DB, 'c@x.com')).toEqual({ code_hash: 'h', expires_at: 100, attempts: 1 });
    await deleteCode(env.DB, 'c@x.com');
    expect(await takeCode(env.DB, 'c@x.com')).toBeNull();
    await putDraft(env.DB, { email: 'c@x.com', draft_id: 'dd', meta_json: '{}', answers_json: '{"a":1}', updated_at: 1 });
    await putDraft(env.DB, { email: 'c@x.com', draft_id: 'dd', meta_json: '{}', answers_json: '{"a":2}', updated_at: 2 });
    expect((await latestDraft(env.DB, 'c@x.com')).answers_json).toBe('{"a":2}');
    expect(await getDraft(env.DB, 'c@x.com', 'dd')).toBeTruthy();
    await upsertRecruiter(env.DB, { email: 'c@x.com', first_name: 'C' });
    expect((await getRecruiter(env.DB, 'c@x.com')).first_name).toBe('C');
    const id = await insertOutbox(env.DB, { to: 'a@b.c', subject: 's', html: 'h', text: 't', kind: 'k', ref: 'r', status: 'failed' });
    expect(await listOutbox(env.DB, { status: 'failed' })).toHaveLength(1);
    await updateOutbox(env.DB, id, { status: 'sent', sent_at: 7 });
    expect((await listOutbox(env.DB, { status: 'sent' }))[0].sent_at).toBe(7);
  });
});

describe('ratelimit', () => {
  it('allows up to limit, denies, then allows after the window', async () => {
    const t = 1_000_000;
    expect((await hit(env, 'k', 2, 60, t)).allowed).toBe(true);
    expect((await hit(env, 'k', 2, 60, t + 1000)).allowed).toBe(true);
    const denied = await hit(env, 'k', 2, 60, t + 2000);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfter).toBeGreaterThan(0);
    expect((await hit(env, 'k', 2, 60, t + 61_000)).allowed).toBe(true);
  });
});

describe('router', () => {
  it('health is ok and noindex', async () => {
    const r = await SELF.fetch('https://hire.test/api/health');
    expect(r.status).toBe(200);
    expect(r.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(await r.json()).toEqual({ ok: true });
  });
  it('unknown api is 404 json', async () => {
    const r = await SELF.fetch('https://hire.test/api/nope');
    expect(r.status).toBe(404);
    expect((await r.json()).error.code).toBe('not_found');
  });
});
