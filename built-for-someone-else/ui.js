// HTML overlay for Built for Someone Else: HUD, thoughts, speech bubbles,
// dialogue choices, title / pause / end screens, shutdown and time cards.
import { CHANNELS, TITLE, RESOURCES } from './data.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c != null) n.append(c);
  return n;
}
const key = (t, extra = '') => el('kbd', { class: ('ui-key ' + extra).trim(), text: t });

export function fmtClock(min) {
  const m = Math.floor(min) % (24 * 60);
  let h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return { t: `${h}:${mm}`, ap };
}

export function createUI(handlers = {}) {
  const root = document.getElementById('ui');
  root.classList.add('ui-root');

  // ---------- effects layers ----------
  const fx = {
    tint: el('div', { class: 'fx-tint' }),
    vignette: el('div', { class: 'fx-vignette' }),
    alarm: el('div', { class: 'fx-alarm' }),
    flash: el('div', { class: 'fx-flash' }),
  };
  document.body.append(fx.tint, fx.vignette, fx.alarm, fx.flash);

  const bubbles = el('div', { class: 'bubbles' });
  root.append(bubbles);

  // ---------- day card ----------
  const clockEl = el('div', { class: 'hud-clock' });
  const objEl = el('div', { class: 'hud-obj' });
  const progFill = el('i');
  const progPct = el('b');
  const prog = el('div', { class: 'hud-prog' }, [
    el('div', { class: 'hud-prog-k' }, [el('span', { text: 'Quarterly report' }), progPct]),
    el('div', { class: 'hud-track' }, progFill),
  ]);
  const eatFill = el('i', { style: '--c:#e0a45a' });
  const eat = el('div', { class: 'hud-prog hud-eat' }, [
    el('div', { class: 'hud-prog-k' }, [el('span', { text: 'Eating lunch' }), el('b', { text: '\u2665' })]),
    el('div', { class: 'hud-track' }, eatFill),
  ]);
  const day = el('section', { class: 'ui-panel hud-day', 'aria-label': 'Day' }, [
    el('div', { class: 'hud-day-top' }, [el('div', { class: 'hud-title', text: TITLE }), clockEl]),
    el('div', { class: 'hud-obj-k' }, [document.createTextNode('Right now'), el('span', { class: 'hud-new', text: 'New' })]),
    objEl,
    eat,
    prog,
  ]);
  setTimeout(() => day.classList.add('settled'), 1200); // drop-in done; later flashes won't replay it
  const pointerArrow = el('i', { class: 'ptr-arrow' });
  const pointerLbl = el('span');
  const pointer = el('div', { class: 'ptr' }, [pointerArrow, pointerLbl]);

  // ---------- senses ----------
  const chBars = {};
  const chRows = CHANNELS.map((c) => {
    const fill = el('i', { style: `--c:${c.color}` });
    chBars[c.id] = fill;
    return el('div', { class: 'hud-ch' }, [el('span', { text: c.name }), el('div', { class: 'hud-track' }, fill)]);
  });
  const loadFill = el('i');
  const loadNum = el('b');
  const loadWrap = el('div', { class: 'hud-load' }, [
    el('div', { class: 'hud-load-k' }, [el('span', { text: 'Overload' }), loadNum]),
    el('div', { class: 'hud-track' }, loadFill),
  ]);
  const battFill = el('i');
  const battNum = el('b');
  const chipDefs = [
    ['headphones', 'Headphones', '#6aaee6'],
    ['stim', 'Stimming', '#9fe0a8'],
    ['masking', 'Masking', '#d0648a'],
    ['refuge', 'Hiding', '#e7c14a'],
  ];
  const chips = Object.fromEntries(chipDefs.map(([id, t, c]) => [id, el('span', { class: 'hud-chip', text: t, style: `--c:${c}` })]));
  const sense = el('section', { class: 'ui-panel ui-panel-dark hud-sense', 'aria-label': 'Senses' }, [
    el('h3', {}, [document.createTextNode('What you feel'), el('span', { text: 'now' })]),
    ...chRows,
    loadWrap,
    el('div', { class: 'hud-energy' }, [el('span', { text: 'Energy' }), el('div', { class: 'hud-batt' }, battFill), battNum]),
    el('div', { class: 'hud-chips' }, Object.values(chips)),
  ]);

  // ---------- controls ----------
  const keys = el('div', { class: 'ui-panel ui-panel-dark hud-keys' }, [
    el('span', {}, [key('W'), key('A'), key('S'), key('D'), document.createTextNode(' walk')]),
    el('span', {}, [key('E'), document.createTextNode(' do')]),
    el('span', {}, [key('H'), document.createTextNode(' headphones')]),
    el('span', {}, [key('F'), document.createTextNode(' hold to stim')]),
    el('span', {}, [key('Esc'), document.createTextNode(' pause')]),
  ]);

  const promptText = el('span');
  const prompt = el('div', { class: 'ui-panel hud-prompt' }, [key('E', 'ui-key-lg'), promptText]);
  const thoughts = el('div', { class: 'hud-thoughts' });
  const toastEl = el('div', { class: 'ui-panel ui-panel-dark hud-toast' });
  const msgs = el('div', { class: 'hud-msgs' });
  const caps = el('div', { class: 'hud-caps' });

  const hud = el('div', { class: 'hud', style: 'display:none' }, [pointer, day, sense, keys, prompt, thoughts, toastEl, msgs, caps]);
  root.append(hud);

  // ---------- api: hud ----------
  let lastObj = '';
  function setClock(min) {
    const { t, ap } = fmtClock(min);
    clockEl.innerHTML = `${t}<small>${ap}</small>`;
  }
  let flashT = 0;
  function setObjective(text) {
    if (text === lastObj) return;
    const first = !lastObj;
    lastObj = text;
    objEl.textContent = text;
    objEl.classList.remove('is-new'); void objEl.offsetWidth; objEl.classList.add('is-new');
    if (first) return;
    // make a new objective hard to miss: the card flashes, bounces and shows NEW
    day.classList.remove('flash'); void day.offsetWidth; day.classList.add('flash');
    clearTimeout(flashT);
    flashT = setTimeout(() => day.classList.remove('flash'), 3200);
    handlers.onObjective?.();
  }
  function setEating(p) {
    eat.classList.toggle('on', p != null);
    if (p != null) eatFill.style.width = `calc(${(p * 100).toFixed(1)}% - 4px)`;
  }
  // arrow at the screen edge pointing at an off-screen goal
  function setPointer(pt) {
    if (!pt) { pointer.classList.remove('on'); return; }
    pointer.classList.add('on');
    pointerLbl.textContent = pt.label || 'This way';
    const right = pt.x > window.innerWidth / 2;
    pointer.classList.toggle('flip', right); // keep the label on the inside of the screen
    const x = right ? pt.x - pointer.offsetWidth + 34 : pt.x;
    pointer.style.transform = `translate(${x.toFixed(0)}px, ${pt.y.toFixed(0)}px)`;
    pointerArrow.style.transform = `rotate(${pt.angle.toFixed(3)}rad)`;
  }
  function setProgress(p) {
    prog.classList.toggle('on', p != null);
    if (p == null) return;
    progFill.style.width = `calc(${Math.min(100, p * 100).toFixed(1)}% - 4px)`;
    progPct.textContent = Math.floor(p * 100) + '%';
  }
  const loadColor = (L) => (L < 45 ? '#9fe0a8' : L < 75 ? '#e7c14a' : '#ff7a5c');
  function setSenses(exp, load, energy, flags) {
    for (const c of CHANNELS) chBars[c.id].style.width = `calc(${Math.min(100, (exp[c.id] || 0) / 1.2 * 100).toFixed(1)}% - 2px)`;
    loadFill.style.width = `calc(${Math.min(100, load).toFixed(1)}% - 4px)`;
    loadFill.style.background = loadColor(load);
    loadNum.textContent = Math.round(load);
    loadWrap.classList.toggle('hot', load > 85);
    battFill.style.width = `calc(${Math.max(0, energy).toFixed(1)}% - 6px)`;
    battFill.style.background = energy > 50 ? '#9fe0a8' : energy > 25 ? '#e7c14a' : '#ff7a5c';
    battNum.textContent = Math.max(0, Math.round(energy));
    for (const [id] of chipDefs) chips[id].classList.toggle('on', !!flags[id]);
  }
  function setPrompt(text, at) {
    prompt.classList.toggle('on', !!text);
    if (!text) return;
    if (promptText.textContent !== text) promptText.textContent = text;
    if (at) {
      const x = Math.max(8, Math.min(window.innerWidth - prompt.offsetWidth - 8, at.x - prompt.offsetWidth / 2));
      const y = Math.max(8, at.y - prompt.offsetHeight);
      prompt.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  // thought clouds float above your character's head (and above the action prompt)
  function setThoughtAnchor(at) {
    if (!at) return;
    const top = prompt.classList.contains('on') ? Math.max(8, at.y - prompt.offsetHeight) : at.y;
    const w = thoughts.offsetWidth, h = thoughts.offsetHeight;
    const x = Math.max(8, Math.min(window.innerWidth - w - 8, at.x - w / 2));
    const y = Math.max(8, top - h - 30);
    thoughts.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
  let lastThought = '';
  function thought(text, ms = 4200) {
    if (!text || text === lastThought) return;
    lastThought = text;
    // tagged so it's clear these are your character's own thoughts, not someone talking
    const n = el('div', { class: 'hud-thought' }, [el('span', { class: 'hud-thought-k' }, [el('i'), document.createTextNode('You think')]), el('span', { text })]);
    thoughts.append(n);
    while (thoughts.children.length > 2) thoughts.firstChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => { n.remove(); if (lastThought === text) lastThought = ''; }, 420); }, ms);
  }
  let toastT = 0;
  function toast(title, body = '', ms = 4200) {
    toastEl.replaceChildren(el('b', { text: title }), body ? el('p', { text: body }) : null);
    toastEl.classList.remove('on'); void toastEl.offsetWidth; toastEl.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove('on'), ms);
  }
  function message(from, text, ms = 6500) {
    const n = el('div', { class: 'ui-panel hud-msg' }, [el('b', { text: from }), el('div', { text })]);
    msgs.append(n);
    while (msgs.children.length > 3) msgs.firstChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 420); }, ms);
  }
  let capsOn = false;
  function caption(text) {
    if (!capsOn) return;
    const n = el('div', { class: 'hud-cap', text: `[${text}]` });
    caps.append(n);
    while (caps.children.length > 5) caps.firstChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 520); }, 3200);
  }

  // ---------- speech bubbles anchored to the world ----------
  const live = new Set();
  function bubble(anchor, text, { ms = 2600, kind = '', dx = 0, dy = 0 } = {}) {
    const n = el('div', { class: ('bubble ' + kind).trim(), text });
    bubbles.append(n);
    const b = { n, anchor, dx: dx + (Math.random() - 0.5) * 30, dy: dy - Math.random() * 18, born: performance.now(), ms };
    live.add(b);
    setTimeout(() => { n.classList.add('out'); setTimeout(() => { n.remove(); live.delete(b); }, 320); }, ms);
    return b;
  }
  function updateBubbles(project) {
    for (const b of live) {
      const p = project(b.anchor());
      if (!p) { b.n.style.visibility = 'hidden'; continue; }
      b.n.style.visibility = '';
      const rise = Math.min(1, (performance.now() - b.born) / 600) * 10;
      b.n.style.transform = `translate(${(p.x + b.dx - 18).toFixed(1)}px, ${(p.y + b.dy - rise - b.n.offsetHeight - 6).toFixed(1)}px)`;
    }
  }
  function clearBubbles() { for (const b of live) b.n.remove(); live.clear(); }

  // ---------- dialogue ----------
  let dlgOpen = null;
  // Only one choice is ever on screen. Others wait their turn, and a key press
  // can only answer the one you're looking at.
  let dlgChain = Promise.resolve();
  let dlgCancelled = false;
  function dialogue(who, line, options) {
    const p = dlgChain.then(() => (dlgCancelled ? new Promise(() => {}) : showDialogue(who, line, options)));
    dlgChain = p.then(() => wait(350), () => {});
    return p;
  }
  function cancelDialogs() {
    dlgCancelled = true;
    dlgOpen?.cancel();
  }
  function showDialogue(who, line, options) {
    return new Promise((resolve) => {
      let armed = false;
      setTimeout(() => { armed = true; }, 300); // ignore a key still held from before
      const close = (i) => {
        if (!armed) return;
        window.removeEventListener('keydown', onKey, true);
        box.classList.add('out');
        box.remove();
        dlgOpen = null;
        resolve(i);
      };
      const onKey = (e) => {
        const i = Number(e.key) - 1;
        if (i >= 0 && i < options.length) { e.preventDefault(); e.stopPropagation(); close(i); }
      };
      const box = el('div', { class: 'ui-panel dlg', role: 'dialog', 'aria-label': who }, [
        el('div', { class: 'dlg-who', text: who }),
        el('div', { class: 'dlg-line', text: line }),
        el('div', { class: 'dlg-opts' }, options.map((o, i) =>
          el('button', { class: 'dlg-opt', onclick: () => close(i) }, [key(String(i + 1), 'ui-key-sm'), el('span', { text: o.text }), o.tag ? el('em', { text: o.tag }) : null]))),
      ]);
      hud.append(box);
      dlgOpen = { close, cancel() { window.removeEventListener('keydown', onKey, true); box.remove(); dlgOpen = null; } };
      window.addEventListener('keydown', onKey, true);
      setTimeout(() => box.querySelector('button')?.focus({ preventScroll: true }), 50);
    });
  }
  const isDialogOpen = () => !!dlgOpen;

  // ---------- effects ----------
  function setEffects({ vignette = 0, tint = 0, tintColor = '#ff7a3a', alarm = 0 }) {
    fx.vignette.style.opacity = vignette.toFixed(3);
    fx.tint.style.opacity = tint.toFixed(3);
    fx.tint.style.background = tintColor;
    fx.alarm.style.opacity = alarm.toFixed(3);
  }

  // ---------- shutdown + time cards ----------
  async function shutdown(lines, { calm = false } = {}) {
    fx.flash.style.transition = `opacity ${calm ? 1400 : 1500}ms ease-in`;
    fx.flash.style.opacity = calm ? '0.6' : '1';
    await wait(1600);
    const box = el('div', { class: 'shut' }, el('div', {}, lines.map((l, i) => el('p', { class: i === 0 ? 'big' : '', text: l }))));
    document.body.append(box);
    await wait(30);
    box.classList.add('on');
    fx.flash.style.transition = 'opacity 200ms';
    fx.flash.style.opacity = '0';
    const ps = [...box.querySelectorAll('p')];
    for (const p of ps) { await wait(p === ps[0] ? 600 : 1700); p.classList.add('on'); }
    await wait(2600);
    return {
      async close() { box.classList.remove('on'); await wait(600); box.remove(); },
    };
  }
  async function timecard(title, sub = '', mid) {
    const n = el('div', { class: 'tcard' }, el('div', {}, [el('b', { text: title }), sub ? el('span', { text: sub }) : null]));
    document.body.append(n);
    await wait(30); n.classList.add('on');
    await wait(900);
    if (mid) mid();
    await wait(1300);
    n.classList.remove('on');
    await wait(650); n.remove();
  }

  // ---------- screens ----------
  let screen = null;
  function openScreen(card) {
    closeScreen();
    screen = el('div', { class: 'screen' }, card);
    document.body.append(screen);
    setTimeout(() => card.querySelector('button')?.focus({ preventScroll: true }), 80);
    return screen;
  }
  function closeScreen() {
    if (!screen) return;
    const s = screen; screen = null;
    s.classList.add('out');
    setTimeout(() => s.remove(), 380);
  }

  function showTitle() {
    const card = el('div', { class: 'ui-panel card' }, [
      el('h1', { class: 'title-h1', text: TITLE }),
      el('div', { class: 'sub', text: 'One workday in an office that was designed for a different kind of worker.' }),
      el('p', { text: 'You are good at your job. The work isn’t the hard part. The lights hum, the desks are open, every conversation reaches you, and your usual desk has been taken. Get through the day. You can’t lose. It just costs something.' }),
      el('div', { class: 'keys' }, [
        el('span', {}, [key('W'), key('A'), key('S'), key('D')]), el('span', { text: 'Walk' }),
        el('span', {}, key('E')), el('span', { text: 'Sit, pick up, do things' }),
        el('span', {}, key('H')), el('span', { text: 'Noise-cancelling headphones on / off' }),
        el('span', {}, key('F')), el('span', { text: 'Hold to stim (rock, flap). It helps. People notice.' }),
        el('span', {}, key('Esc')), el('span', { text: 'Pause, volume, calm mode, captions' }),
        el('span', {}, el('span', { class: 'cloud-ico', text: '\u2026' })), el('span', { text: 'Thought clouds over your head are your own thoughts' }),
      ]),
      el('div', { class: 'note' }, [
        el('b', { text: 'Before you start' }),
        document.createTextNode('This game is meant to feel uncomfortable. It uses sudden loud sounds, an alarm, flickering light and screen distortion to show sensory overload. Play with headphones at a moderate volume. Calm mode removes the flicker, shaking and flashes but keeps the sound.'),
      ]),
      el('div', { class: 'btns' }, [
        el('button', { class: 'btn', text: 'Start the day', onclick: () => handlers.onStart?.(false) }),
        el('button', { class: 'btn alt', text: 'Start in calm mode', onclick: () => handlers.onStart?.(true) }),
      ]),
    ]);
    openScreen(card);
  }

  function showPause(state) {
    const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(state.volume), oninput: (e) => handlers.onVolume?.(Number(e.target.value)) });
    const calm = el('input', { type: 'checkbox', onchange: (e) => handlers.onCalm?.(e.target.checked) });
    calm.checked = state.calm;
    const capsBox = el('input', { type: 'checkbox', onchange: (e) => { capsOn = e.target.checked; } });
    capsBox.checked = capsOn;
    const card = el('div', { class: 'ui-panel card' }, [
      el('h1', { text: 'Paused' }),
      el('div', { class: 'sub', text: 'The office keeps going without you. It always does.' }),
      el('div', { class: 'row' }, [el('span', { text: 'Volume' }), vol]),
      el('div', { class: 'row' }, el('label', {}, [calm, document.createTextNode('Calm mode (no flicker, shaking or flashes)')])),
      el('div', { class: 'row' }, el('label', {}, [capsBox, document.createTextNode('Show sound captions')])),
      el('div', { class: 'btns' }, [
        el('button', { class: 'btn', text: 'Back to work', onclick: () => handlers.onResume?.() }),
        el('button', { class: 'btn alt', text: 'Restart the day', onclick: () => location.reload() }),
      ]),
    ]);
    openScreen(card);
  }

  function showEnd({ title, lines, closing }) {
    const card = el('div', { class: 'ui-panel card end' }, [
      el('h1', { text: title }),
      el('ul', { class: 'end-stats' }, lines.map(([c, t]) => el('li', { style: `--c:${c}`, text: t }))),
      el('div', { class: 'end-msg' }, closing.map((t) => el('p', { text: t }))),
      el('h2', { text: 'If this was familiar, or you manage people' }),
      el('ul', { class: 'end-res' }, RESOURCES.map((r) => el('li', {}, [
        el('a', { href: r.url, target: '_blank', rel: 'noopener', text: r.name }),
        el('span', { text: r.blurb }),
      ]))),
      el('div', { class: 'btns' }, [
        el('button', { class: 'btn', text: 'Play the day again', onclick: () => location.reload() }),
      ]),
    ]);
    openScreen(card);
  }

  return {
    showHUD(on = true) { hud.style.display = on ? '' : 'none'; },
    hudRects() { return [day, sense, keys].map((p) => p.getBoundingClientRect()); },
    covered(x, y) {
      for (const p of [day, sense]) {
        const r = p.getBoundingClientRect();
        if (x > r.left - 10 && x < r.right + 10 && y > r.top - 10 && y < r.bottom + 10) return r;
      }
      return null;
    },
    setClock, setObjective, setProgress, setSenses, setPrompt, setEating, setPointer, setThoughtAnchor,
    thought, toast, message, caption,
    bubble, updateBubbles, clearBubbles,
    dialogue, isDialogOpen, cancelDialogs,
    setEffects, flash(o) { fx.flash.style.transition = 'opacity 120ms'; fx.flash.style.opacity = String(o); },
    shutdown, timecard,
    showTitle, showPause, showEnd, closeScreen,
    get screenOpen() { return !!screen; },
  };
}
