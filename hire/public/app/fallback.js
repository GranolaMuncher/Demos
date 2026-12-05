// The no-WebGL version: the same steps as stacked cards on a scrolling page. Reception first, then
// the five stations and the Mailroom, then The Verdict. Same views and same flow state as the office.
import { STATIONS } from '../shared/criteria.js';
import { h, cardPanel, speech } from './dom.js';
import { createChecklist } from './hud.js';
import { checkinView, roleView, readyView } from './reception.js';
import { stationView, STATION_COLORS } from './station.js';
import { verdictView } from './verdict.js';
import { lateNoteView } from './mailroom.js';
import { NUDGE_FIRST } from './state.js';
import { createCount } from './hud.js';
import { connectRoom } from './net.js';

const COLOR = '#e0a45a';

// The plain version also gets the rivals board (a card at the end) and the live headcount. It joins
// the room as a spectator only: counted, but with no avatar standing still in the 3D lobby.
export async function start({ ui, flow, views, board, ...base }) {
  const page = h('main', { class: 'fb' });
  const toastEl = h('div', { class: 'ui-panel hud-toast fb-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  let toastTimer = 0;
  const toast = (text) => {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3200);
  };
  const scrollTo = (el) => el?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const checklist = createChecklist(flow, {
    onPick: (id) => scrollTo(page.querySelector(id === 'reception' ? '[data-card="reception"]' : `[data-station="${id}"]`)),
  });

  const headcount = createCount({ className: 'fb-count' });
  page.append(
    h('header', { class: 'fb-head' },
      headcount.el,
      h('p', { class: 'fb-sign', text: 'Nick Day · Reception' }),
      h('h1', { class: 'fb-title', text: 'The recruiter office' }),
      h('p', { class: 'fb-intro', text: "Here's the plain version of the office, same stops and same Verdict, minus the walking around. Check in at reception, visit each station, then get your folder stamped." })),
    h('div', { class: 'fb-list' }, checklist.el));

  // A card hosts views; `ctx` is what the views talk to.
  const card = (attrs) => {
    const section = h('section', attrs);
    page.append(section);
    const panel = cardPanel(section);
    const ctx = {
      ...base, flow, mode: 'flat', panel,
      show: (v) => panel.show(v),
      done: () => {},
      toast,
      openPin: () => openBoard(true),
      anotherRole() { flow.startAnotherRole(); scrollTo(cards.reception.section); },
    };
    return { section, panel, ctx, key: null };
  };

  const cards = { reception: card({ dataset: { card: 'reception' } }) };
  for (const s of STATIONS) cards[s.id] = card({ dataset: { station: s.id } });
  cards.verdict = card({ dataset: { card: 'verdict' } });
  cards.board = card({ dataset: { card: 'board' } });
  page.append(toastEl);
  ui.append(page);

  // Reception card
  const receptionSummary = (c) => {
    const r = flow.recruiter || {};
    const m = flow.meta || {};
    const sum = flow.phase === 'submitted' ? 'Your folder is stamped. Thanks for visiting!' : `Checked in${r.first_name ? ` as ${r.first_name}` : ''}. Visit the stations below, in any order.`;
    return { kicker: 'Reception', title: flow.phase === 'submitted' ? 'All done' : "You're checked in", color: COLOR,
      body: h('div', { class: 'form' }, speech('Receptionist', sum, COLOR),
        m.role_title ? h('p', { class: 'fb-role' }, h('b', { text: m.role_title }), h('span', { text: ` at ${m.hiring_company}` })) : null) };
  };
  const rc = cards.reception;
  const showSummary = () => { rc.key = 'summary'; rc.panel.show(receptionSummary()); };
  rc.ctx.done = () => { showSummary(); scrollTo(cards[STATIONS[0].id].section); };

  function render() {
    const phaseKey = `${flow.phase}:${flow.draftId}`;
    // Reception: check-in form -> (code -> welcome, shown by the views themselves) -> summary.
    if (flow.phase === 'visitor') {
      if (rc.key !== 'checkin') { rc.key = 'checkin'; rc.panel.show(checkinView(rc.ctx)); }
    } else if (flow.phase === 'checked_in' && !flow.meta) {
      if (rc.key !== `role:${flow.draftId}`) {
        rc.key = `role:${flow.draftId}`;
        rc.panel.show(roleView(rc.ctx, { another: flow.submissions.length > 0 }));
      }
    } else if (rc.key === 'checkin' || rc.key?.startsWith('role')) {
      rc.key = 'welcome'; // the code/role view moves on to the welcome; "Let's go" brings the summary
    } else if (rc.key !== 'welcome') {
      showSummary();
    }
    renderRest(phaseKey);
  }

  function renderRest(phaseKey) {
    for (const s of STATIONS) {
      const c = cards[s.id];
      // After The Verdict, the Mailroom card is Milo's late-note view (the same one as in the office).
      const late = flow.phase === 'submitted' && s.id === 'mailroom' && flow.verdict?.id ? flow.verdict : null;
      const key = flow.phase === 'checked_in' ? `open:${phaseKey}` : late ? `late:${late.id}:${!!late.has_message}` : `locked:${flow.phase}`;
      if (c.key === key) continue;
      c.key = key;
      if (late) {
        c.panel.show(lateNoteView(c.ctx, { hasMessage: !!late.has_message }));
      } else if (flow.phase === 'checked_in') {
        c.panel.show(stationView(c.ctx, s.id, { onSaved: () => toast(`Thanks! ${s.host.split(' ')[0]} has it ✓`) }));
      } else {
        const text = flow.phase === 'visitor' ? NUDGE_FIRST : "All wrapped up here, thank you!";
        c.panel.show({ kicker: s.optional ? `${s.name} · optional` : 'Station', title: s.name, color: STATION_COLORS[s.id],
          body: h('div', { class: 'form fb-locked' }, speech(s.host, s.intro, STATION_COLORS[s.id]), h('p', { class: 'fb-lock', text })) });
      }
    }
    const v = cards.verdict;
    const vKey = flow.phase === 'submitted' ? `verdict:${flow.verdict?.id}` : flow.phase === 'checked_in' ? `ready:${phaseKey}:${flow.allDone}:${flow.doneStations.has('mailroom')}` : 'visitor';
    if (v.key !== vKey) {
      v.key = vKey;
      if (flow.phase === 'submitted' && flow.verdict) v.panel.show(verdictView(v.ctx, flow.verdict));
      else if (flow.phase === 'checked_in') v.panel.show(readyView(v.ctx));
      else v.panel.show({ kicker: 'Reception', title: 'The Verdict', color: COLOR, body: h('div', { class: 'form' }, h('p', { class: 'fb-lock', text: 'Your folder gets stamped here once the five stops are done.' })) });
    }
  }

  // The ready card replaces itself with the fresh (animated) Verdict; keep it.
  const vctx = cards.verdict.ctx;
  const showVerdictCard = vctx.panel.show;
  vctx.panel.show = (view) => {
    if (view.title === 'The Verdict' && flow.verdict) cards.verdict.key = `verdict:${flow.verdict.id}`;
    showVerdictCard(view);
  };

  // The rivals board card: the reader, swapped for the pin form in place.
  const bc = cards.board;
  bc.ctx.done = () => scrollTo(page);
  function openBoard(pin = false) {
    if (pin) views.pin(bc.ctx); else views.board(bc.ctx);
    scrollTo(bc.section);
  }
  views.board(bc.ctx);
  let couldPin = flow.canPin;
  flow.on('change', () => { if (flow.canPin !== couldPin) { couldPin = flow.canPin; views.board(bc.ctx); } });

  connectRoom({
    token: null,
    look: base.getLook,
    onStatus: (online) => { if (!online) headcount.set(null); },
    onMessage(m) {
      if (m.t === 'welcome') headcount.set(m.count);
      else if (m.t === 'count') headcount.set(m.n);
      else if (m.t === 'note' || m.t === 'note_removed') board.apply(m);
    },
  });

  flow.on('change', render);
  await flow.restore();
  render();
}
