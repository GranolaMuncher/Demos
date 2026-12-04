// Pure scoring. Imports only criteria.js so the Worker and the browser can both load it.
import { CORE_LANES, THRESHOLDS, formatTierLine } from './criteria.js';

export { formatTierLine };

// Each check runs in the order disqualifiers are reported.
const DISQUALIFIER_CHECKS = [
  ['prod_code', (a) => a.prod_code === true],
  ['live_coding', (a) => a.live_coding === true],
  ['quota', (a) => a.quota === true],
  ['queue_work', (a) => a.queue_work === true],
  ['contract', (a) => a.employment === 'contract'],
  ['onsite', (a) => a.remote === 'onsite' || (a.remote === 'hybrid' && a.onsite_days === 5)],
  ['weekend', (a) => a.weekend === true],
  ['travel', (a) => a.travel_pct === 'gt50'],
  ['degree', (a) => a.degree === 'required'],
];

function comp(a) {
  let p = 0;
  if (a.base_min >= THRESHOLDS.base_great) p += 15;
  else if (a.base_min >= THRESHOLDS.base_ok) p += 7;
  if (a.equity !== 'none') p += 5;
  if (a.health) p += 4;
  if (a.employment === 'fte') p += 3;
  else if (a.employment === 'c2h') p += 1;
  if (a.bonus_pct <= 20) p += 3;
  else if (a.bonus_pct <= 30) p += 1;
  return p;
}

function role(a) {
  let p = CORE_LANES.includes(a.lane) ? 15 : a.lane === 'other' ? 5 : 0;
  if (!a.prod_code && !a.live_coding) p += 10;
  return p;
}

function scope(a) {
  let p = a.scope === 'zero_to_one' || a.scope === 'transformation' ? 10 : a.scope === 'maintain' ? 2 : 0;
  if (a.leads_team) p += 5;
  return p;
}

function logistics(a) {
  let p = a.remote === 'remote' ? 12 : a.remote === 'hybrid' ? 4 : 0;
  if (a.travel_pct === 'none' || a.travel_pct === 'lt10') p += 5;
  else if (a.travel_pct === '10_25') p += 3;
  if (!a.weekend) p += 3;
  return p;
}

function culture(a) {
  let p = a.stage === 'a_c' || a.stage === 'growth' ? 5 : 3;
  if (a.degree !== 'required') p += 3;
  if (a.ai_posture === 'native' || a.ai_posture === 'modernizing') p += 2;
  return p;
}

export function scoreAnswers(answers) {
  const breakdown = {
    comp: comp(answers), role: role(answers), scope: scope(answers),
    logistics: logistics(answers), culture: culture(answers),
  };
  const score = Object.values(breakdown).reduce((x, y) => x + y, 0);
  const disqualifiers = DISQUALIFIER_CHECKS.filter(([, trips]) => trips(answers)).map(([id]) => id);
  const tier = disqualifiers.length
    ? 'not_this_time'
    : score >= THRESHOLDS.front_runner ? 'front_runner'
    : score >= THRESHOLDS.contender ? 'contender'
    : 'long_shot';
  return { score, breakdown, tier, disqualifiers };
}
