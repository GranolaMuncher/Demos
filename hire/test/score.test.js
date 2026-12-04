import { describe, it, expect } from 'vitest';
import { scoreAnswers } from '../public/shared/score.js';
import { TIERS, formatTierLine } from '../public/shared/criteria.js';

const IDEAL = {
  base_min: 200000, base_max: 250000, bonus_pct: 10, equity: 'rsu', health: true, employment: 'fte',
  lane: 'head_revops', prod_code: false, live_coding: false, systems: 'CRM, billing',
  scope: 'zero_to_one', leads_team: true, reports_to: 'CEO',
  remote: 'remote', travel_pct: 'lt10', weekend: false, quota: false,
  stage: 'a_c', degree: 'none', ai_posture: 'native', rounds: 3, timeline_weeks: 3, queue_work: false,
};

describe('scoreAnswers', () => {
  it('scores the ideal role 100 and front_runner', () => {
    const r = scoreAnswers(IDEAL);
    expect(r).toMatchObject({ score: 100, tier: 'front_runner', disqualifiers: [] });
    expect(r.breakdown).toEqual({ comp: 30, role: 25, scope: 15, logistics: 20, culture: 10 });
  });

  it('a quota disqualifies but the score is still computed', () => {
    const r = scoreAnswers({ ...IDEAL, quota: true });
    expect(r.tier).toBe('not_this_time');
    expect(r.disqualifiers).toEqual(['quota']);
    expect(r.score).toBe(100);
  });

  it('hybrid 5 days onsite disqualifies as onsite', () => {
    const r = scoreAnswers({ ...IDEAL, remote: 'hybrid', onsite_days: 5 });
    expect(r.disqualifiers).toEqual(['onsite']);
    expect(r.tier).toBe('not_this_time');
  });

  it('hybrid 2 days onsite is fine: logistics 12, score 92', () => {
    const r = scoreAnswers({ ...IDEAL, remote: 'hybrid', onsite_days: 2 });
    expect(r.disqualifiers).toEqual([]);
    expect(r.breakdown.logistics).toBe(12);
    expect(r.score).toBe(92);
  });

  it('plain onsite disqualifies', () => {
    expect(scoreAnswers({ ...IDEAL, remote: 'onsite' }).disqualifiers).toEqual(['onsite']);
  });

  it('mid fixture is a contender at 71', () => {
    const r = scoreAnswers({
      ...IDEAL, base_min: 160000, equity: 'none', remote: 'hybrid', onsite_days: 2, scope: 'maintain',
    });
    expect(r.breakdown).toEqual({ comp: 17, role: 25, scope: 7, logistics: 12, culture: 10 });
    expect(r.score).toBe(71);
    expect(r.tier).toBe('contender');
  });

  it('weak fixture is a long_shot below 60', () => {
    const r = scoreAnswers({
      ...IDEAL, base_min: 120000, equity: 'none', health: false, employment: 'c2h', bonus_pct: 40,
      lane: 'other', scope: 'maintain', leads_team: false, remote: 'hybrid', onsite_days: 3,
      travel_pct: '25_50', weekend: false, stage: 'enterprise', ai_posture: 'early',
    });
    expect(r.disqualifiers).toEqual([]);
    expect(r.score).toBeLessThan(60);
    expect(r.tier).toBe('long_shot');
  });

  it('lists disqualifiers in the specified order', () => {
    const r = scoreAnswers({
      ...IDEAL, degree: 'required', weekend: true, prod_code: true, queue_work: true, employment: 'contract',
      travel_pct: 'gt50',
    });
    expect(r.disqualifiers).toEqual(['prod_code', 'queue_work', 'contract', 'weekend', 'travel', 'degree']);
  });

  it('breakdown keys always sum to the score', () => {
    for (const a of [IDEAL, { ...IDEAL, lane: 'other', health: false, bonus_pct: 25 }, { ...IDEAL, stage: 'seed' }]) {
      const r = scoreAnswers(a);
      expect(Object.values(r.breakdown).reduce((x, y) => x + y, 0)).toBe(r.score);
    }
  });
});

describe('TIERS', () => {
  it('keeps the exact spec copy', () => {
    expect(TIERS.front_runner).toEqual({ emoji: '🔥', name: 'Front-runner', stamp: 'FAST-TRACKED',
      line: "This one's going straight to the top of Nick's pile. Thanks for coming in!" });
    expect(TIERS.not_this_time.line).toContain('{disqualifier}');
    expect(formatTierLine('long_shot', [])).toBe(TIERS.long_shot.line);
  });
  it('formats the not_this_time line with first label plus a tail when several', () => {
    const line = formatTierLine('not_this_time', ['quota', 'weekend']);
    expect(line).toContain('a sales quota and a couple of other things');
  });
  it('names a single disqualifier without the tail', () => {
    const line = formatTierLine('not_this_time', ['live_coding']);
    expect(line).toContain('a live-coding screen, which');
    expect(line).not.toContain('couple of other things');
  });
});
