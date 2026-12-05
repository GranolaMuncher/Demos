// The Mailroom after The Verdict: Milo still takes a note for Nick if the visit went in without
// one (one note per submission, no edits), or says the one he has is already in Nick's tray.
import { STATIONS, LIMITS, validateStation } from '../shared/criteria.js';
import { h, speech, notice, busyButton, nextId } from './dom.js';
import { STATION_COLORS } from './station.js';

const MAILROOM = STATIONS.find((s) => s.id === 'mailroom');
const COLOR = STATION_COLORS.mailroom;
export const LATE_NOTE_SENT = "Got it, it's in Nick's tray ✓";

// opts: { hasMessage } — whether Milo already holds a note for the latest submission.
export function lateNoteView(ctx, { hasMessage = false } = {}) {
  const head = { kicker: 'Mailroom · after hours', title: MAILROOM.name, color: COLOR };
  const close = (label) => (ctx.mode === 'flat' ? null : h('button', { type: 'button', class: 'ui-btn', text: label, onclick: () => ctx.done() }));

  if (hasMessage) {
    const btn = close('Thanks, Milo');
    const body = h('div', { class: 'form', dataset: { form: 'late-note' } },
      speech(MAILROOM.host, "Your note's already in Nick's tray, sealed and sorted. He'll get to it, promise! 📮", COLOR),
      btn ? h('div', { class: 'form-actions' }, btn) : null);
    return { ...head, body, focus: btn };
  }

  const id = nextId('late-note');
  const input = h('textarea', { id, rows: 5, maxlength: LIMITS.message, 'aria-describedby': `${id}-count` });
  const counter = h('p', { class: 'fld-count', id: `${id}-count`, 'aria-live': 'polite' });
  const count = () => { counter.textContent = `${input.value.length} / ${LIMITS.message}`; };
  const msg = notice();
  input.addEventListener('input', () => { msg.hide(); count(); });
  count();

  const send = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: 'Send to Nick 📮' });
  const run = busyButton(send, 'Sending…');
  const form = h('form', { class: 'form', novalidate: true, dataset: { form: 'late-note' } },
    speech(MAILROOM.host, "Didn't catch you on the way in! Anything you'd like Nick to know? I'll pop it straight in his tray. Never scored, promise.", COLOR),
    h('div', { class: 'fld', dataset: { field: 'message' } }, h('label', { class: 'fld-label', for: id, text: 'A note for Nick' }), input, counter),
    msg.el,
    h('div', { class: 'form-actions' }, close('Maybe later'), send));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      msg.hide();
      const v = validateStation('mailroom', { message: input.value });
      if (!v.ok) { msg.show(v.errors.message || 'Almost! That note needs a look.'); return; }
      if (!v.clean.message) { msg.show('Looks a little empty! Write Nick a line or two first?'); input.focus(); return; }
      try {
        await ctx.flow.sendLateNote(v.clean.message);
      } catch (err) {
        if (err.code === 'already_sent') { ctx.show(lateNoteView(ctx, { hasMessage: true })); return; }
        if (err.status === 401) { msg.show('Your visit timed out. Check in again at reception, then pop back to see me.'); return; }
        if (err.status === 429) { msg.show('That is a lot of notes for one day! Try again tomorrow?'); return; }
        if (err.fields?.message) { msg.show(err.fields.message); return; }
        msg.show(err.code === 'network' ? err.message : "That didn't make it into the tray. Mind trying again?");
        return;
      }
      ctx.toast(LATE_NOTE_SENT);
      ctx.done();
    });
  });

  return { ...head, body: form, focus: input };
}
