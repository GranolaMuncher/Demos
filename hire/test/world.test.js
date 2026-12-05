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

// ---------------------------------------------------------------- the furnished office
import './office-stub.js';
import * as THREE from 'three';
import { buildOffice, officeBlocked, doorways, BOUNDS } from '../public/world/office.js';
import { findPath, placeBox, makeBlocked } from '../public/world/touch.js';
import { STATION_POSES, stationPose, STAFF_POSES, SPOT_LOOK } from '../public/world/layout.js';
import { INTERACT_DIST } from '../public/world/main.js';

describe('furnished office: colliders and pathing', () => {
  const { colliders } = buildOffice(new THREE.Scene());
  const blocked = officeBlocked(colliders);
  const ends = (path) => path[path.length - 1];

  it('turned boxes block inside and not outside', () => {
    const b = placeBox(0, 0, 1, 0.25, Math.PI / 4, 5, 5);
    const hit = makeBlocked([b], 0);
    expect(hit(5, 5)).toBe(true);
    expect(hit(5 + 0.6, 5 - 0.6)).toBe(true);   // along the box's long axis
    expect(hit(5 + 0.6, 5 + 0.6)).toBe(false);  // across it, past its half depth
    expect(b.minX).toBeLessThan(5 - 0.8);
  });

  it('desks sit square to the walls, toward the camera side, and not all the same way', () => {
    const facings = new Set(Object.values(STATION_POSES).map((p) => p.ry.toFixed(2)));
    expect(facings.size).toBeGreaterThanOrEqual(2);
    for (const p of Object.values(STATION_POSES)) {
      // parallel to the walls: a multiple of a right angle (diagonal desks look off in the grid)
      const q = p.ry / (Math.PI / 2);
      expect(Math.abs(q - Math.round(q))).toBeLessThan(1e-9);
      // the camera sits to the south-east: the host's face (looking along the desk front) must point that way
      expect(Math.sin(p.ry) + Math.cos(p.ry)).toBeGreaterThan(0);
    }
  });

  it('every host stands behind their desk and faces the spot', () => {
    for (const id of Object.keys(STATION_POSES)) {
      const { host, spot } = stationPose(id);
      const dx = spot.x - host.x, dz = spot.z - host.z;
      expect(Math.hypot(dx, dz)).toBeCloseTo(2.45, 2);
      expect(Math.atan2(dx, dz)).toBeCloseTo(STAFF_POSES[id].ry, 3);
      expect(SPOT_LOOK[id].x - SPOTS[id].x).toBeCloseTo(host.x - spot.x, 5);
    }
  });

  it('keeps every interaction spot, the spawn and every doorway free', () => {
    expect(blocked(SPAWN.x, SPAWN.z)).toBe(false);
    for (const [id, s] of Object.entries(SPOTS)) expect(blocked(s.x, s.z), id).toBe(false);
    for (const d of doorways()) {
      // the doorway itself and a step either side of it
      for (const k of [-1, 0, 1]) {
        const x = d.x + (d.axis === 'x' ? k : 0), z = d.z + (d.axis === 'z' ? k : 0);
        expect(blocked(x, z), `door ${d.between.join('-')} @${k}`).toBe(false);
      }
    }
  });

  it('keeps the e2e approach points free (two steps south of a station spot, beside the mailroom)', () => {
    for (const r of ROOMS.filter((x) => x.kind === 'station')) expect(blocked(SPOTS[r.id].x, SPOTS[r.id].z + 2), r.id).toBe(false);
    expect(blocked(SPOTS.mailroom.x - 2.2, SPOTS.mailroom.z)).toBe(false);
  });

  it('tap-to-walk reaches every spot from the spawn point and from every room', () => {
    const starts = { spawn: SPAWN, ...SPOTS };
    for (const [from, a] of Object.entries(starts)) {
      for (const [to, b] of Object.entries(SPOTS)) {
        if (from === to) continue;
        const path = findPath(a, b, blocked, BOUNDS);
        expect(path, `${from} -> ${to}`).not.toBeNull();
        const e = ends(path);
        expect(Math.hypot(e.x - b.x, e.z - b.z), `${from} -> ${to}`).toBeLessThan(INTERACT_DIST);
      }
    }
  });

  it('puts a decent amount of furniture in every station room', () => {
    for (const r of ROOMS.filter((x) => x.kind === 'station')) {
      const c = cellCenter(r);
      const inside = colliders.filter((b) => {
        const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
        return Math.abs(x - c.x) < CELL / 2 - 0.4 && Math.abs(z - c.z) < CELL / 2 - 0.4;
      });
      expect(inside.length, r.id).toBeGreaterThanOrEqual(14);
    }
  });
});
