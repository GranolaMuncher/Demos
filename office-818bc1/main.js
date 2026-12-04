import * as THREE from 'three';
import { CELL, PALETTE, LOBBY, WINGS, LINKS, DEMOS, TALLY } from './data.js';
import { buildTallyBoard } from './tally.js';
import { buildStation, decorateRoom, decorateLobby, makeLabel } from './props.js';
import { createAvatar } from './avatar.js';
import { createUI } from './ui.js';

const HALF = CELL / 2;
const WALL_T = 0.3;
const DOOR = 3.2;
const TALL = 3.0, MID = 1.4, LOW = 0.45;
const PLAYER_R = 0.35;
const SPEED = 5.2;
const INTERACT_DIST = 1.7;

// ---------- renderer / scene ----------
const canvas = document.getElementById('world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.night);

const VIEW = 14.5; // world units visible vertically
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const CAM_OFFSET = new THREE.Vector3(16, 18, 16);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  const aspect = w / h;
  const view = aspect < 1 ? VIEW * 1.35 : VIEW;
  camera.left = (-view * aspect) / 2;
  camera.right = (view * aspect) / 2;
  camera.top = view / 2;
  camera.bottom = -view / 2;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- lights ----------
scene.add(new THREE.HemisphereLight(0xfff1e0, 0x5a4a3e, 1.1));
const sun = new THREE.DirectionalLight(0xffd6a3, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -18; sun.shadow.camera.right = 18;
sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -18;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 70;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(-10, 22, 8);

// ---------- layout ----------
const cells = [LOBBY, ...WINGS];
const cellById = Object.fromEntries(cells.map((c) => [c.id, c]));
const cellAt = (col, row) => cells.find((c) => c.col === col && c.row === row);
const center = (c) => new THREE.Vector3((c.col - 1) * CELL, 0, -c.row * CELL);
const linked = (a, b) => !!a && !!b && LINKS.some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id));

const colliders = []; // world AABBs {minX,maxX,minZ,maxZ}
const addCollider = (b) => colliders.push(b);

const wallMat = new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.9 });
const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.wallTrim, roughness: 0.9 });

function wallBox(x0, x1, z0, z1, h) {
  const w = x1 - x0, d = z1 - z0;
  if (w <= 0.01 || d <= 0.01) return;
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  body.castShadow = body.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, d + 0.04), trimMat);
  trim.position.set((x0 + x1) / 2, h + 0.06, (z0 + z1) / 2);
  trim.castShadow = true;
  g.add(body, trim);
  scene.add(g);
  addCollider({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
}

// A wall along an edge, optionally with a centered doorway.
function edgeWall(axis, fixed, from, to, h, door) {
  const t = WALL_T / 2;
  const segs = door
    ? [[from, (from + to) / 2 - DOOR / 2], [(from + to) / 2 + DOOR / 2, to]]
    : [[from, to]];
  for (const [a, b] of segs) {
    if (axis === 'x') wallBox(a, b, fixed - t, fixed + t, h); // runs along x at z=fixed
    else wallBox(fixed - t, fixed + t, a, b, h);              // runs along z at x=fixed
  }
}

// Floors
for (const c of cells) {
  const p = center(c);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(CELL, 0.3, CELL),
    new THREE.MeshStandardMaterial({ color: c.floor, roughness: 0.95 })
  );
  floor.position.set(p.x, -0.15, p.z);
  floor.receiveShadow = true;
  scene.add(floor);
}
// Base slab under the whole building (dollhouse plinth)
{
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(CELL * 3 + 0.8, 0.8, CELL * 2 + 0.8),
    new THREE.MeshStandardMaterial({ color: 0x5e4a3c, roughness: 1 })
  );
  slab.position.set(0, -0.7, -CELL / 2);
  slab.receiveShadow = true;
  scene.add(slab);
}

// Walls: vertical edges (x = const) and horizontal edges (z = const)
for (let row = 0; row < 2; row++) {
  for (let col = -1; col < 3; col++) {
    const a = cellAt(col, row), b = cellAt(col + 1, row);
    if (!a && !b) continue;
    const x = (col - 0.5) * CELL; // boundary between col and col+1
    const zc = -row * CELL;
    const outer = !a || !b;
    const h = outer ? (!a ? TALL : LOW) : MID; // west outer is tall, east outer is low
    edgeWall('z', x, zc - HALF, zc + HALF, h, linked(a, b));
  }
}
for (let col = 0; col < 3; col++) {
  for (let row = -1; row < 2; row++) {
    const a = cellAt(col, row), b = cellAt(col, row + 1); // a south, b north
    if (!a && !b) continue;
    const z = -(row + 0.5) * CELL;
    const xc = (col - 1) * CELL;
    const outer = !a || !b;
    const h = outer ? (!b ? TALL : LOW) : MID; // north outer tall, south outer low
    edgeWall('x', z, xc - HALF, xc + HALF, h, linked(a, b));
  }
}

// ---------- rooms, stations ----------
const stations = []; // {demo, wing, pos: Vector3 approach point, setHighlight}

function placeLocal(group, localColliders, offset) {
  group.position.add(offset);
  scene.add(group);
  for (const b of localColliders || []) {
    addCollider({ minX: b.minX + offset.x, maxX: b.maxX + offset.x, minZ: b.minZ + offset.z, maxZ: b.maxZ + offset.z });
  }
}

function stationLayout(n) {
  const perRow = 4, rows = Math.ceil(n / perRow);
  const rowZ = rows === 1 ? [-1.5] : [-3.5, 2.2];
  const out = [];
  for (let r = 0; r < rows; r++) {
    const count = Math.min(perRow, n - r * perRow);
    for (let i = 0; i < count; i++) out.push(new THREE.Vector3((i - (count - 1) / 2) * 3.4, 0, rowZ[r]));
  }
  return out;
}

const doorsOf = (c) => ({
  north: linked(c, cellAt(c.col, c.row + 1)),
  south: linked(c, cellAt(c.col, c.row - 1)),
  east: linked(c, cellAt(c.col + 1, c.row)),
  west: linked(c, cellAt(c.col - 1, c.row)),
});

{
  const lobby = decorateLobby({ size: CELL, doors: doorsOf(LOBBY), wings: WINGS });
  placeLocal(lobby.group, lobby.colliders, center(LOBBY));

  // Job-hunt scoreboard: a rolling whiteboard angled toward the camera.
  const board = buildTallyBoard(TALLY);
  const yaw = Math.PI / 4, c = Math.cos(yaw), s = Math.sin(yaw);
  board.group.rotation.y = yaw;
  const pts = board.colliders.flatMap((b) => [[b.minX, b.minZ], [b.maxX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.maxZ]])
    .map(([x, z]) => [x * c + z * s, -x * s + z * c]);
  const rotated = [{
    minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])),
    minZ: Math.min(...pts.map((p) => p[1])), maxZ: Math.max(...pts.map((p) => p[1])),
  }];
  placeLocal(board.group, rotated, center(LOBBY).add(new THREE.Vector3(-4.6, 0, -3.6)));
  const sign = makeLabel('Nick Day · Demo Office', { bg: '#2b2530', fg: '#ffe3b0', scale: 1.5 });
  sign.position.copy(center(LOBBY)).add(new THREE.Vector3(0, 3.4, -HALF + 1));
  scene.add(sign);
}

for (const wing of WINGS) {
  const c = center(wing);
  const room = decorateRoom(wing, { size: CELL, doors: doorsOf(wing) });
  placeLocal(room.group, room.colliders, c);

  const sign = makeLabel(wing.name, { bg: '#' + wing.color.toString(16).padStart(6, '0'), fg: '#ffffff', scale: 1.3 });
  sign.position.copy(c).add(new THREE.Vector3(0, 3.2, -HALF + 1));
  scene.add(sign);

  const demos = DEMOS.filter((d) => d.wing === wing.id);
  stationLayout(demos.length).forEach((p, i) => {
    const st = buildStation(demos[i], wing);
    const world = c.clone().add(p);
    placeLocal(st.group, st.colliders, world);
    stations.push({ demo: demos[i], wing, pos: world.clone().add(new THREE.Vector3(0, 0, 1.4)), setHighlight: st.setHighlight || (() => {}) });
  });
}

// ---------- player ----------
const avatar = createAvatar();
const player = avatar.object3d;
scene.add(player);
const spawnOf = (id) => center(cellById[id]).add(new THREE.Vector3(0, 0, id === 'lobby' ? 3 : 6.2));
player.position.copy(spawnOf('lobby'));
player.rotation.y = Math.PI / 4; // face the camera (south-east) to say hi

function blocked(x, z) {
  for (const b of colliders) {
    if (x > b.minX - PLAYER_R && x < b.maxX + PLAYER_R && z > b.minZ - PLAYER_R && z < b.maxZ + PLAYER_R) return true;
  }
  return false;
}

function cellOfPos(p) {
  const col = Math.round(p.x / CELL) + 1, row = Math.round(-p.z / CELL);
  return cellAt(col, row);
}

// ---------- UI ----------
let currentCell = null;
const ui = createUI({
  wings: WINGS,
  lobby: LOBBY,
  onTravel: (id) => travel(id),
});

function travel(id) {
  if (!cellById[id]) return;
  ui.transition(() => {
    player.position.copy(spawnOf(id));
    player.rotation.y = Math.PI;
    snapCamera();
  });
}

// ---------- input ----------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (ui.isDemoOpen()) return;
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === 'e' || k === 'enter' || k === ' ') {
    if (nearest) ui.openDemo(nearest.demo);
  }
  const target = cells.find((c) => c.key === e.key);
  if (target) travel(target.id);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

// Isometric screen directions mapped to world (camera sits at +x,+z)
const UP = new THREE.Vector3(-1, 0, -1).normalize();
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const move = new THREE.Vector3();

// ---------- camera ----------
const camTarget = new THREE.Vector3();
function snapCamera() {
  camTarget.copy(player.position);
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);
}
snapCamera();

// ---------- loop ----------
let nearest = null;
const clock = new THREE.Clock();

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);

  move.set(0, 0, 0);
  if (!ui.isDemoOpen()) {
    if (keys.has('w') || keys.has('arrowup')) move.add(UP);
    if (keys.has('s') || keys.has('arrowdown')) move.sub(UP);
    if (keys.has('d') || keys.has('arrowright')) move.add(RIGHT);
    if (keys.has('a') || keys.has('arrowleft')) move.sub(RIGHT);
  }
  const moving = move.lengthSq() > 0;
  if (moving) {
    move.normalize().multiplyScalar(SPEED * dt);
    const nx = player.position.x + move.x, nz = player.position.z + move.z;
    if (!blocked(nx, player.position.z)) player.position.x = nx;
    if (!blocked(player.position.x, nz)) player.position.z = nz;
    const targetYaw = Math.atan2(move.x, move.z);
    let dy = targetYaw - player.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    player.rotation.y += dy * Math.min(1, dt * 14);
  }
  avatar.update(dt, moving);

  // nearest station
  let best = null, bestD = INTERACT_DIST;
  for (const s of stations) {
    const dd = Math.hypot(s.pos.x - player.position.x, s.pos.z - player.position.z);
    if (dd < bestD) { bestD = dd; best = s; }
  }
  if (best !== nearest) {
    nearest?.setHighlight(false);
    best?.setHighlight(true);
    nearest = best;
    ui.showPrompt(best ? best.demo : null);
  }

  const cell = cellOfPos(player.position);
  if (cell && cell !== currentCell) { currentCell = cell; ui.setLocation(cell.id); }

  camTarget.lerp(player.position, 1 - Math.exp(-dt * 6));
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);
  sun.position.copy(camTarget).add(SUN_OFFSET);
  sun.target.position.copy(camTarget);

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

// Test hooks
window.__office = {
  travel, player, stations, colliders,
  teleport: (x, z) => { player.position.set(x, 0, z); snapCamera(); },
  goToStation: (slug) => {
    const s = stations.find((t) => t.demo.slug === slug);
    if (s) { player.position.copy(s.pos); player.rotation.y = Math.PI; snapCamera(); }
  },
};
