// Tiny DOM helpers shared by the flow UI. Text always goes in as text nodes (never innerHTML),
// so names, companies and notes typed by visitors can't inject markup.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') for (const [sk, sv] of Object.entries(v)) el.style.setProperty(sk, sv);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const c of [kids].flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };

export const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const hex = (n) => '#' + (Number(n) >>> 0 & 0xffffff).toString(16).padStart(6, '0');

let uid = 0;
export const nextId = (p = 'id') => `${p}-${++uid}`;

// A button with a busy state: run(fn) disables it, shows `busyText`, and always restores it.
export function busyButton(btn, busyText) {
  const idle = btn.textContent;
  return async (fn) => {
    if (btn.disabled) return undefined;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    if (busyText) btn.textContent = busyText;
    try { return await fn(); } finally {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = idle;
    }
  };
}

// The speech line at the top of every dialog: a coloured name tag and what the host says.
export function speech(who, text, color) {
  return h('div', { class: 'say', style: color ? { '--c': color } : null },
    h('span', { class: 'say-who', text: who }),
    h('p', { class: 'say-text', text }));
}

// A friendly message box for errors and notes (role=alert when it's an error).
export function notice(kind = 'error') {
  const el = h('p', { class: `note-box note-${kind}`, hidden: true, role: kind === 'error' ? 'alert' : 'status' });
  return {
    el,
    show(text) { el.textContent = text; el.hidden = !text; },
    hide() { el.textContent = ''; el.hidden = true; },
  };
}

/*
 * Panels show "views". A view is {kicker, title, color, body, focus?}. The same views render in a
 * modal dialog (the 3D office) or inline in a card (the no-WebGL fallback).
 */

// A modal dialog host for the 3D office. One dialog at a time.
export function createDialogs(root, { onChange = () => {} } = {}) {
  let current = null;

  function close() {
    if (!current) return;
    const c = current;
    current = null;
    c.veil.remove();
    document.removeEventListener('keydown', c.onKey, true);
    c.onClose?.();
    onChange(false);
    c.restoreFocus?.focus?.({ preventScroll: true });
  }

  function open(view, { onClose, dismissable = true } = {}) {
    if (current) close();
    const titleId = nextId('dlg-title');
    const x = h('button', { class: 'dlg-x', type: 'button', 'aria-label': 'Close', text: '✕' });
    const kicker = h('p', { class: 'dlg-kicker' });
    const title = h('h2', { class: 'dlg-title', id: titleId });
    const body = h('div', { class: 'dlg-body' });
    const box = h('section', { class: 'ui-panel dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' },
      h('header', { class: 'dlg-head' }, h('div', { class: 'dlg-titles' }, kicker, title), x),
      body);
    const veil = h('div', { class: 'dlg-veil' }, box);
    const panel = {
      el: box,
      show(v) {
        kicker.textContent = v.kicker || '';
        kicker.hidden = !v.kicker;
        title.textContent = v.title || '';
        box.style.setProperty('--c', v.color || 'var(--ui-amber)');
        box.classList.toggle('dlg-wide', !!v.wide);
        clear(body).append(v.body);
        body.scrollTop = 0;
        const target = !isTouch() && v.focus ? v.focus : box;
        requestAnimationFrame(() => target.focus({ preventScroll: true }));
      },
      close,
      get open() { return current && current.panel === panel; },
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) { e.preventDefault(); close(); }
      else if (e.key === 'Tab') trapTab(e, box);
    };
    x.addEventListener('click', close);
    veil.addEventListener('pointerdown', (e) => { if (e.target === veil && dismissable) close(); });
    current = { veil, panel, onKey, onClose, restoreFocus: document.activeElement };
    document.addEventListener('keydown', onKey, true);
    root.append(veil);
    panel.show(view);
    onChange(true);
    return panel;
  }

  return { open, close, isOpen: () => !!current, get panel() { return current?.panel || null; } };
}

function trapTab(e, box) {
  const els = [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.offsetParent !== null);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// An inline card host for the fallback: same views, no modal.
export function cardPanel(section, { onClose } = {}) {
  const kicker = h('p', { class: 'dlg-kicker' });
  const title = h('h2', { class: 'dlg-title' });
  const body = h('div', { class: 'dlg-body' });
  section.classList.add('ui-panel', 'dlg', 'dlg-card');
  append(clear(section), [h('header', { class: 'dlg-head' }, h('div', { class: 'dlg-titles' }, kicker, title)), body]);
  return {
    el: section,
    show(v) {
      kicker.textContent = v.kicker || '';
      kicker.hidden = !v.kicker;
      title.textContent = v.title || '';
      section.style.setProperty('--c', v.color || 'var(--ui-amber)');
      clear(body).append(v.body);
    },
    close() { onClose?.(); },
    get open() { return true; },
  };
}
