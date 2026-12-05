// A station's form, rendered from criteria.js STATIONS[i].fields and styled as a chat with the host.
// Validation uses validateStation (the same rules the server runs); saving goes through
// flow.saveStation, which serialises the draft PUTs.
import { STATIONS, validateStation } from '../shared/criteria.js';
import { h, speech, notice, busyButton, nextId } from './dom.js';

// Room colours, matching world/layout.js (kept here so the fallback doesn't load three.js).
export const STATION_COLORS = {
  payroll: '#4fa36b', architecture: '#5b8def', corner: '#9a6bd1', travel: '#e2803f', culture: '#d1a531', mailroom: '#6a86b0',
};

const isActive = (f, a) => !f.requiredWhen || Object.entries(f.requiredWhen).every(([k, v]) => a[k] === v);

// "200,000", "$200000" and "200k" all read as 200000. Anything else is passed through as text
// so validation can say "Please use a whole number."
export function parseInt_(raw) {
  const s = String(raw ?? '').trim().replace(/[,\s$_%]/g, '');
  if (!s) return undefined;
  const k = /^(\d+(?:\.\d+)?)k$/i.exec(s);
  if (k) return Math.round(Number(k[1]) * 1000);
  if (/^-?\d+$/.test(s)) return Number(s);
  return String(raw).trim();
}

const prefixFor = (f) => (/\(USD\)/.test(f.label) ? '$' : null);
const suffixFor = (f) => (/\(%\)/.test(f.label) ? '%' : null);
const fmt = (f, v) => (v === undefined || v === null ? '' : prefixFor(f) && typeof v === 'number' ? v.toLocaleString('en-US') : String(v));

function buildField(f, saved) {
  const id = nextId(f.id);
  const errId = `${id}-err`;
  const err = h('p', { class: 'fld-err', id: errId, role: 'alert', hidden: true });
  let read, focus, input;

  if (f.type === 'int' || f.type === 'text') {
    const long = f.type === 'text' && f.long;
    input = long
      ? h('textarea', { id, rows: 5, maxlength: f.max, 'aria-describedby': errId })
      : h('input', {
        id, type: 'text', 'aria-describedby': errId,
        inputmode: f.type === 'int' ? 'numeric' : null,
        maxlength: f.type === 'text' ? f.max : 12,
        autocomplete: 'off',
        placeholder: f.type === 'int' ? (prefixFor(f) ? 'e.g. 180,000' : `${f.min} to ${f.max}`) : null,
      });
    input.value = f.type === 'int' ? fmt(f, saved) : (saved ?? '');
    const pre = prefixFor(f), suf = suffixFor(f);
    const control = pre || suf ? h('div', { class: 'affix' }, pre ? h('span', { class: 'affix-pre', text: pre }) : null, input, suf ? h('span', { class: 'affix-suf', text: suf }) : null) : input;
    const counter = long ? h('p', { class: 'fld-count', 'aria-live': 'polite' }) : null;
    const count = () => { if (counter) counter.textContent = `${input.value.length} / ${f.max}`; };
    if (counter) { input.addEventListener('input', count); count(); }
    if (pre) input.addEventListener('blur', () => { const n = parseInt_(input.value); if (typeof n === 'number') input.value = fmt(f, n); });
    read = () => (f.type === 'int' ? parseInt_(input.value) : (input.value.trim() === '' ? undefined : input.value));
    focus = () => input.focus();
    const el = h('div', { class: 'fld', dataset: { field: f.id } },
      h('label', { class: 'fld-label', for: id }, f.prompt),
      control, counter, err);
    return { f, el, read, focus, setError: (t) => { err.textContent = t || ''; err.hidden = !t; input.toggleAttribute('aria-invalid', !!t); } };
  }

  // select and bool: a row of chips (radio buttons)
  const name = nextId(f.id);
  const radios = f.options.map((o) => h('input', { type: 'radio', name, value: String(o.value), checked: saved !== undefined && o.value === saved }));
  read = () => { const i = radios.findIndex((r) => r.checked); return i < 0 ? undefined : f.options[i].value; };
  focus = () => (radios.find((r) => r.checked) || radios[0]).focus();
  const el = h('fieldset', { class: 'fld', dataset: { field: f.id }, 'aria-describedby': errId },
    h('legend', { class: 'fld-label', text: f.prompt }),
    h('div', { class: `chips${f.options.length > 4 ? ' chips-stack' : ''}` },
      f.options.map((o, i) => h('label', { class: 'chip' }, radios[i], h('span', { text: o.label })))),
    err);
  return { f, el, read, focus, radios, setError: (t) => { err.textContent = t || ''; err.hidden = !t; } };
}

// opts: { onSaved(stationId) } — called after a successful save.
export function stationView(ctx, stationId, { onSaved } = {}) {
  const station = STATIONS.find((s) => s.id === stationId);
  const color = STATION_COLORS[station.id] || '#e0a45a';
  const saved = ctx.flow.answers || {};
  const fields = station.fields.map((f) => buildField(f, saved[f.id]));

  const current = () => Object.fromEntries(fields.map((x) => [x.f.id, x.read()]).filter(([, v]) => v !== undefined));
  const refresh = () => { const a = current(); for (const x of fields) x.el.hidden = !isActive(x.f, a); };
  refresh();

  const msg = notice();
  const save = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: 'Save answers' });
  const later = ctx.mode === 'flat' ? null : h('button', { type: 'button', class: 'ui-btn ui-btn-ghost', text: 'Maybe later', onclick: () => ctx.done() });
  const savedTag = h('span', { class: 'saved-tag', hidden: !ctx.flow.doneStations.has(station.id), text: 'Saved ✓' });
  const run = busyButton(save, 'Saving…');

  const form = h('form', { class: 'form', novalidate: true, dataset: { form: station.id } },
    speech(station.host, station.intro, color),
    fields.map((x) => x.el),
    msg.el,
    h('div', { class: 'form-actions' }, savedTag, later, save));
  form.addEventListener('change', refresh);
  form.addEventListener('input', () => { savedTag.hidden = true; });

  const showErrors = (errors) => {
    let first = null;
    for (const x of fields) {
      const e = errors[x.f.id];
      x.setError(e || '');
      if (e && !first && !x.el.hidden) first = x;
    }
    if (first) { first.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); first.focus(); }
    return first;
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      msg.hide();
      const v = validateStation(station.id, current());
      if (!v.ok) { showErrors(v.errors); msg.show('Almost! A couple of answers need a look.'); return; }
      showErrors({});
      try {
        await ctx.flow.saveStation(station.id, v.clean);
      } catch (err) {
        if (err.status === 401) { msg.show('Your visit timed out. Pop by reception to check in again, and your answers will be waiting.'); ctx.flow.signOut(); return; }
        if (err.code === 'already_submitted') { msg.show('This folder has already been stamped! Pop by reception to start another role.'); return; }
        if (err.fields) { showErrors(err.fields); msg.show('Almost! A couple of answers need a look.'); return; }
        msg.show(err.code === 'network' ? err.message : "That didn't save. Mind trying again?");
        return;
      }
      savedTag.hidden = false;
      onSaved?.(station.id);
    });
  });

  return { kicker: station.optional ? `${station.name} · optional` : 'Station', title: station.name, color, body: form, focus: fields[0]?.el.querySelector('input, textarea') || null };
}
