import { describe, it, expect, vi } from 'vitest';
import { createFlow, REQUIRED, NUDGE_DONE } from '../public/app/state.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const META = { hiring_company: 'Acme', confidential: false, role_title: 'Head of RevOps' };

function fakeApi(o = {}) {
  return {
    hasToken: () => true,
    clearToken: vi.fn(),
    me: vi.fn(async () => ({ recruiter: { first_name: 'Rita' }, submissions: [] })),
    getDraft: vi.fn(async () => ({ draft: null })),
    putDraft: vi.fn(async (b) => ({ done_stations: b.station ? [b.station] : [] })),
    submit: vi.fn(async () => ({ submission_id: 's1', tier: 'front_runner', stamp: 'FAST-TRACKED', line: 'Top!' })),
    ...o,
  };
}
let id = 0;
const opts = () => ({ storage: memStorage(), uuid: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });

describe('flow state', () => {
  it('starts as a visitor; stations nudge to reception; reception opens check-in', async () => {
    const flow = createFlow(fakeApi({ hasToken: () => false }), opts());
    await flow.restore();
    expect(flow.phase).toBe('visitor');
    expect(flow.open('payroll')).toEqual({ view: 'nudge', spot: 'payroll', text: 'Pop by reception first! 👋' });
    expect(flow.open('mailroom').view).toBe('nudge');
    expect(flow.open('reception')).toEqual({ view: 'checkin' });
    expect(flow.open('board')).toEqual({ view: 'board' });
  });

  it('emits open and change events', async () => {
    const flow = createFlow(fakeApi({ hasToken: () => false }), opts());
    const opened = [], changed = vi.fn();
    flow.on('open', (v) => opened.push(v.view));
    flow.on('change', changed);
    await flow.restore();
    flow.open('reception');
    expect(opened).toEqual(['checkin']);
    expect(changed).toHaveBeenCalled();
  });

  it('after check-in with no open draft, creates one and saves the role details', async () => {
    const api = fakeApi();
    const flow = createFlow(api, opts());
    await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
    expect(flow.phase).toBe('checked_in');
    expect(flow.draftId).toMatch(/^0{8}-/);
    expect(api.putDraft).toHaveBeenCalledWith({ draft_id: flow.draftId, meta: META });
    expect(flow.open('payroll')).toEqual({ view: 'station', station: 'payroll' });
    expect(flow.open('reception').view).toBe('hello');
  });

  it('after check-in with an open draft for the same role, resumes it without touching its role details', async () => {
    const api = fakeApi({ getDraft: vi.fn(async () => ({ draft_id: 'd-1', meta: { ...META, role_title: '  head of  REVOPS ' }, answers: { base_min: 1 }, done_stations: ['payroll', 'travel'] })) });
    const flow = createFlow(api, opts());
    const r = await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
    expect(r.conflict).toBeUndefined();
    expect(flow.draftId).toBe('d-1');
    expect([...flow.doneStations]).toEqual(['payroll', 'travel']);
    expect(flow.answers.base_min).toBe(1);
    expect(api.putDraft).not.toHaveBeenCalled();
  });

  it('an open draft without role details gets the typed ones', async () => {
    const api = fakeApi({ getDraft: vi.fn(async () => ({ draft_id: 'd-6', meta: null, answers: {}, done_stations: ['payroll'] })),
      putDraft: vi.fn(async () => ({ done_stations: ['payroll'] })) });
    const flow = createFlow(api, opts());
    const r = await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
    expect(r.conflict).toBeUndefined();
    expect(api.putDraft).toHaveBeenCalledWith({ draft_id: 'd-6', meta: META });
    expect(flow.meta).toEqual(META);
  });

  describe('an open draft for a different role', () => {
    const OLD = { hiring_company: 'Globex', confidential: false, role_title: 'Strategy Lead' };
    const setup = () => {
      const api = fakeApi({ getDraft: vi.fn(async () => ({ draft_id: 'd-7', meta: OLD, answers: { base_min: 9 }, done_stations: ['payroll', 'corner'] })),
        putDraft: vi.fn(async (b) => ({ done_stations: b.draft_id === 'd-7' ? ['payroll', 'corner'] : [] })) });
      return { api, flow: createFlow(api, opts()) };
    };

    it('offers a choice and changes nothing yet', async () => {
      const { api, flow } = setup();
      const r = await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
      expect(r.conflict).toEqual({ current: OLD, typed: META });
      expect(api.putDraft).not.toHaveBeenCalled();
      expect(flow.draftId).toBe('d-7');
      expect(flow.meta).toEqual(OLD);
      expect(flow.phase).toBe('checked_in');
    });

    it('"carry on" keeps the old role and its answers', async () => {
      const { api, flow } = setup();
      await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
      // carrying on is just not starting a new role
      expect(flow.meta).toEqual(OLD);
      expect(flow.answers.base_min).toBe(9);
      expect([...flow.doneStations]).toEqual(['payroll', 'corner']);
      expect(api.putDraft).not.toHaveBeenCalled();
    });

    it('"start the new one" makes a fresh draft with the typed role; the old draft is left alone', async () => {
      const { api, flow } = setup();
      await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
      await flow.startNewRole(META);
      expect(flow.draftId).not.toBe('d-7');
      expect(flow.meta).toEqual(META);
      expect(flow.doneStations.size).toBe(0);
      expect(flow.answers).toEqual({});
      expect(api.putDraft).toHaveBeenCalledTimes(1);
      expect(api.putDraft).toHaveBeenCalledWith({ draft_id: flow.draftId, meta: META });
    });
  });

  it('a failed draft fetch during check-in throws (for a retry) instead of starting a second draft', async () => {
    const err = Object.assign(new Error('offline'), { status: 0, code: 'network' });
    let fail = true;
    const api = fakeApi({ getDraft: vi.fn(async () => { if (fail) throw err; return { draft_id: 'd-8', meta: META, answers: {}, done_stations: ['travel'] }; }) });
    const flow = createFlow(api, opts());
    await expect(flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META })).rejects.toMatchObject({ code: 'network' });
    expect(api.putDraft).not.toHaveBeenCalled();
    expect(flow.draftId).toBe(null);
    fail = false;
    await flow.checkedIn({ recruiter: { first_name: 'Rita' }, meta: META });
    expect(flow.draftId).toBe('d-8');
    expect(api.putDraft).not.toHaveBeenCalled();
  });

  it('restores an open draft on load', async () => {
    const api = fakeApi({ getDraft: vi.fn(async () => ({ draft_id: 'd-2', meta: META, answers: {}, done_stations: ['payroll', 'architecture'] })) });
    const flow = createFlow(api, opts());
    await flow.restore();
    expect(flow.phase).toBe('checked_in');
    expect(flow.doneStations.has('architecture')).toBe(true);
    expect(flow.recruiter.first_name).toBe('Rita');
  });

  it('restores phase submitted (with the latest verdict) when there is no open draft', async () => {
    const latest = { id: 's9', tier: 'contender', stamp: 'UNDER REVIEW', line: 'Lots', hiring_company: 'Acme', role_title: 'R', created_at: 9 };
    const api = fakeApi({ me: vi.fn(async () => ({ recruiter: { first_name: 'Rita' }, submissions: [latest] })) });
    const flow = createFlow(api, opts());
    await flow.restore();
    expect(flow.phase).toBe('submitted');
    expect(flow.canPin).toBe(true);
    expect(flow.open('reception')).toEqual({ view: 'verdict', verdict: latest });
    expect(flow.open('payroll').view).toBe('nudge');
  });

  it("after The Verdict, Milo still takes a note; the other stations stay wrapped up", async () => {
    const api = fakeApi({ lateNote: vi.fn(async () => ({ ok: true, has_message: true })) });
    const flow = createFlow(api, opts());
    flow.draftId = 'd-7';
    flow.phase = 'checked_in';
    flow.meta = META;
    await flow.submit();
    expect(flow.verdict.has_message).toBe(false); // no Mailroom answer on the way in
    expect(flow.open('mailroom')).toEqual({ view: 'late_note', submission: 's1', hasMessage: false });
    for (const id of REQUIRED) expect(flow.open(id)).toEqual({ view: 'nudge', spot: id, text: NUDGE_DONE });
    expect(flow.open('reception').view).toBe('verdict');

    await flow.sendLateNote('Thanks for the tour');
    expect(api.lateNote).toHaveBeenCalledWith('s1', 'Thanks for the tour');
    expect(flow.open('mailroom')).toEqual({ view: 'late_note', submission: 's1', hasMessage: true });
    expect(flow.submissions[0].has_message).toBe(true);
  });

  it('a submit that carried a Mailroom note, or a note restored from /api/me, opens the already-sent view', async () => {
    const flow = createFlow(fakeApi(), opts());
    flow.draftId = 'd-8';
    flow.phase = 'checked_in';
    flow.meta = META;
    flow.answers = { message: 'Hi Nick' };
    await flow.submit();
    expect(flow.open('mailroom')).toMatchObject({ view: 'late_note', hasMessage: true });

    const latest = { id: 's9', tier: 'contender', stamp: 'UNDER REVIEW', line: 'Lots', has_message: true };
    const restored = createFlow(fakeApi({ me: vi.fn(async () => ({ recruiter: null, submissions: [latest] })) }), opts());
    await restored.restore();
    expect(restored.open('mailroom')).toEqual({ view: 'late_note', submission: 's9', hasMessage: true });
  });

  it('a late note that Milo already holds (409 already_sent) marks the submission and rethrows', async () => {
    const err = Object.assign(new Error('dup'), { status: 409, code: 'already_sent' });
    const latest = { id: 's9', tier: 'contender', has_message: false };
    const api = fakeApi({ me: vi.fn(async () => ({ recruiter: null, submissions: [latest] })), lateNote: vi.fn(async () => { throw err; }) });
    const flow = createFlow(api, opts());
    await flow.restore();
    await expect(flow.sendLateNote('Hi')).rejects.toBe(err);
    expect(flow.open('mailroom').hasMessage).toBe(true);
  });

  it('a stale token falls back to visitor', async () => {
    const err = Object.assign(new Error('nope'), { status: 401, code: 'unauthorized' });
    const api = fakeApi({ me: vi.fn(async () => { throw err; }) });
    const flow = createFlow(api, opts());
    await flow.restore();
    expect(flow.phase).toBe('visitor');
    expect(api.clearToken).toHaveBeenCalled();
  });

  it('serialises draft PUTs: one in flight, and only the latest per station is queued', async () => {
    const gates = [];
    const api = fakeApi({ putDraft: vi.fn((b) => { const g = deferred(); gates.push({ b, g }); return g.promise; }) });
    const flow = createFlow(api, opts());
    flow.draftId = 'd-3';
    flow.phase = 'checked_in';
    const p1 = flow.saveStation('payroll', { base_min: 1 });
    const p2 = flow.saveStation('travel', { remote: 'remote' });
    const p3 = flow.saveStation('travel', { remote: 'hybrid', onsite_days: 2 });
    await Promise.resolve();
    expect(api.putDraft).toHaveBeenCalledTimes(1);
    gates[0].g.resolve({ done_stations: ['payroll'] });
    await p1;
    await vi.waitFor(() => expect(api.putDraft).toHaveBeenCalledTimes(2));
    expect(gates[1].b).toEqual({ draft_id: 'd-3', station: 'travel', answers: { remote: 'hybrid', onsite_days: 2 } });
    gates[1].g.resolve({ done_stations: ['payroll', 'travel'] });
    expect(await p2).toEqual({ done_stations: ['payroll', 'travel'] });
    expect(await p3).toEqual({ done_stations: ['payroll', 'travel'] });
    expect(api.putDraft).toHaveBeenCalledTimes(2);
    expect([...flow.doneStations]).toEqual(['payroll', 'travel']);
    expect(flow.answers.onsite_days).toBe(2);
  });

  it('a failed save rejects its callers and the queue keeps going', async () => {
    let n = 0;
    const api = fakeApi({ putDraft: vi.fn(async (b) => { if (++n === 1) throw Object.assign(new Error('bad'), { status: 400 }); return { done_stations: [b.station] }; }) });
    const flow = createFlow(api, opts());
    flow.draftId = 'd-4';
    flow.phase = 'checked_in';
    await expect(flow.saveStation('payroll', {})).rejects.toThrow('bad');
    expect(await flow.saveStation('culture', {})).toEqual({ done_stations: ['culture'] });
  });

  it('offers The Verdict once all five are done; submit is single-flight and waits for saves', async () => {
    const order = [];
    const sub = deferred();
    const api = fakeApi({
      putDraft: vi.fn(async (b) => { order.push(`put:${b.station}`); return { done_stations: REQUIRED.slice() }; }),
      submit: vi.fn(() => { order.push('submit'); return sub.promise; }),
    });
    const flow = createFlow(api, opts());
    flow.draftId = 'd-5';
    flow.phase = 'checked_in';
    flow.meta = META;
    expect(flow.open('reception').view).toBe('hello');
    flow.saveStation('culture', {});
    const a = flow.submit();
    const b = flow.submit();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    expect(order).toEqual(['put:culture', 'submit']);
    sub.resolve({ submission_id: 's1', tier: 'front_runner', stamp: 'FAST-TRACKED', line: 'Top!' });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toBe(rb);
    expect(flow.phase).toBe('submitted');
    expect(flow.verdict).toMatchObject({ tier: 'front_runner', stamp: 'FAST-TRACKED', hiring_company: 'Acme', role_title: 'Head of RevOps' });
    expect(flow.canPin).toBe(true);
  });

  it('reception offers the verdict only when all five are done', () => {
    const flow = createFlow(fakeApi(), opts());
    flow.phase = 'checked_in';
    flow.meta = META;
    flow.doneStations = new Set(REQUIRED);
    expect(flow.open('reception')).toEqual({ view: 'ready' });
    flow.meta = null;
    expect(flow.open('reception')).toEqual({ view: 'role' });
  });

  it('starts another role with a fresh draft id', async () => {
    const flow = createFlow(fakeApi(), opts());
    flow.phase = 'submitted';
    flow.draftId = 'old';
    flow.doneStations = new Set(REQUIRED);
    flow.startAnotherRole();
    expect(flow.phase).toBe('checked_in');
    expect(flow.draftId).not.toBe('old');
    expect(flow.doneStations.size).toBe(0);
    expect(flow.meta).toBe(null);
    expect(flow.open('reception')).toEqual({ view: 'role' });
  });

  it('keeps the avatar look in storage', () => {
    const o = opts();
    const flow = createFlow(fakeApi(), o);
    const look = flow.look(() => ({ shirt: 1 }));
    expect(look).toEqual({ shirt: 1 });
    expect(createFlow(fakeApi(), o).look(() => ({ shirt: 2 }))).toEqual({ shirt: 1 });
    flow.setLook({ shirt: 3 });
    expect(JSON.parse(o.storage.getItem('hire.look'))).toEqual({ shirt: 3 });
  });
});
