// The rivals board: the reader (newest notes first, as sticky notes) and the pin-a-note dialog.
//
// createBoard({api, flow}) -> board
//   board.notes            the newest notes (at most 50), newest first
//   board.load()           fetches GET /api/notes (once; force=true to refetch)
//   board.apply(msg)       a live room message: {t:'note', note} or {t:'note_removed', noteId}
//   board.on(fn)           fn(notes) after every change; returns an unsubscribe
//   board.readerView(ctx)  the reader as a view {kicker, title, color, body}
//   board.pinView(ctx)     the pin dialog as a view; only after a submission (else the reader)
// ctx: {show(view), done(), toast?(text)}. The views re-render themselves when live notes arrive.
// Everything a visitor typed goes in as text (textContent via h()), never as HTML.
import { h, clear, speech, notice, busyButton, nextId } from './dom.js';
import { TIERS, LIMITS } from '../shared/criteria.js';

export const COLOR = '#c9714f';
const WHO = 'Rivals board';
const MAX_NOTES = 50;
const NOTE_MAX = LIMITS?.note || 140;
const PAPER = ['#fde68a', '#fbcfe8', '#bfdbfe', '#a7f3d0', '#fff1c7', '#fecaca'];

const chars = (s) => Array.from(String(s || '')).length;
const hash = (s) => { let x = 7; for (const c of String(s)) x = (x * 31 + c.codePointAt(0)) >>> 0; return x; };

export const signature = (n) => {
  const who = [n.first_name, n.company].map((v) => String(v || '').trim()).filter(Boolean).join(' · ') || 'A recruiter';
  return n.emoji ? `${who} ${n.emoji}` : who;
};

const validNote = (n) => n && typeof n === 'object' && typeof n.noteId === 'string' && typeof n.text === 'string';

export function createBoard({ api, flow }) {
  const listeners = new Set();
  let loading = null;
  let loaded = false;
  let failed = false;

  const board = {
    notes: [],
    get loaded() { return loaded; },
    get failed() { return failed; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    // My own note comes from the server (/api/me -> flow.myNote), so it follows the recruiter to any
    // device, and a previous visitor on a shared browser never leaks in. One note each.
    get mineId() { return flow.myNote?.noteId || null; },
    get mine() { return flow.myNote || null; },

    load(force = false) {
      if (loading) return loading;
      if (loaded && !force) return Promise.resolve(board.notes);
      loading = (async () => {
        try {
          const r = await api.getNotes();
          const live = board.notes; // notes that arrived over the socket meanwhile win
          const merged = new Map();
          for (const n of (r?.notes || []).filter(validNote)) merged.set(n.noteId, n);
          for (const n of live) merged.set(n.noteId, n);
          setNotes([...merged.values()]);
          loaded = true;
          failed = false;
        } catch (e) {
          failed = true;
          console.warn('[board] could not load notes', e);
        } finally {
          loading = null;
          emit();
        }
        return board.notes;
      })();
      return loading;
    },

    apply(msg) {
      if (!msg) return false;
      if (msg.t === 'note' && validNote(msg.note)) {
        setNotes([msg.note, ...board.notes.filter((n) => n.noteId !== msg.note.noteId)]);
      } else if (msg.t === 'note_removed' && typeof msg.noteId === 'string') {
        // Mine was taken down (by Nick, or by me on another device): forget it, even if it was
        // older than the 50 notes shown.
        if (msg.noteId === board.mineId) flow.setMyNote(null);
        if (!board.notes.some((n) => n.noteId === msg.noteId)) return false;
        setNotes(board.notes.filter((n) => n.noteId !== msg.noteId));
      } else return false;
      emit();
      return true;
    },

    async pin(text, showTier) {
      const r = await api.putNote({ text, show_tier: !!showTier });
      if (r?.note) {
        flow.setMyNote({ noteId: r.note.noteId, text: r.note.text, show_tier: !!showTier });
        board.apply({ t: 'note', note: r.note });
      }
      return r;
    },

    async unpin() {
      const id = board.mineId;
      await api.deleteNote();
      flow.setMyNote(null);
      if (id) board.apply({ t: 'note_removed', noteId: id });
    },

    readerView: (ctx) => readerView(board, flow, ctx),
    pinView: (ctx) => (flow.canPin ? pinView(board, flow, ctx) : readerView(board, flow, ctx)),
  };

  // Re-render the board views when my own note changes (check-in on a new device, sign-out).
  let lastMine = board.mineId;
  flow.on?.('change', () => { if (board.mineId !== lastMine) { lastMine = board.mineId; emit(); } });

  function setNotes(list) {
    board.notes = list
      .slice()
      .sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0))
      .slice(0, MAX_NOTES);
  }
  function emit() { for (const fn of [...listeners]) fn(board.notes); }

  return board;
}

// Re-render `fn` on every board change while `el` is on the page; stop once it has left it.
function live(board, el, fn) {
  let seen = false;
  const off = board.on(() => {
    if (el.isConnected) seen = true;
    else if (seen) { off(); return; }
    fn();
  });
  fn();
}

function sticky(n, mine) {
  const tilt = ((hash(n.noteId) % 7) - 3) * 0.7;
  return h('li', {
    class: `sticky${mine ? ' is-mine' : ''}`,
    style: { '--paper': PAPER[hash(n.noteId) % PAPER.length], '--tilt': `${tilt}deg` },
    dataset: { note: n.noteId },
  },
  h('span', { class: 'sticky-pin', 'aria-hidden': 'true' }),
  h('p', { class: 'sticky-text', text: n.text }),
  h('p', { class: 'sticky-sign', text: signature(n) }),
  mine ? h('span', { class: 'sticky-mine', text: 'yours' }) : null);
}

function readerView(board, flow, ctx) {
  const wall = h('ul', { class: 'stickies', 'aria-label': 'Notes on the board, newest first' });
  const status = h('div', { class: 'board-status' });
  const actions = h('div', { class: 'form-actions' });
  const body = h('div', { class: 'form board' },
    speech(WHO, 'Notes from fellow recruiters, newest first. Keep it kind: everyone in the office can read these.', COLOR),
    status, wall, actions);

  // The plain version has no office to walk back to: the board is just a card on the page.
  const close = ctx.mode === 'flat' ? null : h('button', { type: 'button', class: 'ui-btn', text: 'Back to the office', onclick: () => ctx.done() });
  const add = (...els) => actions.append(...els.filter(Boolean));

  function render() {
    clear(wall);
    clear(status);
    clear(actions);
    const mineId = board.mineId;
    for (const n of board.notes) wall.append(sticky(n, n.noteId === mineId));
    wall.hidden = !board.notes.length;
    if (!board.loaded && !board.failed && !board.notes.length) {
      status.append(h('p', { class: 'board-empty', text: 'Fetching the pins… 📌' }));
    } else if (board.failed && !board.notes.length) {
      status.append(h('p', { class: 'board-empty', text: "Hmm, the board didn't load. Shall we try again?" }),
        h('button', { type: 'button', class: 'ui-btn ui-btn-sm', text: 'Try again', onclick: () => board.load(true) }));
    } else if (!board.notes.length) {
      status.append(h('p', { class: 'board-empty', text: flow.canPin ? 'No notes yet. Yours could be the first! 📌' : 'No notes yet. Finish your visit and be the first to pin one! 📌' }));
    }
    if (flow.canPin) {
      const label = board.mine ? 'Edit my note' : 'Pin a note';
      add(close, h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: `${label} 📌`, onclick: () => ctx.show(board.pinView(ctx)) }));
    } else {
      add(h('p', { class: 'board-hint', text: "You can pin your own note once your folder's stamped at reception." }), close);
    }
  }
  live(board, wall, render);
  board.load();
  return { kicker: 'Lobby', title: 'The rivals board', color: COLOR, body, wide: true, focus: close };
}

function pinView(board, flow, ctx) {
  const mine = board.mine;
  const tier = TIERS[flow.submissions[0]?.tier];
  const id = nextId('note');
  const input = h('textarea', { id, rows: 3, 'aria-describedby': `${id}-count`, placeholder: 'Say hi to the other recruiters…', value: mine?.text || '' });
  const counter = h('p', { class: 'fld-count', id: `${id}-count`, 'aria-live': 'polite' });
  const showTier = h('input', { type: 'checkbox', checked: !!mine?.show_tier });
  const err = notice('error');
  const pinBtn = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: mine ? 'Update it 📌' : 'Pin it 📌' });
  const back = h('button', { type: 'button', class: 'ui-btn', text: 'Back to the board', onclick: () => ctx.show(board.readerView(ctx)) });
  const unpinBtn = mine ? h('button', { type: 'button', class: 'link-btn', text: 'Take my note down' }) : null;

  const count = () => {
    const n = chars(input.value);
    counter.textContent = `${n} / ${NOTE_MAX}`;
    counter.classList.toggle('is-over', n > NOTE_MAX);
    pinBtn.disabled = n > NOTE_MAX;
  };
  input.addEventListener('input', () => { err.hide(); count(); });
  count();

  const busy = busyButton(pinBtn, 'Pinning…');
  const form = h('form', { class: 'form', novalidate: true },
    speech(WHO, mine ? 'Want to change what it says? One note each, so this replaces yours.' : 'Leave a note for the other recruiters. One note each, signed with your first name and company.', COLOR),
    h('div', { class: 'fld' }, h('label', { class: 'fld-label', for: id, text: 'Your note' }), input, counter),
    h('label', { class: 'check' }, showTier,
      h('span', {}, `Show my tier${tier ? ` (${tier.emoji} ${tier.name})` : ''}`, h('small', { text: 'Just the emoji, next to your name.' }))),
    err.el,
    h('div', { class: 'form-actions' }, back, pinBtn),
    unpinBtn ? h('p', { class: 'form-foot' }, unpinBtn) : null);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { err.show('Your note looks a little empty. Write something first?'); input.focus(); return; }
    if (chars(text) > NOTE_MAX) { err.show(`That's a bit long: notes are up to ${NOTE_MAX} characters.`); return; }
    busy(async () => {
      try {
        await board.pin(text, showTier.checked);
        ctx.toast?.('Pinned! 📌');
        ctx.show(board.readerView(ctx));
      } catch (e2) {
        err.show(pinError(e2));
      }
    });
  });
  unpinBtn?.addEventListener('click', async () => {
    unpinBtn.disabled = true;
    try {
      await board.unpin();
      ctx.toast?.('Note taken down');
      ctx.show(board.readerView(ctx));
    } catch (e2) {
      unpinBtn.disabled = false;
      err.show(pinError(e2));
    }
  });

  return { kicker: 'Rivals board', title: mine ? 'Edit your note' : 'Pin a note', color: COLOR, body: form, focus: input };
}

function pinError(e) {
  if (!e) return 'Something went wrong. Try again?';
  if (e.code === 'submit_first') return 'Finish your visit first, then pin a note to the board.';
  if (e.status === 429) return e.message || 'Lots of notes lately! Give it a minute and try again.';
  if (e.status === 401) return 'Your session timed out. Check in again at reception, then pin away.';
  if (e.code === 'network') return e.message;
  return e.message || 'Something went wrong. Try again?';
}
