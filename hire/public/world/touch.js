// Tap-to-walk helpers. Pure functions so they can be tested in node.
//   screenToFloor(ndcX, ndcY, camera) -> {x,z} | null   ray against the y=0 floor
//   stepToward(pos, target, speed, dt, collide) -> {pos, arrived}
//   nearestSpot(pos, spots, maxDist) -> id | null
import * as THREE from 'three';

const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hit = new THREE.Vector3();

export function screenToFloor(ndcX, ndcY, camera) {
  camera.updateMatrixWorld();
  _ndc.set(ndcX, ndcY);
  _ray.setFromCamera(_ndc, camera);
  const p = _ray.ray.intersectPlane(_floor, _hit);
  return p ? { x: p.x, z: p.z } : null;
}

// One frame of walking toward target. collide(x, z) -> true when (x, z) is inside a wall.
// Slides along a wall when only one axis is blocked; stops (arrived: true) when fully blocked.
export function stepToward(pos, target, speed, dt, collide) {
  const dx = target.x - pos.x, dz = target.z - pos.z;
  const dist = Math.hypot(dx, dz);
  const step = Math.max(0, speed * dt);
  if (dist <= step) {
    if (!collide(target.x, target.z)) return { pos: { x: target.x, z: target.z }, arrived: true };
  }
  const k = dist > 0 ? Math.min(step, dist) / dist : 0;
  const mx = dx * k, mz = dz * k;
  if (mx === 0 && mz === 0) return { pos: { x: pos.x, z: pos.z }, arrived: true };
  if (!collide(pos.x + mx, pos.z + mz)) return { pos: { x: pos.x + mx, z: pos.z + mz }, arrived: false };
  // slide: keep whichever axis is still free (each one alone still closes the distance)
  if (Math.abs(mx) > 1e-9 && !collide(pos.x + mx, pos.z)) return { pos: { x: pos.x + mx, z: pos.z }, arrived: false };
  if (Math.abs(mz) > 1e-9 && !collide(pos.x, pos.z + mz)) return { pos: { x: pos.x, z: pos.z + mz }, arrived: false };
  return { pos: { x: pos.x, z: pos.z }, arrived: true };
}

export function nearestSpot(pos, spots, maxDist) {
  let best = null, bestD = maxDist;
  for (const [id, s] of Object.entries(spots)) {
    const d = Math.hypot(s.x - pos.x, s.z - pos.z);
    if (d <= bestD) { bestD = d; best = id; }
  }
  return best;
}

// Is the straight segment a -> b free of walls? Samples every `res` units.
export function lineClear(a, b, blocked, res = 0.2) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / res));
  for (let i = 1; i <= n; i++) if (blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
  return true;
}

// Grid A* from `from` to `to` around anything `blocked(x, z)` reports.
// Returns waypoints (not including `from`), smoothed to as few straight legs as possible,
// or null when the goal can't be reached. If the goal itself is blocked (say, a desk was tapped),
// the path ends on the nearest free point beside it.
export function findPath(from, to, blocked, { minX, maxX, minZ, maxZ, step = 0.5 } = {}) {
  if (lineClear(from, to, blocked) && !blocked(to.x, to.z)) return [{ x: to.x, z: to.z }];
  const nx = Math.floor((maxX - minX) / step) + 1, nz = Math.floor((maxZ - minZ) / step) + 1;
  const clampI = (v, n) => Math.max(0, Math.min(n - 1, v));
  const cellOf = (p) => [clampI(Math.round((p.x - minX) / step), nx), clampI(Math.round((p.z - minZ) / step), nz)];
  const X = (i) => minX + i * step, Z = (j) => minZ + j * step;
  const memo = new Int8Array(nx * nz); // 0 unknown, 1 free, 2 blocked
  const free = (i, j) => {
    const k = j * nx + i;
    if (!memo[k]) memo[k] = blocked(X(i), Z(j)) ? 2 : 1;
    return memo[k] === 1;
  };

  const [si, sj] = cellOf(from);
  let [gi, gj] = cellOf(to);
  const goalFree = !blocked(to.x, to.z);
  if (!free(gi, gj)) { // nearest free cell to the goal, within a couple of units
    let best = null, bestD = Infinity;
    const R = Math.ceil(2 / step);
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = gi + di, j = gj + dj;
      if (i < 0 || j < 0 || i >= nx || j >= nz || !free(i, j)) continue;
      const d = Math.hypot(X(i) - to.x, Z(j) - to.z);
      if (d < bestD) { bestD = d; best = [i, j]; }
    }
    if (!best) return null;
    [gi, gj] = best;
  }

  // A* with an octile heuristic and a small binary heap.
  const start = sj * nx + si, goal = gj * nx + gi;
  const g = new Float32Array(nx * nz).fill(Infinity);
  const came = new Int32Array(nx * nz).fill(-1);
  const closed = new Uint8Array(nx * nz);
  const heap = []; // [f, k]
  const push = (f, k) => {
    heap.push([f, k]);
    for (let c = heap.length - 1; c > 0;) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let c = 0; ;) {
        const l = 2 * c + 1, r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
      }
    }
    return top;
  };
  const h = (i, j) => { const dx = Math.abs(i - gi), dz = Math.abs(j - gj); return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
  g[start] = 0;
  push(h(si, sj), start);
  let found = false;
  while (heap.length) {
    const [, k] = pop();
    if (closed[k]) continue;
    if (k === goal) { found = true; break; }
    closed[k] = 1;
    const i = k % nx, j = (k - i) / nx;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz || !free(a, b)) continue;
      if (di && dj && (!free(i + di, j) || !free(i, j + dj))) continue; // no corner cutting
      const n = b * nx + a;
      const cost = g[k] + (di && dj ? Math.SQRT2 : 1);
      if (cost < g[n]) { g[n] = cost; came[n] = k; push(cost + h(a, b), n); }
    }
  }
  if (!found) return null;

  const cells = [];
  for (let k = goal; k !== start && k !== -1; k = came[k]) cells.unshift({ x: X(k % nx), z: Z(Math.floor(k / nx)) });
  if (goalFree) cells[cells.length - 1] = { x: to.x, z: to.z };
  // string-pull: from each anchor, jump to the farthest point still in straight sight
  const out = [];
  let anchor = from, idx = 0;
  while (idx < cells.length) {
    let far = idx;
    for (let t = cells.length - 1; t > idx; t--) if (lineClear(anchor, cells[t], blocked)) { far = t; break; }
    out.push(cells[far]);
    anchor = cells[far];
    idx = far + 1;
  }
  return out;
}

// ---------- colliders ----------
// A collider is an axis-aligned box {minX, maxX, minZ, maxZ}, or a turned box
// {cx, cz, hw, hd, ry, minX, maxX, minZ, maxZ} (half sizes along its own axes; the min/max fields
// are its world bounds, kept for a quick reject).

const QUARTER = Math.PI / 2;
const isSquare = (ry) => Math.abs(ry / QUARTER - Math.round(ry / QUARTER)) < 1e-6;

// A box of half sizes (hw, hd) centred on local (x, z), in a frame turned by ry and moved to (ox, oz).
export function placeBox(x, z, hw, hd, ry = 0, ox = 0, oz = 0) {
  const c = Math.cos(ry), s = Math.sin(ry);
  // three.js rotation.y: local (x, z) -> (x cos + z sin, -x sin + z cos)
  const cx = ox + x * c + z * s, cz = oz - x * s + z * c;
  if (isSquare(ry)) {
    const swap = Math.abs(Math.round(ry / QUARTER)) % 2 === 1;
    const a = swap ? hd : hw, b = swap ? hw : hd;
    return { minX: cx - a, maxX: cx + a, minZ: cz - b, maxZ: cz + b };
  }
  const ex = Math.abs(hw * c) + Math.abs(hd * s), ez = Math.abs(hw * s) + Math.abs(hd * c);
  return { cx, cz, hw, hd, ry, minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez };
}

// Move a collider from a group's local frame (turned by ry, then moved to ox, oz) into world space.
export function placeCollider(b, ox = 0, oz = 0, ry = 0) {
  if (b.hw != null) return placeTurned(b, ox, oz, ry);
  return placeBox((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, (b.maxX - b.minX) / 2, (b.maxZ - b.minZ) / 2, ry, ox, oz);
}
function placeTurned(b, ox, oz, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const cx = ox + b.cx * c + b.cz * s, cz = oz - b.cx * s + b.cz * c;
  return placeBox(0, 0, b.hw, b.hd, b.ry + ry, cx, cz);
}

// blocked(x, z): is a body of radius r at (x, z) touching any collider?
export function makeBlocked(colliders, r) {
  return (x, z) => {
    for (const b of colliders) {
      if (x <= b.minX - r || x >= b.maxX + r || z <= b.minZ - r || z >= b.maxZ + r) continue;
      if (b.hw == null) return true;
      const c = Math.cos(b.ry), s = Math.sin(b.ry);
      const dx = x - b.cx, dz = z - b.cz;
      // world -> local is the inverse turn
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < b.hw + r && Math.abs(lz) < b.hd + r) return true;
    }
    return false;
  };
}
