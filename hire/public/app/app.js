// Boot: start the 3D office if WebGL works, else the plain-form fallback. Wires the flow state to
// the dialogs, the HUD and the world.
//
// `views` holds the rivals board: views.board(ctx) opens the reader, views.pin(ctx) the pin-a-note
// dialog. The room socket (net.js) drives the other recruiters' avatars, the headcount and live notes.
import { api } from './api.js';
import { createFlow } from './state.js';
import { createDialogs } from './dom.js';
import { createHud } from './hud.js';
import { checkinView, roleView, helloView, readyView } from './reception.js';
import { stationView } from './station.js';
import { verdictView } from './verdict.js';
import { lateNoteView } from './mailroom.js';
import { start as startFallback } from './fallback.js';
import { createBoard } from './board.js';
import { connectRoom } from './net.js';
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

export const board = createBoard({ api, flow });
export const views = {
  board: (ctx) => ctx.show(board.readerView(ctx)),
  pin: (ctx) => ctx.show(board.pinView(ctx)),
};

// After check-in (role details saved, so the name tag has the company), the spectator socket says
// hello again with the token and becomes a visible avatar.
const readyToShow = () => api.hasToken() && flow.phase !== 'visitor' && (!!flow.meta || flow.submissions.length > 0);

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
    toast: (t) => hud?.toast(t),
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
  let sendMove = null;
  world = startWorld({ onInteract: talk, inputBlocked: () => dialogs.isOpen(), onMove: (...a) => sendMove?.(...a) });
  world.setLook(look);

  hud = createHud(ui, flow, {
    onPick: goTo,
    onTalk: talk,
    spotName: (s) => (s === 'board' ? 'Read the rivals board' : `Talk to ${SPOT_NAMES[s] || s}`),
  });
  setInterval(() => { if (!dialogs.isOpen()) hud.setNear(world.spotNear()); }, 150);

  // ---------- the live room ----------
  const { createRemotes } = await import('../world/remote.js');
  const remotes = createRemotes(world.scene);
  world.addUpdater((dt) => remotes.update(dt));
  board.on((notes) => world.setBoardCount(notes.length));
  world.setBoardCount(board.notes.length); // the notes may have loaded before the world did
  let me = null;
  const room = connectRoom({
    token: () => (readyToShow() ? api.token() : null),
    look: () => look,
    onStatus(online) { if (!online) { remotes.clear(); hud.setCount(null); } },
    onMessage(m) {
      switch (m.t) {
        case 'welcome': {
          me = m.you;
          const players = Array.isArray(m.players) ? m.players : [];
          remotes.sync(players.filter((p) => p && p.id !== me));
          hud.setCount(m.count);
          // Shown to the others now: tell them where we actually are (not the spawn point).
          if (players.some((p) => p && p.id === me)) {
            const p = world.player.position;
            room.sendMove(p.x, p.z, world.player.rotation.y, false);
          }
          break;
        }
        case 'join': if (m.player && m.player.id !== me) remotes.upsert(m.player); break;
        case 'move': if (m.id !== me) remotes.move(m.id, m.x, m.z, m.ry, m.moving); break;
        case 'leave': remotes.remove(m.id); break;
        case 'count': hud.setCount(m.n); break;
        case 'note': case 'note_removed': board.apply(m); break;
        default: break;
      }
    },
  });
  sendMove = room.sendMove;
  flow.on('change', () => room.hello());
  if (DEBUG) window.__room = room;

  flow.on('open', (v) => {
    switch (v.view) {
      case 'checkin': dialogs.open(checkinView(ctx)); break;
      case 'role': dialogs.open(roleView(ctx)); break;
      case 'hello': dialogs.open(helloView(ctx)); break;
      case 'ready': dialogs.open(readyView(ctx)); break;
      case 'verdict': if (v.verdict) dialogs.open(verdictView(ctx, v.verdict)); break;
      case 'station': dialogs.open(stationView(ctx, v.station, { onSaved })); break;
      case 'late_note': dialogs.open(lateNoteView(ctx, { hasMessage: v.hasMessage })); break;
      case 'board': views.board(ctx); break;
      case 'nudge':
        hud.say(v.text, flow.phase === 'visitor' ? { label: 'Take me there', run: () => goTo('reception') } : null);
        break;
      default: break;
    }
  });

  await flow.restore();
  if (flow.phase === 'submitted' && flow.verdict) dialogs.open(verdictView(ctx, flow.verdict));
  return { world, hud, dialogs, ctx, remotes };
}

async function boot() {
  let office = null;
  board.load();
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
    await startFallback({ ...base, views, board, ui });
  }
  if (DEBUG) window.__app = { ready: true, flow, views, board, remotes: () => office?.remotes.list() || [] };
}

boot();
