// HTML overlay UI for the demo office: directory, location toast, station
// prompt, full-screen demo viewer, controls hint, welcome card, transitions.
import { DEMOS } from './data.js';

const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
const LS_COLLAPSED = 'office.directory.collapsed';
const reduceMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c != null) n.append(c);
  return n;
}
const keycap = (label, extra = '') => el('kbd', { class: ('ui-key ' + extra).trim(), text: label });

export function createUI({ wings, lobby, onTravel }) {
  const root = document.getElementById('ui');
  root.classList.add('ui-root');
  const world = () => document.getElementById('world');
  const focusWorld = () => { try { world()?.focus({ preventScroll: true }); } catch {} };

  const cells = [lobby, ...wings];
  const cellById = Object.fromEntries(cells.map((c) => [c.id, c]));
  const countFor = (id) => DEMOS.filter((d) => d.wing === id).length;
  const totalDemos = DEMOS.length;
  const totalWings = wings.length;
  const demos = (n) => `${n} demo${n === 1 ? '' : 's'}`;
  const wingOf = (demo) => cellById[demo?.wing] || lobby;

  // ---------------------------------------------------------------- directory
  let collapsed = false;
  try {
    const saved = localStorage.getItem(LS_COLLAPSED);
    collapsed = saved == null ? window.innerWidth < 760 : saved === '1';
  } catch { collapsed = window.innerWidth < 760; }

  const rows = {};
  const list = el('ul', { class: 'ui-dir-list', role: 'list' });
  for (const c of cells) {
    const n = c.id === lobby.id ? null : countFor(c.id);
    const btn = el('button', {
      class: 'ui-dir-row',
      type: 'button',
      style: `--c:${hex(c.color)}`,
      title: c.id === lobby.id ? 'Back to the lobby' : `Walk to ${c.name}`,
      onclick: () => { onTravel?.(c.id); focusWorld(); },
    }, [
      keycap(c.key, 'ui-key-sm'),
      el('span', { class: 'ui-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'ui-dir-name', text: c.name }),
      el('span', { class: 'ui-here', text: 'you', 'aria-hidden': 'true' }),
      n == null
        ? el('span', { class: 'ui-dir-count', title: `${demos(totalDemos)} in total` }, [el('b', { text: String(totalDemos) }), ' total'])
        : el('span', { class: 'ui-dir-count', title: demos(n) }, [el('b', { text: String(n) }), n === 1 ? ' demo' : ' demos']),
    ]);
    rows[c.id] = btn;
    list.append(el('li', {}, btn));
  }

  const toggle = el('button', {
    class: 'ui-dir-toggle', type: 'button',
    onclick: () => setCollapsed(!collapsed),
  });
  const directory = el('nav', { class: 'ui-panel ui-dir', 'aria-label': 'Office directory' }, [
    el('header', { class: 'ui-dir-head' }, [
      el('div', { class: 'ui-dir-titles' }, [
        el('h1', { class: 'ui-dir-title' }, [el('span', { class: 'ui-dir-logo', 'aria-hidden': 'true' }), "Nick's Demo Office"]),
        el('p', { class: 'ui-dir-sub', text: 'Every room is a demo built for a real company.' }),
      ]),
      toggle,
    ]),
    el('div', { class: 'ui-dir-body' }, [
      list,
      el('footer', { class: 'ui-dir-foot' }, [
        el('span', { class: 'ui-stat' }, [el('b', { text: String(totalDemos) }), totalDemos === 1 ? ' demo' : ' demos']),
        el('span', { class: 'ui-sep', text: '·', 'aria-hidden': 'true' }),
        el('span', { class: 'ui-stat' }, [el('b', { text: String(totalWings) }), ' wings']),
        el('span', { class: 'ui-sep', text: '·', 'aria-hidden': 'true' }),
        el('span', { class: 'ui-stat ui-stat-live' }, [el('i', { 'aria-hidden': 'true' }), 'all live']),
      ]),
    ]),
  ]);

  function setCollapsed(v) {
    collapsed = v;
    directory.classList.toggle('is-collapsed', v);
    toggle.textContent = v ? '+' : '–';
    toggle.setAttribute('aria-expanded', String(!v));
    toggle.setAttribute('aria-label', v ? 'Expand directory' : 'Collapse directory');
    toggle.title = v ? 'Show directory' : 'Hide directory';
    try { localStorage.setItem(LS_COLLAPSED, v ? '1' : '0'); } catch {}
    focusWorld();
  }
  setCollapsed(collapsed);

  // ---------------------------------------------------------------- toast
  const toastKicker = el('span', { class: 'ui-toast-kicker', text: 'Entering' });
  const toastName = el('span', { class: 'ui-toast-name' });
  const toastMeta = el('span', { class: 'ui-toast-meta' });
  const toast = el('div', { class: 'ui-toast', role: 'status', 'aria-live': 'polite' }, [
    el('span', { class: 'ui-toast-flag', 'aria-hidden': 'true' }),
    el('div', { class: 'ui-toast-text' }, [toastKicker, toastName]),
    toastMeta,
  ]);
  let toastTimer = 0;
  function showToast(cell) {
    toast.style.setProperty('--c', hex(cell.color));
    toastKicker.textContent = cell.id === lobby.id ? 'Back in the' : 'Entering';
    toastName.textContent = cell.name;
    const n = countFor(cell.id);
    toastMeta.textContent = cell.id === lobby.id ? demos(totalDemos) : demos(n);
    toast.classList.remove('is-in');
    void toast.offsetWidth; // restart the animation
    toast.classList.add('is-in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-in'), 2200);
  }

  // ---------------------------------------------------------------- prompt
  let promptDemo = null;
  let stationDemo = null; // what main.js last asked for
  const pWing = el('span', { class: 'ui-prompt-wing' });
  const pTitle = el('h2', { class: 'ui-prompt-title' });
  const pBlurb = el('p', { class: 'ui-prompt-blurb' });
  const prompt = el('button', {
    class: 'ui-panel ui-prompt', type: 'button', 'aria-hidden': 'true', tabindex: '-1',
    onclick: () => { if (promptDemo) openDemo(promptDemo); },
  }, [
    el('span', { class: 'ui-prompt-bang', 'aria-hidden': 'true', text: '!' }),
    el('div', { class: 'ui-prompt-main' }, [pWing, pTitle, pBlurb]),
    el('div', { class: 'ui-prompt-cta' }, [
      el('span', { class: 'ui-prompt-press', text: 'Press' }),
      keycap('E', 'ui-key-lg'),
      el('span', { class: 'ui-prompt-open', text: 'to open' }),
    ]),
  ]);

  function showPrompt(demo) {
    stationDemo = demo || null;
    if (demo && demoOpen) return; // re-shown when the viewer closes
    if (demo) {
      promptDemo = demo;
      const w = wingOf(demo);
      prompt.style.setProperty('--c', hex(w.color));
      pWing.textContent = w.name + ' · live demo';
      pTitle.textContent = demo.label;
      pBlurb.textContent = demo.blurb || '';
      prompt.classList.add('is-in');
      prompt.setAttribute('aria-hidden', 'false');
      prompt.tabIndex = 0;
    } else {
      prompt.classList.remove('is-in');
      prompt.setAttribute('aria-hidden', 'true');
      prompt.tabIndex = -1;
      promptDemo = null;
    }
  }

  // ---------------------------------------------------------------- controls hint
  const controls = el('div', { class: 'ui-panel ui-panel-dark ui-controls', 'aria-label': 'Controls' }, [
    el('span', { class: 'ui-ctl' }, [
      el('span', { class: 'ui-keys' }, [keycap('W'), keycap('A'), keycap('S'), keycap('D')]),
      el('span', { class: 'ui-ctl-or', text: 'or' }),
      el('span', { class: 'ui-keys' }, [keycap('←'), keycap('↑'), keycap('↓'), keycap('→')]),
      el('span', { class: 'ui-ctl-label', text: 'walk' }),
    ]),
    el('span', { class: 'ui-ctl' }, [keycap('E'), el('span', { class: 'ui-ctl-label', text: 'open' })]),
    el('span', { class: 'ui-ctl' }, [keycap('1'), el('span', { class: 'ui-ctl-dash', text: '–' }), keycap('5'), el('span', { class: 'ui-ctl-label', text: 'jump' })]),
    el('span', { class: 'ui-ctl' }, [keycap('Esc'), el('span', { class: 'ui-ctl-label', text: 'back' })]),
  ]);
  let controlsTimer = 0;
  function armControlsFade(ms = 8000) {
    controls.classList.remove('is-quiet');
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => controls.classList.add('is-quiet'), ms);
  }

  // ---------------------------------------------------------------- viewer
  const vWing = el('span', { class: 'ui-viewer-wing' });
  const vTitle = el('span', { class: 'ui-viewer-title' });
  const vNewTab = el('a', { class: 'ui-btn ui-btn-ghost', target: '_blank', rel: 'noopener', title: 'Open this demo in a new tab' },
    [el('span', { text: 'Open in new tab' }), el('span', { class: 'ui-arrow', text: '↗', 'aria-hidden': 'true' })]);
  const vBack = el('button', { class: 'ui-btn ui-btn-back', type: 'button', onclick: () => closeDemo() },
    [el('span', { class: 'ui-arrow', text: '←', 'aria-hidden': 'true' }), el('span', { text: 'Back to office' }), keycap('Esc', 'ui-key-sm ui-key-inv')]);
  const vLoadTitle = el('span', { class: 'ui-loading-title' });
  const loading = el('div', { class: 'ui-loading', role: 'status' }, [
    el('div', { class: 'ui-mug', 'aria-hidden': 'true' }, [
      el('span', { class: 'ui-steam s1' }), el('span', { class: 'ui-steam s2' }), el('span', { class: 'ui-steam s3' }),
      el('span', { class: 'ui-mug-body' }), el('span', { class: 'ui-mug-handle' }),
    ]),
    el('div', { class: 'ui-loading-text' }, [
      el('span', { class: 'ui-loading-kicker', text: 'Booting up the demo' }),
      vLoadTitle,
    ]),
    el('div', { class: 'ui-loading-bar', 'aria-hidden': 'true' }, el('i')),
  ]);
  const frameWrap = el('div', { class: 'ui-viewer-frame' }, [loading]);
  const viewer = el('section', { class: 'ui-viewer', 'aria-hidden': 'true', role: 'dialog', 'aria-label': 'Demo viewer', tabindex: '-1' }, [
    el('header', { class: 'ui-viewer-bar' }, [
      vBack,
      el('div', { class: 'ui-viewer-label' }, [vWing, vTitle]),
      vNewTab,
    ]),
    frameWrap,
  ]);

  let demoOpen = false;
  let iframe = null;
  let viewerSeq = 0;

  function attachEsc(frame) {
    try {
      const w = frame.contentWindow;
      if (!w || w.__officeEsc) return;
      w.__officeEsc = true;
      w.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closeDemo(); }
      });
    } catch { /* cross-origin: the window listener still covers the bar */ }
  }

  function openDemo(demo) {
    if (!demo) return;
    if (demoOpen) closeDemo({ instant: true });
    const seq = ++viewerSeq;
    demoOpen = true;
    const keep = stationDemo;
    showPrompt(null);
    stationDemo = keep;
    const w = wingOf(demo);
    viewer.style.setProperty('--c', hex(w.color));
    vWing.textContent = w.name;
    vTitle.textContent = demo.label;
    vLoadTitle.textContent = demo.label;
    vNewTab.href = demo.url;
    document.title = `${demo.label} · Demo Office`;

    viewer.classList.remove('is-closing', 'is-loaded');
    frameWrap.classList.remove('is-loaded');
    iframe = el('iframe', {
      class: 'ui-iframe', title: demo.label, src: demo.url,
      allow: 'clipboard-read; clipboard-write; fullscreen',
    });
    iframe.addEventListener('load', () => {
      if (seq !== viewerSeq) return;
      attachEsc(iframe);
      frameWrap.classList.add('is-loaded');
      try { iframe.focus(); iframe.contentWindow?.focus(); } catch {}
    });
    frameWrap.prepend(iframe);
    viewer.setAttribute('aria-hidden', 'false');
    viewer.classList.add('is-open');
    if (reduceMotion()) viewer.classList.add('no-anim');
    // Move focus off the canvas right away so keys stop driving the avatar.
    try { viewer.focus({ preventScroll: true }); } catch {}
  }

  function closeDemo({ instant = false } = {}) {
    if (!demoOpen) return;
    demoOpen = false;
    const seq = ++viewerSeq;
    const frame = iframe;
    iframe = null;
    document.title = 'Demo Office';
    viewer.setAttribute('aria-hidden', 'true');
    const finish = () => {
      frame?.remove();
      if (seq !== viewerSeq) return; // a new demo opened meanwhile
      viewer.classList.remove('is-open', 'is-closing');
      frameWrap.classList.remove('is-loaded');
    };
    if (instant || reduceMotion()) finish();
    else {
      viewer.classList.add('is-closing');
      setTimeout(finish, 280);
    }
    focusWorld();
    armControlsFade(4000);
    if (stationDemo) setTimeout(() => { if (!demoOpen && stationDemo) showPrompt(stationDemo); }, 180);
  }

  // ---------------------------------------------------------------- transition
  const veil = el('div', { class: 'ui-veil', 'aria-hidden': 'true' });
  let chain = Promise.resolve();
  function transition(cb) {
    const run = async () => {
      if (reduceMotion()) { try { cb?.(); } catch (e) { console.error(e); } return; }
      veil.classList.add('is-on');
      await wait(170);
      try { cb?.(); } catch (e) { console.error(e); }
      await nextFrame();
      await wait(60);
      veil.classList.remove('is-on');
      await wait(190);
    };
    chain = chain.then(run, run);
    return chain;
  }

  // ---------------------------------------------------------------- welcome card
  let welcome = null;
  let firstLocation = true;
  function dismissWelcome() {
    if (!welcome || welcome.classList.contains('is-out')) return;
    welcome.classList.add('is-out');
    window.removeEventListener('keydown', onWelcomeKey, true);
    const w = welcome;
    setTimeout(() => w.remove(), 420);
    welcome = null;
    focusWorld();
    armControlsFade();
  }
  function onWelcomeKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
    dismissWelcome();
  }
  {
    const legend = el('div', { class: 'ui-welcome-wings', 'aria-hidden': 'true' },
      wings.map((w) => el('span', { class: 'ui-welcome-wing', style: `--c:${hex(w.color)}` }, [
        el('span', { class: 'ui-dot' }), w.name,
      ])));
    welcome = el('div', { class: 'ui-welcome', role: 'dialog', 'aria-label': 'Welcome', onpointerdown: (e) => { e.preventDefault(); dismissWelcome(); } }, [
      el('div', { class: 'ui-panel ui-welcome-card' }, [
        el('div', { class: 'ui-welcome-sign', 'aria-hidden': 'true' }, [
          el('span', { class: 'ui-welcome-lamp' }), el('span', { class: 'ui-welcome-lamp' }),
        ]),
        el('p', { class: 'ui-welcome-kicker', text: 'Nick Day · Demo Office' }),
        el('h2', { class: 'ui-welcome-title', text: 'Welcome to the office' }),
        el('p', { class: 'ui-welcome-body', text: totalDemos === 0
          ? 'New interactive demos are being set up. Have a wander.'
          : `${totalDemos} interactive demo${totalDemos === 1 ? '' : 's'} across ${totalWings} wings. Every room is a demo built for a real company — walk up to any desk and try one.` }),
        legend,
        el('p', { class: 'ui-welcome-start' }, [
          el('span', { class: 'ui-blink', text: '▶' }), ' Press any key to start',
        ]),
      ]),
    ]);
    window.addEventListener('keydown', onWelcomeKey, true);
  }

  // ---------------------------------------------------------------- location
  let current = null;
  function setLocation(id) {
    const cell = cellById[id];
    if (!cell || id === current) return;
    current = id;
    for (const [k, r] of Object.entries(rows)) {
      r.classList.toggle('is-here', k === id);
      if (k === id) r.setAttribute('aria-current', 'location'); else r.removeAttribute('aria-current');
    }
    if (firstLocation) { firstLocation = false; if (welcome) return; }
    showToast(cell);
  }

  // ---------------------------------------------------------------- keys
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && demoOpen) { e.preventDefault(); closeDemo(); }
  });
  controls.addEventListener('pointerenter', () => controls.classList.remove('is-quiet'));
  controls.addEventListener('pointerleave', () => armControlsFade(3000));

  // ---------------------------------------------------------------- mount
  root.append(directory, toast, prompt, controls, viewer, veil);
  if (welcome) root.append(welcome);
  else armControlsFade();

  return {
    setLocation,
    showPrompt,
    openDemo,
    closeDemo: () => closeDemo(),
    isDemoOpen: () => demoOpen,
    transition,
  };
}
