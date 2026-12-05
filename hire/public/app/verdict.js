// The Verdict: the folder, the rubber stamp, the tier and its line. The rank is held back until tomorrow.
import { TIERS } from '../shared/criteria.js';
import { h, reducedMotion } from './dom.js';

const STAMP_COLORS = {
  front_runner: '#2f8f5b', contender: '#c7781f', long_shot: '#5b6b8d', not_this_time: '#8a5a8f',
};

// verdict: {tier, stamp, line, hiring_company, role_title}. fresh: play the stamp coming down.
export function verdictView(ctx, verdict, { fresh = false } = {}) {
  const tier = TIERS[verdict.tier] || TIERS.long_shot;
  const animate = fresh && !reducedMotion();

  const stamp = h('div', { class: `stamp${animate ? ' stamp-in' : ''}`, style: { '--sc': STAMP_COLORS[verdict.tier] || '#5b6b8d' } },
    h('span', { class: 'stamp-text', text: verdict.stamp || tier.stamp }));
  const folder = h('div', { class: 'folder' },
    h('div', { class: 'folder-tab', text: 'FOR: NICK DAY' }),
    h('div', { class: 'folder-sheet' },
      h('p', { class: 'folder-row' }, h('span', { class: 'folder-k', text: 'Role' }), h('span', { class: 'folder-v', text: verdict.role_title || '—' })),
      h('p', { class: 'folder-row' }, h('span', { class: 'folder-k', text: 'Client' }), h('span', { class: 'folder-v', text: verdict.hiring_company || '—' })),
      h('div', { class: 'folder-lines', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))),
    stamp);

  const leave = h('button', { type: 'button', class: 'ui-btn', text: 'Leave the building', onclick: () => ctx.done() });
  const pin = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: 'Pin a note to the board', onclick: () => ctx.openPin() });
  const another = h('button', { type: 'button', class: 'link-btn', text: 'Submit another role',
    onclick: () => ctx.anotherRole() });

  const body = h('div', { class: `verdict${animate ? ' is-fresh' : ''}` },
    folder,
    h('div', { class: 'verdict-reveal' },
      h('p', { class: 'verdict-tier', text: `${tier.emoji} ${tier.name}` }),
      h('p', { class: 'verdict-line', text: verdict.line || tier.line }),
      h('p', { class: 'verdict-rank', text: "Current rank: you'll find out tomorrow 😈" })),
    h('div', { class: 'form-actions verdict-actions' }, ctx.mode === 'flat' ? null : leave, pin),
    h('p', { class: 'form-foot' }, another));

  return { kicker: 'Reception · your folder', title: 'The Verdict', color: STAMP_COLORS[verdict.tier], body, focus: pin, wide: true };
}
