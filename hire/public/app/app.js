// Boot: start the 3D office if WebGL works, else the plain-form fallback. Wires the flow state to
// the dialogs, the HUD and the world.
//
// `views` is the registry for things later tasks fill in: views.board(ctx) opens the rivals board
// reader, views.pin(ctx) the pin-a-note dialog (Task 11 replaces the placeholders).
import { api } from './api.js';
import { createFlow } from './state.js';
import { h, createDialogs, speech } from './dom.js';
import { createHud } from './hud.js';
import { checkinView, roleView, helloView, readyView } from './reception.js';
import { stationView } from './station.js';
import { verdictView } from './verdict.js';
import { start as startFallback } from './fallback.js';
import { randomLook } from '../world/looks.js';
import { SPOTS, SPOT_NAMES } from '../world/layout.js';
import { STATIONS } from '../shared/criteria.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const ui = document.getElementById('ui');

export const flow = createFlow(api);
const config = api.config().catch(() => ({ turnstileSitekey: '', dev: false }));
let look = flow.look(randomLook);
let world = null;
let hud = null;

const placeholder = (title, text) => (ctx) => {
  if (ctx.mode === 'flat') { ctx.toast?.(text); return; }
  const ok = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: 'Lovely', onclick: () => ctx.done() });
  ctx.show({ kicker: 'Rivals board', title, color: '#c9714f',
    body: h('div', { class: 'form' }, speech('Rivals board', text, '#c9714f'), h('div', { class: 'form-actions' }, ok)), focus: ok });
};
export const views = {
  board: placeholder('The rivals board', 'Coming right up! The board is being pinned up as we speak.'),
  pin: placeholder('Pin a note', 'Coming right up! Pins and paper are on their way.'),
};

const base = {
  flow, api, config,
  getLook: () => look,
  reroll() {
    look = randomLook();
    flow.setLook(look);
    world?.setLook(look);
    return look;
  },
};

function webglLikely() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

async function startOffice() {
  const { startWorld } = await import('../world/main.js');
  const dialogs = createDialogs(ui, {
    onChange(open) {
      world?.setPaused(open);
      if (open) { hud?.hideChip(); hud?.hideBubble(); }
    },
  });
  const goTo = (spot) => {
    if (dialogs.isOpen()) dialogs.close();
    const s = SPOTS[spot];
    if (s) world.walkTo(s.x, s.z, spot);
  };
  const ctx = {
    ...base,
    mode: '3d',
    get panel() { return dialogs.panel || { show: (v) => dialogs.open(v) }; },
    show: (v) => dialogs.open(v),
    done: () => dialogs.close(),
    openPin: () => views.pin(ctx),
    anotherRole() { flow.startAnotherRole(); dialogs.open(roleView(ctx, { another: true })); },
  };
  const hostOf = (id) => STATIONS.find((s) => s.id === id)?.host.split(' ')[0] || 'They';
  const onSaved = (id) => {
    dialogs.close();
    if (id !== 'mailroom' && flow.allDone) {
      hud.say("That's all five! Pop back to reception for The Verdict.", { label: 'Take me there', run: () => goTo('reception') });
    } else hud.toast(`Thanks! ${hostOf(id)} has it ✓`);
  };

  const talk = (spot) => {
    if (dialogs.isOpen() || !spot) return;
    flow.open(spot);
  };
  world = startWorld({ onInteract: talk, inputBlocked: () => dialogs.isOpen() });
  world.setLook(look);

  hud = createHud(ui, flow, {
    onPick: goTo,
    onTalk: talk,
    spotName: (s) => (s === 'board' ? 'Read the rivals board' : `Talk to ${SPOT_NAMES[s] || s}`),
  });
  setInterval(() => { if (!dialogs.isOpen()) hud.setNear(world.spotNear()); }, 150);

  flow.on('open', (v) => {
    switch (v.view) {
      case 'checkin': dialogs.open(checkinView(ctx)); break;
      case 'role': dialogs.open(roleView(ctx)); break;
      case 'hello': dialogs.open(helloView(ctx)); break;
      case 'ready': dialogs.open(readyView(ctx)); break;
      case 'verdict': if (v.verdict) dialogs.open(verdictView(ctx, v.verdict)); break;
      case 'station': dialogs.open(stationView(ctx, v.station, { onSaved })); break;
      case 'board': views.board(ctx); break;
      case 'nudge':
        hud.say(v.text, flow.phase === 'visitor' ? { label: 'Take me there', run: () => goTo('reception') } : null);
        break;
      default: break;
    }
  });

  await flow.restore();
  if (flow.phase === 'submitted' && flow.verdict) dialogs.open(verdictView(ctx, flow.verdict));
  return { world, hud, dialogs, ctx };
}

async function boot() {
  let office = null;
  if (!params.has('flat') && webglLikely()) {
    try {
      office = await startOffice();
    } catch (e) {
      console.warn('[hire] 3D office unavailable, using the plain version', e);
      world = null;
      hud = null;
      while (ui.firstChild) ui.firstChild.remove();
    }
  }
  if (!office) {
    document.getElementById('world')?.setAttribute('hidden', '');
    await startFallback({ ...base, views, ui });
  }
  if (DEBUG) window.__app = { ready: true, flow, views };
}

boot();
