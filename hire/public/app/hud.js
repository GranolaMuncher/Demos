// HUD: the visit checklist, the tappable "talk to" chip, speech bubbles and toasts, and a slot for
// the live headcount (filled by the room client).
import { STATIONS } from '../shared/criteria.js';
import { h, clear, isTouch } from './dom.js';
import { STATION_COLORS } from './station.js';

// The checklist. Rows are buttons: tapping one walks you there (3D) or scrolls to it (fallback).
// autoCollapse: on narrow screens, fold the list away once checked in (tap the header to open it).
export function createChecklist(flow, { onPick = () => {}, autoCollapse = false } = {}) {
  const title = h('p', { class: 'cl-title' });
  const sub = h('p', { class: 'cl-sub' });
  const toggle = h('button', { type: 'button', class: 'cl-toggle', 'aria-expanded': 'true', 'aria-label': 'Show or hide your checklist' }, title, sub, h('span', { class: 'cl-caret', 'aria-hidden': 'true', text: '▾' }));
  const list = h('ul', { class: 'cl-list' });
  const el = h('nav', { class: 'ui-panel cl', 'aria-label': 'Your visit' }, toggle, list);
  toggle.addEventListener('click', () => {
    const open = el.classList.toggle('is-collapsed');
    toggle.setAttribute('aria-expanded', String(!open));
  });

  const row = (id, label, who, { done = false, optional = false, color = '#e0a45a' } = {}) => h('li', {},
    h('button', { type: 'button', class: `cl-row${done ? ' is-done' : ''}`, dataset: { check: id, done: String(done) }, style: { '--c': color },
      'aria-label': `${label}${optional ? ', optional' : ''}${done ? ', done' : ''}`, onclick: () => onPick(id) },
    h('span', { class: 'cl-box', 'aria-hidden': 'true', text: done ? '✓' : '' }),
    h('span', { class: 'cl-name', text: label }),
    h('span', { class: 'cl-who', text: optional ? 'optional' : who })));

  let lastPhase = null;
  const setCollapsed = (on) => { el.classList.toggle('is-collapsed', on); toggle.setAttribute('aria-expanded', String(!on)); };
  function render() {
    if (autoCollapse && flow.phase !== lastPhase) {
      const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 560px)').matches;
      setCollapsed(narrow && flow.phase !== 'visitor');
    }
    lastPhase = flow.phase;
    clear(list);
    if (flow.phase === 'visitor') {
      title.textContent = 'Visitor';
      sub.textContent = 'Not checked in yet';
      list.append(row('reception', 'Check in at reception', '👋', { color: '#e0a45a' }));
      el.dataset.phase = 'visitor';
      return;
    }
    el.dataset.phase = flow.phase;
    const done = STATIONS.filter((s) => !s.optional && flow.doneStations.has(s.id)).length;
    const total = STATIONS.filter((s) => !s.optional).length;
    if (flow.phase === 'submitted') {
      title.textContent = 'Visit complete';
      sub.textContent = 'Folder stamped ✓';
    } else {
      title.textContent = 'Your visit';
      sub.textContent = `${done} of ${total} stops`;
    }
    for (const s of STATIONS) {
      list.append(row(s.id, s.name, s.host.split(' ')[0], {
        done: flow.phase === 'submitted' || flow.doneStations.has(s.id), optional: !!s.optional, color: STATION_COLORS[s.id],
      }));
    }
    if (flow.phase === 'checked_in' && flow.allDone) list.append(row('reception', 'The Verdict', 'reception', { color: '#e0a45a' }));
  }
  flow.on('change', render);
  render();
  return { el, render };
}

export const countText = (n) => (n === 1 ? 'Just you so far 👀' : `👥 ${n} recruiters in the office`);

// The live headcount pill. set(n) shows it; set(null) or 0 hides it.
export function createCount({ className = 'ui-panel ui-panel-dark hud-count' } = {}) {
  const el = h('div', { class: className, hidden: true, role: 'status', 'aria-live': 'polite', dataset: { count: '' } });
  return {
    el,
    set(n) {
      const ok = Number.isInteger(n) && n > 0;
      el.hidden = !ok;
      el.dataset.count = ok ? String(n) : '';
      el.textContent = ok ? countText(n) : '';
    },
  };
}

export function createHud(root, flow, { onPick, onTalk, spotName }) {
  const checklist = createChecklist(flow, { onPick, autoCollapse: true });
  const count = createCount();
  const chipKey = h('span', { class: 'ui-key ui-key-sm', 'aria-hidden': 'true', text: isTouch() ? 'TAP' : 'E' });
  const chipText = h('span', { class: 'hud-chip-text' });
  const chip = h('button', { type: 'button', class: 'ui-panel hud-chip', hidden: true }, chipText, chipKey);
  const bubble = h('div', { class: 'ui-panel hud-bubble', role: 'status', 'aria-live': 'polite', hidden: true });
  const toastEl = h('div', { class: 'ui-panel hud-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  root.append(checklist.el, count.el, chip, bubble, toastEl);

  let chipSpot = null;
  chip.addEventListener('click', () => { if (chipSpot) onTalk(chipSpot); });

  let bubbleTimer = 0, toastTimer = 0;
  return {
    checklist,
    setNear(spot) {
      if (spot === chipSpot) return;
      chipSpot = spot;
      chip.hidden = !spot;
      if (spot) chipText.textContent = spotName(spot);
    },
    hideChip() { chipSpot = null; chip.hidden = true; },
    hideBubble() { clearTimeout(bubbleTimer); bubble.hidden = true; },
    // A line from someone in the office, optionally with an action button.
    say(text, action) {
      clear(bubble).append(h('p', { class: 'hud-bubble-text', text }));
      if (action) bubble.append(h('button', { type: 'button', class: 'ui-btn ui-btn-sm', text: action.label, onclick: () => { bubble.hidden = true; action.run(); } }));
      bubble.hidden = false;
      bubble.classList.remove('is-in'); void bubble.offsetWidth; bubble.classList.add('is-in');
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => { bubble.hidden = true; }, action ? 6000 : 3500);
    },
    toast(text) {
      toastEl.textContent = text;
      toastEl.hidden = false;
      toastEl.classList.remove('is-in'); void toastEl.offsetWidth; toastEl.classList.add('is-in');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3200);
    },
    // The room client calls this with the live headcount (null hides it, e.g. while offline).
    setCount: count.set,
  };
}
