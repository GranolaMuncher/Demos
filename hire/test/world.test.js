import { describe, it, expect } from 'vitest';
import { randomLook, AVATAR_DEFAULTS, LOOK_SHIRTS, LOOK_SKINS, LOOK_HAIR_STYLES } from '../public/world/avatar.js';
import { ROOMS, LINKS, SPOTS, SPAWN, CELL, cellCenter } from '../public/world/layout.js';
import { STATIONS } from '../public/shared/criteria.js';

function seq(values) { let i = 0; return () => values[i++ % values.length]; }

describe('randomLook', () => {
  it('uses the curated palette: 8 shirts, 5 skins, 4 hair styles', () => {
    expect(LOOK_SHIRTS).toHaveLength(8);
    expect(LOOK_SKINS).toHaveLength(5);
    expect(LOOK_HAIR_STYLES).toHaveLength(4);
  });

  it('never carries the mug and never wears Nick\'s hoodie', () => {
    for (let i = 0; i < 500; i++) {
      const look = randomLook();
      expect(look.mug).toBe(false);
      expect(look.shirt).not.toBe(AVATAR_DEFAULTS.shirt);
      expect(LOOK_SHIRTS).toContain(look.shirt);
      expect(LOOK_SKINS).toContain(look.skin);
      expect(LOOK_HAIR_STYLES).toContain(look.hairStyle);
    }
  });

  it('is driven by the rand function (deterministic) and handles rand() at the edges', () => {
    expect(randomLook(seq([0]))).toEqual(randomLook(seq([0])));
    const hi = randomLook(seq([0.9999999]));
    expect(hi.shirt).toBe(LOOK_SHIRTS[7]);
    expect(hi.hairStyle).toBe(LOOK_HAIR_STYLES[3]);
  });
});

describe('layout', () => {
  const inCell = (p, room) => {
    const c = cellCenter(room);
    return Math.abs(p.x - c.x) < CELL / 2 && Math.abs(p.z - c.z) < CELL / 2;
  };

  it('fills the 3x2 grid with the lobby and the five scored stations', () => {
    expect(ROOMS).toHaveLength(6);
    const cells = new Set(ROOMS.map((r) => `${r.col},${r.row}`));
    expect(cells.size).toBe(6);
    expect(ROOMS.find((r) => r.id === 'lobby')).toMatchObject({ col: 1, row: 0 });
    const scored = STATIONS.filter((s) => s.id !== 'mailroom').map((s) => s.id).sort();
    expect(ROOMS.filter((r) => r.kind === 'station').map((r) => r.id).sort()).toEqual(scored);
  });

  it('names rooms and hosts from criteria.js', () => {
    for (const r of ROOMS.filter((x) => x.kind === 'station')) {
      const s = STATIONS.find((x) => x.id === r.id);
      expect(r.name).toBe(s.name);
      expect(s.host.startsWith(r.hostName)).toBe(true);
    }
  });

  it('has a spot for reception, the board and every station, each inside its own room', () => {
    const lobby = ROOMS.find((r) => r.id === 'lobby');
    expect(Object.keys(SPOTS).sort()).toEqual(['board', 'reception', ...STATIONS.map((s) => s.id)].sort());
    for (const id of ['reception', 'board', 'mailroom']) expect(inCell(SPOTS[id], lobby)).toBe(true);
    for (const r of ROOMS.filter((x) => x.kind === 'station')) expect(inCell(SPOTS[r.id], r)).toBe(true);
    expect(inCell(SPAWN, lobby)).toBe(true);
  });

  it('links every room so all of them can be reached from the lobby', () => {
    const seen = new Set(['lobby']);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [a, b] of LINKS) {
        if (seen.has(a) !== seen.has(b)) { seen.add(a); seen.add(b); grew = true; }
      }
    }
    expect(seen.size).toBe(ROOMS.length);
    for (const [a, b] of LINKS) {
      const ra = ROOMS.find((r) => r.id === a), rb = ROOMS.find((r) => r.id === b);
      expect(Math.abs(ra.col - rb.col) + Math.abs(ra.row - rb.row)).toBe(1); // neighbours only
    }
  });
});
