// The static office: floors, walls, every room's furniture and the station desks, plus the collider
// list that walking and tap-to-walk route around. No window or renderer here, so tests can build the
// whole office in node (with a stub canvas) and check that every spot can still be reached.
//
// buildOffice(scene) -> { colliders, desks: { [stationId]: desk } }
//   colliders: world boxes (see touch.js placeBox), including one per member of staff.
import * as THREE from 'three';
import { CELL, PALETTE, ROOMS, LINKS, LOBBY_PLACES, STAFF_POSES, cellCenter, stationPose } from './layout.js';
import { buildDesk, DESK_ITEMS, decorateStation, decorateLobby } from './props.js';
import { placeBox, placeCollider, makeBlocked } from './touch.js';

const HALF = CELL / 2;
export const WALL_T = 0.3;
export const DOOR = 3.2;
const TALL = 3.0, MID = 1.4, LOW = 0.45;
export const PLAYER_R = 0.35;
export const STAFF_R = 0.3;
// The whole building, for path finding.
export const BOUNDS = { minX: -1.5 * CELL, maxX: 1.5 * CELL, minZ: -1.5 * CELL, maxZ: HALF, step: 0.5 };

const cellAt = (col, row) => ROOMS.find((c) => c.col === col && c.row === row);
const linked = (a, b) => !!a && !!b && LINKS.some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id));

// Every wall box {x0, x1, z0, z1, h}, doorways left open between linked cells.
export function wallBoxes() {
  const out = [];
  const t = WALL_T / 2;
  const edge = (axis, fixed, from, to, h, door) => {
    const segs = door ? [[from, (from + to) / 2 - DOOR / 2], [(from + to) / 2 + DOOR / 2, to]] : [[from, to]];
    for (const [a, b] of segs) {
      const box = axis === 'x' ? { x0: a, x1: b, z0: fixed - t, z1: fixed + t, h } : { x0: fixed - t, x1: fixed + t, z0: a, z1: b, h };
      if (box.x1 - box.x0 > 0.01 && box.z1 - box.z0 > 0.01) out.push(box);
    }
  };
  for (let row = 0; row < 2; row++) {
    for (let col = -1; col < 3; col++) {
      const a = cellAt(col, row), b = cellAt(col + 1, row);
      if (!a && !b) continue;
      const outer = !a || !b;
      const h = outer ? (!a ? TALL : LOW) : MID; // west outer is tall, east outer is low
      edge('z', (col - 0.5) * CELL, -row * CELL - HALF, -row * CELL + HALF, h, linked(a, b));
    }
  }
  for (let col = 0; col < 3; col++) {
    for (let row = -1; row < 2; row++) {
      const a = cellAt(col, row), b = cellAt(col, row + 1); // a south, b north
      if (!a && !b) continue;
      const outer = !a || !b;
      const h = outer ? (!b ? TALL : LOW) : MID; // north outer tall, south outer low
      edge('x', -(row + 0.5) * CELL, (col - 1) * CELL - HALF, (col - 1) * CELL + HALF, h, linked(a, b));
    }
  }
  return out;
}

// Doorway centres in world space, for tests (each one must stay walkable).
export function doorways() {
  const out = [];
  for (const [a, b] of LINKS) {
    const ra = ROOMS.find((r) => r.id === a), rb = ROOMS.find((r) => r.id === b);
    const ca = cellCenter(ra), cb = cellCenter(rb);
    out.push({ between: [a, b], x: (ca.x + cb.x) / 2, z: (ca.z + cb.z) / 2, axis: ra.row === rb.row ? 'x' : 'z' });
  }
  return out;
}

export function buildOffice(scene) {
  const colliders = [];
  const wallMat = new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.wallTrim, roughness: 0.9 });

  for (const c of ROOMS) {
    const p = cellCenter(c);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.3, CELL), new THREE.MeshStandardMaterial({ color: c.floor, roughness: 0.95 }));
    floor.position.set(p.x, -0.15, p.z);
    floor.receiveShadow = true;
    scene.add(floor);
  }
  {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(CELL * 3 + 0.8, 0.8, CELL * 2 + 0.8), new THREE.MeshStandardMaterial({ color: 0x5e4a3c, roughness: 1 }));
    slab.position.set(0, -0.7, -CELL / 2);
    slab.receiveShadow = true;
    scene.add(slab);
  }
  for (const { x0, x1, z0, z1, h } of wallBoxes()) {
    const w = x1 - x0, d = z1 - z0;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    body.castShadow = body.receiveShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, d + 0.04), trimMat);
    trim.position.set((x0 + x1) / 2, h + 0.06, (z0 + z1) / 2);
    trim.castShadow = true;
    scene.add(body, trim);
    colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
  }

  // Put a group (built around its own origin) into the scene, turned by ry, with its colliders.
  const place = (group, local, x, z, ry = 0) => {
    group.position.set(x, 0, z);
    group.rotation.y = ry;
    scene.add(group);
    for (const b of local || []) colliders.push(placeCollider(b, x, z, ry));
  };

  const lobby = ROOMS.find((r) => r.id === 'lobby');
  const lc = cellCenter(lobby);
  const room = decorateLobby(LOBBY_PLACES);
  place(room.group, room.colliders, lc.x, lc.z);

  const desks = {};
  for (const r of ROOMS.filter((x) => x.kind === 'station')) {
    const c = cellCenter(r);
    const deco = decorateStation(r);
    place(deco.group, deco.colliders, c.x, c.z);
    const pose = stationPose(r.id);
    const desk = buildDesk({ id: r.id, label: r.hostName || r.name, color: r.color, items: DESK_ITEMS[r.id] });
    place(desk.group, desk.colliders, c.x + pose.desk.x, c.z + pose.desk.z, pose.desk.ry);
    desks[r.id] = desk;
  }

  for (const s of Object.values(STAFF_POSES)) colliders.push(placeBox(0, 0, STAFF_R, STAFF_R, 0, s.x, s.z));
  return { colliders, desks };
}

export const officeBlocked = (colliders) => makeBlocked(colliders, PLAYER_R);
