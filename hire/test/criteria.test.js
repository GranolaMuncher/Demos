import { describe, it, expect } from 'vitest';
import { STATIONS, validateAnswers, LIMITS } from '../public/shared/criteria.js';

const EXPECTED = {
  payroll: ['base_min', 'base_max', 'bonus_pct', 'equity', 'health', 'employment'],
  architecture: ['lane', 'lane_other', 'prod_code', 'live_coding', 'systems'],
  corner: ['scope', 'leads_team', 'reports_to'],
  travel: ['remote', 'onsite_days', 'travel_pct', 'weekend', 'quota'],
  culture: ['stage', 'degree', 'ai_posture', 'rounds', 'timeline_weeks', 'queue_work'],
  mailroom: ['message'],
};

const GOOD = {
  base_min: 175000, base_max: 220000, bonus_pct: 10, equity: 'rsu', health: true, employment: 'fte',
  lane: 'head_revops', prod_code: false, live_coding: false, systems: 'CRM',
  scope: 'zero_to_one', leads_team: true, reports_to: 'CEO',
  remote: 'remote', travel_pct: 'lt10', weekend: false, quota: false,
  stage: 'a_c', degree: 'none', ai_posture: 'native', rounds: 3, timeline_weeks: 4, queue_work: false,
};

describe('STATIONS', () => {
  it('has the fixed stations in order with the fixed field ids, each exactly once', () => {
    expect(STATIONS.map((s) => s.id)).toEqual(Object.keys(EXPECTED));
    for (const s of STATIONS) expect(s.fields.map((f) => f.id)).toEqual(EXPECTED[s.id]);
    const all = STATIONS.flatMap((s) => s.fields.map((f) => f.id));
    expect(new Set(all).size).toBe(all.length);
  });
  it('gives every station and field friendly copy', () => {
    for (const s of STATIONS) {
      expect(s.name && s.host && s.intro).toBeTruthy();
      for (const f of s.fields) {
        expect(f.label && f.prompt).toBeTruthy();
        if (f.type === 'select') {
          expect(f.options.length).toBeGreaterThan(1);
          for (const o of f.options) expect(o.label).toBeTruthy();
        }
      }
    }
  });
  it('marks only the mailroom as optional/unscored', () => {
    expect(STATIONS.find((s) => s.id === 'mailroom').optional).toBe(true);
  });
});

describe('validateAnswers', () => {
  it('accepts a complete set of answers', () => {
    const r = validateAnswers(GOOD);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual({});
    expect(r.clean.base_min).toBe(175000);
  });
  it('rejects base_min > base_max', () => {
    const r = validateAnswers({ ...GOOD, base_min: 300000 });
    expect(r.ok).toBe(false);
    expect(r.errors.base_min || r.errors.base_max).toBeTruthy();
  });
  it('rejects a missing required field', () => {
    const { health, ...rest } = GOOD;
    const r = validateAnswers(rest);
    expect(r.ok).toBe(false);
    expect(r.errors.health).toBeTruthy();
  });
  it('requires lane_other when lane=other', () => {
    expect(validateAnswers({ ...GOOD, lane: 'other' }).errors.lane_other).toBeTruthy();
    expect(validateAnswers({ ...GOOD, lane: 'other', lane_other: '  Chief of Staff ' }).clean.lane_other).toBe('Chief of Staff');
  });
  it('requires onsite_days when hybrid', () => {
    expect(validateAnswers({ ...GOOD, remote: 'hybrid' }).errors.onsite_days).toBeTruthy();
    expect(validateAnswers({ ...GOOD, remote: 'hybrid', onsite_days: 2 }).ok).toBe(true);
    expect(validateAnswers({ ...GOOD, remote: 'hybrid', onsite_days: 6 }).errors.onsite_days).toBeTruthy();
  });
  it('caps the mailroom message at 1000 chars', () => {
    expect(validateAnswers({ ...GOOD, message: 'a'.repeat(1000) }).ok).toBe(true);
    const r = validateAnswers({ ...GOOD, message: 'a'.repeat(1001) });
    expect(r.ok).toBe(false);
    expect(r.errors.message).toBeTruthy();
    expect(LIMITS.message).toBe(1000);
  });
  it('rejects an unknown option value', () => {
    expect(validateAnswers({ ...GOOD, equity: 'lottery' }).errors.equity).toBeTruthy();
    expect(validateAnswers({ ...GOOD, health: 'yes' }).errors.health).toBeTruthy();
  });
  it('rejects out-of-range and non-integer numbers', () => {
    expect(validateAnswers({ ...GOOD, bonus_pct: 101 }).errors.bonus_pct).toBeTruthy();
    expect(validateAnswers({ ...GOOD, rounds: 0 }).errors.rounds).toBeTruthy();
    expect(validateAnswers({ ...GOOD, timeline_weeks: 27 }).errors.timeline_weeks).toBeTruthy();
    expect(validateAnswers({ ...GOOD, base_min: 1.5 }).errors.base_min).toBeTruthy();
  });
  it('trims strings and drops unknown keys in clean', () => {
    const r = validateAnswers({ ...GOOD, systems: '  CRM  ', evil: '<script>', __proto__x: 1 });
    expect(r.clean.systems).toBe('CRM');
    expect(r.clean).not.toHaveProperty('evil');
    expect(r.clean).not.toHaveProperty('__proto__x');
  });
  it('treats text fields as optional unless stated and drops lane_other when lane is not other', () => {
    const r = validateAnswers({ ...GOOD, lane_other: 'stray', systems: '', reports_to: '' });
    expect(r.ok).toBe(true);
    expect(r.clean).not.toHaveProperty('lane_other');
  });
  it('tolerates non-object input', () => {
    expect(validateAnswers(null).ok).toBe(false);
  });
});
