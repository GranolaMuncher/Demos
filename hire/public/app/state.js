// Flow state: visitor -> checked_in -> submitted. No DOM here, so it is unit-tested in node.
//
// createFlow(api, {storage, uuid}) -> flow
//   flow.phase            'visitor' | 'checked_in' | 'submitted'
//   flow.doneStations     Set of station ids saved on the current draft
//   flow.draftId, flow.meta, flow.answers, flow.recruiter, flow.submissions, flow.verdict
//   flow.myNote           own board note {noteId, text, show_tier} or null, from /api/me (any device)
//   flow.open(spotId)     decides what talking to a spot shows; returns and emits 'open' {view, ...}
//   flow.sendLateNote(t)  after The Verdict, leaves Milo a note for the latest submission (once)
//   flow.on('change' | 'open', fn)
// Draft PUTs are serialised: one request in flight; while it runs, only the latest body per
// station (or for the role details) waits in the queue.
import { STATIONS } from '../shared/criteria.js';

export const REQUIRED = STATIONS.filter((s) => !s.optional).map((s) => s.id);
export const OPTIONAL = STATIONS.filter((s) => s.optional).map((s) => s.id);
const STATION_IDS = STATIONS.map((s) => s.id);
const LOOK_KEY = 'hire.look';

export const NUDGE_FIRST = 'Pop by reception first! 👋';
export const NUDGE_DONE = "You're all wrapped up here, thank you! Pop by reception if you'd like to submit another role.";

const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const sameRole = (a, b) => norm(a.hiring_company) === norm(b.hiring_company) && norm(a.role_title) === norm(b.role_title);

const safeStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function createFlow(api, { storage = safeStorage(), uuid = () => crypto.randomUUID() } = {}) {
  const listeners = { change: new Set(), open: new Set() };
  const emit = (type, v) => { for (const fn of listeners[type] || []) fn(v); };

  const pending = new Map(); // key -> {body, waiters}
  let busy = false;
  let idle = [];
  let submitting = null;

  const flow = {
    phase: 'visitor',
    doneStations: new Set(),
    draftId: null,
    meta: null,
    answers: {},
    recruiter: null,
    submissions: [],
    verdict: null,
    myNote: null,

    on(type, fn) { listeners[type].add(fn); return () => listeners[type].delete(fn); },
    changed() { emit('change', flow); },

    get allDone() { return REQUIRED.every((id) => flow.doneStations.has(id)); },
    get canPin() { return flow.submissions.length > 0; },
    get remaining() { return REQUIRED.filter((id) => !flow.doneStations.has(id)); },

    // Load-time resume from the stored token.
    async restore() {
      if (!api.hasToken()) { flow.phase = 'visitor'; flow.changed(); return flow; }
      try {
        const me = await api.me();
        flow.recruiter = me.recruiter;
        flow.submissions = me.submissions || [];
        flow.myNote = me.note || null;
        const d = await api.getDraft();
        if (d && d.draft_id) {
          applyDraft(d);
          flow.phase = 'checked_in';
        } else if (flow.submissions.length) {
          flow.verdict = flow.submissions[0];
          flow.phase = 'submitted';
        } else {
          newDraft();
          flow.phase = 'checked_in';
        }
      } catch (e) {
        if (e && e.status === 401) api.clearToken();
        else console.warn('[flow] restore failed', e);
        flow.phase = 'visitor';
      }
      flow.changed();
      return flow;
    },

    // After the code is confirmed. Resumes the open draft (from any device) or starts one.
    // - No open draft, or one without role details: save the role just typed at reception.
    // - An open draft for the same role: carry on, its role details untouched.
    // - An open draft for a different role: change nothing and return {conflict: {current, typed}}
    //   so the receptionist can ask; startNewRole(typed) is the "start the new one" answer.
    // A failed draft fetch throws (the caller offers a retry) rather than forking a second draft.
    async checkedIn({ recruiter, meta }) {
      flow.recruiter = recruiter;
      const d = await api.getDraft();
      try {
        const me = await api.me();
        flow.submissions = me.submissions || [];
        flow.myNote = me.note || null;
      } catch { /* not critical */ }
      if (d && d.draft_id) applyDraft(d); else newDraft();
      flow.phase = 'checked_in';
      flow.changed();
      if (flow.meta && meta && !sameRole(flow.meta, meta)) return { conflict: { current: flow.meta, typed: meta } };
      if (!flow.meta && meta) await flow.saveMeta(meta);
      return {};
    },

    async startNewRole(meta) {
      flow.startAnotherRole();
      await flow.saveMeta(meta);
      return flow;
    },

    async saveMeta(meta) {
      if (!flow.draftId) newDraft();
      const r = await enqueue('meta', { draft_id: flow.draftId, meta });
      flow.meta = meta;
      flow.changed();
      return r;
    },

    async saveStation(stationId, answers) {
      if (!flow.draftId) newDraft();
      const r = await enqueue(stationId, { draft_id: flow.draftId, station: stationId, answers });
      return r;
    },

    // Resolves once no draft PUT is queued or in flight.
    flush() {
      if (!busy && !pending.size) return Promise.resolve();
      return new Promise((resolve) => idle.push(resolve));
    },

    // One logical submission, however many times it's tapped.
    submit() {
      if (submitting) return submitting;
      submitting = (async () => {
        try {
          await flow.flush();
          const draftId = flow.draftId;
          const r = await api.submit(draftId);
          const verdict = { id: r.submission_id, tier: r.tier, stamp: r.stamp, line: r.line,
            hiring_company: flow.meta?.hiring_company ?? '', role_title: flow.meta?.role_title ?? '', created_at: Date.now(),
            has_message: typeof flow.answers.message === 'string' && flow.answers.message.trim() !== '' };
          flow.submissions = [verdict, ...flow.submissions.filter((s) => s.id !== verdict.id)];
          flow.verdict = verdict;
          flow.phase = 'submitted';
          flow.changed();
          return verdict;
        } finally {
          submitting = null;
        }
      })();
      return submitting;
    },

    // The Mailroom after The Verdict: one note for the latest submission. A 409 already_sent means
    // Milo already holds one (another tab or device), so the flow learns that too, then rethrows.
    async sendLateNote(message) {
      const id = flow.verdict?.id;
      try {
        await api.lateNote(id, message);
      } catch (e) {
        if (e && e.code === 'already_sent') markHasMessage(id);
        throw e;
      }
      markHasMessage(id);
    },

    // After pinning or taking down the note (null).
    setMyNote(note) {
      flow.myNote = note ? { noteId: note.noteId, text: note.text, show_tier: !!note.show_tier } : null;
      flow.changed();
    },

    startAnotherRole() {
      newDraft();
      flow.phase = 'checked_in';
      flow.changed();
    },

    signOut() {
      api.clearToken();
      flow.phase = 'visitor';
      flow.recruiter = null;
      flow.submissions = [];
      flow.verdict = null;
      flow.myNote = null;
      newDraft();
      flow.draftId = null;
      flow.changed();
    },

    open(spotId) {
      const v = decide(spotId);
      emit('open', v);
      return v;
    },

    // The avatar look: kept in localStorage['hire.look'] so it survives reloads (and is sent in hello).
    look(make) {
      try {
        const saved = JSON.parse(storage?.getItem(LOOK_KEY) || 'null');
        if (saved && typeof saved === 'object') return saved;
      } catch { /* fall through */ }
      const fresh = make();
      flow.setLook(fresh);
      return fresh;
    },
    setLook(look) {
      try { storage?.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* private mode */ }
    },
  };

  function decide(spotId) {
    if (spotId === 'board') return { view: 'board' };
    const isStation = STATION_IDS.includes(spotId);
    if (flow.phase === 'visitor') {
      if (spotId === 'reception') return { view: 'checkin' };
      if (isStation) return { view: 'nudge', spot: spotId, text: NUDGE_FIRST };
      return { view: 'none' };
    }
    if (flow.phase === 'submitted') {
      if (spotId === 'reception') return { view: 'verdict', verdict: flow.verdict };
      // Milo still takes a note after The Verdict, if the visit went in without one.
      if (spotId === 'mailroom' && flow.verdict?.id) return { view: 'late_note', submission: flow.verdict.id, hasMessage: !!flow.verdict.has_message };
      if (isStation) return { view: 'nudge', spot: spotId, text: NUDGE_DONE };
      return { view: 'none' };
    }
    if (spotId === 'reception') {
      if (!flow.meta) return { view: 'role' };
      return flow.allDone ? { view: 'ready' } : { view: 'hello' };
    }
    if (isStation) return { view: 'station', station: spotId };
    return { view: 'none' };
  }

  function markHasMessage(id) {
    const mark = (s) => (s && s.id === id ? { ...s, has_message: true } : s);
    flow.verdict = mark(flow.verdict);
    flow.submissions = flow.submissions.map(mark);
    flow.changed();
  }

  function applyDraft(d) {
    flow.draftId = d.draft_id;
    flow.meta = d.meta || null;
    flow.answers = { ...(d.answers || {}) };
    flow.doneStations = new Set(d.done_stations || []);
  }

  function newDraft() {
    flow.draftId = uuid();
    flow.meta = null;
    flow.answers = {};
    flow.doneStations = new Set();
  }

  function enqueue(key, body) {
    return new Promise((resolve, reject) => {
      const job = pending.get(key);
      if (job) { job.body = body; job.waiters.push({ resolve, reject }); } else pending.set(key, { body, waiters: [{ resolve, reject }] });
      pump();
    });
  }

  function pump() {
    if (busy) return;
    busy = true;
    (async () => {
      while (pending.size) {
        const [key, job] = pending.entries().next().value;
        pending.delete(key);
        try {
          const r = await api.putDraft(job.body);
          if (job.body.draft_id === flow.draftId) {
            if (Array.isArray(r?.done_stations)) flow.doneStations = new Set(r.done_stations);
            if (job.body.station) {
              const st = STATIONS.find((s) => s.id === job.body.station);
              for (const f of st.fields) delete flow.answers[f.id];
              Object.assign(flow.answers, job.body.answers);
            }
            flow.changed();
          }
          for (const w of job.waiters) w.resolve(r);
        } catch (e) {
          for (const w of job.waiters) w.reject(e);
        }
      }
      busy = false;
      const waiting = idle;
      idle = [];
      for (const fn of waiting) fn();
    })();
  }

  return flow;
}
