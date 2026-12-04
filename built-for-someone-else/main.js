// Built for Someone Else — a workday in an open-plan office, played as a
// neurodivergent worker trying not to tip into sensory overload.
//
// main.js owns the world: layout, furniture, coworkers, sensory sources, the
// overload model, input, camera and screen effects. story.js owns the clock-
// driven script of the day; ui.js owns the HTML overlay; audio.js the sound.
import * as THREE from 'three';
import { PALETTE as P, CHANNELS, REFUGES } from './data.js';
import * as K from './props.js';
import { createAvatar } from './avatar.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createStory } from './story.js';

const { B, C, G: Grp, mat, glow, bake, rng, makeLabel, buildStation } = K;
const PI = Math.PI, HALF_PI = PI / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const TALL = 3.0, MID = 1.4, LOW = 0.45, RW = 1.15;
const PLAYER_R = 0.35;
const SPEED = 4.8;
const REAL_SEC_PER_MIN = 0.75; // 8 hours of office in about 6 minutes

// ====================================================================== renderer
const canvas = document.getElementById('world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(P.night);

const VIEW = 14;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const CAM_OFFSET = new THREE.Vector3(16, 18, 16);
let viewMul = 1;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  const aspect = w / h;
  const view = (aspect < 1 ? VIEW * 1.35 : VIEW) * viewMul;
  camera.left = (-view * aspect) / 2; camera.right = (view * aspect) / 2;
  camera.top = view / 2; camera.bottom = -view / 2;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// Office light: cooler and flatter than the cozy demo office.
scene.add(new THREE.HemisphereLight(0xf1f4ff, 0x5a4a3e, 1.2));
const sun = new THREE.DirectionalLight(0xfff2e0, 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 70 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(-10, 22, 8);

// ====================================================================== rooms
const ROOMS = [
  ...REFUGES.map((r) => ({ ...r, kind: 'refuge' })),
  { id: 'fishbowl', name: 'The Fishbowl', kind: 'glass', minX: -11, maxX: -3, minZ: -14, maxZ: -7 },
  { id: 'kitchen', name: 'Kitchen', kind: 'open', minX: 9, maxX: 20, minZ: -14, maxZ: -6 },
  { id: 'reception', name: 'Reception', kind: 'open', minX: 13, maxX: 20, minZ: 8, maxZ: 14 },
];
const roomById = Object.fromEntries(ROOMS.map((r) => [r.id, r]));
function roomAt(x, z) {
  for (const r of ROOMS) if (x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) return r.id;
  return 'open';
}
const kindOf = (id) => (id === 'all' ? 'all' : roomById[id]?.kind || 'open');
const isRefuge = (id) => kindOf(id) === 'refuge';

// How much of a channel crosses from the source's room to the listener's room.
function occl(listenerRoom, srcRoom, ch) {
  if (srcRoom === 'all') {
    // the stairwell has a heavy fire door: the one place the alarm really fades
    if (listenerRoom === 'stairs') return ch === 'sound' ? 0.16 : 0;
    return isRefuge(listenerRoom) ? (ch === 'sound' ? 0.5 : 0.25) : 1;
  }
  if (listenerRoom === srcRoom) return 1;
  const a = kindOf(listenerRoom), b = kindOf(srcRoom);
  if (a === 'refuge' || b === 'refuge') return ch === 'sound' ? 0.12 : ch === 'smell' ? 0.12 : 0;
  if (a === 'glass' || b === 'glass') return { sound: 0.4, people: 0.35, light: 1, smell: 0.4, temp: 0.8 }[ch] ?? 0.5;
  return 1;
}

// ====================================================================== building
const colliders = [];
const addCollider = (b) => colliders.push(b);
const wallMat = mat(P.wall, { rough: 0.9 });
const trimMat = mat(P.wallTrim, { rough: 0.9 });

function wallBox(x0, x1, z0, z1, h, m = wallMat, trim = trimMat) {
  const w = x1 - x0, d = z1 - z0;
  if (w <= 0.01 || d <= 0.01) return;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  body.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  body.castShadow = body.receiveShadow = true;
  scene.add(body);
  if (trim) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, d + 0.04), trim);
    t.position.set((x0 + x1) / 2, h + 0.06, (z0 + z1) / 2);
    t.castShadow = true;
    scene.add(t);
  }
  addCollider({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
}
const wallZ = (z, x0, x1, h) => wallBox(x0, x1, z - 0.15, z + 0.15, h);
const wallX = (x, z0, z1, h) => wallBox(x - 0.15, x + 0.15, z0, z1, h);

const glassMat = mat(0xbfe3f2, { opacity: 0.28, rough: 0.1 });
const glassFrame = mat(0xd9dde2, { rough: 0.5, metal: 0.2 });
function glassWall(x0, x1, z0, z1, h = 2.3) {
  const w = x1 - x0, d = z1 - z0;
  const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
  pane.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  pane.renderOrder = 2;
  scene.add(pane);
  const g = new THREE.Group();
  B(g, glassFrame, w + 0.06, 0.08, d + 0.06, (x0 + x1) / 2, h, (z0 + z1) / 2);
  B(g, glassFrame, w + 0.06, 0.06, d + 0.06, (x0 + x1) / 2, 0, (z0 + z1) / 2);
  const along = w > d, len = Math.max(w, d), n = Math.max(1, Math.round(len / 1.6));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (along) B(g, glassFrame, 0.06, h, d + 0.06, x0 + w * t, 0, (z0 + z1) / 2);
    else B(g, glassFrame, w + 0.06, h, 0.06, (x0 + x1) / 2, 0, z0 + d * t);
  }
  // frosted "privacy" strip that doesn't give any privacy
  const strip = mat(0xffffff, { opacity: 0.35, rough: 0.6 });
  B(g, strip, along ? w : w + 0.02, 0.35, along ? d + 0.02 : d, (x0 + x1) / 2, 1.0, (z0 + z1) / 2, { cast: false });
  scene.add(bake(g));
  addCollider({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
}

// ---------- floors ----------
const carpetTex = K.canvasTex(32, 32, (g, W, H) => {
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = (x + y) % 2 ? '#a6aeb8' : '#9da6b1';
    g.fillRect(x * 16, y * 16, 16, 16);
  }
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 40; i++) g.fillRect((i * 13) % 32, (i * 7) % 32, 1, 1);
});
carpetTex.wrapS = carpetTex.wrapT = THREE.RepeatWrapping;
carpetTex.repeat.set(20, 14);
{
  const floor = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 28), new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 0.95 }));
  floor.position.set(0, -0.15, 0);
  floor.receiveShadow = true;
  scene.add(floor);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(40.8, 0.8, 28.8), new THREE.MeshStandardMaterial({ color: 0x5e4a3c, roughness: 1 }));
  slab.position.set(0, -0.7, 0);
  slab.receiveShadow = true;
  scene.add(slab);
}
function overlay(x0, x1, z0, z1, color, y = 0.004) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.01, z1 - z0), mat(color, { rough: 0.95 }));
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  m.receiveShadow = true;
  scene.add(m);
}
for (const r of REFUGES) overlay(r.minX, r.maxX, r.minZ, r.maxZ, 0xc79f74);
overlay(9, 20, -14, -6, 0xe9e1d3);
overlay(-11, -3, -14, -7, 0xb9c4b2);
overlay(13, 20, 8, 14, 0xc49b70);

// ---------- walls ----------
wallZ(-14, -20.15, 20.15, TALL);
wallX(-20, -14, 14, TALL);
wallZ(14, -20, 14, LOW);
wallZ(14, 17, 20.15, LOW);
// entrance: a pair of framed glass doors with an exit sign and a doormat.
// You leave with E at the door, not by walking through it.
{
  const g = Grp(scene, 15.5, 0, 14);
  const frame = 0x3d4a6b, H = 1.5; // kept low (like the other camera-side walls) so it never hides you
  B(g, frame, 0.14, H, 0.24, -1.5, 0, 0);            // posts
  B(g, frame, 0.14, H, 0.24, 1.5, 0, 0);
  B(g, frame, 3.14, 0.18, 0.26, 0, H, 0);            // header
  const tint = mat(0x9fd0e6, { opacity: 0.38, rough: 0.1 });
  for (const sx of [-1, 1]) {
    const cx = sx * 0.74;
    B(g, frame, 1.4, 0.1, 0.1, cx, 0, 0);            // bottom rail
    B(g, frame, 1.4, 0.08, 0.1, cx, H - 0.08, 0);    // top rail
    B(g, frame, 0.08, H, 0.1, cx + sx * 0.66, 0, 0); // outer stile
    B(g, frame, 0.08, H, 0.1, cx - sx * 0.66, 0, 0); // meeting stile
    B(g, tint, 1.26, H - 0.18, 0.03, cx, 0.1, 0, { cast: false });
    B(g, 0xc9ccd2, 0.5, 0.06, 0.08, cx, 0.8, -0.09, { metal: 0.6, rough: 0.3 }); // push bar
  }
  // green EXIT sign over the doors, glowing
  B(g, 0x2f9e5a, 0.8, 0.3, 0.06, 0, H + 0.2, -0.05);
  B(g, glow(0xbfffd0), 0.66, 0.18, 0.02, 0, H + 0.26, -0.09, { cast: false });
  // doormat inside
  B(g, 0x5d5262, 2.6, 0.03, 1.0, 0, 0, -0.75, { cast: false });
  B(g, 0x8a7d86, 2.3, 0.035, 0.75, 0, 0, -0.75, { cast: false });
  bake(g);
  addCollider({ minX: 14, maxX: 17, minZ: 13.88, maxZ: 14.12 });
  const exitLbl = makeLabel('Exit', { bg: '#2f9e5a', fg: '#fff3dc', scale: 0.7 });
  exitLbl.position.set(15.5, 3.1, 13.9);
  scene.add(exitLbl);
}
wallX(20, -14, 14, LOW);
// refuge block along the west wall: three small rooms, solid between them
wallX(-14, -14, -11, RW); wallX(-14, -9.2, -1, RW); wallX(-14, 0.8, 10.2, RW); wallX(-14, 12, 14, RW);
wallBox(-20, -14.15, -7, -3, RW);
wallBox(-20, -14.15, 3, 8, RW);
// glass meeting room
glassWall(-11.06, -10.94, -14, -7);
glassWall(-11, -5.6, -7.06, -6.94);
glassWall(-3.8, -3, -7.06, -6.94);
glassWall(-3.06, -2.94, -14, -7);
// kitchen half wall
wallX(9, -14, -10, MID);

// ====================================================================== furniture
const deco = new THREE.Group();
scene.add(deco);
const r0 = rng(20261204);

// place a prop built around its own origin; footprint [w,d] becomes a collider
function at(x, z, ry, fn, ...args) {
  const g = Grp(deco, x, 0, z, ry);
  const fp = fn(g, ...args);
  if (fp && fp[2] !== false) {
    const swap = Math.abs(Math.round(ry / HALF_PI)) % 2 === 1;
    const hw = (swap ? fp[1] : fp[0]) / 2, hd = (swap ? fp[0] : fp[1]) / 2;
    addCollider({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });
  }
  return g;
}
const solid = (x0, x1, z0, z1) => addCollider({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });

// ---------- desks ----------
const ROWS = [-4.5, 0, 4.5, 9];
const COLS = [-8.5, -5.1, -1.7, 1.7, 5.1, 8.5];
const desks = [];
const FREE = { '0,5': 'A', '2,5': 'B' };
const BOOKED = new Set(['0,2', '1,4', '2,1', '3,0', '3,3', '1,0', '3,5']);
ROWS.forEach((z, ri) => COLS.forEach((x, ci) => {
  const id = `${ri},${ci}`;
  const free = FREE[id];
  const st = buildStation({ slug: 'desk-' + id, label: free ? 'Free desk' : null, chairFront: true }, { color: free ? 0x4fa36b : [0x5b8def, 0x9a6bd1, 0xe2803f, 0xd1a531][ri] });
  st.group.position.set(x, 0, z);
  scene.add(st.group);
  for (const b of st.colliders) addCollider({ minX: b.minX + x, maxX: b.maxX + x, minZ: b.minZ + z, maxZ: b.maxZ + z });
  const d = { id, x, z, ri, ci, free: !!free, freeKey: free, booked: BOOKED.has(id), st,
    seat: new THREE.Vector3(x + st.chair.x, 0, z + st.chair.z), seatRy: st.chair.ry, approach: new THREE.Vector3(x, 0, z + 1.45) };
  if (d.booked) { // little "booked" tent card on the keyboard
    const g = Grp(scene, x + 0.25, 0.78, z + 0.32, -0.3);
    B(g, 0xffffff, 0.3, 0.16, 0.02, 0, 0, 0, { rx: -0.35 });
    B(g, 0xd23b3b, 0.3, 0.04, 0.025, 0, 0.1, 0.02, { rx: -0.35, cast: false });
    bake(g);
  }
  desks.push(d);
}));
const deskAt = (id) => desks.find((d) => d.id === id);

// ---------- fluorescent fixtures ----------
const fixtureMats = [];
function fixture(x, z, { flicker = false } = {}) {
  const g = Grp(scene, x, 0, z);
  const panel = flicker ? new THREE.MeshBasicMaterial({ color: 0xf2f8ff, toneMapped: false }) : glow(0xf2f8ff);
  B(g, 0xd9dde2, 2.3, 0.07, 0.44, 0, 2.86, 0, { cast: false });
  B(g, panel, 2.1, 0.02, 0.3, 0, 2.84, 0, { cast: false, keep: flicker });
  const poolMat = new THREE.MeshBasicMaterial({ color: 0xdfefff, transparent: true, opacity: 0.07, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.9), poolMat);
  pool.rotation.x = -HALF_PI; pool.position.set(0, 0.012, 0.25);
  g.add(pool);
  if (!flicker) bake(g);
  fixtureMats.push({ panel, poolMat, flicker, x, z });
  return { panel, poolMat };
}
for (const z of ROWS) for (const x of [-6.8, 0, 6.8]) {
  if (z === ROWS[0] && x === 6.8) continue;
  fixture(x, z + 0.6);
}
const flickerFx = fixture(7.6, ROWS[0] + 0.6, { flicker: true });
const flickerLight = new THREE.PointLight(0xe4f0ff, 6, 6, 1.6);
flickerLight.position.set(8.5, 2.5, ROWS[0] + 0.8);
scene.add(flickerLight);

// ---------- windows + sunbeams (north wall) ----------
const beams = [];
for (const x of [-0.8, 3, 6.8]) {
  const g = Grp(deco, x, 0, -13.85);
  K.windowUnit(g, r0, { w: 1.8, h: 1.5, y0: 0.95, curtain: 0x9fb48f });
  const bm = new THREE.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 6.2), bm);
  beam.rotation.x = -HALF_PI; beam.rotation.z = 0.35;
  beam.position.set(x + 1.1, 0.015, -10.4);
  scene.add(beam);
  beams.push(bm);
}

// ---------- refuges ----------
function warmLight(x, z, y = 2.0, intensity = 5) {
  const l = new THREE.PointLight(0xffc27a, intensity, 7, 1.5);
  l.position.set(x, y, z);
  scene.add(l);
  return l;
}
{ // stairwell: steps up along the north wall, a handrail, an exit sign
  const g = Grp(deco, 0, 0, 0);
  for (let i = 0; i < 7; i++) {
    const x = -15.6 - i * 0.58;
    B(g, i % 2 ? 0xbfb3a3 : 0xc9bdac, 0.58, 0.22 * (i + 1), 2.2, x, 0, -12.8);
    B(g, 0xe0a45a, 0.58, 0.03, 0.08, x, 0.22 * (i + 1), -11.72, { cast: false });
  }
  B(g, 0xc9bdac, 1.6, 1.54, 2.2, -19.2, 0, -12.8);
  B(g, 0x8a6141, 4.4, 0.06, 0.06, -17.4, 1.15, -11.6, { rz: -0.27 });
  for (let i = 0; i < 4; i++) B(g, P.ink, 0.04, 0.9, 0.04, -15.6 - i * 1.3, 0.25 + i * 0.32, -11.6);
  B(g, 0x2f9e5a, 0.6, 0.24, 0.05, -17, 2.4, -13.95);
  B(g, glow(0xbfffd0), 0.5, 0.15, 0.02, -17, 2.44, -13.9, { cast: false });
  bake(g);
  solid(-20, -15.3, -14, -11.7);
  at(-14.9, -7.7, 0, K.smallPlant, r0, P.cream);
  warmLight(-16.5, -9.5, 2.2, 6);
}
{ // accessible toilet
  const g = Grp(deco, 0, 0, 0);
  C(g, 0xffffff, 0.24, 0.2, 0.42, -19.45, 0, -1.9, 10);
  B(g, 0xffffff, 0.44, 0.06, 0.5, -19.45, 0.42, -1.9);
  B(g, 0xf3f0ea, 0.24, 0.5, 0.5, -19.78, 0.42, -1.9);
  B(g, 0x8d8f98, 0.04, 0.04, 0.9, -19.82, 0.85, -1.0, { metal: 0.5 });
  B(g, 0xffffff, 0.5, 0.18, 0.42, -19.6, 0.8, 1.4);
  C(g, 0x8d8f98, 0.03, 0.03, 0.15, -19.7, 0.98, 1.4, 6);
  B(g, mat(0xcfe7f0, { rough: 0.15 }), 0.03, 0.7, 0.55, -19.82, 1.3, 1.4, { cast: false });
  // extractor fan
  C(g, 0xe9e4da, 0.22, 0.22, 0.05, -19.82, 2.3, 0, 10, { rz: HALF_PI });
  for (let i = 0; i < 3; i++) B(g, 0x8d8f98, 0.06, 0.03, 0.3, -19.78, 2.18 + i * 0.1, 0, { cast: false });
  bake(g);
  solid(-20, -19, -2.4, -1.4);
  solid(-20, -19.3, 1.1, 1.7);
  warmLight(-17, 0, 2.2, 4);
}
{ // supply closet
  const g1 = Grp(deco, -19.6, 0, 10.6, HALF_PI);
  K.bookshelf(g1, r0, { w: 2.4, h: 2.0, d: 0.55, wood: 0x8d8f98, accent: 0xffffff });
  solid(-20, -19.2, 9.3, 11.9);
  at(-18.6, 13.3, 0, K.crate, r0, { s: 0.6, stamp: 0xffffff });
  at(-17.9, 13.4, 0.2, K.crate, r0, { s: 0.5, wood: 0xe8e0cc, stamp: 0x5b8def });
  const g2 = Grp(deco, -18.6, 0.6, 13.3, 0.4); K.crate(g2, r0, { s: 0.45, wood: 0xf0ead9 });
  for (let i = 0; i < 4; i++) { // stacked spare chairs
    const c = Grp(deco, -15.2, i * 0.18, 13.2, 0.1 * i);
    B(c, 0xc9714f, 0.5, 0.06, 0.5, 0, 0.45, 0); B(c, 0xc9714f, 0.5, 0.4, 0.06, 0, 0.5, -0.22);
    for (const [a, b] of [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]]) B(c, P.ink, 0.04, 0.45, 0.04, a, 0, b);
  }
  solid(-15.5, -14.9, 12.9, 13.5);
  C(deco, 0xf7d046, 0.2, 0.17, 0.32, -19.4, 0, 8.6, 8);
  warmLight(-17, 11, 2.0, 4.5);
}
// labels over the refuge doors
const signs = [];
function sign(text, x, y, z, bg = '#2b2530', scale = 0.62) {
  const s = makeLabel(text, { bg, fg: '#fff3dc', scale });
  s.position.set(x, y, z);
  scene.add(s);
  signs.push(s);
  return s;
}
sign('Stairs', -13.6, 2.0, -10.1);
sign('Toilet', -13.6, 2.0, -0.1);
sign('Supplies', -13.6, 2.0, 11.1);

// ---------- open plan extras ----------
at(-13.45, 5.6, HALF_PI, K.waterCooler);
at(-12.5, -13.6, 0, K.bookshelf, r0, { w: 1.6, h: 1.8 });
at(-10.4, 13.2, 0, K.bigPlant, r0, { kind: 'snake' });
at(10.6, -5.2, 0, K.bigPlant, r0, { kind: 'bush', s: 0.9 });
at(-2.2, -13.4, 0, K.bigPlant, r0, { kind: 'tree', s: 0.9 });
at(10.6, 12.9, 0, K.bigPlant, r0, { kind: 'bush' });
// printer station (west of the east corridor)
const printerPos = new THREE.Vector3(12.9, 0, 3.4);
{
  const g = at(printerPos.x, printerPos.z, -HALF_PI, K.lowCabinet, r0, { w: 1.5, h: 0.75, d: 0.55, wood: 0xd9d4c8, doors: 2 });
  K.printer(g, 0.75);
  K.paperStack(g, r0, 0.5, 0.75, 0);
}
// AC unit on the east wall
const acPos = new THREE.Vector3(19.6, 2.2, 2.2);
{
  const g = Grp(deco, 19.75, 0, 2.2);
  B(g, 0xf3f0ea, 0.36, 0.5, 1.8, -0.1, 2.0, 0);
  for (let i = 0; i < 6; i++) B(g, 0xc9ccd2, 0.04, 0.03, 1.6, -0.3, 2.05 + i * 0.05, 0, { cast: false });
  B(g, glow(0x8ff0a4), 0.02, 0.04, 0.04, -0.29, 2.4, 0.75, { cast: false });
}
// reception
at(16.5, 9.6, 0, K.receptionDesk, r0, 0xe0a45a, { w: 3.6 });
at(19.2, 12.4, -HALF_PI, K.bench, r0, { w: 1.8, cushion: 0x9fb48f });
sign('Reception', 16.5, 3.0, 8.4, '#e0a45a', 0.8);

// kitchen
const fridgePos = new THREE.Vector3(19.1, 0, -13.35);
const microPos = new THREE.Vector3(16.3, 1.0, -13.5);
{
  at(12.2, -13.55, 0, K.coffeeBar, r0, { w: 3.2 });
  const counter = at(16.4, -13.65, 0, K.lowCabinet, r0, { w: 2.8, h: 0.95, d: 0.62, wood: 0xe8e0cc, doors: 4 });
  // microwave + sink
  B(counter, 0xf3f0ea, 0.62, 0.36, 0.42, -0.1, 1.0, 0.0);
  B(counter, P.ink, 0.36, 0.26, 0.02, -0.18, 1.05, 0.21, { cast: false });
  B(counter, 0x8d8f98, 0.12, 0.26, 0.02, 0.12, 1.05, 0.21, { cast: false });
  B(counter, 0xc9ccd2, 0.7, 0.04, 0.42, 0.85, 0.96, 0.0, { metal: 0.4 });
  B(counter, 0x8d8f98, 0.05, 0.3, 0.05, 0.85, 1.0, -0.15, { metal: 0.5 });
  // fridge
  const fr = at(fridgePos.x, fridgePos.z, 0, (p) => {
    B(p, 0xe9e4da, 0.95, 2.05, 0.75, 0, 0, 0);
    B(p, 0xd9d4c8, 0.9, 0.02, 0.02, 0, 1.3, 0.38, { cast: false });
    B(p, 0x8d8f98, 0.04, 0.5, 0.05, -0.38, 1.4, 0.4);
    B(p, 0x8d8f98, 0.04, 0.4, 0.05, -0.38, 0.7, 0.4);
    for (let i = 0; i < 4; i++) B(p, [0xfde68a, 0xfca5a5, 0xa7f3d0, 0xbfdbfe][i], 0.14, 0.14, 0.01, 0.1 + (i % 2) * 0.18, 1.5 - Math.floor(i / 2) * 0.22, 0.38, { cast: false, rz: (i - 1.5) * 0.15 });
    return [0.95, 0.75];
  });
  void fr;
  // table + stools
  at(14.5, -9.6, 0, (p) => {
    B(p, P.woodLight, 2.6, 0.07, 1.2, 0, 0.73, 0);
    for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.woodDark, 0.07, 0.73, 0.07, sx * 1.15, 0, sz * 0.5);
    return [2.6, 1.2];
  });
  for (const [x, z] of [[13.4, -10.7], [14.5, -10.7], [15.6, -10.7], [13.4, -8.5], [14.5, -8.5], [15.6, -8.5]]) {
    const s = Grp(deco, x, 0, z);
    C(s, P.terracotta, 0.2, 0.2, 0.06, 0, 0.48, 0, 10);
    C(s, P.ink, 0.03, 0.03, 0.48, 0, 0, 0, 6);
    C(s, P.ink, 0.16, 0.16, 0.03, 0, 0, 0, 8);
  }
  at(10.0, -13.4, 0, K.smallPlant, r0, P.cream);
  sign('Kitchen', 14.5, 3.0, -6.6, '#7a8f6a', 0.8);
}
// fishbowl meeting room
{
  at(-7, -10.6, 0, (p) => {
    B(p, 0xf3f0ea, 3.4, 0.07, 1.4, 0, 0.73, 0);
    B(p, P.ink, 0.12, 0.73, 0.12, -1.2, 0, 0); B(p, P.ink, 0.12, 0.73, 0.12, 1.2, 0, 0);
    B(p, P.ink, 0.3, 0.06, 0.2, 0, 0.8, 0); // conference phone
    return [3.4, 1.4];
  });
  const g = Grp(deco, -7, 0, -13.85);
  K.projectorScreen(g, r0, 0x5b8def, { w: 3.2, h: 1.7, y0: 0.9 });
  at(-10.3, -7.7, 0, K.smallPlant, r0, P.cream);
  sign('The Fishbowl', -7, 2.95, -7.0, '#5b8def', 0.8);
}
bake(deco);

// birthday cake (shown during the party)
const cake = Grp(scene, 14.5, 0.8, -9.6);
{
  C(cake, 0xfaf4e6, 0.32, 0.32, 0.18, 0, 0, 0, 12);
  C(cake, 0xf28fa0, 0.33, 0.33, 0.04, 0, 0.18, 0, 12);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    B(cake, 0x9fc5e0, 0.03, 0.12, 0.03, Math.cos(a) * 0.18, 0.2, Math.sin(a) * 0.18);
    B(cake, glow(0xffd27a), 0.04, 0.05, 0.04, Math.cos(a) * 0.18, 0.33, Math.sin(a) * 0.18, { cast: false });
  }
  cake.visible = false;
}

// ====================================================================== navigation grid (coworkers)
const NAV = { res: 0.5, x0: -20, z0: -14, w: 80, h: 56, grid: null };
function buildNav() {
  const { res, x0, z0, w, h } = NAV;
  NAV.grid = new Uint8Array(w * h);
  const inf = 0.32;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * res, z = z0 + (j + 0.5) * res;
    let b = 0;
    for (const c of colliders) if (x > c.minX - inf && x < c.maxX + inf && z > c.minZ - inf && z < c.maxZ + inf) { b = 1; break; }
    NAV.grid[j * w + i] = b;
  }
}
function navPath(from, to) {
  const { res, x0, z0, w, h, grid } = NAV;
  const ci = (x) => clamp(Math.floor((x - x0) / res), 0, w - 1);
  const cj = (z) => clamp(Math.floor((z - z0) / res), 0, h - 1);
  const nearestFree = (i, j) => {
    if (!grid[j * w + i]) return [i, j];
    for (let r = 1; r < 6; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < w && b < h && !grid[b * w + a]) return [a, b];
    }
    return [i, j];
  };
  const [si, sj] = nearestFree(ci(from.x), cj(from.z));
  const [ti, tj] = nearestFree(ci(to.x), cj(to.z));
  const prev = new Int32Array(w * h).fill(-1);
  const start = sj * w + si, goal = tj * w + ti;
  const q = [start]; prev[start] = start;
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (q.length) {
    const cur = q.shift();
    if (cur === goal) break;
    const i = cur % w, j = (cur / w) | 0;
    for (const [di, dj] of N8) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= w || b >= h) continue;
      const n = b * w + a;
      if (grid[n] || prev[n] !== -1) continue;
      if (di && dj && (grid[j * w + a] || grid[b * w + i])) continue;
      prev[n] = cur; q.push(n);
    }
  }
  if (prev[goal] === -1) return [to.clone()];
  const pts = [];
  for (let c = goal; c !== start; c = prev[c]) pts.push(new THREE.Vector3(x0 + ((c % w) + 0.5) * res, 0, z0 + (((c / w) | 0) + 0.5) * res));
  pts.reverse();
  // thin the path: keep every 3rd point and the end
  const out = pts.filter((_, k) => k % 3 === 2 || k === pts.length - 1);
  return out;
}

// ====================================================================== people
const LOOKS = {
  skin: [0xdfa983, 0xc68863, 0x8d5a3b, 0xf0c8a8, 0x6b4430, 0xe6b48f],
  hair: [0x2a1d16, 0x4a3122, 0x8a5a2f, 0xd9b26a, 0x1a1414, 0x9a3b2a, 0x6e6e6e],
  shirt: [0x2e3a52, 0xf3f0ea, 0x8d8f98, 0xd0648a, 0x5b8def, 0x9a6bd1, 0x4f8f8a, 0xe2803f, 0x3d4a6b, 0xc9714f],
  pants: [0x2e3a52, 0x3d3430, 0x5d5262, 0x7a6a58],
  style: ['short', 'messy', 'bald', 'cap', 'short'],
};
const npcs = [];
let npcSeed = rng(77);
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
function makeNPC({ name = '', x, z, ry = 0, sit = false, typing = false, group = 'desk', look = {}, visible = true }) {
  const r = npcSeed;
  const av = createAvatar({
    skin: pick(r, LOOKS.skin), hair: pick(r, LOOKS.hair), shirt: pick(r, LOOKS.shirt), pants: pick(r, LOOKS.pants),
    hairStyle: pick(r, LOOKS.style), glasses: r() < 0.3, mug: !sit && r() < 0.4, mugColor: pick(r, [0xd9534a, 0xf3f0ea, 0x9fb48f]),
    capColor: pick(r, [0x2f8f86, 0xd23b3b, 0x2e3a52]), ...look,
  });
  av.object3d.position.set(x, 0, z);
  av.object3d.rotation.y = ry;
  av.object3d.visible = visible;
  scene.add(av.object3d);
  const n = { name, av, obj: av.object3d, sit, typing, talk: false, group, path: null, speed: 3.0, onArrive: null, home: new THREE.Vector3(x, 0, z), homeRy: ry, voice: null, room: roomAt(x, z) };
  npcs.push(n);
  return n;
}
const headPos = (o, h = 1.7) => () => new THREE.Vector3(o.position.x, o.position.y + h, o.position.z);

// seated coworkers
const deskNPC = {};
for (const d of desks) {
  if (d.free || d.booked) continue;
  const n = makeNPC({ name: 'desk ' + d.id, x: d.seat.x, z: d.seat.z, ry: d.seatRy, sit: true, typing: true });
  deskNPC[d.id] = n;
  d.npc = n;
}
const dana = deskNPC['0,0']; dana.name = 'Dana';
const rob = deskNPC['2,4']; rob.name = 'Rob'; rob.typing = false;
const sam = deskNPC['1,2']; sam.name = 'Sam';
// chatting pair by the water cooler, pair in the kitchen, receptionist
const coolerPair = [
  makeNPC({ x: -12.4, z: 4.9, ry: 2.2, group: 'cooler' }),
  makeNPC({ x: -12.0, z: 6.3, ry: PI + 0.5, group: 'cooler' }),
];
const kitchenPair = [
  makeNPC({ x: 12.8, z: -12.2, ry: 0.6, group: 'kitchen' }),
  makeNPC({ x: 13.7, z: -11.4, ry: PI + 0.9, group: 'kitchen' }),
];
const receptionist = makeNPC({ name: 'Reception', x: 16.7, z: 8.7, ry: 0, group: 'reception' });
// meeting attendees (appear for the sync)
const meeting = [
  [-8.6, -11.6, 0.3], [-7.0, -11.7, 0], [-5.4, -11.6, -0.3], [-8.6, -9.5, PI - 0.3], [-5.4, -9.5, PI + 0.3],
].map(([x, z, ry]) => makeNPC({ x, z, ry, group: 'meeting', visible: false }));
const manager = meeting[1]; manager.name = 'Priya (manager)';
// birthday crowd
const party = [
  [13.1, -11.1, 0.4], [14.5, -11.2, 0], [15.9, -11.1, -0.4], [12.6, -9.6, HALF_PI], [16.4, -9.6, -HALF_PI], [13.4, -8.0, PI - 0.4], [15.6, -8.0, PI + 0.4],
].map(([x, z, ry]) => makeNPC({ x, z, ry, group: 'party', visible: false }));

function setGroupVisible(group, on) {
  for (const n of npcs) if (n.group === group) n.obj.visible = on;
}

// ====================================================================== player
const avatar = createAvatar({ skin: 0xe6b48f, hair: 0x3a2a1e, shirt: 0x6f9a8b, pants: 0x3d3430, shoes: 0xf3efe6, hairStyle: 'messy', glasses: true, mug: false, phonesCup: 0xe0a45a });
const player = avatar.object3d;
scene.add(player);
player.position.set(15.5, 0, 12.9);
player.rotation.y = PI;

function blocked(x, z) {
  for (const b of colliders) if (x > b.minX - PLAYER_R && x < b.maxX + PLAYER_R && z > b.minZ - PLAYER_R && z < b.maxZ + PLAYER_R) return true;
  return false;
}

// ====================================================================== audio + sensory sources
const audio = createAudio();
audio.setOcclusion((l, s) => occl(l, s, 'sound'));

// A source can be felt on any channel and (optionally) heard.
const sources = {};
function source(id, { x, z, radius = 6, room = null, ch = {}, level = 1, sound = null }) {
  const s = { id, x, z, radius, room: room || roomAt(x, z), ch, level, voice: null, gens: [] };
  if (sound) {
    s.voice = new audio.Spatial({ x, z, radius: sound.radius ?? radius * 1.4, base: sound.base ?? 0.5, room: s.room, far: sound.far ?? 0.12 });
    s.voice.level = level;
  }
  sources[id] = s;
  return s;
}
function setLevel(id, v) { const s = sources[id]; if (!s) return; s.level = v; if (s.voice) s.voice.level = v; }

// baseline office: hum and overhead fluorescents everywhere outside the refuges
source('hum', { x: 0, z: 0, radius: 999, room: 'open', ch: { sound: 0.14 } });
source('fluoro', { x: 0, z: 0, radius: 999, room: 'open', ch: { light: 0.2 } });
// keyboards, one cluster per row
ROWS.forEach((z, i) => {
  const s = source('keys' + i, { x: 0, z, radius: 7, ch: { sound: 0.16 }, sound: { base: 0.28, radius: 11 } });
  s.gens.push(audio.keyboard(s.voice, { rate: 9 }));
  const s2 = source('keysb' + i, { x: 6, z, radius: 6, ch: { sound: 0.06 }, sound: { base: 0.18, radius: 8 } });
  s2.gens.push(audio.keyboard(s2.voice, { rate: 6 }));
});
// flickering, buzzing light over free desk A
{
  const s = source('flicker', { x: 8.3, z: ROWS[0] + 0.7, radius: 3.6, ch: { light: 0.95, sound: 0.15 }, sound: { base: 0.22, radius: 5, far: 0 } });
  if (s.voice.in) {
    const ctx = audio.ctx;
    for (const [f, v] of [[100, 0.25], [200, 0.12], [3800, 0.008]]) {
      const o = ctx.createOscillator(); o.type = f > 1000 ? 'sine' : 'sawtooth'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = v;
      o.connect(g).connect(s.voice.in); o.start();
    }
  }
}
// window glare (morning sun)
source('glare', { x: 3, z: -11.5, radius: 7, ch: { light: 0.5 } });
// conversations
function talker(id, n, opts = {}) {
  const s = source(id, { x: n.obj.position.x, z: n.obj.position.z, radius: opts.radius ?? 6, ch: { sound: opts.sound ?? 0.3, people: opts.people ?? 0.15 }, sound: { base: opts.base ?? 0.4, radius: opts.hear ?? 10 } });
  const v = audio.babble(s.voice, { pitch: opts.pitch ?? (110 + Math.random() * 120), rate: opts.rate ?? 6 });
  s.gens.push(v);
  s.npc = n; n.voice = v; n.source = s;
  return s;
}
talker('cooler', coolerPair[0], { pitch: 120 });
talker('cooler2', coolerPair[1], { pitch: 210, sound: 0.15, people: 0.05 });
talker('kitchenTalk', kitchenPair[0], { pitch: 190 });
talker('kitchenTalk2', kitchenPair[1], { pitch: 130, sound: 0.15, people: 0.05 });
talker('reception', receptionist, { pitch: 220, sound: 0.15, base: 0.25 });
talker('rob', rob, { pitch: 105, sound: 0.75, people: 0.1, radius: 9, base: 0.85, hear: 16, rate: 5 });
talker('sam', sam, { pitch: 175, sound: 0.35, people: 0.2, radius: 4, base: 0.6 });
talker('manager', manager, { pitch: 190, sound: 0.45, people: 0.35, radius: 5, base: 0.55 });
talker('meeting2', meeting[3], { pitch: 120, sound: 0.35, people: 0.3, radius: 5, base: 0.5 });
talker('party', party[1], { pitch: 200, sound: 0.5, people: 0.6, radius: 7, base: 0.6, hear: 14 });
talker('party2', party[5], { pitch: 125, sound: 0.4, people: 0.4, radius: 7, base: 0.55, hear: 14 });
for (const id of ['rob', 'sam', 'manager', 'meeting2', 'party', 'party2']) setLevel(id, 0);
// machines
source('printer', { x: printerPos.x, z: printerPos.z, radius: 7, ch: { sound: 0.65 }, level: 0, sound: { base: 0.7, radius: 12 } });
source('grinder', { x: 11.3, z: -13.4, radius: 8, ch: { sound: 0.8 }, level: 0, sound: { base: 0.8, radius: 14 } });
source('micro', { x: microPos.x, z: microPos.z, radius: 6, ch: { sound: 0.25 }, level: 0, sound: { base: 0.5, radius: 9 } });
source('fish', { x: 15.5, z: -12, radius: 11, ch: { smell: 0.95 }, level: 0 });
source('ac', { x: 18.6, z: acPos.z, radius: 11, ch: { temp: 0.75, sound: 0.12 }, level: 0, sound: { base: 0.3, radius: 10 } });
// the whole floor is a little cold all day, and colder everywhere once the A/C kicks in
source('chill', { x: 0, z: 0, radius: 999, room: 'open', ch: { temp: 0.08 }, level: 1 });
source('acAll', { x: 0, z: 0, radius: 999, room: 'open', ch: { temp: 0.22 }, level: 0 });
if (sources.ac.voice.in) audio.loopNoise(sources.ac.voice.in, audio.WHITE, [{ type: 'lowpass', f: 700 }, { type: 'highpass', f: 120 }], 0.5);
source('myDesk', { x: 0, z: 0, radius: 2, ch: { sound: 0.3, people: 0.25 }, level: 0, sound: { base: 0.6, radius: 6 } });
source('alarm', { x: 0, z: 0, radius: 999, room: 'all', ch: { sound: 2.1, light: 0.6 }, level: 0, sound: { base: 0.85, radius: 999, far: 1 } });
source('pa', { x: 0, z: 0, radius: 999, room: 'all', ch: {}, level: 1, sound: { base: 0.55, radius: 999, far: 1 } });
source('door', { x: 15.5, z: 13.7, radius: 4, ch: {}, level: 1, sound: { base: 0.5, radius: 10 } });
source('cologne', { x: 0, z: 0, radius: 2.6, ch: { smell: 0.6 }, level: 1 });
source('refugeFan', { x: -19.6, z: 0, radius: 6, room: 'toilet', ch: { sound: 0.1 }, sound: { base: 0.18, radius: 6, far: 0 } });
if (sources.refugeFan.voice.in) audio.loopNoise(sources.refugeFan.voice.in, audio.WHITE, [{ type: 'bandpass', f: 380, q: 0.8 }], 0.6);

// ====================================================================== state
const S = {
  started: false, paused: false, calm: false, ended: false, volume: 0.85,
  clock: 8 * 60 + 52, load: 6, energy: 100,
  exp: Object.fromEntries(CHANNELS.map((c) => [c.id, 0])),
  spikes: [],
  headphones: false, stim: false, masking: false,
  seated: null, myDesk: null, room: 'open',
  shutdown: false, shutdowns: 0, refugeMin: 0, maskMin: 0, stimSecs: 0,
  report: 0, reportAfterFive: 0,
  hasLunch: false, ate: false, frozen: false,
};
const spike = (ch, amt) => S.spikes.push({ ch, amt });

// ====================================================================== ui
const ui = createUI({
  onStart: (calm) => startGame(calm),
  onResume: () => setPaused(false),
  onCalm: (v) => { S.calm = v; },
  onVolume: (v) => { S.volume = v; audio.setMasterVolume(v); },
  onObjective: () => audio.chime(),
});

const _v = new THREE.Vector3();
function project(p) {
  _v.copy(p).project(camera);
  if (_v.z > 1) return null;
  return { x: (_v.x * 0.5 + 0.5) * window.innerWidth, y: (-_v.y * 0.5 + 0.5) * window.innerHeight };
}

// ====================================================================== interactions
const interactables = [];
function interact(def) { interactables.push(def); return def; }
for (const d of desks) if (d.free) {
  interact({
    pos: d.approach, r: 1.5,
    label: () => (S.seated ? null : S.myDesk === d ? 'Sit back down' : S.myDesk ? 'Move to this desk' : 'Sit at this desk'),
    act: () => sitAt(d),
  });
}
interact({ pos: new THREE.Vector3(fridgePos.x - 0.2, 0, fridgePos.z + 1.2), r: 1.6, label: () => (story.lunchOpen() && !S.hasLunch ? 'Take your lunch from the fridge' : null), act: () => story.takeLunch() });
interact({ pos: new THREE.Vector3(15.5, 0, 13.2), r: 1.8, label: () => (story.canLeave() ? 'Go home' : 'Leave early?'), act: () => story.tryLeave() });

// marks the desk you picked, so you can find it again after you get up
const myDeskLabel = makeLabel('Your desk', { bg: '#e0a45a', fg: '#2b2530', scale: 0.8, accent: '#fff3dc' });
myDeskLabel.visible = false;
scene.add(myDeskLabel);

function sitAt(d) {
  if (S.myDesk !== d) {
    // moving desks: the old one is free again
    if (S.myDesk) S.myDesk.st.group.traverse((o) => { if (o.isSprite) o.visible = true; });
    S.myDesk = d;
    // it's yours now, not "free": drop its label, floor marker and arrow
    d.st.group.traverse((o) => { if (o.isSprite || (o.isGroup && o.userData.keep)) o.visible = false; });
    myDeskLabel.position.set(d.x, 2.45, d.z);
    story.onPickDesk(d);
  }
  S.seated = d;
  player.position.copy(d.seat);
  player.rotation.y = d.seatRy;
  setLevel('myDesk', 1);
  sources.myDesk.x = d.x; sources.myDesk.z = d.z; sources.myDesk.room = 'open';
  if (sources.myDesk.voice) sources.myDesk.voice.setPos(d.x, d.z);
  audio.sfx.chairScrape(sources.myDesk.voice);
  for (const x of desks) x.st.setHighlight(false);
}
function standUp() {
  if (!S.seated) return;
  const d = S.seated;
  S.seated = null;
  player.position.copy(d.approach);
  player.rotation.y = 0;
}

// ====================================================================== input
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (!S.started || S.ended) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { setPaused(!S.paused); return; }
  if (S.paused || ui.isDialogOpen()) return;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  if (S.shutdown || S.frozen) return;
  if ((k === 'e' || k === 'enter' || k === ' ') && !e.repeat) {
    if (nearest) nearest.act();
  }
  if (k === 'h' && !e.repeat) {
    S.headphones = !S.headphones;
    story.onHeadphones(S.headphones);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

const UP = new THREE.Vector3(-1, 0, -1).normalize();
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const move = new THREE.Vector3();

function setPaused(p) {
  if (S.ended) return;
  S.paused = p;
  keys.clear();
  if (p) { ui.showPause({ volume: S.volume, calm: S.calm }); audio.ctx?.suspend(); }
  else { ui.closeScreen(); audio.ctx?.resume(); canvas.focus(); }
}

// ====================================================================== effects: rings, smell, cold
const ringGeo = new THREE.RingGeometry(0.92, 1, 40);
const rings = [];
function ring(x, z, color, maxR = 4, life = 1.4) {
  let r = rings.find((q) => !q.mesh.visible);
  if (!r) {
    if (rings.length > 60) return;
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    m.rotation.x = -HALF_PI;
    scene.add(m);
    r = { mesh: m };
    rings.push(r);
  }
  r.mesh.material.color.set(color);
  r.mesh.position.set(x, 0.03, z);
  r.mesh.visible = true;
  Object.assign(r, { t: 0, life, maxR });
}
function updateRings(dt) {
  for (const r of rings) {
    if (!r.mesh.visible) continue;
    r.t += dt / r.life;
    if (r.t >= 1) { r.mesh.visible = false; continue; }
    const s = 0.3 + r.t * r.maxR;
    r.mesh.scale.set(s, s, 1);
    r.mesh.material.opacity = (1 - r.t) * 0.55;
  }
}
const parts = [];
const partGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
function particle(kind, x, y, z) {
  let p = parts.find((q) => !q.mesh.visible && q.kind === kind);
  if (!p) {
    if (parts.length > 120) return;
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: kind === 'smell' ? 0x9fd46a : 0xbfe3ff, transparent: true, depthWrite: false, toneMapped: false }));
    scene.add(m);
    p = { mesh: m, kind };
    parts.push(p);
  }
  p.mesh.position.set(x, y, z);
  p.mesh.visible = true;
  Object.assign(p, { t: 0, x0: x, z0: z, ph: Math.random() * 6 });
}
function updateParticles(dt) {
  for (const p of parts) {
    if (!p.mesh.visible) continue;
    p.t += dt;
    const m = p.mesh;
    if (p.kind === 'smell') {
      if (p.t > 4) { m.visible = false; continue; }
      m.position.y += dt * 0.35;
      m.position.x = p.x0 - p.t * 0.9 + Math.sin(p.t * 3 + p.ph) * 0.25;
      m.position.z = p.z0 + p.t * 0.9;
      m.material.opacity = Math.sin((p.t / 4) * PI) * 0.75;
    } else {
      if (p.t > 3) { m.visible = false; continue; }
      m.position.x -= dt * 2.4;
      m.position.y -= dt * 0.5;
      m.position.z += Math.sin(p.t * 4 + p.ph) * dt * 0.6;
      m.material.opacity = Math.sin((p.t / 3) * PI) * 0.7;
    }
  }
}

// ====================================================================== objective beacons
// A bobbing amber arrow, a pulsing floor ring and (optionally) a label over
// wherever the current objective wants you to go.
const BEACON_C = 0xe0a45a;
const beaconArrowMat = new THREE.MeshBasicMaterial({ color: 0xffe2a6, toneMapped: false });
const beaconEdgeMat = new THREE.MeshBasicMaterial({ color: BEACON_C, toneMapped: false });
const beacons = [];
const beaconLabels = new Map();
function beaconLabel(text) {
  if (!beaconLabels.has(text)) {
    const l = makeLabel(text, { bg: '#e0a45a', fg: '#2b2530', scale: 0.75, accent: '#fff3dc' });
    scene.add(l);
    beaconLabels.set(text, l);
  }
  return beaconLabels.get(text);
}
function makeBeacon() {
  const g = new THREE.Group();
  const arrow = new THREE.Group();
  const v = 0.17;
  [[-2, -1, 0, 1, 2], [-1, 0, 1], [0]].forEach((row, ri) => row.forEach((cx) => {
    const edge = ri === 0 || Math.abs(cx) === row.length >> 1;
    const b = new THREE.Mesh(new THREE.BoxGeometry(v, v, v * 0.9), edge ? beaconEdgeMat : beaconArrowMat);
    b.position.set(cx * v, -ri * v, 0);
    arrow.add(b);
  }));
  const stem = new THREE.Mesh(new THREE.BoxGeometry(v, v * 2, v * 0.9), beaconArrowMat);
  stem.position.y = v * 1.5; arrow.add(stem);
  arrow.rotation.y = PI / 4;
  g.add(arrow);
  const ringMat = new THREE.MeshBasicMaterial({ color: BEACON_C, transparent: true, depthWrite: false, toneMapped: false });
  const ringM = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 32), ringMat);
  ringM.rotation.x = -HALF_PI;
  g.add(ringM);
  scene.add(g);
  return { g, arrow, ringM, ringMat };
}
function updateBeacons(list) {
  const t = performance.now() / 1000;
  const px = player.position.x, pz = player.position.z;
  const shown = new Set();
  let k = 0;
  for (const tg of list) {
    if (Math.hypot(tg.pos.x - px, tg.pos.z - pz) < 1.4) continue;
    const b = beacons[k] || (beacons[k] = makeBeacon());
    k++;
    b.g.visible = true;
    b.g.position.set(tg.pos.x, 0, tg.pos.z);
    b.arrow.position.y = 2.7 + Math.sin(t * 3.2 + k) * 0.15;
    const s = 1 + ((t * 0.9) % 1) * 0.9;
    b.ringM.scale.set(s, s, 1);
    b.ringM.position.y = 0.035;
    b.ringMat.opacity = 0.85 * (1 - ((t * 0.9) % 1));
    if (tg.label) {
      const l = beaconLabel(tg.label);
      l.visible = true;
      l.position.set(tg.pos.x, 3.45 + Math.sin(t * 3.2 + k) * 0.15, tg.pos.z);
      shown.add(l);
    }
  }
  for (let i = k; i < beacons.length; i++) beacons[i].g.visible = false;
  for (const l of beaconLabels.values()) if (!shown.has(l)) l.visible = false;
}
// Arrow pinned to the screen edge when the nearest goal is off-screen.
function pointerFor(list) {
  if (!list.length || ui.isDialogOpen()) return null;
  let best = null, bd = Infinity;
  for (const tg of list) {
    const d = Math.hypot(tg.pos.x - player.position.x, tg.pos.z - player.position.z);
    if (d < bd) { bd = d; best = tg; }
  }
  if (!best || bd < 1.4) return null;
  _v.set(best.pos.x, 1, best.pos.z).project(camera);
  const W = window.innerWidth, H = window.innerHeight;
  const sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
  const M = 70;
  // on-screen and not hidden under a HUD panel: the beacon itself is enough
  const onScreen = sx > M && sx < W - M && sy > M && sy < H - M;
  const cover = onScreen ? ui.covered(sx, sy - 60) : null;
  if (onScreen && !cover) return null;
  if (cover) {
    const label = list.find((t) => t.label)?.label;
    return { x: clamp(sx, 60, W - 60) - 17, y: cover.bottom + 14, angle: -HALF_PI, label };
  }
  // otherwise aim from the screen centre (the player) to the very edge, then
  // keep clear of the day card / senses panel at the top and the key bar below
  const cx = W / 2, cy = H / 2;
  const ang = Math.atan2(sy - cy, sx - cx);
  const k = Math.min((W / 2 - 60) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - 60) / Math.abs(Math.sin(ang) || 1e-6));
  let x = cx + Math.cos(ang) * k, y = cy + Math.sin(ang) * k;
  for (const r of ui.hudRects()) {
    if (x > r.left - 50 && x < r.right + 50 && y > r.top - 50 && y < r.bottom + 50) {
      if (r.top < H / 2) y = Math.max(y, r.bottom + 30); else y = Math.min(y, r.top - 30);
    }
  }
  const label = list.find((t) => t.label)?.label;
  return { x: x - 17, y: y - 17, angle: ang, label };
}

// ====================================================================== the sensory model
const CHAN_COLOR = Object.fromEntries(CHANNELS.map((c) => [c.id, c.color]));
function falloff(d, R) { return Math.pow(Math.max(0, 1 - d / R), 1.2); }

function computeExposure(dt) {
  const px = player.position.x, pz = player.position.z, lr = S.room;
  const e = { sound: 0, light: 0, people: 0, smell: 0, temp: 0 };
  for (const s of Object.values(sources)) {
    if (!s.level) continue;
    const f = s.radius >= 999 ? 1 : falloff(Math.hypot(s.x - px, s.z - pz), s.radius);
    if (f <= 0) continue;
    for (const ch in s.ch) e[ch] += s.ch[ch] * s.level * f * occl(lr, s.room, ch);
  }
  // other people: presence, and more when they're talking
  let near = 0;
  for (const n of npcs) {
    if (!n.obj.visible) continue;
    const d = Math.hypot(n.obj.position.x - px, n.obj.position.z - pz);
    if (d > 4.2) continue;
    const o = occl(lr, roomAt(n.obj.position.x, n.obj.position.z), 'people');
    e.people += (0.12 + (n.talk ? 0.12 : 0)) * falloff(d, 4.2) * o;
    if (o > 0.3 && d < 4.5) near++;
  }
  if (S.headphones) e.sound *= 0.35;
  for (const sp of S.spikes) { e[sp.ch] += sp.amt; sp.amt *= Math.exp(-dt * 0.7); }
  S.spikes = S.spikes.filter((sp) => sp.amt > 0.01);
  S.exp = e;
  S.nearPeople = near;
  return e;
}

function updateLoad(dt) {
  const e = S.exp;
  const E = e.sound + e.light + e.people + e.smell + e.temp;
  const fatigue = 1 + (100 - S.energy) / 170;
  let target = Math.min(145, E * fatigue * 64);
  if (S.stim) target *= 0.68;
  const refuge = isRefuge(S.room);
  const k = target > S.load ? 0.24 : refuge ? 0.32 : 0.13;
  // ease toward the target, but never slower than a minimum speed, so it
  // doesn't crawl to a stop just under the top
  const gap = target - S.load;
  const step = Math.sign(gap) * Math.max(Math.abs(gap) * (1 - Math.exp(-k * dt)), (gap > 0 ? 2.5 : 1.5) * dt);
  S.load = Math.abs(step) >= Math.abs(gap) ? target : S.load + step;
  S.load = clamp(S.load, 0, 100);
  // you can't hover at the edge for long: a few seconds above 95 tips you over
  S.edgeSecs = S.load > 95 ? (S.edgeSecs || 0) + dt : 0;
  S.target = target;
  // masking: holding still and "normal" near other people
  S.masking = !refuge && !S.stim && S.nearPeople > 0;
  const drain = 0.045 + S.load * 0.0011 + (S.masking ? 0.07 : 0);
  S.energy = clamp(S.energy - drain * dt, 0, 100);
}

// ====================================================================== shutdown
async function shutdown() {
  if (S.shutdown) return;
  S.shutdown = true;
  S.shutdowns++;
  keys.clear();
  standUp();
  audio.shutdown(true);
  ui.clearBubbles();
  const lines = S.shutdowns === 1
    ? ['Too much.', 'Everything at once, and then nothing at all.', 'You’re in the stairwell. You don’t remember walking here.', 'It’s forty minutes later.']
    : S.shutdowns === 2
      ? ['Again.', 'Back on the stairs, hands over your ears.', 'Two messages: “you ok??” and “did you see my email”.', 'Forty minutes, gone.']
      : ['Again.', 'It tips over faster when you’re already tired.', 'Forty minutes, gone.'];
  const card = await ui.shutdown(lines, { calm: S.calm });
  player.position.set(-16.6, 0, -9.4);
  player.rotation.y = HALF_PI * 0.6;
  S.room = 'stairs';
  S.clock += 40;
  S.load = 42; S.edgeSecs = 0;
  S.energy = Math.max(0, S.energy - 12);
  S.spikes = [];
  snapCamera();
  S.crouch = true;
  audio.shutdown(false);
  await card.close();
  story.afterShutdown();
  setTimeout(() => { S.crouch = false; S.shutdown = false; }, 2600);
}

// ====================================================================== camera
const camTarget = new THREE.Vector3();
const shake = new THREE.Vector3();
function snapCamera() {
  camTarget.copy(player.position);
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);
}
snapCamera();
// title view: frame the whole floor
camTarget.set(2, 0, 0);

// ====================================================================== story
const game = {
  S, ui, audio, sources, setLevel, spike, npcs, desks, deskAt, player, avatar, roomAt, isRefuge, roomById,
  sam, rob, dana, manager, meeting, party, coolerPair, kitchenPair, receptionist, cake, printerPos, acPos, microPos,
  headPos, setGroupVisible, navPath, sitAt, standUp, shutdown, ring, particle,
  say(n, text, opts) { return ui.bubble(headPos(n.obj, n.sit ? 1.85 : 1.75), text, opts); },
  sayAtPlayer(text, opts) { return ui.bubble(headPos(player, 1.8), text, opts); },
  sfxAt(name, id, ...args) { const s = sources[id]; if (s?.voice) return audio.sfx[name](s.voice, ...args); },
  walk(n, to, onArrive) { n.path = navPath(n.obj.position, to); n.onArrive = onArrive; n.sit = false; },
  end(summary) { endGame(summary); },
  get calm() { return S.calm; },
};
const story = createStory(game);

// ====================================================================== start / end
async function startGame(calm) {
  S.calm = calm;
  await audio.resume();
  audio.setMasterVolume(S.volume);
  ui.closeScreen();
  ui.showHUD(true);
  S.started = true;
  snapCamera();
  canvas.focus();
  story.start();
}
function endGame(summary) {
  if (S.ended) return;
  S.ended = true;
  ui.cancelDialogs();
  keys.clear();
  ui.showHUD(false);
  ui.clearBubbles();
  ui.setEffects({});
  canvas.style.filter = '';
  if (audio.ctx) audio.setMasterVolume(S.volume * 0.35);
  ui.showEnd(summary);
}

// ====================================================================== loop
let nearest = null;
const clock = new THREE.Clock();
let ringT = 0, partT = 0, bubbleT = 0, flickerT = 0, flickerOn = 1, lastFilter = '';
const CHATTER = ['so anyway', 'per my last email', 'circle back?', 'haha no way', 'Q3 though', 'can we take this offline', 'did you see the match', 'loop me in', 'quick one', 'who took my charger', 'lunch?', 'ok but hear me out', 'he said WHAT', 'is the wifi down', 'touch base', 'you’re on mute', 'sorry, go ahead', 'no you go', 'low-hanging fruit', 'ping me', 'let’s double-click on that', 'right??', 'mm-hm', 'wait what', 'is it cold in here', 'so I said to him'];
const ROB_LINES = ['CAN YOU HEAR ME?', 'YOU’RE BREAKING UP', 'HELLO?', 'NO, THE OTHER DECK', 'HAHA YEAH', 'LET ME SHARE MY SCREEN'];

function tick() {
  const dtReal = Math.min(clock.getDelta(), 0.05);
  const running = S.started && !S.paused && !S.ended;
  const dt = running ? dtReal : 0;

  // ---------- player ----------
  move.set(0, 0, 0);
  const canMove = running && !S.shutdown && !S.frozen && !ui.isDialogOpen();
  if (canMove) {
    if (keys.has('w') || keys.has('arrowup')) move.add(UP);
    if (keys.has('s') || keys.has('arrowdown')) move.sub(UP);
    if (keys.has('d') || keys.has('arrowright')) move.add(RIGHT);
    if (keys.has('a') || keys.has('arrowleft')) move.sub(RIGHT);
  }
  let moving = move.lengthSq() > 0;
  if (moving && S.seated) standUp();
  if (moving) {
    const slow = S.load > 80 ? 0.8 : 1;
    move.normalize().multiplyScalar(SPEED * slow * dt);
    const nx = player.position.x + move.x, nz = player.position.z + move.z;
    if (!blocked(nx, player.position.z)) player.position.x = nx;
    if (!blocked(player.position.x, nz)) player.position.z = nz;
    // safety net: never leave the building's footprint
    player.position.x = clamp(player.position.x, -19.6, 19.6);
    player.position.z = clamp(player.position.z, -13.6, 13.6);
    const targetYaw = Math.atan2(move.x, move.z);
    let dy = targetYaw - player.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    player.rotation.y += dy * Math.min(1, dt * 14);
  }
  S.stim = canMove && keys.has('f'); // works standing or sitting at your desk
  if (S.stim) S.stimSecs += dt;
  avatar.update(dtReal, moving, {
    sit: !!S.seated, typing: !!S.seated && running && !S.stim, stim: S.stim, headphones: S.headphones,
    crouch: S.crouch || (S.shutdown && !S.crouchOff), shiver: S.exp.temp > 0.35,
  });

  // ---------- coworkers ----------
  for (const n of npcs) {
    if (!n.obj.visible) continue;
    let walking = false;
    if (n.path && running) {
      const tgt = n.path[0];
      if (!tgt) { n.path = null; const cb = n.onArrive; n.onArrive = null; cb?.(); }
      else {
        const dx = tgt.x - n.obj.position.x, dz = tgt.z - n.obj.position.z;
        const d = Math.hypot(dx, dz);
        const step = n.speed * dt;
        if (d <= step) { n.obj.position.x = tgt.x; n.obj.position.z = tgt.z; n.path.shift(); }
        else { n.obj.position.x += (dx / d) * step; n.obj.position.z += (dz / d) * step; }
        let dy = Math.atan2(dx, dz) - n.obj.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        n.obj.rotation.y += dy * Math.min(1, dt * 10);
        walking = true;
      }
    }
    if (n.source) { n.source.x = n.obj.position.x; n.source.z = n.obj.position.z; n.source.room = roomAt(n.source.x, n.source.z); n.source.voice?.setPos(n.source.x, n.source.z); if (n.source.voice) n.source.voice.room = n.source.room; }
    n.talk = !!(n.voice && n.voice.talking && n.source && n.source.level > 0.05);
    n.av.update(dtReal, walking, { sit: n.sit, typing: n.typing && n.sit, talk: n.talk });
  }
  sources.cologne.x = sam.obj.position.x; sources.cologne.z = sam.obj.position.z; sources.cologne.room = roomAt(sam.obj.position.x, sam.obj.position.z);

  if (running) {
    // ---------- clock + story ----------
    if (!S.shutdown && !ui.isDialogOpen()) S.clock += dt / REAL_SEC_PER_MIN;
    S.room = roomAt(player.position.x, player.position.z);
    story.tick(dt);

    // ---------- senses ----------
    computeExposure(dt);
    if (!S.shutdown) updateLoad(dt);
    if (isRefuge(S.room)) S.refugeMin += dt / REAL_SEC_PER_MIN;
    if (S.masking) S.maskMin += dt / REAL_SEC_PER_MIN;
    if (S.seated && S.seated === S.myDesk) {
      const quiet = S.clock >= 17 * 60 ? 2.6 : 1;
      const focus = clamp(1.05 - S.load / 105, 0.08, 1) * (S.headphones ? 1.1 : 1) * quiet;
      const add = (dt / REAL_SEC_PER_MIN) * focus / 330;
      S.report = Math.min(1, S.report + add);
      if (S.clock >= 17 * 60) S.reportAfterFive += add;
    }
    if ((S.load >= 99.5 || S.edgeSecs > 4) && !S.shutdown && !ui.isDialogOpen()) { S.load = 100; shutdown(); }
  }

  // ---------- audio ----------
  for (const s of Object.values(sources)) for (const g of s.gens) if (s.level > 0.01) g.tick?.();
  audio.updateListener(player.position.x, player.position.z, S.room);
  audio.body(dt, { load: S.load, headphones: S.headphones, refuge: isRefuge(S.room) });

  // ---------- world feedback ----------
  if (running) {
    ringT -= dt;
    if (ringT <= 0) {
      ringT = 0.5;
      for (const s of Object.values(sources)) {
        if (!s.voice || s.radius >= 999 || !(s.ch.sound > 0.1) || s.level < 0.2) continue;
        if (Math.hypot(s.x - player.position.x, s.z - player.position.z) > 16) continue;
        if (Math.random() < 0.35 + s.level * s.ch.sound * 0.6) ring(s.x, s.z, CHAN_COLOR.sound, s.radius * 0.6 * Math.min(1.4, s.level), 1.2 + Math.random() * 0.4);
      }
      if (sources.alarm.level > 0) ring(player.position.x, player.position.z, 0xff5040, 7, 1.0);
    }
    partT -= dt;
    if (partT <= 0) {
      partT = 0.14;
      if (sources.fish.level > 0.1 && Math.random() < sources.fish.level) particle('smell', microPos.x + (Math.random() - 0.5) * 0.4, 1.3, microPos.z + 0.3);
      if (sources.ac.level > 0.1) particle('cold', acPos.x - 0.4, acPos.y + (Math.random() - 0.5) * 0.3, acPos.z + (Math.random() - 0.5) * 1.4);
    }
    // chatter bubbles: more of them, overlapping, as you get more overloaded
    bubbleT -= dt;
    if (bubbleT <= 0) {
      bubbleT = 0.35;
      const L = S.load / 100;
      for (const n of npcs) {
        if (!n.talk || !n.obj.visible) continue;
        const d = Math.hypot(n.obj.position.x - player.position.x, n.obj.position.z - player.position.z);
        if (d > 13) continue;
        const p = (n === rob ? 0.5 : 0.1) + L * L * 0.55;
        if (Math.random() < p * 0.35) {
          const loud = n === rob;
          game.say(n, pick(Math.random, loud ? ROB_LINES : CHATTER), { ms: 1800 + Math.random() * 1400 + L * 1500, kind: loud ? 'loud' : '' });
        }
      }
    }
  }
  updateRings(dt);
  updateParticles(dt);

  // flickering tube: irregular dips, never faster than ~3 per second
  flickerT -= dtReal;
  if (flickerT <= 0) {
    if (S.calm) { flickerOn = 1; flickerT = 0.5; }
    else if (flickerOn === 1 && Math.random() < 0.45) { flickerOn = 0.25 + Math.random() * 0.3; flickerT = 0.06 + Math.random() * 0.08; }
    else { flickerOn = 1; flickerT = 0.34 + Math.random() * 1.2; }
  }
  flickerFx.panel.color.setScalar(0.45 + 0.55 * flickerOn);
  flickerLight.intensity = 6 * flickerOn;
  flickerFx.poolMat.opacity = 0.1 * flickerOn;
  // sunbeams fade through the day
  const sunK = clamp(1 - (S.clock - 9 * 60) / (4 * 60), 0.15, 1);
  for (const bm of beams) bm.opacity = 0.1 * sunK;
  setLevel('glare', sunK * (S.clock < 17 * 60 ? 1 : 0));

  // ---------- screen effects ----------
  const L = S.started ? S.load / 100 : 0;
  const calmK = S.calm ? 0.45 : 1;
  const alarmOn = sources.alarm.level > 0;
  let dom = 'sound', dv = 0;
  for (const c of CHANNELS) if (S.exp[c.id] > dv) { dv = S.exp[c.id]; dom = c.id; }
  ui.setEffects({
    vignette: smooth(0.3, 1, L) * 0.95 + (S.shutdown ? 0.3 : 0),
    tint: L * L * 0.22 * calmK,
    tintColor: CHAN_COLOR[dom],
    alarm: alarmOn ? (S.calm ? 0.25 : 0.25 + 0.35 * (Math.sin(performance.now() / 1000 * PI * 2 * 0.9) > 0 ? 1 : 0)) : 0,
  });
  if (running && !S.calm && flickerOn < 1 && Math.hypot(player.position.x - 8.3, player.position.z - (ROWS[0] + 0.7)) < 3.8) ui.flash(0.05);
  else if (!S.shutdown) ui.flash(0);
  const f2 = L * L * calmK;
  const filter = S.started ? `saturate(${(1 + 0.75 * f2).toFixed(2)}) contrast(${(1 + 0.32 * f2).toFixed(2)}) brightness(${(1 + 0.12 * f2).toFixed(2)})` : 'saturate(0.85) brightness(0.9)';
  if (filter !== lastFilter) { canvas.style.filter = filter; lastFilter = filter; }

  // ---------- interactables ----------
  let best = null, bestD = Infinity;
  if (running && !S.shutdown) for (const it of interactables) {
    const lbl = it.label();
    if (!lbl) continue;
    const d = Math.hypot(it.pos.x - player.position.x, it.pos.z - player.position.z);
    if (d < it.r && d < bestD) { bestD = d; best = it; }
  }
  if (best !== nearest) nearest = best;
  myDeskLabel.visible = !!S.myDesk && S.seated !== S.myDesk && S.started && !S.ended;
  if (myDeskLabel.visible && myDeskLabel.userData.baseScale) {
    const pulse = 1 + 0.06 * Math.sin(performance.now() / 300);
    myDeskLabel.scale.copy(myDeskLabel.userData.baseScale).multiplyScalar(pulse);
  }
  // the prompt floats just above your head, so it's hard to miss
  ui.setPrompt(nearest && !ui.isDialogOpen() ? nearest.label() : null, project(headPos(player, 2.3)()));
  ui.setThoughtAnchor(project(headPos(player, 2.3)()));
  for (const d of desks) if (d.free) d.st.setHighlight(!S.seated && S.myDesk !== d && Math.hypot(d.approach.x - player.position.x, d.approach.z - player.position.z) < 4);

  // ---------- HUD ----------
  if (S.started) {
    ui.setClock(S.clock);
    ui.setSenses(S.exp, S.load, S.energy, { headphones: S.headphones, stim: S.stim, masking: S.masking, refuge: isRefuge(S.room) });
    ui.setProgress(S.myDesk ? S.report : null);
    ui.setEating(S.eating ? S.eatProgress || 0 : null);
    const goals = running ? story.targets() : [];
    updateBeacons(goals);
    ui.setPointer(pointerFor(goals));
  }

  // ---------- camera ----------
  const wantMul = 1 - 0.2 * smooth(0.4, 1, L);
  if (Math.abs(wantMul - viewMul) > 0.002) { viewMul += (wantMul - viewMul) * Math.min(1, dtReal * 2); resize(); }
  if (S.started) camTarget.lerp(player.position, 1 - Math.exp(-dtReal * 6));
  else camTarget.set(2 + Math.sin(performance.now() / 9000) * 3, 0, Math.cos(performance.now() / 11000) * 2);
  const shakeAmp = S.calm || !running ? 0 : smooth(0.72, 1, L) * 0.09 + (alarmOn ? 0.03 : 0);
  shake.set((Math.random() - 0.5) * shakeAmp, 0, (Math.random() - 0.5) * shakeAmp);
  camera.position.copy(camTarget).add(CAM_OFFSET).add(shake);
  camera.lookAt(_v.copy(camTarget).add(shake));
  sun.position.copy(camTarget).add(SUN_OFFSET);
  sun.target.position.copy(camTarget);

  renderer.render(scene, camera);
  ui.updateBubbles(project);
  requestAnimationFrame(tick);
}

buildNav();
ui.showTitle();
tick();

// test hooks
window.__game = { S, ui, sources, npcs, player, story, teleport: (x, z) => { player.position.set(x, 0, z); snapCamera(); }, setClock: (m) => { S.clock = m; }, shutdown, desks, sitAt };
