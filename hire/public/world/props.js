// Furniture & props for the hiring office. Copied from the demo office (d/office-7c41e2/props.js),
// trimmed to what this office uses, plus the station set pieces.
//
// Exports (contract used by main.js):
//   makeLabel(text, { bg, fg, scale, accent, wrap }) -> THREE.Sprite
//   buildDesk({ id, label, color, items }) -> { group, colliders, setHighlight(on) }
//   decorateStation(room) -> { group, colliders }      room-local, centred on the cell
//   decorateLobby() -> { group, colliders }
//   makeHeadset() -> THREE.Group                         sits on an avatar's head
//
// Everything is built from shared Box/Cylinder geometries + cached materials,
// then the static parts of each station/room are "baked": plain coloured parts merge into one
// vertex-coloured mesh per (roughness, metalness), the rest merge per material, so a room costs a
// handful of draw calls however many props it holds. Colliders: a prop's footprint becomes a box,
// turned with the prop when it stands at an angle (touch.js placeBox).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE as P, STATION_POSES } from './layout.js';
import { placeBox } from './touch.js';

const PI = Math.PI, HALF_PI = Math.PI / 2;
const FONT = '"Silkscreen", "Courier New", monospace';

// ------------------------------------------------------------------ utils
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const shade = (c, k) => { // k<0 darker, k>0 lighter (towards white)
  return k < 0 ? mix(c, 0x000000, -k) : mix(c, 0xffffff, k);
};
const css = (c) => '#' + new THREE.Color(c).getHexString();

// ------------------------------------------------------------------ caches
const _mats = new Map();
function mat(color, o = {}) {
  const key = `${color}|${o.emissive ?? ''}|${o.ei ?? ''}|${o.rough ?? ''}|${o.metal ?? ''}|${o.opacity ?? ''}`;
  let m = _mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.82, metalness: o.metal ?? 0, flatShading: true });
    if (o.emissive != null) { m.emissive.setHex(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
    if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    _mats.set(key, m);
  }
  return m;
}
const _glow = new Map();
function glow(color, opacity) { // unlit, not tone mapped -> reads as light
  const key = `${color}|${opacity ?? ''}`;
  let m = _glow.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    if (opacity != null) { m.transparent = true; m.opacity = opacity; m.depthWrite = false; }
    _glow.set(key, m);
  }
  return m;
}
const _geos = new Map();
const r3 = (v) => Math.round(v * 1000) / 1000;
function boxGeo(w, h, d) {
  const key = `b${r3(w)}|${r3(h)}|${r3(d)}`;
  let g = _geos.get(key);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); _geos.set(key, g); }
  return g;
}
function cylGeo(rt, rb, h, seg) {
  const key = `c${r3(rt)}|${r3(rb)}|${r3(h)}|${seg}`;
  let g = _geos.get(key);
  if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); _geos.set(key, g); }
  return g;
}
const asMat = (c, o) => (c && c.isMaterial ? c : mat(c, o));

// Box with its BOTTOM at y (so props stack naturally).
function B(p, color, w, h, d, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(boxGeo(w, h, d), asMat(color, o));
  m.position.set(x, y + h / 2, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false;
  m.receiveShadow = true;
  if (o.keep) m.userData.keep = true;
  p.add(m);
  return m;
}
// Cylinder with its BOTTOM at y.
function C(p, color, rt, rb, h, x = 0, y = 0, z = 0, seg = 8, o = {}) {
  const m = new THREE.Mesh(cylGeo(rt, rb, h, seg), asMat(color, o));
  m.position.set(x, y + h / 2, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false;
  m.receiveShadow = true;
  p.add(m);
  return m;
}
function G(p, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  p.add(g);
  return g;
}

const _vmats = new Map();
function vertexMat(rough, metal) {
  const key = `${rough}|${metal}`;
  let m = _vmats.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, flatShading: true }); _vmats.set(key, m); }
  return m;
}
// Merge every static mesh under root into one mesh per (material, shadow) pair.
const _m4 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _yAxis = new THREE.Vector3(0, 1, 0);
const SMALL_CASTER = 0.2;
const _v3 = new THREE.Vector3();
function bake(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.keep || Array.isArray(o.material)) return;
    for (let a = o.parent; a && a !== root; a = a.parent) if (a.userData.keep) return;
    // Plain coloured materials share one vertex-coloured material per (roughness, metalness), so a
    // whole room is a handful of draw calls however many colours it uses.
    const m = o.material;
    const plain = m.isMeshStandardMaterial && !m.map && !m.transparent && m.emissiveIntensity * (m.emissive.r + m.emissive.g + m.emissive.b) === 0;
    const vmat = plain ? vertexMat(m.roughness, m.metalness) : null;
    const g = o.geometry.clone();
    g.applyMatrix4(_m4.multiplyMatrices(inv, o.matrixWorld));
    // Small bits (coins, LEDs, leaves, knobs) don't cast shadows: their shadows are barely visible
    // and the shadow pass draws every caster a second time.
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(_v3);
    const cast = o.castShadow && Math.max(size.x, size.y, size.z) >= SMALL_CASTER;
    const key = (vmat || m).uuid + (cast ? 'c' : 'n');
    let b = buckets.get(key);
    if (!b) { b = { mat: vmat || m, cast, geos: [] }; buckets.set(key, b); }
    if (vmat) {
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = m.color.r; c[i * 3 + 1] = m.color.g; c[i * 3 + 2] = m.color.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    b.geos.push(g);
    victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = true;
    root.add(m);
  }
  // drop now-empty helper groups
  const empties = [];
  root.traverse((o) => { if (o !== root && o.isGroup && !o.userData.keep && o.children.length === 0) empties.push(o); });
  for (const e of empties) e.parent?.remove(e);
  return root;
}

// ------------------------------------------------------------------ fonts
const _fontJobs = [];
let _fontReady = false;
function whenFont(fn) {
  if (_fontReady) return;
  _fontJobs.push(fn);
}
try {
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('700 40px Silkscreen'), document.fonts.load('400 40px Silkscreen')])
      .then(() => {
        if (!document.fonts.check('700 40px Silkscreen')) return;
        _fontReady = true;
        for (const f of _fontJobs.splice(0)) { try { f(); } catch (e) { /* ignore */ } }
      })
      .catch(() => {});
  }
} catch (e) { /* no FontFace API */ }
const fontOk = () => { try { return document.fonts?.check('700 40px Silkscreen'); } catch (e) { return false; } };

// Canvas texture that is (re)drawn now and again once the pixel font arrives.
function canvasTex(w, h, draw, { pixel = true, text = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (pixel) t.magFilter = THREE.NearestFilter;
  const paint = () => { g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = false; draw(g, w, h); t.needsUpdate = true; };
  paint();
  if (text && !fontOk()) whenFont(paint);
  return t;
}
const texMat = (tex, unlit = false, tint = 0xffffff) => unlit
  ? new THREE.MeshBasicMaterial({ map: tex, color: tint, toneMapped: false })
  : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, flatShading: true });

// pixel-plate helper: rect with notched (1 unit) corners
function plate(g, x, y, w, h, u, fill) {
  g.fillStyle = fill;
  g.fillRect(x + u, y, w - 2 * u, h);
  g.fillRect(x, y + u, w, h - 2 * u);
}

// ------------------------------------------------------------------ labels
function wrapLines(text, max) {
  const s = String(text);
  if (s.includes('\n')) return s.split('\n');
  if (s.length <= max) return [s];
  const words = s.split(' ');
  if (words.length < 2) return [s];
  let best = [s], bestLen = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const m = Math.max(a.length, b.length);
    if (m < bestLen) { bestLen = m; best = [a, b]; }
  }
  return best;
}

export function makeLabel(text, { bg = '#2b2530', fg = '#fff3dc', scale = 1, accent = null, wrap = 24 } = {}) {
  const material = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  sprite.name = 'label';
  const lines = wrapLines(text, wrap);
  const U = 5, FS = 40, LH = 46, PADX = 24, PADY = 16;
  const oneLineH = FS + PADY * 2 + U * 3;
  const bgC = new THREE.Color(bg);
  const edge = css(bgC.clone().lerp(new THREE.Color(0x000000), 0.45));
  const hi = css(bgC.clone().lerp(new THREE.Color(0xffffff), 0.18));
  const lo = css(bgC.clone().lerp(new THREE.Color(0x000000), 0.22));
  const txtShadow = css(bgC.clone().lerp(new THREE.Color(0x000000), 0.55));

  const render = (family) => {
    const font = `700 ${FS}px ${family}`;
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = font;
    const tw = Math.max(...lines.map((l) => meas.measureText(l).width));
    const pw = Math.ceil(tw + PADX * 2 + (accent ? U * 3 : 0));
    const ph = FS + (lines.length - 1) * LH + PADY * 2;
    const cw = pw + U * 2, ch = ph + U * 3;
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    // drop shadow, outline, body, bevels
    plate(g, U, U * 2, pw, ph, U, 'rgba(20,12,24,0.45)');
    plate(g, 0, 0, pw, ph, U, edge);
    plate(g, U, U, pw - 2 * U, ph - 2 * U, U, bg);
    g.fillStyle = hi; g.fillRect(U * 2, U, pw - U * 4, U);
    g.fillStyle = lo; g.fillRect(U * 2, ph - U * 2, pw - U * 4, U);
    if (accent) { // little accent tab on the left
      g.fillStyle = accent;
      g.fillRect(U * 2, U * 2, U * 2, ph - U * 4);
    }
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cx = pw / 2 + (accent ? U * 1.5 : 0);
    lines.forEach((l, i) => {
      const y = PADY + FS / 2 + i * LH + 1;
      g.fillStyle = txtShadow; g.fillText(l, cx, y + 4);
      g.fillStyle = fg; g.fillText(l, cx, y);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const old = material.map;
    material.map = tex;
    material.needsUpdate = true;
    if (old) old.dispose();
    const k = (0.75 * scale) / oneLineH;
    sprite.scale.set(cw * k, ch * k, 1);
    sprite.userData.baseScale = sprite.scale.clone();
  };
  if (fontOk()) render(FONT);
  else {
    render('"Courier New", monospace');
    whenFont(() => render(FONT));
  }
  return sprite;
}

// ------------------------------------------------------------------ canvas art
function drawSky(g, W, H) {
  const bands = ['#2c2547', '#3d2f5c', '#5b3b6b', '#8a4f72', '#c56f6b', '#e9a06a', '#f6c98a'];
  const bh = H / bands.length;
  bands.forEach((b, i) => { g.fillStyle = b; g.fillRect(0, Math.floor(i * bh), W, Math.ceil(bh) + 1); });
  const r = rng(7);
  g.fillStyle = '#fff6dc';
  for (let i = 0; i < 14; i++) g.fillRect(Math.floor(r() * W), Math.floor(r() * H * 0.45), 1, 1);
  // city skyline with lit windows
  let x = 0;
  while (x < W) {
    const bw = 4 + Math.floor(r() * 8), bh2 = 6 + Math.floor(r() * 20);
    g.fillStyle = '#2a2138'; g.fillRect(x, H - bh2, bw, bh2);
    g.fillStyle = '#ffd98a';
    for (let yy = H - bh2 + 2; yy < H - 2; yy += 3) for (let xx = x + 1; xx < x + bw - 1; xx += 2) if (r() < 0.3) g.fillRect(xx, yy, 1, 1);
    x += bw + (r() < 0.3 ? 1 : 0);
  }
}
let _skyTex = null;
let _skyMat = null;
const skyMat = () => {
  if (!_skyMat) {
    _skyTex = canvasTex(48, 64, drawSky);
    _skyMat = new THREE.MeshBasicMaterial({ map: _skyTex, color: 0xd8d0d0, toneMapped: false });
  }
  return _skyMat;
};

function pixText(g, text, x, y, size, color, align = 'left', weight = 700) {
  g.font = `${weight} ${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'top';
  g.fillStyle = color;
  g.fillText(text, x, y);
}

// ------------------------------------------------------------------ small props (desk scale)
function mug(p, color, x, y, z) {
  C(p, color, 0.065, 0.06, 0.13, x, y, z, 10);
  B(p, color, 0.03, 0.07, 0.025, x + 0.08, y + 0.03, z);
  C(p, 0x4a2c1d, 0.056, 0.056, 0.01, x, y + 0.122, z, 10, { cast: false });
}
function deskPlant(p, r, x, y, z) {
  C(p, pick(r, [P.terracotta, P.cream, 0x7a8fa8]), 0.1, 0.075, 0.14, x, y, z, 8);
  C(p, 0x4a3426, 0.09, 0.09, 0.01, x, y + 0.13, z, 8, { cast: false });
  if (r() < 0.5) { // leafy
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + r();
      const s = 0.09 + r() * 0.05;
      B(p, i % 2 ? P.leaf : P.leafDark, s, s, s, x + Math.cos(a) * 0.06, y + 0.15 + r() * 0.12, z + Math.sin(a) * 0.06, { ry: r() * 2, rz: (r() - 0.5) * 0.6 });
    }
    B(p, P.leaf, 0.1, 0.1, 0.1, x, y + 0.27, z, { ry: 0.6 });
  } else { // cactus
    B(p, 0x6c9a58, 0.09, 0.26, 0.09, x, y + 0.13, z);
    B(p, 0x6c9a58, 0.06, 0.06, 0.05, x + 0.07, y + 0.22, z);
    B(p, 0x6c9a58, 0.05, 0.08, 0.05, x + 0.1, y + 0.24, z);
    B(p, 0xf28fa0, 0.05, 0.04, 0.05, x, y + 0.39, z);
  }
}
function deskLamp(p, accent, x, y, z, flip = 1) {
  const g = G(p, x, y, z, flip > 0 ? -0.5 : 0.5);
  B(g, P.ink, 0.18, 0.035, 0.16, 0, 0, 0);
  B(g, accent, 0.035, 0.36, 0.035, 0, 0.02, 0, { rz: 0.25 * flip });
  B(g, accent, 0.035, 0.035, 0.28, -0.05 * flip, 0.36, 0.1, { rx: -0.35 });
  B(g, accent, 0.16, 0.09, 0.14, -0.05 * flip, 0.3, 0.24, { rx: 0.35 });
  B(g, glow(P.lampGlow), 0.1, 0.02, 0.08, -0.05 * flip, 0.29, 0.25, { cast: false, rx: 0.35 });
  // warm light pool on the desk
  const pool = B(g, glow(0xffc879, 0.18), 0.4, 0.004, 0.36, -0.05 * flip, 0.002, 0.24, { cast: false, keep: true });
  pool.material.blending = THREE.AdditiveBlending;
}
function bookStack(p, r, x, y, z) {
  const cols = [P.terracotta, P.sage, 0x6a86b0, 0xd9a441, 0x8e5f86, 0x4f8f8a, P.cream];
  let yy = y;
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const h = 0.04 + r() * 0.025;
    B(p, pick(r, cols), 0.3 - i * 0.03, h, 0.21 - i * 0.015, x + (r() - 0.5) * 0.03, yy, z, { ry: (r() - 0.5) * 0.4 });
    B(p, 0xf7efe0, 0.28 - i * 0.03, h * 0.7, 0.005, x, yy + h * 0.15, z + 0.1 - i * 0.008, { cast: false, ry: 0 });
    yy += h;
  }
  if (r() < 0.6) mug(p, pick(r, [P.terracotta, P.cream, P.sage]), x, yy, z);
}
function pencilCup(p, r, x, y, z) {
  C(p, pick(r, [P.ink, P.sage, 0x6a86b0]), 0.05, 0.05, 0.11, x, y, z, 8);
  const cols = [0xf2c14e, 0xe76f51, 0x6a86b0, 0xffffff];
  for (let i = 0; i < 3; i++) B(p, cols[i], 0.015, 0.16, 0.015, x + (i - 1) * 0.018, y + 0.04, z + (i % 2 ? 0.01 : -0.01), { rz: (i - 1) * 0.2 });
}
function duck(p, x, y, z, ry = 0) {
  const g = G(p, x, y, z, ry);
  B(g, 0xf7d046, 0.12, 0.08, 0.14, 0, 0, 0);
  B(g, 0xf7d046, 0.08, 0.08, 0.08, 0, 0.06, 0.03);
  B(g, 0xf28a2e, 0.05, 0.02, 0.04, 0, 0.09, 0.08);
  B(g, P.ink, 0.085, 0.015, 0.015, 0, 0.11, 0.06, { cast: false });
  B(g, 0xf7d046, 0.03, 0.04, 0.04, 0, 0.06, -0.08);
}
function photoFrame(p, r, x, y, z, ry = 0) {
  const g = G(p, x, y, z, ry);
  B(g, P.woodDark, 0.17, 0.14, 0.025, 0, 0, 0, { rx: -0.18 });
  B(g, pick(r, [0x9fc5e0, 0xf4b39a, 0xb9d6a0]), 0.13, 0.1, 0.01, 0, 0.02, 0.016, { rx: -0.18, cast: false });
  B(g, P.leafDark, 0.13, 0.03, 0.012, 0, 0.02, 0.017, { rx: -0.18, cast: false });
}
function paperStack(p, r, x, y, z) {
  B(p, 0xfaf4e6, 0.26, 0.03, 0.2, x, y, z, { ry: (r() - 0.5) * 0.3 });
  B(p, 0xffffff, 0.24, 0.015, 0.19, x + 0.01, y + 0.03, z, { ry: (r() - 0.5) * 0.4 });
  B(p, pick(r, [0xfde68a, 0xfca5a5, 0xa7f3d0]), 0.07, 0.005, 0.07, x + 0.05, y + 0.046, z + 0.03, { ry: 0.3, cast: false });
}

// ------------------------------------------------------------------ room-scale props
// Convention: built around local origin, front faces +z, sits on y=0.
// Each returns its footprint [w, d] (or [w, d, false] = no collider).

const BOOK_COLS = [P.terracotta, P.sage, 0x6a86b0, 0xd9a441, 0x8e5f86, 0x4f8f8a, P.cream, 0xa8553a, 0x7d8b4a, 0x3d4a6b, 0xe7b04a];

function bookshelf(p, r, { w = 1.6, h = 1.9, d = 0.45, wood = P.woodDark, accent = null } = {}) {
  const inner = shade(wood, -0.15);
  B(p, wood, 0.06, h, d, -w / 2 + 0.03, 0, 0);
  B(p, wood, 0.06, h, d, w / 2 - 0.03, 0, 0);
  B(p, wood, w + 0.04, 0.06, d + 0.02, 0, h - 0.06, 0);
  B(p, wood, w, 0.1, d, 0, 0, 0);
  B(p, inner, w - 0.1, h - 0.1, 0.03, 0, 0.05, -d / 2 + 0.015);
  const n = Math.max(2, Math.round((h - 0.1) / 0.44));
  const s = (h - 0.16) / n;
  for (let i = 1; i < n; i++) B(p, wood, w - 0.1, 0.04, d - 0.04, 0, 0.1 + i * s - 0.02, 0);
  for (let i = 0; i < n; i++) {
    const yb = 0.1 + i * s + (i ? 0.02 : 0);
    const room = s - 0.08;
    let x = -w / 2 + 0.08;
    const end = w / 2 - 0.08;
    let placedTrinket = false;
    while (x < end - 0.05) {
      const roll = r();
      if (!placedTrinket && roll < 0.1 && end - x > 0.3) { // little plant / vase / box
        placedTrinket = true;
        const kind = Math.floor(r() * 3);
        if (kind === 0) { C(p, P.terracotta, 0.08, 0.06, 0.12, x + 0.1, yb, 0.02, 6); B(p, P.leaf, 0.14, 0.12, 0.14, x + 0.1, yb + 0.12, 0.02, { ry: 0.5 }); }
        else if (kind === 1) { C(p, accent ?? 0x6a86b0, 0.05, 0.07, Math.min(room, 0.22), x + 0.1, yb, 0.02, 6); }
        else { B(p, accent ?? P.cream, 0.2, Math.min(room, 0.14), d * 0.6, x + 0.1, yb, 0.02); }
        x += 0.24;
        continue;
      }
      if (roll < 0.16) { x += 0.06; continue; }
      const bw = 0.045 + r() * 0.045;
      const bh = room * (0.62 + r() * 0.36);
      const lean = (x + bw + 0.1 < end && r() < 0.08) ? 0.25 : 0;
      B(p, pick(r, BOOK_COLS), bw, bh, d * 0.7, x + bw / 2 + (lean ? 0.04 : 0), yb, 0.02, { rz: -lean });
      x += bw + 0.006 + (lean ? 0.08 : 0);
    }
  }
  return [w, d];
}

function bigPlant(p, r, { kind = 'bush', s = 1, pot = P.terracotta } = {}) {
  const pr = 0.3 * s;
  C(p, pot, pr, pr * 0.78, 0.48 * s, 0, 0, 0, 8);
  C(p, shade(pot, -0.12), pr * 1.1, pr * 1.1, 0.07 * s, 0, 0.44 * s, 0, 8);
  C(p, 0x4a3426, pr * 0.95, pr * 0.95, 0.02, 0, 0.5 * s, 0, 8, { cast: false });
  const top = 0.5 * s;
  const leaves = [P.leaf, P.leafDark, 0x7fae64, 0x5e8a4c];
  if (kind === 'bush') {
    for (let i = 0; i < 9; i++) {
      const q = (0.26 + r() * 0.22) * s;
      B(p, pick(r, leaves), q, q, q, (r() - 0.5) * 0.5 * s, top + (r() * 0.55) * s, (r() - 0.5) * 0.5 * s, { ry: r() * 1.5, rz: (r() - 0.5) * 0.4 });
    }
    B(p, P.leaf, 0.3 * s, 0.3 * s, 0.3 * s, 0, top + 0.6 * s, 0, { ry: 0.7 });
  } else if (kind === 'snake') {
    for (let i = 0; i < 8; i++) {
      const hh = (0.6 + r() * 0.8) * s;
      const a = (i / 8) * PI * 2;
      B(p, i % 3 ? P.leafDark : 0x7fae64, 0.1 * s, hh, 0.05 * s, Math.cos(a) * 0.12 * s, top, Math.sin(a) * 0.12 * s, { ry: a, rz: (r() - 0.5) * 0.35, rx: (r() - 0.5) * 0.3 });
      B(p, 0xd8d27a, 0.11 * s, 0.04, 0.055 * s, Math.cos(a) * 0.12 * s, top + hh - 0.03, Math.sin(a) * 0.12 * s, { ry: a, cast: false });
    }
  } else if (kind === 'palm') { // a leaning trunk and long fronds
    for (let i = 0; i < 6; i++) B(p, i % 2 ? 0x9a7a52 : 0x7d5f3d, (0.14 - i * 0.008) * s, 0.24 * s, (0.14 - i * 0.008) * s, i * 0.03 * s, top + i * 0.22 * s, 0, { rz: -0.08 });
    const crown = top + 1.32 * s, cx = 0.17 * s;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2 + r() * 0.3;
      const f = G(p, cx + Math.cos(a) * 0.12 * s, crown, Math.sin(a) * 0.12 * s, -a);
      f.rotation.z = -0.35 - r() * 0.25;
      B(f, i % 2 ? P.leaf : P.leafDark, 0.75 * s, 0.05, 0.2 * s, 0.38 * s, 0, 0);
      B(f, 0x7fae64, 0.4 * s, 0.05, 0.3 * s, 0.25 * s, 0.01, 0, { cast: false });
    }
    B(p, 0x6b4a2a, 0.14 * s, 0.12 * s, 0.14 * s, cx, crown - 0.08 * s, 0);
  } else { // tree (fiddle leaf)
    B(p, P.woodDark, 0.08 * s, 1.1 * s, 0.08 * s, 0, top, 0);
    for (let i = 0; i < 16; i++) {
      const a = r() * PI * 2, rad = (0.15 + r() * 0.3) * s;
      B(p, pick(r, leaves), 0.3 * s, 0.24 * s, 0.06 * s, Math.cos(a) * rad, top + (0.55 + r() * 0.95) * s, Math.sin(a) * rad,
        { ry: -a + HALF_PI, rx: (r() - 0.5) * 0.9, rz: (r() - 0.5) * 0.9 });
    }
  }
  return [pr * 2.2, pr * 2.2];
}

function smallPlant(p, r, pot = P.terracotta) {
  C(p, pot, 0.18, 0.14, 0.28, 0, 0, 0, 8);
  C(p, 0x4a3426, 0.16, 0.16, 0.02, 0, 0.27, 0, 8, { cast: false });
  for (let i = 0; i < 5; i++) {
    const q = 0.16 + r() * 0.12;
    B(p, pick(r, [P.leaf, P.leafDark, 0x7fae64]), q, q, q, (r() - 0.5) * 0.2, 0.26 + r() * 0.2, (r() - 0.5) * 0.2, { ry: r() * 2 });
  }
  return [0.4, 0.4];
}

function couch(p, r, { w = 2.4, color = P.sage, pillow = P.terracotta, d = 0.9 } = {}) {
  const dark = shade(color, -0.18);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.woodDark, 0.08, 0.1, 0.08, sx * (w / 2 - 0.12), 0, sz * (d / 2 - 0.12));
  B(p, dark, w, 0.2, d, 0, 0.1, 0);
  const n = w > 1.8 ? (w > 2.6 ? 3 : 2) : 1;
  const cw = (w - 0.36) / n;
  for (let i = 0; i < n; i++) B(p, color, cw - 0.03, 0.15, d - 0.26, -w / 2 + 0.18 + cw * (i + 0.5), 0.3, 0.1);
  B(p, color, w - 0.3, 0.44, 0.24, 0, 0.3, -d / 2 + 0.14);
  for (const sx of [1, -1]) {
    B(p, dark, 0.18, 0.32, d, sx * (w / 2 - 0.09), 0.3, 0);
    B(p, color, 0.2, 0.06, d + 0.02, sx * (w / 2 - 0.09), 0.6, 0);
  }
  if (pillow != null) {
    B(p, pillow, 0.32, 0.3, 0.12, -(w / 2 - 0.45), 0.44, -d / 2 + 0.32, { rz: 0.18, rx: -0.25 });
    if (w > 1.6) B(p, shade(pillow, 0.35), 0.3, 0.28, 0.12, w / 2 - 0.45, 0.44, -d / 2 + 0.32, { rz: -0.15, rx: -0.25 });
  }
  if (w > 1.6 && r() < 0.6) { // folded throw blanket over an arm
    B(p, pick(r, [P.cream, 0xd9a441, 0x8e5f86]), 0.24, 0.05, d * 0.7, w / 2 - 0.09, 0.66, 0.02);
    B(p, pick(r, [P.cream, 0xd9a441]), 0.04, 0.22, d * 0.7, w / 2 + 0.02, 0.46, 0.02);
  }
  return [w, d];
}

function sideTable(p, r, { w = 0.5, d = 0.5, h = 0.55, wood = P.wood, top = 'lamp', accent = P.terracotta } = {}) {
  B(p, wood, w, 0.05, d, 0, h - 0.05, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, shade(wood, -0.2), 0.05, h - 0.05, 0.05, sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05));
  B(p, shade(wood, -0.1), w - 0.08, 0.03, d - 0.08, 0, 0.12, 0);
  if (top === 'lamp') {
    B(p, P.cream, 0.12, 0.2, 0.12, 0, h, 0);
    C(p, mat(0xf6e2bf, { emissive: P.lampGlow, ei: 0.7 }), 0.13, 0.19, 0.2, 0, h + 0.2, 0, 8);
  } else if (top === 'plant') {
    C(p, accent, 0.09, 0.07, 0.12, 0, h, 0, 6);
    B(p, P.leaf, 0.16, 0.14, 0.16, 0, h + 0.12, 0, { ry: 0.5 });
  } else if (top === 'books') {
    bookStack(p, r, 0, h, 0);
  }
  return [w, d];
}

function floorLamp(p, { shadeC = 0xf6e2bf, light = true, intensity = 7 } = {}) {
  B(p, P.ink, 0.34, 0.04, 0.34, 0, 0, 0);
  B(p, 0xb8893f, 0.04, 1.45, 0.04, 0, 0.04, 0, { metal: 0.4, rough: 0.5 });
  C(p, mat(shadeC, { emissive: P.lampGlow, ei: 0.85 }), 0.17, 0.27, 0.34, 0, 1.36, 0, 8);
  B(p, glow(0xffe0a8), 0.16, 0.03, 0.16, 0, 1.36, 0, { cast: false });
  if (light) {
    const l = new THREE.PointLight(0xffc27a, intensity, 9, 1.4);
    l.position.set(0, 1.5, 0);
    l.castShadow = false;
    p.add(l);
  }
  return [0.36, 0.36];
}

function rug(p, r, { w = 4, d = 3, border = P.terracotta, field = P.cream, motif = P.sage, style = 'frame', fringe = true } = {}) {
  B(p, border, w, 0.02, d, 0, 0, 0, { cast: false });
  B(p, field, w - 0.36, 0.026, d - 0.36, 0, 0, 0, { cast: false });
  const m = { cast: false };
  if (style === 'frame') {
    B(p, motif, w - 0.7, 0.03, 0.08, 0, 0, -(d / 2 - 0.35), m);
    B(p, motif, w - 0.7, 0.03, 0.08, 0, 0, d / 2 - 0.35, m);
    B(p, motif, 0.08, 0.03, d - 0.7, -(w / 2 - 0.35), 0, 0, m);
    B(p, motif, 0.08, 0.03, d - 0.7, w / 2 - 0.35, 0, 0, m);
    if (w < 6) B(p, border, 0.34, 0.032, 0.34, 0, 0, 0, { cast: false, ry: PI / 4 });
  } else if (style === 'stripes') {
    const n = Math.max(2, Math.floor((d - 0.6) / 0.5));
    for (let i = 0; i < n; i++) B(p, i % 2 ? motif : border, w - 0.6, 0.03, 0.12, 0, 0, -(d - 0.8) / 2 + i * ((d - 0.8) / (n - 1)), m);
  } else if (style === 'checker') {
    const cs = 0.5;
    const nx = Math.floor((w - 0.6) / cs), nz = Math.floor((d - 0.6) / cs);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if ((i + j) % 2 === 0) {
      B(p, motif, cs, 0.03, cs, -((nx - 1) * cs) / 2 + i * cs, 0, -((nz - 1) * cs) / 2 + j * cs, m);
    }
  }
  if (fringe) {
    const n = Math.floor(w / 0.16);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.08 + i * ((w - 0.16) / (n - 1));
      B(p, 0xf3e6cc, 0.04, 0.012, 0.1, x, 0, -d / 2 - 0.05, m);
      B(p, 0xf3e6cc, 0.04, 0.012, 0.1, x, 0, d / 2 + 0.05, m);
    }
  }
  return [w, d, false];
}

// Stepped "pixel circle" rug.
function roundRug(p, { R = 3, rings = [P.terracotta, P.cream, 0xd9a441, P.cream] } = {}) {
  const prof = [[1, 0.5], [0.92, 0.75], [0.75, 0.92], [0.5, 1]];
  rings.forEach((c, i) => {
    const rr = R * (1 - i * 0.22);
    for (const [a, b] of prof) B(p, c, 2 * rr * a, 0.02 + i * 0.004, 2 * rr * b, 0, 0, 0, { cast: false });
  });
  return [2 * R, 2 * R, false];
}

// Wall-mounted window (local z=0 is the wall face, +z into the room).
function windowUnit(p, r, { w = 1.8, h = 1.4, y0 = 1.0, curtain = P.terracotta } = {}) {
  const frame = P.woodLight;
  B(p, frame, w + 0.18, h + 0.18, 0.06, 0, y0 - 0.09, 0.03);
  B(p, skyMat(), w, h, 0.02, 0, y0, 0.065, { cast: false });
  B(p, frame, 0.06, h, 0.05, 0, y0, 0.09);
  B(p, frame, w, 0.06, 0.05, 0, y0 + h * 0.55, 0.09);
  B(p, frame, w + 0.34, 0.06, 0.2, 0, y0 - 0.12, 0.1);
  B(p, P.woodDark, w + 0.8, 0.05, 0.05, 0, y0 + h + 0.16, 0.16);
  for (const s of [1, -1]) {
    B(p, curtain, 0.26, h + 0.28, 0.07, s * (w / 2 + 0.15), y0 - 0.1, 0.16);
    B(p, shade(curtain, -0.2), 0.27, 0.07, 0.08, s * (w / 2 + 0.15), y0 + 0.35, 0.165, { cast: false });
  }
  // a tiny potted friend on the sill
  if (r() < 0.7) {
    const sx = (r() - 0.5) * (w - 0.5);
    C(p, P.terracotta, 0.07, 0.055, 0.1, sx, y0 - 0.06, 0.12, 6);
    B(p, P.leaf, 0.12, 0.1, 0.12, sx, y0 + 0.04, 0.12, { ry: 0.4 });
  }
  return [w, 0.2, false];
}

// Generic framed canvas (picture / board / screen) on a wall.
function framed(p, tex, { w, h, y0, frame = P.woodDark, unlit = false, border = 0.08, depth = 0.05, tint = 0xffffff } = {}) {
  B(p, frame, w + border * 2, h + border * 2, depth, 0, y0 - border, depth / 2);
  B(p, texMat(tex, unlit, tint), w, h, 0.02, 0, y0, depth + 0.005, { cast: false });
}

function wallArt(p, r, { w = 0.8, h = 0.6, y0 = 1.4, accent = P.terracotta } = {}) {
  const seed = Math.floor(r() * 1e9);
  const tex = canvasTex(32, 24, (g, W, H) => {
    const rr = rng(seed);
    const kind = seed % 3;
    g.fillStyle = pick(rr, ['#f3e6cc', '#e8d5b5', '#d8e2d0', '#f0d9c8']); g.fillRect(0, 0, W, H);
    if (kind === 0) { // mountains + sun
      g.fillStyle = '#f4b860'; g.fillRect(20, 4, 6, 6);
      g.fillStyle = css(accent);
      for (let x = 0; x < W; x++) { const y = 12 + Math.abs(((x * 3) % 22) - 11) * 0.6; g.fillRect(x, Math.floor(y), 1, H); }
      g.fillStyle = '#6f9a5b'; g.fillRect(0, H - 5, W, 5);
    } else if (kind === 1) { // abstract blocks
      for (let i = 0; i < 5; i++) { g.fillStyle = pick(rr, [css(accent), '#c9714f', '#9fb48f', '#e7b04a', '#2b2530']); g.fillRect(Math.floor(rr() * 24), Math.floor(rr() * 16), 4 + Math.floor(rr() * 10), 4 + Math.floor(rr() * 8)); }
    } else { // plant leaf
      g.fillStyle = '#4f7a43';
      for (let y = 4; y < H - 3; y++) { const ww = Math.floor(Math.sin((y - 4) / (H - 7) * PI) * 8); g.fillRect(16 - ww, y, ww * 2, 1); }
      g.fillStyle = '#9fc489'; g.fillRect(15, 3, 2, H - 5);
    }
  });
  framed(p, tex, { w, h, y0, frame: pick(r, [P.woodDark, P.ink, P.woodLight]), border: 0.06 });
  return [w, 0.1, false];
}

function waterCooler(p) {
  B(p, 0xe9e4da, 0.42, 0.95, 0.42, 0, 0, 0);
  B(p, 0xcfc8bb, 0.3, 0.2, 0.04, 0, 0.55, 0.21);
  B(p, 0x6a86b0, 0.05, 0.06, 0.05, -0.07, 0.62, 0.23);
  B(p, P.terracotta, 0.05, 0.06, 0.05, 0.07, 0.62, 0.23);
  C(p, mat(0x8ec5f0, { opacity: 0.55, rough: 0.2 }), 0.17, 0.17, 0.48, 0, 0.95, 0, 10, { cast: false });
  C(p, mat(0x6aaee6, { opacity: 0.6, rough: 0.2 }), 0.09, 0.09, 0.06, 0, 1.43, 0, 8, { cast: false });
  for (let i = 0; i < 3; i++) C(p, 0xffffff, 0.035, 0.03, 0.08, 0.27, 0.0 + i * 0.0, -0.1 + i * 0.1, 6);
  return [0.5, 0.45];
}

function filingCabinet(p, r, { h = 1.25, w = 0.5, d = 0.6, color = 0x9aa58f, drawers = 3, open = false } = {}) {
  B(p, color, w, h, d, 0, 0, 0);
  const dh = (h - 0.08) / drawers;
  for (let i = 0; i < drawers; i++) {
    const y = 0.04 + i * dh;
    const isOpen = open && i === drawers - 1;
    const dz = isOpen ? 0.28 : 0;
    B(p, shade(color, 0.12), w - 0.06, dh - 0.04, 0.03, 0, y + 0.02, d / 2 + dz);
    B(p, P.metal, 0.16, 0.03, 0.03, 0, y + dh * 0.55, d / 2 + 0.03 + dz, { metal: 0.5, rough: 0.4 });
    B(p, 0xf7efe0, 0.1, 0.05, 0.01, 0, y + dh * 0.72, d / 2 + 0.02 + dz, { cast: false });
    if (isOpen) {
      B(p, shade(color, -0.1), w - 0.08, dh - 0.08, 0.3, 0, y + 0.02, d / 2 - 0.13 + dz);
      for (let k = 0; k < 4; k++) B(p, pick(r, [0xe7b04a, 0xf3e6cc, 0x9fc5e0, 0xf4b39a]), w - 0.14, dh - 0.02, 0.03, 0, y + 0.04, d / 2 - 0.2 + dz + k * 0.06);
    }
  }
  return [w, d];
}

function crate(p, r, { s = 0.6, wood = P.woodLight, stamp = null } = {}) {
  const dark = shade(wood, -0.22);
  B(p, wood, s, s, s, 0, 0, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, dark, 0.07, s + 0.01, 0.07, sx * (s / 2 - 0.03), 0, sz * (s / 2 - 0.03));
  for (let i = 0; i < 2; i++) {
    const y = 0.12 + i * (s - 0.3);
    B(p, dark, s + 0.01, 0.06, s + 0.01, 0, y, 0);
  }
  if (stamp != null) B(p, stamp, s * 0.36, s * 0.2, 0.01, 0, s * 0.4, s / 2 + 0.005, { cast: false });
  return [s, s];
}

function lowCabinet(p, r, { w = 2.2, h = 0.75, d = 0.5, wood = P.wood, doors = 3 } = {}) {
  B(p, shade(wood, -0.2), w, 0.08, d - 0.04, 0, 0, 0);
  B(p, wood, w, h - 0.08, d, 0, 0.08, 0);
  B(p, shade(wood, 0.12), w + 0.04, 0.05, d + 0.04, 0, h, 0);
  const dw = (w - 0.1) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + 0.05 + dw * (i + 0.5);
    B(p, shade(wood, 0.08), dw - 0.05, h - 0.2, 0.02, x, 0.14, d / 2);
    B(p, P.ink, 0.03, 0.12, 0.02, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.1), h * 0.5, d / 2 + 0.02, { cast: false });
  }
  return [w, d];
}

function beanbag(p, r, color) {
  const dark = shade(color, -0.15);
  C(p, dark, 0.42, 0.46, 0.18, 0, 0, 0, 8);
  C(p, color, 0.36, 0.44, 0.2, 0, 0.16, 0, 8);
  C(p, color, 0.24, 0.36, 0.14, 0.02, 0.34, 0.03, 8, { rx: 0.12 });
  B(p, dark, 0.3, 0.2, 0.18, 0, 0.32, -0.26, { rx: -0.3 });
  return [0.9, 0.9];
}

function printer(p, y = 0) {
  B(p, 0xe6e1d6, 0.55, 0.22, 0.42, 0, y, 0);
  B(p, 0xc9c2b4, 0.45, 0.04, 0.3, 0, y + 0.22, -0.02);
  B(p, 0xffffff, 0.3, 0.02, 0.25, 0, y + 0.08, 0.26);
  B(p, glow(0x8ff0a4), 0.04, 0.03, 0.02, 0.2, y + 0.16, 0.215, { cast: false });
}

function clockFace(p, r, x, y, z, rad = 0.2, rim = P.ink) {
  const g = G(p, x, y, z);
  C(g, rim, rad + 0.03, rad + 0.03, 0.05, 0, -0.025, 0, 12, { rx: HALF_PI });
  C(g, 0xfaf4e6, rad, rad, 0.05, 0, -0.025 + 0.012, 0.012, 12, { rx: HALF_PI, cast: false });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    B(g, P.ink, 0.025, 0.05, 0.01, Math.sin(a) * rad * 0.8, Math.cos(a) * rad * 0.8 - 0.025, 0.045, { rz: -a, cast: false });
  }
  const hA = r() * PI * 2, mA = r() * PI * 2;
  const hand = (a, len, wdt) => {
    B(g, P.ink, wdt, len, 0.01, Math.sin(a) * len / 2, Math.cos(a) * len / 2 - len / 2, 0.055, { rz: -a, cast: false });
  };
  hand(hA, rad * 0.5, 0.03);
  hand(mA, rad * 0.78, 0.02);
  B(g, P.terracotta, 0.03, 0.03, 0.01, 0, -0.015, 0.06, { cast: false });
}

function planterBox(p, r, { w = 1.4, d = 0.42, h = 0.42, color = P.woodLight, flowers = true } = {}) {
  B(p, color, w, h, d, 0, 0, 0);
  B(p, shade(color, -0.2), w + 0.04, 0.05, d + 0.04, 0, h - 0.05, 0);
  B(p, 0x4a3426, w - 0.08, 0.02, d - 0.08, 0, h - 0.02, 0, { cast: false });
  const n = Math.max(3, Math.round(w / 0.22));
  const fl = [0xf28fa0, 0xf7d046, 0xffffff, 0xe76f51, 0xc7a3e8];
  const fc = pick(r, fl);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.12 + i * ((w - 0.24) / (n - 1));
    const q = 0.16 + r() * 0.1;
    B(p, pick(r, [P.leaf, P.leafDark, 0x7fae64]), q, q, q, x, h - 0.02, (r() - 0.5) * 0.12, { ry: r() * 2 });
    if (flowers && i % 2 === 0) {
      B(p, P.leafDark, 0.02, 0.18, 0.02, x + 0.03, h + 0.08, 0.02);
      B(p, r() < 0.7 ? fc : pick(r, fl), 0.09, 0.08, 0.09, x + 0.03, h + 0.25, 0.02, { ry: 0.7 });
    }
  }
  return [w, d];
}

function bench(p, r, { w = 1.6, cushion = P.terracotta } = {}) {
  B(p, P.woodLight, w, 0.07, 0.42, 0, 0.36, 0);
  for (const s of [1, -1]) B(p, P.woodDark, 0.08, 0.36, 0.36, s * (w / 2 - 0.1), 0, 0);
  B(p, P.woodDark, w - 0.2, 0.05, 0.05, 0, 0.12, 0);
  for (let i = 0; i < 2; i++) B(p, i ? shade(cushion, 0.3) : cushion, w / 2 - 0.12, 0.08, 0.36, (i - 0.5) * (w / 2 - 0.04), 0.43, 0);
  // a tote bag + a book
  B(p, pick(r, [P.cream, P.sage]), 0.26, 0.3, 0.12, w / 2 - 0.3, 0, 0.27, { rx: 0.1 });
  return [w, 0.46];
}

function catBed(p, r, { coat = 0xe0954a } = {}) {
  C(p, 0x8e5f86, 0.34, 0.38, 0.1, 0, 0, 0, 10);
  C(p, 0xd9a3c9, 0.28, 0.28, 0.04, 0, 0.08, 0, 10, { cast: false });
  const stripe = shade(coat, -0.25);
  B(p, coat, 0.34, 0.15, 0.24, 0, 0.1, 0);
  B(p, stripe, 0.04, 0.152, 0.242, -0.06, 0.1, 0, { cast: false });
  B(p, stripe, 0.04, 0.152, 0.242, 0.06, 0.1, 0, { cast: false });
  B(p, coat, 0.15, 0.13, 0.14, 0.2, 0.12, 0.06, { ry: -0.4 });
  for (const s of [1, -1]) B(p, coat, 0.04, 0.05, 0.04, 0.22 + s * 0.02, 0.25, 0.06 + s * 0.045, { ry: -0.4 });
  B(p, P.ink, 0.01, 0.012, 0.08, 0.275, 0.18, 0.08, { ry: -0.4, cast: false });
  B(p, coat, 0.3, 0.05, 0.05, 0.0, 0.1, 0.15, { ry: 0.15 });
  B(p, stripe, 0.06, 0.052, 0.052, -0.14, 0.1, 0.13, { ry: 0.15, cast: false });
  return [0.76, 0.76];
}

function coffeeTable(p, r, { w = 1.1, d = 0.5, wood = P.woodLight } = {}) {
  const h = 0.36;
  B(p, wood, w, 0.06, d, 0, h - 0.06, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, shade(wood, -0.25), 0.06, h - 0.06, 0.06, sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.07));
  B(p, shade(wood, -0.1), w - 0.12, 0.03, d - 0.12, 0, 0.1, 0);
  B(p, pick(r, BOOK_COLS), 0.3, 0.04, 0.22, -w * 0.25, 0.13, 0, { ry: 0.2 });
  mug(p, pick(r, [P.terracotta, P.cream, P.sage]), w * 0.25, h, 0.02);
  B(p, pick(r, BOOK_COLS), 0.26, 0.035, 0.2, -w * 0.18, h, -0.02, { ry: -0.25 });
  if (r() < 0.6) { C(p, P.cream, 0.07, 0.05, 0.08, w * 0.05, h, 0.0, 6); B(p, P.leaf, 0.1, 0.09, 0.1, w * 0.05, h + 0.08, 0, { ry: 0.5 }); }
  return [w, d];
}

// sofa backed against a wall with a coffee table in front of it
function lounge(p, r, { w = 2.4, color = P.sage, pillow = P.terracotta } = {}) {
  couch(G(p, 0, 0, -0.42), r, { w, color, pillow });
  coffeeTable(G(p, 0, 0, 0.6), r, { w: Math.min(1.3, w - 0.8) });
  return [w, 1.75];
}

function sconce(p, y = 1.9) {
  B(p, P.woodDark, 0.14, 0.26, 0.04, 0, y - 0.13, 0.02);
  B(p, 0xb8893f, 0.04, 0.04, 0.16, 0, y, 0.1, { metal: 0.4, rough: 0.5 });
  C(p, mat(0xf6e2bf, { emissive: P.lampGlow, ei: 1.0 }), 0.08, 0.12, 0.16, 0, y - 0.02, 0.2, 8, { cast: false });
  B(p, glow(0xffe0a8), 0.1, 0.02, 0.1, 0, y - 0.03, 0.2, { cast: false });
  return [0.2, 0.25, false];
}

// Blinking LEDs: two shared materials whose colour flips a few times a second. One check per frame.
const _blink = [new THREE.MeshBasicMaterial({ color: 0x7dff9a, toneMapped: false }), new THREE.MeshBasicMaterial({ color: 0xffc44d, toneMapped: false })];
let _blinkStep = -1;
function blinkTick() {
  const s = Math.floor(performance.now() / 420);
  if (s === _blinkStep) return;
  _blinkStep = s;
  _blink[0].color.setHex(s % 3 ? 0x7dff9a : 0x24502f);
  _blink[1].color.setHex((s >> 1) % 2 ? 0xffc44d : 0x4d3d1c);
}
function animateBlinks(root) {
  root.traverse((o) => { if (o.isMesh && _blink.includes(o.material)) o.onBeforeRender = blinkTick; });
}

// ------------------------------------------------------------------ wing set pieces
function drawWhiteboardCharts(accent) {
  return (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    const A = css(accent);
    // funnel
    const fw = [44, 36, 28, 20, 12];
    fw.forEach((w, i) => { g.fillStyle = i % 2 ? A : css(mix(accent, 0xffffff, 0.35)); g.fillRect(28 - w / 2, 12 + i * 9, w, 7); });
    pixText(g, 'FUNNEL', 8, 2, 8, '#2b2530');
    // bar chart
    g.fillStyle = '#2b2530'; g.fillRect(60, 58, 60, 1); g.fillRect(60, 14, 1, 45);
    const bars = [16, 24, 20, 32, 30, 40];
    bars.forEach((h, i) => { g.fillStyle = i === 5 ? '#c9714f' : A; g.fillRect(64 + i * 9, 58 - h, 6, h); });
    pixText(g, 'Q3 ARR', 64, 2, 8, '#2b2530');
    // line chart
    g.fillStyle = '#c9714f';
    let y = 50;
    for (let x = 130; x < 186; x += 2) { y = Math.max(16, y - (Math.sin(x * 0.3) + 0.9)); g.fillRect(x, Math.round(y), 2, 2); }
    pixText(g, 'NRR', 132, 2, 8, '#2b2530');
    // sticky notes
    const st = ['#fde68a', '#fca5a5', '#a7f3d0', '#bfdbfe'];
    st.forEach((c, i) => { g.fillStyle = c; g.fillRect(10 + i * 14, 68, 11, 11); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(12 + i * 14, 72, 7, 1); g.fillRect(12 + i * 14, 75, 5, 1); });
    pixText(g, 'WIN RATE  31%', 70, 70, 8, A);
    pixText(g, '>> SHIP IT', 132, 70, 8, '#2b2530');
  };
}

function whiteboardWall(p, r, accent, { w = 3.2, h = 1.5, y0 = 1.05, draw } = {}) {
  const tex = canvasTex(192, 90, draw || drawWhiteboardCharts(accent), { text: true });
  framed(p, tex, { w, h, y0, frame: 0xc9ccd2, border: 0.06, depth: 0.05 });
  B(p, 0xc9ccd2, w * 0.8, 0.04, 0.12, 0, y0 - 0.1, 0.1);
  const mk = [0x2b2530, P.terracotta, accent, 0x4f8f8a];
  mk.forEach((c, i) => B(p, c, 0.12, 0.03, 0.03, -w * 0.3 + i * 0.18, y0 - 0.06, 0.1, { cast: false }));
  B(p, 0xf3f0ea, 0.16, 0.06, 0.08, w * 0.3, y0 - 0.06, 0.1);
  return [w, 0.15, false];
}
function trophy(p, x, y, z, color, s = 1) {
  B(p, P.woodDark, 0.14 * s, 0.06 * s, 0.14 * s, x, y, z);
  B(p, 0x3a3440, 0.1 * s, 0.05 * s, 0.1 * s, x, y + 0.06 * s, z);
  C(p, color, 0.02 * s, 0.03 * s, 0.08 * s, x, y + 0.11 * s, z, 6, { metal: 0.6, rough: 0.3 });
  C(p, color, 0.1 * s, 0.05 * s, 0.14 * s, x, y + 0.19 * s, z, 8, { metal: 0.6, rough: 0.3 });
  for (const sd of [1, -1]) B(p, color, 0.03 * s, 0.08 * s, 0.02 * s, x + sd * 0.11 * s, y + 0.23 * s, z, { metal: 0.6, rough: 0.3 });
}

function trophyWall(p, r, accent, { w = 2.4 } = {}) { // wall mounted shelves
  const gold = 0xe2b54a, silver = 0xc9cdd6, bronze = 0xc07a45;
  for (let k = 0; k < 2; k++) {
    const y = 1.35 + k * 0.62;
    B(p, P.woodDark, w, 0.06, 0.3, 0, y, 0.15);
    for (const s of [1, -1]) B(p, P.ink, 0.04, 0.16, 0.2, s * (w / 2 - 0.2), y - 0.16, 0.1);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.3 + i * ((w - 0.6) / (n - 1));
      if ((i + k) % 3 === 2) { // plaque
        B(p, P.woodDark, 0.24, 0.3, 0.04, x, y + 0.06, 0.04, { rx: -0.15 });
        B(p, gold, 0.16, 0.1, 0.01, x, y + 0.18, 0.06, { rx: -0.15, metal: 0.6, rough: 0.3, cast: false });
      } else trophy(p, x, y + 0.06, 0.15, pick(r, [gold, gold, silver, bronze]), 1 + r() * 0.5);
    }
  }
  // pennant banner
  B(p, accent, w * 0.7, 0.3, 0.03, 0, 2.55, 0.02);
  B(p, 0xffffff, w * 0.5, 0.06, 0.01, 0, 2.66, 0.04, { cast: false });
  return [w, 0.3, false];
}

function dealBell(p, x, y, z) {
  B(p, P.woodDark, 0.22, 0.05, 0.22, x, y, z);
  C(p, mat(0xe2b54a, { metal: 0.6, rough: 0.3 }), 0.03, 0.11, 0.1, x, y + 0.05, z, 10);
  C(p, mat(0xe2b54a, { metal: 0.6, rough: 0.3 }), 0.025, 0.025, 0.03, x, y + 0.15, z, 6);
}
function serverRack(p, r, accent) {
  const W = 0.8, H = 2.1, D = 0.8;
  B(p, 0x26222c, W, H, D, 0, 0, 0);
  B(p, 0x1a1720, W + 0.04, 0.06, D + 0.04, 0, H, 0);
  const leds = [_blink[0], _blink[1], glow(mix(accent, 0xffffff, 0.3)), glow(0x7dff9a)]; // two of them blink
  for (let i = 0; i < 8; i++) {
    const y = 0.14 + i * 0.235;
    B(p, i % 3 === 0 ? 0x3d3846 : 0x332f3b, W - 0.12, 0.19, 0.03, 0, y, D / 2);
    for (let k = 0; k < 4; k++) if (r() < 0.75) B(p, pick(r, leds), 0.035, 0.035, 0.02, -W / 2 + 0.14 + k * 0.06, y + 0.08, D / 2 + 0.02, { cast: false });
    for (let k = 0; k < 4; k++) B(p, 0x1f1c25, 0.06, 0.02, 0.01, 0.08 + k * 0.07, y + 0.085, D / 2 + 0.017, { cast: false });
  }
  return [W, D];
}

function drawMap(accent) {
  return (g, W, H) => {
    g.fillStyle = '#c9a46c'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.06)';
    for (let i = 0; i < 300; i++) g.fillRect((i * 37) % W, (i * 53) % H, 1, 1);
    g.fillStyle = '#9ec3d6'; g.fillRect(8, 6, W - 16, H - 12);
    const rr = rng(42);
    g.fillStyle = '#b9cf98';
    const blobs = [[30, 30, 20, 14], [70, 50, 26, 18], [120, 26, 22, 16], [130, 64, 16, 10], [50, 70, 14, 8]];
    for (const [cx, cy, rx, ry] of blobs) for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx) + (y * y) / (ry * ry) < 1 - rr() * 0.15) g.fillRect(cx + x, cy + y, 1, 1);
    // routes
    const pins = [[30, 30], [70, 48], [120, 26], [132, 64], [52, 70]];
    g.fillStyle = '#c9714f';
    for (let i = 0; i < pins.length - 1; i++) {
      const [x0, y0] = pins[i], [x1, y1] = pins[i + 1];
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let s = 0; s < n; s += 3) g.fillRect(Math.round(x0 + (x1 - x0) * s / n), Math.round(y0 + (y1 - y0) * s / n), 2, 1);
    }
    for (const [x, y] of pins) { g.fillStyle = '#2b2530'; g.fillRect(x - 2, y - 2, 5, 5); g.fillStyle = css(accent); g.fillRect(x - 1, y - 1, 3, 3); }
    pixText(g, 'DESTINATIONS', 10, 82, 8, '#2b2530');
  };
}

function pinboard(p, r, accent, { w = 3.0, h = 1.6, y0 = 1.05 } = {}) {
  const tex = canvasTex(160, 90, drawMap(accent), { text: true });
  framed(p, tex, { w, h, y0, frame: P.woodDark, border: 0.08 });
  const pinCols = [0xd23b3b, 0xf2c14e, accent];
  for (let i = 0; i < 6; i++) {
    const x = (r() - 0.5) * (w - 0.4), y = y0 + 0.2 + r() * (h - 0.4);
    B(p, pick(r, pinCols), 0.06, 0.06, 0.06, x, y, 0.1, { cast: false });
  }
  // polaroids
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 0.25 + i * 0.32;
    B(p, 0xfaf6ee, 0.24, 0.28, 0.01, x, y0 + h - 0.36, 0.085, { rz: (r() - 0.5) * 0.3, cast: false });
    B(p, pick(r, [0x9fc5e0, 0xb9d6a0, 0xf4b39a]), 0.18, 0.16, 0.012, x, y0 + h - 0.27, 0.087, { rz: (r() - 0.5) * 0.3, cast: false });
  }
  return [w, 0.12, false];
}

function hardCase(p, r, { w = 0.9, h = 0.4, d = 0.55, color = 0x4b5a3c } = {}) {
  B(p, color, w, h, d, 0, 0, 0);
  B(p, shade(color, -0.25), w + 0.02, 0.05, d + 0.02, 0, h * 0.62, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, 0xe2803f, 0.09, h + 0.02, 0.09, sx * (w / 2 - 0.03), -0.01, sz * (d / 2 - 0.03));
  for (const sx of [1, -1]) B(p, P.metal, 0.08, 0.08, 0.03, sx * w * 0.25, h * 0.55, d / 2 + 0.01, { metal: 0.5, rough: 0.4 });
  B(p, 0xf3e6cc, 0.26, 0.1, 0.01, 0, h * 0.25, d / 2 + 0.005, { cast: false });
  return [w, d];
}
function wallClocks(p, r, accent) { // three world clocks on the wall
  const cities = ['SF', 'NYC', 'LDN'];
  cities.forEach((c, i) => {
    const x = (i - 1) * 0.62;
    clockFace(p, r, x, 1.08, 0.03, 0.2, i === 1 ? accent : P.ink);
    const tex = canvasTex(32, 12, (g, W, H) => { g.fillStyle = '#2b2530'; g.fillRect(0, 0, W, H); pixText(g, c, W / 2, 2, 8, '#fff3dc', 'center'); }, { text: true });
    B(p, texMat(tex), 0.3, 0.11, 0.02, x, 0.72, 0.02, { cast: false });
  });
  return [1.8, 0.1, false];
}
function espressoMachine(p, x, y, z) {
  B(p, 0xc9ccd2, 0.5, 0.46, 0.36, x, y, z, { metal: 0.45, rough: 0.35 });
  B(p, 0xd23b3b, 0.52, 0.08, 0.38, x, y + 0.46, z);
  B(p, P.ink, 0.42, 0.04, 0.12, x, y + 0.03, z + 0.2);
  for (const s of [1, -1]) {
    B(p, P.ink, 0.08, 0.06, 0.08, x + s * 0.12, y + 0.26, z + 0.2);
    B(p, P.ink, 0.03, 0.03, 0.14, x + s * 0.12, y + 0.28, z + 0.27);
    C(p, P.cream, 0.04, 0.035, 0.07, x + s * 0.12, y + 0.07, z + 0.21, 8);
  }
  B(p, glow(0x8ff0a4), 0.04, 0.04, 0.02, x + 0.18, y + 0.38, z + 0.18, { cast: false });
  for (let i = 0; i < 4; i++) C(p, [P.cream, P.terracotta, P.sage, 0xd9a441][i], 0.04, 0.035, 0.06, x - 0.18 + i * 0.12, y + 0.54, z, 8);
}

function coffeeBar(p, r, { w = 3.6 } = {}) {
  const D = 0.75, H = 1.0;
  B(p, P.woodDark, w, 0.08, D - 0.05, 0, 0, 0);
  B(p, P.terracotta, w, H - 0.08, D, 0, 0.08, 0);
  // vertical slats front
  for (let i = 0; i < Math.floor(w / 0.3); i++) B(p, shade(P.terracotta, -0.12), 0.08, H - 0.26, 0.02, -w / 2 + 0.2 + i * 0.3, 0.14, D / 2);
  B(p, P.cream, w + 0.08, 0.06, D + 0.08, 0, H, 0);
  espressoMachine(p, -w / 2 + 0.55, H + 0.06, -0.08);
  // grinder
  B(p, P.ink, 0.2, 0.28, 0.2, -w / 2 + 1.05, H + 0.06, -0.1);
  C(p, mat(0x8a5a3c, { opacity: 0.85 }), 0.1, 0.06, 0.2, -w / 2 + 1.05, H + 0.34, -0.1, 8);
  // jars
  for (let i = 0; i < 3; i++) {
    const x = -0.1 + i * 0.22;
    C(p, mat(0xe8f1f2, { opacity: 0.6, rough: 0.2 }), 0.08, 0.08, 0.24, x, H + 0.06, -0.15, 8, { cast: false });
    C(p, [0x6b4026, 0xe7b04a, 0xf3e6cc][i], 0.07, 0.07, 0.14, x, H + 0.07, -0.15, 8);
    C(p, P.woodDark, 0.085, 0.085, 0.03, x, H + 0.3, -0.15, 8);
  }
  // pastry dome
  B(p, P.cream, 0.4, 0.03, 0.4, w / 2 - 0.9, H + 0.06, 0.02);
  for (let i = 0; i < 3; i++) B(p, 0xe0a050, 0.12, 0.06, 0.08, w / 2 - 1.0 + i * 0.1, H + 0.09, 0.02 + (i % 2) * 0.06, { ry: i });
  C(p, mat(0xeef6f8, { opacity: 0.3, rough: 0.1 }), 0.17, 0.19, 0.22, w / 2 - 0.9, H + 0.09, 0.02, 8, { cast: false });
  // cup stack + plant
  for (let i = 0; i < 4; i++) C(p, 0xffffff, 0.06, 0.05, 0.06, w / 2 - 0.45, H + 0.06 + i * 0.05, -0.15, 8);
  C(p, P.cream, 0.1, 0.08, 0.16, w / 2 - 0.2, H + 0.06, 0.05, 6);
  B(p, P.leaf, 0.2, 0.2, 0.2, w / 2 - 0.2, H + 0.2, 0.05, { ry: 0.4 });
  // menu board on legs behind
  const tex = canvasTex(96, 48, (g, W, H2) => {
    g.fillStyle = '#2f3a33'; g.fillRect(0, 0, W, H2);
    pixText(g, 'COFFEE', W / 2, 3, 10, '#ffe2a6', 'center');
    ['ESPRESSO', 'FLAT WHITE', 'CHAI'].forEach((t, i) => pixText(g, t, 6, 18 + i * 9, 8, '#f3e6cc', 'left', 400));
    g.fillStyle = '#c9714f'; g.fillRect(70, 20, 18, 14); g.fillStyle = '#f3e6cc'; g.fillRect(73, 23, 12, 3);
  }, { text: true });
  B(p, P.woodDark, 1.3, 0.7, 0.05, 0.6, 1.25, -D / 2 + 0.03);
  B(p, texMat(tex), 1.2, 0.6, 0.02, 0.6, 1.3, -D / 2 + 0.065, { cast: false });
  for (const s of [-1, 1]) B(p, P.woodDark, 0.05, 0.25, 0.05, 0.6 + s * 0.6, H + 0.06, -D / 2 + 0.03);
  return [w + 0.08, D + 0.08];
}

function receptionDesk(p, r, accent, { w = 3.6 } = {}) {
  const D = 0.85, H = 1.05;
  B(p, P.woodDark, w, 0.08, D, 0, 0, 0);
  B(p, P.wood, w, H - 0.08, D, 0, 0.08, 0);
  B(p, P.woodLight, w + 0.16, 0.06, D + 0.18, 0, H, 0.04);
  B(p, P.cream, w - 0.4, 0.04, D * 0.55, 0, 0.78, -0.1); // inner work surface
  // front slats + welcome plaque
  for (let i = 0; i < Math.floor(w / 0.24); i++) B(p, shade(P.wood, (i % 2 ? -0.1 : 0.06)), 0.12, H - 0.25, 0.02, -w / 2 + 0.16 + i * 0.24, 0.14, D / 2);
  const tex = canvasTex(120, 24, (g, W, H2) => {
    g.fillStyle = '#2b2530'; g.fillRect(0, 0, W, H2);
    g.fillStyle = css(accent); g.fillRect(0, H2 - 3, W, 3);
    pixText(g, 'WELCOME', W / 2, 5, 12, '#ffe2a6', 'center');
  }, { text: true });
  B(p, P.ink, 1.7, 0.4, 0.04, 0, 0.42, D / 2 + 0.02);
  B(p, texMat(tex, true, 0xdddddd), 1.6, 0.32, 0.02, 0, 0.46, D / 2 + 0.05, { cast: false });
  // on top: monitor (facing staff), bell, flowers, brochures
  B(p, P.ink, 0.6, 0.38, 0.05, -0.8, H + 0.16, -0.15);
  B(p, P.ink, 0.06, 0.16, 0.06, -0.8, H + 0.06, -0.12);
  dealBell(p, 0.3, H + 0.06, 0.2);
  C(p, mat(0xdfeef2, { opacity: 0.6, rough: 0.2 }), 0.07, 0.06, 0.22, 1.1, H + 0.06, 0.1, 8, { cast: false });
  for (let i = 0; i < 5; i++) {
    B(p, P.leafDark, 0.015, 0.3, 0.015, 1.1 + (i - 2) * 0.03, H + 0.12, 0.1, { rz: (i - 2) * 0.15 });
    B(p, [0xf28fa0, 0xf7d046, 0xffffff, 0xe76f51, 0xf28fa0][i], 0.08, 0.08, 0.08, 1.1 + (i - 2) * 0.07, H + 0.38, 0.1 + (i % 2) * 0.04, { ry: i });
  }
  for (let i = 0; i < 3; i++) B(p, [accent, P.sage, P.terracotta][i], 0.18, 0.24, 0.02, -0.15 + i * 0.12, H + 0.06, 0.25, { rx: -0.3 });
  // (no chair: the receptionist stands behind the desk)
  return [w + 0.16, D + 0.18];
}
// ------------------------------------------------------------------ room assembly helpers
function roomCtx(size) {
  const group = new THREE.Group();
  const colliders = [];
  const IN = size / 2 - 0.15; // inner wall face
  // turned props get a turned collider (touch.js placeBox), square ones an axis-aligned box
  const aabb = (x, z, w, d, ry) => placeBox(0, 0, w / 2, d / 2, ry, x, z);
  // freestanding, at (x,z)
  const at = (x, z, ry, fn, ...args) => {
    const g = G(group, x, 0, z, ry);
    const fp = fn(g, ...args);
    if (fp && fp[2] !== false) colliders.push(aabb(x, z, fp[0], fp[1], ry));
    return g;
  };
  // backed against a wall: side in N/S/E/W, pos along the wall
  const wall = (side, pos, fn, ...args) => {
    const g = G(group);
    const fp = fn(g, ...args) || [0.4, 0.4, false];
    const d = fp[1], gap = 0.03;
    let x, z, ry;
    if (side === 'N') { x = pos; z = -IN + d / 2 + gap; ry = 0; }
    else if (side === 'S') { x = pos; z = IN - d / 2 - gap; ry = PI; }
    else if (side === 'W') { x = -IN + d / 2 + gap; z = pos; ry = HALF_PI; }
    else { x = IN - d / 2 - gap; z = pos; ry = -HALF_PI; }
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    if (fp[2] !== false) colliders.push(aabb(x, z, fp[0], fp[1], ry));
    return g;
  };
  // mounted on the wall face (no collider)
  const mount = (side, pos, fn, ...args) => {
    const g = G(group);
    fn(g, ...args);
    if (side === 'N') { g.position.set(pos, 0, -IN); }
    else if (side === 'W') { g.position.set(-IN, 0, pos); g.rotation.y = HALF_PI; }
    else if (side === 'S') { g.position.set(pos, 0, IN); g.rotation.y = PI; }
    else { g.position.set(IN, 0, pos); g.rotation.y = -HALF_PI; }
    return g;
  };
  const finish = () => { bake(group); animateBlinks(group); group.userData.roomColliders = colliders; return { group, colliders }; };
  return { group, colliders, at, wall, mount, finish, IN };
}

// ================================================================== hiring office additions

// ------------------------------------------------------------------ host desk
// A host's desk with a glowing ring + bobbing arrow while the visitor is close.
// Built around the local origin; the front (+z) faces the visitor. `items(group, r, top)` dresses the desk.
export function buildDesk({ id, label: text, color, items = null }) {
  const r = rng(hashStr('desk:' + id));
  const accent = color;
  const group = new THREE.Group();
  group.name = 'desk:' + id;
  const colliders = [];
  const TOP = 0.78;

  const deskWood = pick(r, [P.wood, 0xc49a6c, 0xa97b52]);
  const deskDark = shade(deskWood, -0.25);
  B(group, deskWood, 2.2, 0.08, 1.0, 0, TOP - 0.08, 0);
  B(group, deskDark, 2.16, 0.04, 0.96, 0, TOP - 0.12, 0);
  const drawerC = pick(r, [P.cream, shade(accent, 0.55), P.woodLight]);
  for (const sx of [1, -1]) {
    B(group, deskDark, 0.56, TOP - 0.12, 0.86, sx * 0.77, 0, 0.02);
    for (let i = 0; i < 3; i++) {
      const y = 0.06 + i * 0.2;
      B(group, drawerC, 0.48, 0.17, 0.03, sx * 0.77, y, 0.46);
      B(group, P.ink, 0.14, 0.025, 0.02, sx * 0.77, y + 0.11, 0.485, { cast: false });
    }
  }
  B(group, shade(deskWood, -0.12), 0.98, 0.5, 0.05, 0, 0.12, 0.42); // front panel
  B(group, accent, 0.9, 0.1, 0.02, 0, 0.46, 0.455, { cast: false }); // accent stripe
  colliders.push({ minX: -1.1, maxX: 1.1, minZ: -0.5, maxZ: 0.5 });
  if (items) items(group, r, TOP);

  // --- highlight bits (animated, not baked) ---
  const ringMat = new THREE.MeshBasicMaterial({ color: mix(accent, 0xffffff, 0.12), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const marker = G(group, 0, 0, 1.4);
  marker.userData.keep = true;
  marker.visible = false;
  {
    const S = 1.45, T = 0.13, L = 0.46;
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      B(marker, ringMat, L, 0.02, T, sx * (S / 2 - L / 2), 0.012, sz * (S / 2 - T / 2), { cast: false });
      B(marker, ringMat, T, 0.02, L, sx * (S / 2 - T / 2), 0.012, sz * (S / 2 - L / 2), { cast: false });
    }
    B(marker, fillMat, S - 0.25, 0.01, S - 0.25, 0, 0.008, 0, { cast: false });
    B(marker, ringMat, 0.22, 0.02, 0.07, -0.06, 0.012, -0.32, { ry: -0.6, cast: false });
    B(marker, ringMat, 0.22, 0.02, 0.07, 0.06, 0.012, -0.32, { ry: 0.6, cast: false });
  }
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffe2a6, toneMapped: false });
  const arrowEdge = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
  const arrow = G(group, 0, 3.0, -1.0, PI / 4);
  arrow.userData.keep = true;
  arrow.visible = false;
  {
    const v = 0.16;
    const rows = [[-2, -1, 0, 1, 2], [-1, 0, 1], [0]];
    rows.forEach((row, ri) => row.forEach((cx) => {
      const edge = ri === 0 || Math.abs(cx) === rows[ri].length >> 1;
      B(arrow, edge ? arrowEdge : arrowMat, v, v, v * 0.9, cx * v, -ri * v, 0, { cast: false });
    }));
    B(arrow, arrowMat, v, v * 2, v * 0.9, 0, v, 0, { cast: false });
  }

  const label = makeLabel(text, { bg: '#2b2530', fg: '#fff3dc', scale: 0.6, accent: css(accent), wrap: 22 });
  const labelHi = makeLabel(text, { bg: css(shade(accent, -0.08)), fg: '#ffffff', scale: 0.6, accent: '#ffe2a6', wrap: 22 });
  const LABEL_Y = 2.35;
  label.position.set(0, LABEL_Y, -1.0);
  labelHi.position.copy(label.position);
  labelHi.renderOrder = 11;
  labelHi.material.opacity = 0;
  labelHi.visible = false;
  group.add(label, labelHi);

  bake(marker);
  bake(arrow);
  bake(group);

  let target = 0, t = 0, last = performance.now();
  label.onBeforeRender = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t += (target - t) * Math.min(1, dt * 9);
    if (Math.abs(target - t) < 0.002) t = target;
    const time = now / 1000;
    const base = label.userData.baseScale;
    if (base) label.scale.copy(base).multiplyScalar(1 + 0.22 * t);
    label.position.y = LABEL_Y + 0.14 * t + Math.sin(time * 2.4) * 0.04 * t;
    const hb = labelHi.userData.baseScale;
    if (hb) labelHi.scale.copy(hb).multiplyScalar(1 + 0.22 * t);
    labelHi.position.y = label.position.y;
    labelHi.material.opacity = t;
    labelHi.visible = t > 0.01;
    const on = t > 0.01;
    marker.visible = on;
    arrow.visible = on;
    if (on) {
      ringMat.opacity = t * (0.8 + 0.2 * Math.sin(time * 5));
      fillMat.opacity = t * (0.22 + 0.06 * Math.sin(time * 5));
      const s = 1 + 0.04 * Math.sin(time * 5);
      marker.scale.set(s, 1, s);
      // Billboard about y: face the camera (yaw PI/4) whatever way the desk is turned.
      group.getWorldQuaternion(_q1);
      arrow.quaternion.copy(_q1.invert()).multiply(_q2.setFromAxisAngle(_yAxis, PI / 4));
      arrow.position.y = 3.0 + 0.12 * t + Math.sin(time * 3.2) * 0.09;
      arrow.scale.setScalar(t);
    }
  };

  return { group, colliders, setHighlight(on) { target = on ? 1 : 0; } };
}

// ------------------------------------------------------------------ desk-top items
function calculator(p, x, y, z, ry = 0) {
  const g = G(p, x, y, z, ry);
  B(g, 0x3a3440, 0.2, 0.04, 0.26, 0, 0, 0, { rx: -0.08 });
  B(g, glow(0xbfe8a8), 0.15, 0.01, 0.06, 0, 0.045, -0.08, { cast: false });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) B(g, i === 2 && j === 2 ? P.terracotta : P.cream, 0.035, 0.012, 0.035, -0.05 + i * 0.05, 0.04, 0.0 + j * 0.05, { cast: false });
}
function moneyStack(p, x, y, z, n = 3, ry = 0) {
  const g = G(p, x, y, z, ry);
  for (let i = 0; i < n; i++) {
    B(g, 0x8cbf72, 0.3, 0.06, 0.15, (i % 2) * 0.02, i * 0.06, 0);
    B(g, 0xf3e6cc, 0.05, 0.062, 0.152, (i % 2) * 0.02, i * 0.06, 0, { cast: false });
  }
}
function goldBar(p, x, y, z, ry = 0) {
  B(p, mat(0xe2b54a, { metal: 0.6, rough: 0.3 }), 0.26, 0.08, 0.12, x, y, z, { ry });
  B(p, mat(0xf0cc6a, { metal: 0.6, rough: 0.3 }), 0.2, 0.03, 0.08, x, y + 0.08, z, { ry });
}
function blueprintRoll(p, x, y, z, ry = 0, color = 0x9ec3e6, len = 0.7) {
  C(p, color, 0.05, 0.05, len, x, y - len / 2 + 0.05, z, 8, { rz: HALF_PI, ry });
}
function miniGlobe(p, x, y, z, s = 1) {
  B(p, P.woodDark, 0.18 * s, 0.04 * s, 0.18 * s, x, y, z);
  B(p, 0xb8893f, 0.03 * s, 0.14 * s, 0.03 * s, x, y + 0.04 * s, z);
  B(p, 0x6aaee6, 0.26 * s, 0.26 * s, 0.26 * s, x, y + 0.14 * s, z, { ry: 0.5, rz: 0.4 });
  B(p, P.leaf, 0.14 * s, 0.1 * s, 0.14 * s, x + 0.04 * s, y + 0.24 * s, z, { ry: 0.9, rz: 0.4, cast: false });
  B(p, P.leaf, 0.1 * s, 0.08 * s, 0.1 * s, x - 0.06 * s, y + 0.16 * s, z + 0.08 * s, { ry: 0.2, cast: false });
}
function passport(p, x, y, z, ry = 0) {
  B(p, 0x2f4a7a, 0.12, 0.025, 0.17, x, y, z, { ry });
  B(p, 0xe2b54a, 0.05, 0.005, 0.05, x, y + 0.025, z, { ry, cast: false });
}
function nameplate(p, text, x, y, z, accent) {
  const tex = canvasTex(96, 20, (g, W, H) => {
    g.fillStyle = '#2b2530'; g.fillRect(0, 0, W, H);
    g.fillStyle = css(accent); g.fillRect(0, H - 2, W, 2);
    pixText(g, text, W / 2, 4, 10, '#ffe2a6', 'center');
  }, { text: true });
  B(p, P.woodDark, 0.62, 0.05, 0.12, x, y, z);
  B(p, texMat(tex, true, 0xdddddd), 0.58, 0.13, 0.02, x, y + 0.04, z + 0.03, { rx: -0.25, cast: false });
}
function pastryPlate(p, x, y, z) {
  C(p, P.cream, 0.16, 0.14, 0.02, x, y, z, 10);
  for (let i = 0; i < 3; i++) B(p, [0xe0a050, 0xc97c3c, 0xf2c98a][i], 0.08, 0.05, 0.06, x - 0.06 + i * 0.06, y + 0.02, z + (i % 2) * 0.05, { ry: i });
}

export const DESK_ITEMS = {
  payroll: (g, r, top) => { calculator(g, 0.5, top, 0.15, -0.2); moneyStack(g, -0.45, top, 0.05, 3, 0.3); paperStack(g, r, 0.0, top, -0.15); mug(g, P.sage, 0.85, top, -0.2); },
  architecture: (g, r, top) => { blueprintRoll(g, -0.35, top, 0.1, 0.3); blueprintRoll(g, -0.25, top + 0.1, 0.05, 0.1, 0xf3e6cc); pencilCup(g, r, 0.75, top, -0.2); deskLamp(g, 0x5b8def, 0.3, top, -0.25, 1); },
  corner: (g, r, top) => { nameplate(g, 'CORNER OFFICE', 0, top, 0.25, 0x9a6bd1); photoFrame(g, r, -0.75, top, -0.2, 0.4); deskPlant(g, r, 0.8, top, -0.2); mug(g, P.terracotta, 0.5, top, 0.05); },
  travel: (g, r, top) => { miniGlobe(g, -0.7, top, -0.15); passport(g, 0.2, top, 0.15, 0.3); passport(g, 0.25, top + 0.025, 0.12, -0.1); paperStack(g, r, 0.7, top, -0.05); },
  culture: (g, r, top) => { pastryPlate(g, -0.4, top, 0.05); mug(g, 0xd1a531, 0.3, top, 0.12); duck(g, 0.75, top, -0.1, -0.4); deskPlant(g, r, -0.85, top, -0.25); },
};

// ------------------------------------------------------------------ set pieces
function safe(p, r) {
  const body = 0x46565c, dark = 0x2c3539;
  B(p, dark, 1.0, 0.1, 0.8, 0, 0, 0);
  B(p, body, 0.96, 1.15, 0.76, 0, 0.1, 0);
  B(p, shade(body, 0.1), 0.98, 0.06, 0.78, 0, 1.25, 0);
  B(p, shade(body, 0.06), 0.78, 0.95, 0.03, 0, 0.2, 0.39);           // door
  const brass = mat(0xc8913a, { metal: 0.6, rough: 0.35 });
  C(p, brass, 0.14, 0.14, 0.05, 0.08, 0.66 - 0.025, 0.42, 12, { rx: HALF_PI }); // dial
  C(p, P.ink, 0.05, 0.05, 0.06, 0.08, 0.66 - 0.03, 0.43, 8, { rx: HALF_PI });
  for (const dy of [-0.06, 0.06]) B(p, brass, 0.22, 0.03, 0.04, -0.22, 0.66 + dy, 0.42); // handle
  for (const y of [0.32, 1.0]) B(p, brass, 0.05, 0.1, 0.05, 0.4, y, 0.4);   // hinges
  moneyStack(p, -0.2, 1.31, 0, 2, 0.2);
  goldBar(p, 0.2, 1.31, -0.1, -0.2);
  goldBar(p, 0.24, 1.39, -0.08, 0.1);
  return [1.0, 0.8];
}

function piggyBank(p, x, y, z, ry = 0) {
  const g = G(p, x, y, z, ry);
  const pink = 0xf2a7b8;
  B(g, pink, 0.36, 0.26, 0.24, 0, 0.06, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(g, shade(pink, -0.12), 0.06, 0.07, 0.06, sx * 0.11, 0, sz * 0.07);
  B(g, shade(pink, -0.1), 0.08, 0.08, 0.12, 0.21, 0.14, 0);             // snout
  for (const sz of [1, -1]) B(g, shade(pink, -0.15), 0.05, 0.07, 0.05, 0.12, 0.32, sz * 0.07); // ears
  B(g, P.ink, 0.12, 0.012, 0.03, -0.02, 0.32, 0, { cast: false });       // coin slot
  B(g, P.ink, 0.02, 0.03, 0.02, 0.17, 0.22, 0.08, { cast: false });
  B(g, P.ink, 0.02, 0.03, 0.02, 0.17, 0.22, -0.08, { cast: false });
}

function drawSystemMap(accent) {
  return (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    const A = css(accent);
    pixText(g, 'SYSTEM MAP', 6, 3, 9, A);
    const box = (x, y, w, h, c, t) => {
      g.fillStyle = '#2b2530'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
      g.fillStyle = c; g.fillRect(x, y, w, h);
      pixText(g, t, x + w / 2, y + 3, 8, '#2b2530', 'center', 400);
    };
    const line = (x0, y0, x1, y1) => {
      g.fillStyle = '#2b2530';
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let s = 0; s <= n; s += 2) g.fillRect(Math.round(x0 + (x1 - x0) * s / n), Math.round(y0 + (y1 - y0) * s / n), 1, 1);
    };
    box(10, 22, 40, 14, '#bfdbfe', 'CRM');
    box(76, 22, 40, 14, '#fde68a', 'BILLING');
    box(142, 22, 40, 14, '#a7f3d0', 'DATA');
    box(43, 56, 40, 14, '#fca5a5', 'AI');
    box(109, 56, 40, 14, '#e9d5ff', 'BI');
    line(50, 29, 76, 29); line(116, 29, 142, 29); line(30, 36, 63, 56); line(96, 36, 63, 56); line(162, 36, 129, 56); line(83, 63, 109, 63);
    g.fillStyle = '#c9714f'; g.fillRect(150, 76, 34, 9);
    pixText(g, 'v2 !!', 153, 77, 8, '#ffffff');
  };
}

function draftingTable(p, r, accent) {
  const W = 1.7, D = 1.05, H = 0.95;
  for (const sx of [1, -1]) {
    B(p, P.woodDark, 0.07, H, 0.07, sx * (W / 2 - 0.1), 0, -D / 2 + 0.12);
    B(p, P.woodDark, 0.07, H - 0.25, 0.07, sx * (W / 2 - 0.1), 0, D / 2 - 0.12);
    B(p, P.woodDark, 0.07, 0.07, D - 0.2, sx * (W / 2 - 0.1), 0.2, 0);
  }
  B(p, P.woodDark, W - 0.2, 0.06, 0.06, 0, 0.2, 0);
  const tex = canvasTex(96, 60, (g, Wt, Ht) => {
    g.fillStyle = '#2f5d9e'; g.fillRect(0, 0, Wt, Ht);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    for (let x = 0; x < Wt; x += 6) g.fillRect(x, 0, 1, Ht);
    for (let y = 0; y < Ht; y += 6) g.fillRect(0, y, Wt, 1);
    g.fillStyle = '#eaf2ff';
    const rect = (x, y, w, h) => { g.fillRect(x, y, w, 1); g.fillRect(x, y + h, w + 1, 1); g.fillRect(x, y, 1, h); g.fillRect(x + w, y, 1, h); };
    rect(8, 8, 30, 20); rect(46, 8, 40, 20); rect(8, 34, 78, 18); rect(30, 14, 10, 8);
    g.fillRect(38, 17, 8, 1); g.fillRect(50, 28, 1, 6);
    pixText(g, 'ARCH v2', 50, 38, 8, '#ffe2a6');
  }, { text: true });
  const top = G(p, 0, H - 0.1, 0.05);
  top.rotation.x = 0.32;
  B(top, P.woodLight, W, 0.05, D, 0, 0, 0);
  B(top, texMat(tex), W - 0.18, 0.01, D - 0.2, 0, 0.05, 0, { cast: false });
  B(top, P.woodDark, W, 0.06, 0.05, 0, 0.05, D / 2 - 0.02); // pencil lip
  B(top, 0xf2c14e, 0.4, 0.02, 0.02, -0.3, 0.1, D / 2 - 0.05, { cast: false });
  B(top, P.ink, 0.5, 0.015, 0.04, 0.25, 0.06, 0.1, { ry: 0.6, cast: false }); // ruler
  // stool + bin of rolled plans
  C(p, P.woodDark, 0.2, 0.2, 0.06, 0.2, 0.62, D / 2 + 0.5, 10);
  C(p, P.metal, 0.03, 0.03, 0.62, 0.2, 0, D / 2 + 0.5, 6);
  C(p, P.ink, 0.18, 0.2, 0.04, 0.2, 0, D / 2 + 0.5, 8);
  C(p, shade(accent, -0.2), 0.2, 0.18, 0.5, -W / 2 - 0.35, 0, 0.2, 8);
  for (let i = 0; i < 5; i++) C(p, pick(r, [0x9ec3e6, 0xf3e6cc, 0xeaf2ff]), 0.045, 0.045, 0.55 + r() * 0.25, -W / 2 - 0.35 + (r() - 0.5) * 0.2, 0.25, 0.2 + (r() - 0.5) * 0.2, 6, { rz: (r() - 0.5) * 0.3 });
  return [W + 0.6, D + 0.6];
}

function puttingGreen(p, r) {
  const W = 3.2, D = 1.3;
  B(p, 0x3f7a3a, W, 0.03, D, 0, 0, 0, { cast: false });
  B(p, 0x5f9e4f, W - 0.12, 0.04, D - 0.12, 0, 0, 0, { cast: false });
  C(p, 0x1d1a20, 0.08, 0.08, 0.045, W / 2 - 0.4, 0.0, 0, 10, { cast: false }); // hole
  B(p, 0xf3efe6, 0.02, 0.6, 0.02, W / 2 - 0.4, 0.04, 0);                      // flag pole
  B(p, 0xd23b3b, 0.22, 0.14, 0.01, W / 2 - 0.29, 0.48, 0);
  C(p, 0xffffff, 0.04, 0.04, 0.07, -0.4, 0.04, 0.15, 8);                      // ball
  B(p, P.metal, 0.03, 0.03, 0.8, -0.9, 0.06, -0.2, { ry: 0.5 });              // putter
  B(p, P.ink, 0.14, 0.05, 0.05, -1.08, 0.04, -0.52, { ry: 0.5 });
  return [W, D, false];
}

function pingPongTable(p, r, accent) {
  const W = 2.4, D = 1.36, H = 0.74;
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.ink, 0.07, H - 0.05, 0.07, sx * (W / 2 - 0.2), 0, sz * (D / 2 - 0.15));
  B(p, 0x2f7a62, W, 0.05, D, 0, H - 0.05, 0);
  B(p, 0xffffff, W, 0.052, 0.03, 0, H - 0.05, 0, { cast: false });
  B(p, 0xffffff, 0.03, 0.052, D, 0, H - 0.05, 0, { cast: false });
  B(p, 0xf3efe6, 0.03, 0.16, D + 0.1, 0, H, 0);           // net
  B(p, P.ink, 0.05, 0.18, 0.05, 0, H, D / 2 + 0.06);
  B(p, P.ink, 0.05, 0.18, 0.05, 0, H, -D / 2 - 0.06);
  for (const [x, c] of [[-0.7, 0xd23b3b], [0.75, accent]]) {
    C(p, c, 0.09, 0.09, 0.02, x, H, 0.25, 10);
    B(p, P.woodLight, 0.04, 0.02, 0.12, x, H, 0.38);
  }
  C(p, 0xff9a3c, 0.025, 0.025, 0.05, 0.3, H, -0.2, 8);
  return [W, D];
}

function suitcase(p, r, { color = 0xc9714f, w = 0.55, h = 0.75, d = 0.28 } = {}) {
  B(p, color, w, h, d, 0, 0.05, 0);
  for (const sx of [1, -1]) B(p, P.ink, 0.05, 0.05, 0.05, sx * (w / 2 - 0.06), 0, 0);
  B(p, shade(color, -0.2), w + 0.02, 0.04, d + 0.02, 0, 0.05 + h * 0.5, 0);
  B(p, P.ink, 0.04, 0.22, 0.04, -0.1, 0.05 + h, 0);
  B(p, P.ink, 0.04, 0.22, 0.04, 0.1, 0.05 + h, 0);
  B(p, P.ink, 0.24, 0.04, 0.04, 0, 0.27 + h, 0);
  const stickers = [0xf3e6cc, 0x6aaee6, 0xf2c14e, 0x9fb48f];
  for (let i = 0; i < 2; i++) B(p, pick(r, stickers), 0.14, 0.12, 0.01, (r() - 0.5) * (w - 0.2), 0.2 + r() * (h - 0.35), d / 2 + 0.005, { rz: (r() - 0.5) * 0.5, cast: false });
  return [w, d];
}

function floorGlobe(p) {
  B(p, P.woodDark, 0.5, 0.06, 0.5, 0, 0, 0);
  for (const sx of [1, -1]) B(p, P.woodDark, 0.06, 0.6, 0.06, sx * 0.18, 0.06, 0);
  C(p, 0xb8893f, 0.48, 0.48, 0.04, 0, 1.0 - 0.02, 0, 16, { rx: HALF_PI, metal: 0.5, rough: 0.4 });
  B(p, 0x6aaee6, 0.62, 0.62, 0.62, 0, 0.68, 0, { ry: 0.4, rz: 0.35 });
  B(p, P.leaf, 0.36, 0.22, 0.3, 0.1, 1.0, 0.1, { ry: 0.9, rz: 0.35, cast: false });
  B(p, P.leaf, 0.24, 0.28, 0.2, -0.16, 0.8, 0.18, { ry: 0.2, cast: false });
  B(p, 0xf3e6cc, 0.2, 0.06, 0.2, 0.02, 1.26, -0.02, { ry: 0.4, rz: 0.35, cast: false });
  return [0.62, 0.62];
}

function drawCork(g, W, H) {
  g.fillStyle = '#c08a52'; g.fillRect(0, 0, W, H);
  const rr = rng(1234);
  for (let i = 0; i < 520; i++) { g.fillStyle = rr() < 0.5 ? '#a8733f' : '#d39d63'; g.fillRect(Math.floor(rr() * W), Math.floor(rr() * H), 1, 1); }
  g.fillStyle = '#2b2530'; g.fillRect(0, 0, W, 16);
  pixText(g, 'RIVALS BOARD', W / 2, 3, 10, '#ffe2a6', 'center');
  const notes = ['#fde68a', '#fbcfe8', '#bfdbfe', '#a7f3d0', '#fff6e6', '#fca5a5'];
  for (let i = 0; i < 6; i++) {
    const x = 8 + (i % 3) * 50 + Math.floor(rr() * 6), y = 22 + Math.floor(i / 3) * 36 + Math.floor(rr() * 4);
    g.fillStyle = 'rgba(40,20,10,0.3)'; g.fillRect(x + 2, y + 2, 38, 28);
    g.fillStyle = notes[i]; g.fillRect(x, y, 38, 28);
    g.fillStyle = 'rgba(43,37,48,0.45)';
    for (let k = 0; k < 3; k++) g.fillRect(x + 4, y + 8 + k * 6, 22 + Math.floor(rr() * 10), 1);
    g.fillStyle = ['#d23b3b', '#2b2530', '#5b8def'][i % 3]; g.fillRect(x + 17, y + 1, 4, 4);
  }
}

function corkboard(p, r) {
  const W = 2.6, Hh = 1.5, y0 = 0.7;
  for (const sx of [1, -1]) {
    B(p, P.woodDark, 0.09, y0 + Hh + 0.2, 0.09, sx * (W / 2 + 0.05), 0, 0);
    B(p, P.woodDark, 0.14, 0.06, 0.6, sx * (W / 2 + 0.05), 0, 0);
  }
  const tex = canvasTex(160, 92, drawCork, { text: true });
  framed(p, tex, { w: W, h: Hh, y0, frame: P.woodDark, border: 0.08, depth: 0.06 });
  B(p, P.woodDark, W * 0.8, 0.05, 0.14, 0, y0 - 0.1, 0.08); // little ledge
  for (let i = 0; i < 3; i++) B(p, [0xfde68a, 0xfbcfe8, 0xbfdbfe][i], 0.18, 0.02, 0.12, -0.3 + i * 0.25, y0 - 0.05, 0.08, { ry: (r() - 0.5) * 0.4 });
  C(p, P.ink, 0.03, 0.03, 0.14, 0.75, y0 - 0.05, 0.08, 6, { rz: HALF_PI });
  return [W + 0.2, 0.6];
}

function mailCounter(p, r, accent) {
  const W = 1.9, D = 0.7, H = 1.0;
  B(p, P.woodDark, W, 0.08, D, 0, 0, 0);
  B(p, 0x6a86b0, W, H - 0.08, D, 0, 0.08, 0);
  B(p, P.woodLight, W + 0.1, 0.06, D + 0.1, 0, H, 0);
  for (let i = 0; i < 6; i++) B(p, shade(0x6a86b0, i % 2 ? -0.08 : 0.06), 0.24, H - 0.3, 0.02, -W / 2 + 0.2 + i * 0.3, 0.16, D / 2);
  // brass mail slot with a letter poking in
  const brass = mat(0xc8913a, { metal: 0.6, rough: 0.35 });
  B(p, brass, 0.7, 0.24, 0.04, 0, 0.55, D / 2 + 0.02);
  B(p, P.ink, 0.54, 0.05, 0.02, 0, 0.64, D / 2 + 0.045, { cast: false });
  B(p, 0xfaf4e6, 0.36, 0.2, 0.02, 0.04, 0.62, D / 2 + 0.07, { rz: 0.06, cast: false });
  B(p, 0xd23b3b, 0.06, 0.06, 0.01, 0.14, 0.7, D / 2 + 0.085, { cast: false });
  const tex = canvasTex(64, 16, (g, Wt, Ht) => { g.fillStyle = '#2b2530'; g.fillRect(0, 0, Wt, Ht); pixText(g, 'MAIL', Wt / 2, 3, 10, '#ffe2a6', 'center'); }, { text: true });
  B(p, texMat(tex, true, 0xdddddd), 0.4, 0.1, 0.02, 0, 0.37, D / 2 + 0.03, { cast: false });
  // parcels + a scale on top
  crate(G(p, 0.55, H + 0.06, -0.05, 0.2), r, { s: 0.32, wood: 0xc9a66b });
  B(p, 0xd9b48a, 0.34, 0.18, 0.26, 0.6, H + 0.38, -0.05, { ry: -0.1 });
  B(p, 0xf3e6cc, 0.35, 0.03, 0.05, 0.6, H + 0.44, -0.05, { ry: -0.1, cast: false });
  B(p, P.metal, 0.3, 0.06, 0.26, -0.5, H + 0.06, 0);
  B(p, 0xfaf4e6, 0.26, 0.02, 0.2, -0.5, H + 0.12, 0, { ry: 0.2 });
  for (let i = 0; i < 3; i++) B(p, [0xfaf4e6, 0xfde68a, 0xbfdbfe][i], 0.22, 0.015, 0.14, -0.05 + i * 0.03, H + 0.06 + i * 0.015, 0.1, { ry: (r() - 0.5) * 0.5, cast: false });
  return [W + 0.1, D + 0.1];
}

function pigeonholes(p, r, { w = 1.7, h = 1.3, d = 0.42 } = {}) {
  const wood = P.woodLight;
  B(p, wood, w, h, d, 0, 0, 0);
  const nx = 5, ny = 4;
  const cw = (w - 0.1) / nx, chh = (h - 0.1) / ny;
  const paper = [0xfaf4e6, 0xfde68a, 0xbfdbfe, 0xfbcfe8, 0xf3e6cc];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const x = -w / 2 + 0.05 + (i + 0.5) * cw, y = 0.05 + j * chh;
    B(p, shade(wood, -0.38), cw - 0.04, chh - 0.04, 0.02, x, y + 0.02, d / 2);
    if (r() < 0.6) B(p, pick(r, paper), cw - 0.1, 0.1 + r() * 0.08, 0.06, x, y + 0.04, d / 2 + 0.02, { rz: (r() - 0.5) * 0.2, cast: false });
  }
  return [w, d];
}

// A call-centre headset sized for the avatar's head (avatar root coordinates).
export function makeHeadset() {
  const g = new THREE.Group();
  g.name = 'headset';
  const band = 0x2b2530, cup = 0x3a3440, pad = 0xe0a45a;
  B(g, band, 0.76, 0.045, 0.08, 0, 1.42, -0.02);
  for (const s of [1, -1]) {
    B(g, band, 0.045, 0.36, 0.08, s * 0.38, 1.07, -0.02);
    B(g, cup, 0.08, 0.17, 0.17, s * 0.39, 0.93, -0.02);
    B(g, pad, 0.02, 0.1, 0.1, s * 0.435, 0.965, -0.02, { cast: false });
  }
  B(g, band, 0.03, 0.03, 0.42, 0.265, 0.91, 0.16, { ry: -0.66 });   // mic boom
  B(g, 0xd23b3b, 0.07, 0.07, 0.07, 0.12, 0.88, 0.33);               // mic
  return g;
}

// ------------------------------------------------------------------ themed fill (rooms)
// Same conventions as the room-scale props above: built around the local origin, front faces +z,
// sits on y=0, returns its footprint [w, d] (or [w, d, false] for no collider).

function officeChair(p, color, x = 0, z = 0, ry = 0) { // the sitter faces +z
  const g = G(p, x, 0, z, ry);
  B(g, P.ink, 0.5, 0.04, 0.08, 0, 0.02, 0);
  B(g, P.ink, 0.08, 0.04, 0.5, 0, 0.02, 0);
  B(g, P.metal, 0.05, 0.36, 0.05, 0, 0.05, 0);
  B(g, color, 0.48, 0.1, 0.46, 0, 0.4, 0);
  B(g, color, 0.46, 0.52, 0.08, 0, 0.5, -0.22);
  for (const s of [1, -1]) B(g, shade(color, -0.25), 0.05, 0.05, 0.3, s * 0.26, 0.62, -0.02);
  return g;
}
function monitor(p, x, y, z, ry = 0, w = 0.56, screen = 0x7fa6d6) { // screen faces -z
  const g = G(p, x, y, z, ry);
  B(g, P.ink, 0.2, 0.02, 0.14, 0, 0, 0);
  B(g, P.ink, 0.04, 0.18, 0.04, 0, 0.02, 0.02);
  B(g, P.ink, w, 0.34, 0.04, 0, 0.16, 0);
  B(g, glow(screen), w - 0.06, 0.28, 0.01, 0, 0.19, -0.022, { cast: false });
}
// A worker's desk with chair and monitor. The chair is on the -z side, so turn it by PI to show the
// screen to the camera.
function workstation(p, r, accent, { kind = 'plain', chair = accent, wood = P.woodLight } = {}) {
  const T = 0.74, dz = 0.35;
  B(p, wood, 1.4, 0.06, 0.7, 0, T - 0.06, dz);
  for (const sx of [1, -1]) B(p, shade(wood, -0.25), 0.06, T - 0.06, 0.62, sx * 0.64, 0, dz);
  B(p, shade(wood, -0.15), 1.22, 0.32, 0.03, 0, 0.34, dz + 0.32);
  officeChair(p, chair, 0.05, -0.45, (r() - 0.5) * 0.5);
  B(p, P.ink, 0.4, 0.02, 0.13, 0, T, dz - 0.12, { cast: false });
  if (kind === 'dev') {
    monitor(p, -0.3, T, dz + 0.18, 0.22, 0.5, 0x6fd3a8);
    monitor(p, 0.3, T, dz + 0.18, -0.22, 0.5, 0x7fa6d6);
    mug(p, pick(r, [P.terracotta, P.cream, accent]), 0.56, T, dz - 0.1);
    if (r() < 0.5) duck(p, -0.56, T, dz - 0.05, 0.6);
  } else if (kind === 'ledger') {
    monitor(p, 0.15, T, dz + 0.2, -0.1, 0.5, 0x9fd49a);
    calculator(p, -0.4, T, dz - 0.05, 0.25);
    bookStack(p, r, 0.5, T, dz - 0.02);
  } else {
    monitor(p, 0, T, dz + 0.2);
    paperStack(p, r, -0.45, T, dz);
    deskPlant(p, r, 0.52, T, dz + 0.12);
  }
  return [1.5, 1.7];
}

function easelChart(p, r, accent, { title = 'PAY BANDS' } = {}) {
  const tex = canvasTex(64, 48, (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    pixText(g, title, W / 2, 2, 8, '#2b2530', 'center');
    g.fillStyle = '#2b2530'; g.fillRect(6, H - 6, W - 10, 1); g.fillRect(6, 13, 1, H - 18);
    const bars = [6, 10, 9, 15, 19, 25];
    bars.forEach((h, i) => { g.fillStyle = i === 5 ? '#c9714f' : css(accent); g.fillRect(10 + i * 8, H - 6 - h, 5, h); });
    g.fillStyle = '#c9714f';
    for (let i = 0; i < 40; i++) g.fillRect(10 + i, Math.round(H - 12 - i * 0.6), 2, 1);
    g.fillRect(48, 13, 4, 4); // arrow head
  }, { text: true });
  const tilt = -0.12;
  B(p, P.woodDark, 0.06, 1.75, 0.06, -0.42, 0, 0.12, { rz: 0.08, rx: tilt });
  B(p, P.woodDark, 0.06, 1.75, 0.06, 0.42, 0, 0.12, { rz: -0.08, rx: tilt });
  B(p, P.woodDark, 0.06, 1.7, 0.06, 0, 0, -0.32, { rx: 0.22 });
  B(p, P.woodDark, 1.0, 0.05, 0.12, 0, 0.62, 0.12);
  const board = G(p, 0, 0.67, 0.1);
  board.rotation.x = tilt;
  B(board, P.woodLight, 1.0, 0.8, 0.04, 0, 0, 0);
  B(board, texMat(tex), 0.92, 0.72, 0.01, 0, 0.04, 0.025, { cast: false });
  return [1.0, 0.7];
}

function cashPallet(p, r) {
  const wood = 0xc9a66b;
  for (const x of [-0.45, 0, 0.45]) B(p, shade(wood, -0.2), 0.12, 0.1, 0.9, x, 0, 0);
  for (let i = 0; i < 5; i++) B(p, wood, 1.1, 0.04, 0.14, 0, 0.1, -0.36 + i * 0.18);
  const cash = 0x8cbf72, band = 0xf3e6cc;
  for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (layer === 2 && (i + j) % 2) continue;
    const x = -0.34 + i * 0.34, z = -0.27 + j * 0.27, y = 0.14 + layer * 0.17;
    B(p, cash, 0.32, 0.16, 0.25, x, y, z);
    B(p, band, 0.07, 0.165, 0.255, x, y, z, { cast: false });
  }
  goldBar(p, -0.2, 0.65, 0.1, 0.3);
  goldBar(p, 0.15, 0.65, -0.15, -0.2);
  B(p, 0xd23b3b, 0.04, 0.5, 0.92, 0.17, 0.14, 0, { cast: false }); // strap
  return [1.1, 0.9];
}

function coin(p, x, y, z, n = 3) {
  const gold = mat(0xe2b54a, { metal: 0.6, rough: 0.3 });
  for (let i = 0; i < n; i++) C(p, gold, 0.12, 0.12, 0.04, x + (i % 2) * 0.01, y + i * 0.045, z, 10);
}
function bigPiggy(p, r) {
  const g = G(p, 0, 0, 0);
  g.scale.setScalar(3.2);
  piggyBank(g, 0, 0, 0, 0);
  coin(p, 0.9, 0, 0.35, 5);
  coin(p, 1.05, 0, 0.05, 3);
  coin(p, -0.95, 0, 0.3, 4);
  C(p, mat(0xe2b54a, { metal: 0.6, rough: 0.3 }), 0.13, 0.13, 0.03, 0.75, 0.0, 0.55, 10, { rx: 0.3 });
  return [1.4, 0.9];
}

function meetingTable(p, r, { w = 2.4, d = 1.1, wood = P.woodDark, chair = 0x3a3440, items = true } = {}) {
  const T = 0.74;
  B(p, wood, w, 0.07, d, 0, T - 0.07, 0);
  B(p, shade(wood, -0.2), w - 0.3, 0.05, d - 0.3, 0, T - 0.12, 0);
  for (const sx of [1, -1]) B(p, shade(wood, -0.25), 0.12, T - 0.12, d * 0.5, sx * (w / 2 - 0.4), 0, 0);
  const n = Math.max(1, Math.floor(w / 0.8));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + w / n * (i + 0.5);
    officeChair(p, chair, x, -d / 2 - 0.35, (r() - 0.5) * 0.3);
    officeChair(p, chair, x, d / 2 + 0.35, PI + (r() - 0.5) * 0.3);
    if (items) {
      if (r() < 0.6) paperStack(p, r, x, T, -d / 2 + 0.2);
      if (r() < 0.5) mug(p, pick(r, [P.cream, P.terracotta, P.sage]), x + 0.25, T, d / 2 - 0.2);
    }
  }
  return [w + 0.1, d + 1.3];
}

function armchair(p, r, color) { // faces +z
  const dark = shade(color, -0.2);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.woodDark, 0.07, 0.1, 0.07, sx * 0.33, 0, sz * 0.3);
  B(p, dark, 0.86, 0.22, 0.8, 0, 0.1, 0);
  B(p, color, 0.6, 0.14, 0.62, 0, 0.32, 0.06);
  B(p, color, 0.86, 0.62, 0.2, 0, 0.32, -0.3);
  for (const sx of [1, -1]) B(p, color, 0.14, 0.3, 0.8, sx * 0.36, 0.32, 0);
  return [0.86, 0.8];
}

function rollingWhiteboard(p, r, accent, draw) {
  const W = 1.9, Hh = 1.0, y0 = 0.75;
  for (const sx of [1, -1]) {
    B(p, P.metal, 0.05, y0 + Hh + 0.1, 0.05, sx * (W / 2 + 0.06), 0.08, 0, { metal: 0.4, rough: 0.5 });
    B(p, P.ink, 0.08, 0.05, 0.55, sx * (W / 2 + 0.06), 0.03, 0);
    for (const sz of [1, -1]) C(p, P.ink, 0.04, 0.04, 0.06, sx * (W / 2 + 0.06), 0, sz * 0.24, 6);
  }
  const tex = canvasTex(192, 90, draw, { text: true });
  framed(p, tex, { w: W, h: Hh, y0, frame: 0xc9ccd2, border: 0.05, depth: 0.04 });
  B(p, 0xc9ccd2, W * 0.7, 0.03, 0.1, 0, y0 - 0.07, 0.06);
  return [W + 0.2, 0.6];
}

function stickyWall(p, r, { w = 1.8, h = 1.0, y0 = 0.9, title = 'BACKLOG' } = {}) {
  const tex = canvasTex(72, 40, (g, W, H) => {
    g.fillStyle = '#e9e6de'; g.fillRect(0, 0, W, H);
    ['TODO', 'DOING', 'DONE'].forEach((t, i) => { pixText(g, t, 4 + i * 24, 1, 6, '#2b2530', 'left', 400); g.fillStyle = 'rgba(43,37,48,0.4)'; if (i) g.fillRect(i * 24, 0, 1, H); });
    pixText(g, title, W - 2, H - 7, 6, '#9a9a9a', 'right', 400);
  }, { text: true });
  framed(p, tex, { w, h, y0, frame: P.ink, border: 0.04, depth: 0.03 });
  const notes = [0xfde68a, 0xfca5a5, 0xa7f3d0, 0xbfdbfe, 0xfbcfe8];
  for (let col = 0; col < 3; col++) for (let k = 0; k < 4; k++) {
    if (r() < 0.25 + col * 0.1) continue;
    const x = -w / 2 + (col + 0.5) * (w / 3) + (r() - 0.5) * 0.12;
    const y = y0 + h - 0.3 - k * 0.2;
    B(p, pick(r, notes), 0.17, 0.15, 0.012, x, y, 0.045, { rz: (r() - 0.5) * 0.2, cast: false });
  }
  return [w, 0.1, false];
}

function cableTray(p, r, { w = 3.4, y = 2.35 } = {}) { // mounted high on a wall, cables drop down
  B(p, P.metal, w, 0.05, 0.3, 0, y, 0.2, { metal: 0.4, rough: 0.5 });
  for (const s of [1, -1]) B(p, P.metal, w, 0.1, 0.03, 0, y, 0.2 + s * 0.14, { metal: 0.4, rough: 0.5 });
  const cols = [0x5b8def, 0xe2b54a, 0xd23b3b, 0x7dff9a];
  cols.forEach((c, i) => B(p, c, w - 0.1, 0.04, 0.04, 0, y + 0.05, 0.12 + i * 0.05, { cast: false }));
  for (let i = 0; i < 4; i++) B(p, cols[i], 0.04, 0.7, 0.04, w / 2 - 0.3 - i * 0.85, y - 0.65, 0.3, { cast: false });
  return [w, 0.3, false];
}

function departuresBoard(p, r, accent) {
  const W = 2.6, Hh = 1.0, y0 = 1.25;
  const rows = [['LDN', '09:40', 'BOARDING'], ['NYC', '10:15', 'ON TIME'], ['SFO', '11:05', 'ON TIME'], ['SYD', '12:30', 'DELAYED'],
    ['TYO', '13:10', 'ON TIME'], ['LIS', '14:45', 'GATE 7'], ['BER', '15:20', 'ON TIME'], ['SIN', '16:00', 'BOARDING']];
  const c = document.createElement('canvas');
  c.width = 128; c.height = 48;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  let shown = -1;
  const paint = (k) => {
    g.fillStyle = '#16141c'; g.fillRect(0, 0, 128, 48);
    g.fillStyle = css(accent); g.fillRect(0, 0, 128, 9);
    pixText(g, 'DEPARTURES', 64, 1, 7, '#16141c', 'center');
    for (let i = 0; i < 4; i++) {
      const [city, time, status] = rows[(k + i) % rows.length];
      const y = 12 + i * 9;
      g.fillStyle = '#26222e'; g.fillRect(2, y - 1, 124, 8);
      pixText(g, city, 4, y, 7, '#ffe2a6', 'left', 400);
      pixText(g, time, 34, y, 7, '#fff3dc', 'left', 400);
      pixText(g, status, 124, y, 7, status === 'DELAYED' ? '#ff8a7a' : status === 'BOARDING' ? '#7dff9a' : '#bfdbfe', 'right', 400);
    }
    tex.needsUpdate = true;
  };
  paint(0);
  whenFont(() => paint(Math.max(0, shown)));
  for (const sx of [1, -1]) {
    B(p, P.ink, 0.08, y0 + Hh + 0.1, 0.08, sx * (W / 2 - 0.2), 0, -0.04);
    B(p, P.ink, 0.12, 0.05, 0.5, sx * (W / 2 - 0.2), 0, -0.04);
  }
  B(p, P.ink, W + 0.1, Hh + 0.1, 0.1, 0, y0 - 0.05, -0.04);
  const face = B(p, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: 0xdddddd }), W, Hh, 0.02, 0, y0, 0.02, { cast: false, keep: true });
  // the rows flip every few seconds (a canvas repaint, only when it changes)
  face.onBeforeRender = () => {
    const k = Math.floor(performance.now() / 3500) % rows.length;
    if (k !== shown) { shown = k; paint(k); }
  };
  return [W, 0.5];
}

function gateSeats(p, r, color, n = 3) { // a row of joined airport seats, facing +z
  const w = n * 0.62;
  B(p, P.metal, w, 0.06, 0.08, 0, 0.3, -0.05, { metal: 0.4, rough: 0.5 });
  for (const s of [1, -1]) B(p, P.ink, 0.06, 0.3, 0.5, s * (w / 2 - 0.15), 0, -0.05);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.31 + i * 0.62;
    B(p, color, 0.54, 0.08, 0.48, x, 0.38, 0.02);
    B(p, color, 0.54, 0.5, 0.08, x, 0.44, -0.24, { rx: -0.1 });
    B(p, P.ink, 0.06, 0.18, 0.4, x + 0.31, 0.46, 0, { cast: false });
  }
  if (r() < 0.8) { B(p, 0x3a3440, 0.36, 0.26, 0.16, -w / 2 + 0.31, 0.46, 0.05); B(p, P.ink, 0.04, 0.12, 0.04, -w / 2 + 0.31, 0.72, 0.05); }
  return [w, 0.7];
}

function modelPlane(p, r, accent) {
  B(p, P.woodDark, 0.6, 0.08, 0.6, 0, 0, 0);
  B(p, P.cream, 0.44, 0.85, 0.44, 0, 0.08, 0);
  B(p, P.woodDark, 0.5, 0.05, 0.5, 0, 0.93, 0);
  B(p, P.metal, 0.04, 0.3, 0.04, 0, 0.98, 0);
  const pl = G(p, 0, 1.3, 0, 0.6);
  pl.rotation.z = 0.12;
  B(pl, 0xf3f0ea, 0.2, 0.2, 1.3, 0, -0.1, 0);
  B(pl, 0xf3f0ea, 0.14, 0.14, 0.12, 0, -0.07, 0.69);
  B(pl, accent, 1.5, 0.04, 0.32, 0, -0.06, 0.05);
  B(pl, accent, 0.5, 0.04, 0.16, 0, 0.0, -0.58);
  B(pl, accent, 0.04, 0.3, 0.2, 0, 0.0, -0.58);
  for (const s of [1, -1]) C(pl, P.metal, 0.06, 0.06, 0.18, s * 0.4, -0.16, 0.1, 6, { rx: HALF_PI });
  for (let i = 0; i < 4; i++) B(pl, glow(0x9ec3e6), 0.01, 0.04, 0.05, 0.101, -0.03, 0.4 - i * 0.16, { cast: false });
  return [0.6, 0.6];
}

function deckChair(p, r, color) { // a lounger, back at -z
  for (const s of [1, -1]) {
    B(p, P.woodLight, 0.05, 0.05, 1.5, s * 0.3, 0.25, 0.1);
    B(p, P.woodLight, 0.05, 0.25, 0.05, s * 0.3, 0, 0.75);
    B(p, P.woodLight, 0.05, 0.25, 0.05, s * 0.3, 0, -0.3);
  }
  B(p, color, 0.58, 0.05, 1.0, 0, 0.3, 0.3);
  const back = G(p, 0, 0.3, -0.25);
  back.rotation.x = 0.9;
  B(back, color, 0.58, 0.05, 0.75, 0, 0, -0.35);
  for (let i = 0; i < 3; i++) B(p, 0xffffff, 0.58, 0.052, 0.08, 0, 0.3, i * 0.3, { cast: false });
  // laptop resting on it
  B(p, 0xc9ccd2, 0.34, 0.03, 0.24, 0, 0.36, 0.35);
  B(p, 0xc9ccd2, 0.34, 0.22, 0.02, 0, 0.38, 0.24, { rx: -0.3 });
  B(p, glow(0x7fa6d6), 0.3, 0.18, 0.005, 0, 0.4, 0.252, { rx: -0.3, cast: false });
  return [0.7, 1.6];
}

function foosball(p, r, accent) {
  const W = 1.35, D = 0.76, H = 0.86;
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.ink, 0.08, H - 0.2, 0.08, sx * (W / 2 - 0.1), 0, sz * (D / 2 - 0.1));
  B(p, P.woodDark, W, 0.22, D, 0, H - 0.22, 0);
  B(p, 0x3f8a4a, W - 0.1, 0.02, D - 0.1, 0, H - 0.04, 0, { cast: false });
  B(p, 0xffffff, 0.02, 0.022, D - 0.1, 0, H - 0.04, 0, { cast: false });
  for (let i = 0; i < 4; i++) {
    const x = -W / 2 + 0.2 + i * 0.32;
    B(p, P.metal, 0.03, 0.03, D + 0.46, x, H - 0.02, 0, { metal: 0.5, rough: 0.4 });
    const team = i % 2 ? 0xd23b3b : accent;
    B(p, P.ink, 0.07, 0.06, 0.06, x, H - 0.03, (i % 2 ? 1 : -1) * (D / 2 + 0.22));
    for (let k = 0; k < (i === 0 || i === 3 ? 1 : 3); k++) B(p, team, 0.06, 0.14, 0.06, x, H - 0.1, (k - (i === 0 || i === 3 ? 0 : 1)) * 0.2);
  }
  C(p, 0xffffff, 0.025, 0.025, 0.05, 0.05, H - 0.02, 0.1, 8, { cast: false });
  return [W, D + 0.5];
}

function arcade(p, r, accent, title = 'HIRE-O') {
  const body = 0x2b2530;
  B(p, body, 0.78, 1.8, 0.7, 0, 0, -0.05);
  for (const s of [1, -1]) B(p, accent, 0.03, 1.8, 0.72, s * 0.4, 0, -0.05, { cast: false });
  const tex = canvasTex(32, 24, (g, W, H) => {
    g.fillStyle = '#0d0b14'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7dff9a'; for (let i = 0; i < 6; i++) g.fillRect(3 + i * 5, 4, 3, 2);
    g.fillStyle = '#ffe2a6'; g.fillRect(14, 17, 4, 3);
    g.fillStyle = '#fca5a5'; g.fillRect(8, 10, 2, 2); g.fillRect(22, 12, 2, 2);
  });
  B(p, P.ink, 0.62, 0.5, 0.06, 0, 1.0, 0.27, { rx: -0.2 });
  B(p, texMat(tex, true), 0.54, 0.42, 0.02, 0, 1.04, 0.31, { rx: -0.2, cast: false });
  const mq = canvasTex(48, 12, (g, W, H) => { g.fillStyle = css(accent); g.fillRect(0, 0, W, H); pixText(g, title, W / 2, 2, 8, '#2b2530', 'center'); }, { text: true });
  B(p, texMat(mq, true), 0.7, 0.2, 0.02, 0, 1.58, 0.31, { cast: false });
  B(p, shade(body, 0.15), 0.72, 0.1, 0.32, 0, 0.82, 0.38);
  B(p, P.ink, 0.04, 0.12, 0.04, -0.15, 0.92, 0.38);
  C(p, 0xd23b3b, 0.04, 0.04, 0.04, -0.15, 1.03, 0.38, 8);
  for (let i = 0; i < 3; i++) C(p, [0xf2c14e, 0x5b8def, 0x7dff9a][i], 0.035, 0.035, 0.03, 0.05 + i * 0.1, 0.92, 0.4, 8);
  return [0.8, 0.8];
}

function photoWall(p, r, { w = 2.4, h = 0.9, y0 = 0.35, title = 'THE TEAM' } = {}) {
  const tex = canvasTex(96, 36, (g, W, H) => {
    g.fillStyle = '#c08a52'; g.fillRect(0, 0, W, H);
    pixText(g, title, W / 2, 1, 7, '#2b2530', 'center');
    const rr = rng(77);
    const skins = ['#f3cfb3', '#e8b48f', '#c98e66', '#9c6644', '#6b4430'];
    const hair = ['#2a1d17', '#7a4b2a', '#c98b4a', '#8a8a8a'];
    const bg = ['#9fc5e0', '#f4b39a', '#b9d6a0', '#fde68a'];
    for (let i = 0; i < 7; i++) {
      const x = 3 + i * 13, y = 10 + (i % 2) * 3;
      g.fillStyle = '#faf6ee'; g.fillRect(x, y, 11, 14);
      g.fillStyle = bg[i % 4]; g.fillRect(x + 1, y + 1, 9, 9);
      g.fillStyle = skins[Math.floor(rr() * 5)]; g.fillRect(x + 3, y + 3, 5, 6);
      g.fillStyle = hair[Math.floor(rr() * 4)]; g.fillRect(x + 3, y + 2, 5, 2);
      g.fillStyle = '#2b2530'; g.fillRect(x + 4, y + 5, 1, 1); g.fillRect(x + 6, y + 5, 1, 1);
    }
  }, { text: true });
  framed(p, tex, { w, h, y0, frame: P.woodDark, border: 0.06, depth: 0.04 });
  return [w, 0.1, false];
}

function stringLights(p, r, { w = 5, y = 1.38, n = 14 } = {}) { // along a wall top
  B(p, P.ink, w, 0.02, 0.02, 0, y, 0.08, { cast: false });
  const cols = [0xffe2a6, 0xf28fa0, 0x9ec3e6, 0xa7f3d0, 0xfde68a];
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * (w / n);
    const sag = Math.sin(((i + 0.5) / n) * PI * 3) * 0.06;
    B(p, glow(cols[i % cols.length]), 0.07, 0.09, 0.07, x, y - 0.1 - Math.abs(sag), 0.08, { cast: false });
  }
  return [w, 0.1, false];
}

function snackShelf(p, r, { w = 1.5, h = 1.3, d = 0.45 } = {}) {
  const wood = P.woodLight;
  B(p, wood, 0.06, h, d, -w / 2 + 0.03, 0, 0);
  B(p, wood, 0.06, h, d, w / 2 - 0.03, 0, 0);
  B(p, wood, w, 0.06, d, 0, h - 0.06, 0);
  B(p, shade(wood, -0.15), w - 0.1, h - 0.1, 0.03, 0, 0.05, -d / 2 + 0.015);
  const cols = [0xd23b3b, 0xf2c14e, 0x5b8def, 0x7fae64, 0xf28fa0, 0xe2803f, 0x9a6bd1];
  for (let k = 0; k < 3; k++) {
    const y = 0.05 + k * ((h - 0.1) / 3);
    B(p, wood, w - 0.1, 0.04, d - 0.04, 0, y, 0);
    let x = -w / 2 + 0.14;
    while (x < w / 2 - 0.16) {
      if (r() < 0.3) { // a jar of sweets
        C(p, mat(0xe8f1f2, { opacity: 0.6, rough: 0.2 }), 0.08, 0.08, 0.22, x + 0.04, y + 0.04, 0, 8, { cast: false });
        C(p, pick(r, cols), 0.07, 0.07, 0.13, x + 0.04, y + 0.05, 0, 8);
        x += 0.2;
      } else {
        const bw = 0.12 + r() * 0.08, bh = 0.18 + r() * 0.12;
        B(p, pick(r, cols), bw, bh, 0.16, x + bw / 2, y + 0.04, 0.02);
        x += bw + 0.03;
      }
    }
  }
  return [w, d];
}

function highTable(p, r, { w = 1.8, d = 0.6, stools = 0xe0a45a } = {}) { // a bar-height table with stools both sides
  const T = 1.0;
  B(p, P.woodLight, w, 0.06, d, 0, T - 0.06, 0);
  for (const s of [1, -1]) B(p, P.ink, 0.08, T - 0.06, 0.08, s * (w / 2 - 0.2), 0, 0);
  B(p, P.ink, w - 0.3, 0.05, 0.05, 0, 0.25, 0);
  for (let i = 0; i < 2; i++) for (const sz of [1, -1]) {
    const x = (i - 0.5) * (w / 2);
    C(p, P.metal, 0.03, 0.03, 0.66, x, 0, sz * (d / 2 + 0.3), 6);
    C(p, P.ink, 0.16, 0.18, 0.03, x, 0, sz * (d / 2 + 0.3), 8);
    C(p, stools, 0.18, 0.16, 0.07, x, 0.66, sz * (d / 2 + 0.3), 8);
  }
  mug(p, P.cream, -0.3, T, 0.05);
  pastryPlate(p, 0.35, T, -0.05);
  return [w, d + 0.9];
}

function mailCart(p, r) {
  const blue = 0x6a86b0;
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    B(p, P.metal, 0.04, 0.7, 0.04, sx * 0.3, 0.08, sz * 0.45, { metal: 0.4, rough: 0.5 });
    C(p, P.ink, 0.06, 0.06, 0.08, sx * 0.3, 0, sz * 0.45, 6, { rx: HALF_PI });
  }
  B(p, blue, 0.62, 0.42, 0.95, 0, 0.36, 0);
  B(p, shade(blue, -0.25), 0.55, 0.02, 0.88, 0, 0.77, 0, { cast: false });
  const paper = [0xfaf4e6, 0xfde68a, 0xbfdbfe, 0xfbcfe8];
  for (let i = 0; i < 7; i++) B(p, pick(r, paper), 0.36, 0.22, 0.02, (r() - 0.5) * 0.2, 0.64, -0.36 + i * 0.12, { rx: (r() - 0.5) * 0.4, cast: false });
  B(p, 0xd9b48a, 0.3, 0.2, 0.24, 0.05, 0.78, 0.25, { ry: 0.3 });
  B(p, P.metal, 0.6, 0.04, 0.04, 0, 1.0, -0.5, { metal: 0.4, rough: 0.5 });
  return [0.7, 1.1];
}

function parcelStack(p, r) {
  const card = [0xd9b48a, 0xc9a66b, 0xe3c193];
  const boxes = [[0.6, 0.45, 0.5, -0.15, 0, 0], [0.5, 0.35, 0.4, 0.3, 0, 0.12], [0.42, 0.3, 0.36, -0.12, 0.45, 0.02], [0.3, 0.22, 0.26, 0.28, 0.35, 0.1]];
  for (const [w, h, d, x, y, z] of boxes) {
    const ry = (r() - 0.5) * 0.4;
    B(p, pick(r, card), w, h, d, x, y, z, { ry });
    B(p, 0xa07a4a, w + 0.005, 0.05, d * 0.3, x, y + h - 0.045, z, { ry, cast: false });
    if (r() < 0.6) B(p, 0xfaf4e6, w * 0.3, 0.005, d * 0.25, x + w * 0.15, y + h, z + d * 0.2, { ry, cast: false });
  }
  B(p, 0xd23b3b, 0.18, 0.005, 0.1, -0.12, 0.75, 0.0, { cast: false });
  return [1.0, 0.75];
}

function sortingBins(p, r) {
  const blue = 0x6a86b0;
  B(p, P.woodDark, 1.2, 0.5, 0.5, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const x = -0.38 + i * 0.38;
    B(p, [blue, P.sage, 0xe0a45a][i], 0.34, 0.18, 0.42, x, 0.5, 0);
    B(p, shade([blue, P.sage, 0xe0a45a][i], -0.3), 0.28, 0.02, 0.36, x, 0.66, 0, { cast: false });
    for (let k = 0; k < 3; k++) B(p, pick(r, [0xfaf4e6, 0xfde68a, 0xbfdbfe]), 0.26, 0.14, 0.02, x, 0.6, -0.12 + k * 0.1, { rx: -0.2, cast: false });
  }
  B(p, P.ink, 0.12, 0.05, 0.12, 0.55, 0.5, 0.18); // stamp
  B(p, 0xd23b3b, 0.05, 0.08, 0.05, 0.55, 0.55, 0.18);
  return [1.2, 0.5];
}

function orgChart(p, r, accent, { w = 1.5, h = 1.0, y0 = 1.25 } = {}) {
  const tex = canvasTex(60, 40, (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    pixText(g, 'ORG', W / 2, 1, 7, css(accent), 'center');
    const box = (x, y, c) => { g.fillStyle = '#2b2530'; g.fillRect(x - 1, y - 1, 12, 7); g.fillStyle = c; g.fillRect(x, y, 10, 5); };
    g.fillStyle = '#2b2530';
    g.fillRect(29, 16, 1, 4); g.fillRect(9, 20, 42, 1); for (const x of [9, 29, 50]) g.fillRect(x, 20, 1, 4);
    g.fillRect(9, 29, 1, 3); g.fillRect(50, 29, 1, 3);
    box(24, 10, css(accent));
    for (const x of [4, 24, 45]) box(x, 24, '#bfdbfe');
    box(4, 32, '#fde68a'); box(45, 32, '#fde68a');
  });
  framed(p, tex, { w, h, y0, frame: P.woodDark, border: 0.06 });
  return [w, 0.1, false];
}

function barCart(p, r) {
  const brass = mat(0xc8913a, { metal: 0.6, rough: 0.35 });
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, brass, 0.04, 0.8, 0.04, sx * 0.36, 0.05, sz * 0.2);
  for (const sx of [1, -1]) C(p, P.ink, 0.07, 0.07, 0.04, sx * 0.36, 0.0, 0.22, 8, { rx: HALF_PI });
  B(p, P.woodDark, 0.8, 0.04, 0.46, 0, 0.3, 0);
  B(p, P.woodDark, 0.8, 0.04, 0.46, 0, 0.8, 0);
  const bottles = [0x6b3a1e, 0x3f6b4a, 0xb8893f, 0xe8f1f2];
  for (let i = 0; i < 4; i++) {
    const x = -0.27 + i * 0.16;
    C(p, mat(bottles[i], { opacity: 0.85, rough: 0.2 }), 0.05, 0.05, 0.24, x, 0.84, -0.06, 8);
    C(p, bottles[i], 0.02, 0.02, 0.08, x, 1.08, -0.06, 6);
  }
  for (let i = 0; i < 3; i++) C(p, mat(0xe8f1f2, { opacity: 0.6, rough: 0.2 }), 0.04, 0.035, 0.08, -0.2 + i * 0.13, 0.84, 0.12, 8, { cast: false });
  bookStack(p, r, 0, 0.34, 0);
  return [0.8, 0.5];
}

function archiveShelf(p, r, { w = 1.8, h = 1.8, d = 0.5, label = 'TAX' } = {}) { // metal shelving with labelled boxes
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.metal, 0.05, h, 0.05, sx * (w / 2 - 0.03), 0, sz * (d / 2 - 0.03), { metal: 0.4, rough: 0.5 });
  const card = [0xd9b48a, 0xc9a66b, 0xe3c193];
  for (let k = 0; k < 4; k++) {
    const y = 0.08 + k * ((h - 0.1) / 4);
    B(p, P.metal, w, 0.04, d, 0, y, 0, { metal: 0.4, rough: 0.5 });
    if (k === 3 && r() < 0.5) continue;
    let x = -w / 2 + 0.08;
    while (x < w / 2 - 0.4) {
      const bw = 0.34 + r() * 0.06;
      B(p, pick(r, card), bw, 0.28, d - 0.08, x + bw / 2, y + 0.04, 0);
      B(p, 0xfaf4e6, 0.14, 0.08, 0.01, x + bw / 2, y + 0.14, d / 2 - 0.035, { cast: false });
      x += bw + 0.04;
    }
  }
  return [w, d];
}

function dashboardScreen(p, r, accent) { // a big status screen on a stand
  const W = 1.9, Hh = 1.1, y0 = 0.9;
  B(p, P.ink, 0.9, 0.05, 0.5, 0, 0, 0);
  B(p, P.ink, 0.1, y0, 0.1, 0, 0.05, 0);
  B(p, P.ink, W + 0.08, Hh + 0.08, 0.08, 0, y0 - 0.04, 0);
  const tex = canvasTex(96, 56, (g, Wt, Ht) => {
    g.fillStyle = '#121019'; g.fillRect(0, 0, Wt, Ht);
    pixText(g, 'UPTIME 99.9%', 4, 2, 7, '#7dff9a', 'left', 400);
    g.fillStyle = css(accent);
    let y = 34;
    for (let x = 4; x < 60; x++) { y = Math.max(16, Math.min(40, y + (Math.sin(x * 0.7) * 2 | 0))); g.fillRect(x, y, 1, 2); }
    [10, 16, 12, 20, 18].forEach((h, i) => { g.fillStyle = i === 4 ? '#ffc44d' : '#5b8def'; g.fillRect(66 + i * 6, 44 - h, 4, h); });
    g.fillStyle = '#2b2530'; g.fillRect(4, 46, 88, 7);
    pixText(g, 'p95 120ms', 6, 46, 6, '#bfdbfe', 'left', 400);
  }, { text: true });
  B(p, texMat(tex, true, 0xcccccc), W, Hh, 0.02, 0, y0, 0.045, { cast: false });
  return [W, 0.5];
}

function checkinKiosk(p, r, accent) {
  B(p, 0xe9e4da, 0.6, 1.1, 0.5, 0, 0, 0);
  B(p, accent, 0.62, 0.12, 0.52, 0, 1.1, 0);
  B(p, P.ink, 0.5, 0.4, 0.06, 0, 1.25, 0.05, { rx: -0.35 });
  B(p, glow(0x9ec3e6), 0.42, 0.32, 0.01, 0, 1.29, 0.09, { rx: -0.35, cast: false });
  B(p, P.ink, 0.3, 0.03, 0.04, 0, 0.7, 0.26, { cast: false }); // boarding pass slot
  B(p, 0xfaf4e6, 0.18, 0.12, 0.01, 0, 0.62, 0.27, { cast: false });
  return [0.6, 0.5];
}

function luggageTrolley(p, r) {
  B(p, P.metal, 0.6, 0.05, 1.0, 0, 0.12, 0, { metal: 0.4, rough: 0.5 });
  for (const sz of [1, -1]) for (const sx of [1, -1]) C(p, P.ink, 0.07, 0.07, 0.06, sx * 0.25, 0, sz * 0.4, 6, { rx: HALF_PI });
  B(p, P.metal, 0.6, 0.9, 0.04, 0, 0.12, -0.5, { metal: 0.4, rough: 0.5 });
  B(p, P.ink, 0.6, 0.05, 0.05, 0, 1.02, -0.5);
  suitcase(G(p, 0, 0.12, 0.05, 0), r, { color: 0x4f8f8a, w: 0.5, h: 0.55, d: 0.3 });
  B(p, 0x9a6bd1, 0.45, 0.22, 0.5, 0, 0.72, 0.15);
  B(p, 0xf2c14e, 0.3, 0.16, 0.25, 0.05, 0.94, 0.1, { ry: 0.3 });
  return [0.7, 1.1];
}

function recordPlayer(p, x, y, z) {
  B(p, P.woodDark, 0.5, 0.1, 0.4, x, y, z);
  C(p, P.ink, 0.16, 0.16, 0.02, x - 0.05, y + 0.1, z, 12);
  C(p, 0xd23b3b, 0.05, 0.05, 0.022, x - 0.05, y + 0.1, z, 8, { cast: false });
  B(p, P.metal, 0.03, 0.03, 0.2, x + 0.17, y + 0.12, z, { ry: 0.4 });
  for (let i = 0; i < 4; i++) B(p, [0xf2c14e, 0x5b8def, 0xf28fa0, P.cream][i], 0.03, 0.3, 0.3, x + 0.32 + i * 0.035, y, z, { rz: -0.15 });
}

function timeClock(p) { // punch clock + card rack, wall mounted
  B(p, 0xe6e1d6, 0.4, 0.5, 0.2, 0, 1.2, 0.1);
  C(p, 0xfaf4e6, 0.12, 0.12, 0.03, 0, 1.53, 0.2, 12, { rx: HALF_PI, cast: false });
  B(p, P.ink, 0.02, 0.09, 0.01, 0, 1.4, 0.215, { cast: false });
  B(p, P.woodDark, 0.5, 0.6, 0.06, 0.55, 1.1, 0.03);
  for (let i = 0; i < 8; i++) B(p, 0xfaf4e6, 0.1, 0.16, 0.01, 0.38 + (i % 4) * 0.115, 1.17 + Math.floor(i / 4) * 0.26, 0.07, { cast: false });
  return [1.0, 0.2, false];
}

// ------------------------------------------------------------------ rooms
// Room-local coordinates, centred on the cell. Keep the middle of each room clear:
// the host's desk sits there (placed by main.js) and the doorways are at the edge midpoints.
export function decorateStation(room) {
  const ctx = roomCtx(18);
  const { at, wall, mount } = ctx;
  const r = rng(hashStr('room:' + room.id));
  const A = room.color;
  const rugBorder = mix(A, P.ink, 0.35), rugField = mix(P.cream, A, 0.18), rugMotif = mix(A, 0xffffff, 0.15);
  const curtain = mix(A, P.terracotta, 0.3);
  // the host's rug follows the desk (layout.js STATION_POSES), a little toward the visitor
  const pose = STATION_POSES[room.id] || { x: 0, z: -1.4, ry: 0 };
  const deskRug = (w = 5.4, d = 4.2) => at(pose.x + Math.sin(pose.ry) * 0.4, pose.z + Math.cos(pose.ry) * 0.4, pose.ry, rug, r,
    { w, d, border: rugBorder, field: rugField, motif: rugMotif, style: 'frame' });

  switch (room.id) {
    case 'payroll': { // NW cell: tall north + west walls; doors south and east. Desk faces east.
      deskRug();
      at(-7.55, -7.6, 0, safe, r);
      piggyBank(G(ctx.group, -6.3, 0, -8.2), 0, 0, 0, 0.4);
      at(-7.7, -1.2, HALF_PI, cashPallet, r); // under the window, out from behind the room sign
      for (let i = 0; i < 3; i++) wall('N', -4.6 + i * 0.58, filingCabinet, r, { h: 1.25, w: 0.56, d: 0.6, drawers: 3, color: i % 2 ? 0x9fb48f : 0xb3c2a3, open: i === 1 });
      at(-0.8, -6.4, 0.35, easelChart, r, A, { title: 'PAY BANDS' });
      mount('N', 3.6, wallArt, r, { w: 0.9, h: 0.65, y0: 1.45, accent: A });
      const cab = wall('N', 5.6, lowCabinet, r, { w: 2.2, h: 0.62, d: 0.45, wood: P.woodDark, doors: 3 });
      printer(cab, 0.67);
      at(7.9, -7.9, 0, bigPlant, r, { kind: 'snake', s: 1.0 });
      // the clerks' pod: two pairs of desks back to back
      for (const x of [3.0, 4.6]) {
        at(x, -2.85, PI, workstation, r, A, { kind: 'ledger', chair: 0x2f8f86 });
        at(x, -4.95, 0, workstation, r, A, { kind: 'ledger', chair: 0x2f8f86 });
      }
      wall('E', -3.2, bookshelf, r, { w: 1.6, h: 1.9, accent: A, wood: P.woodDark });
      mount('W', -3.6, windowUnit, r, { w: 1.7, h: 1.4, curtain });
      wall('W', 4.4, bookshelf, r, { w: 2.0, h: 1.9, accent: A });
      mount('N', -2.4, sconce, 1.95);
      mount('W', 6.8, sconce, 1.95);
      at(-4.4, 3.8, 0.5, bigPiggy, r);
      at(4.0, 4.6, 0, rug, r, { w: 4.0, d: 3.4, border: rugBorder, field: P.cream, motif: rugMotif, style: 'stripes', fringe: false });
      at(4.0, 4.6, 0, meetingTable, r, { w: 2.4, d: 1.1, wood: P.woodDark, chair: 0x2f8f86 });
      wall('S', 2.9, archiveShelf, r, { w: 1.8 }); // against the south wall, clear of the travel doorway
      mount('E', 3.0, timeClock);
      at(-1.6, 7.8, 0, bigPlant, r, { kind: 'bush', s: 0.8, pot: P.cream });
      wall('S', -5.2, lounge, r, { w: 2.4, color: mix(A, P.sage, 0.5), pillow: P.terracotta });
      at(-8.1, 8.1, 0, floorLamp, {});
      wall('E', -5.6, waterCooler);
      wall('E', 5.2, planterBox, r, { w: 1.4 });
      wall('S', 5.4, sideTable, r, { top: 'plant', accent: A });
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    case 'architecture': { // north-middle: tall north wall; doors south, west, east. Desk angled south-west.
      deskRug(5.0, 4.0);
      mount('N', -4.6, whiteboardWall, r, A, { w: 3.4, h: 1.6, y0: 1.05, draw: drawSystemMap(A) });
      wall('N', -4.6, lowCabinet, r, { w: 2.4, h: 0.6, d: 0.42, wood: P.woodLight, doors: 3 });
      // the server corner: a row on the wall, a row facing it, cables overhead
      for (const x of [4.6, 5.45, 6.3, 7.15, 8.0]) wall('N', x, serverRack, r, A);
      mount('N', 6.3, cableTray, r, { w: 4.4, y: 2.35 });
      for (const x of [5.0, 5.85, 6.7]) at(x, -5.2, 0, serverRack, r, A);
      at(1.4, -6.9, -0.25, rollingWhiteboard, r, A, drawSystemMap(mix(A, P.terracotta, 0.5)));
      mount('N', -1.9, sconce, 1.95);
      at(-7.9, -7.9, 0, bigPlant, r, { kind: 'tree', s: 1.0 });
      wall('W', -5.4, bookshelf, r, { w: 1.8, h: 1.3, accent: A, wood: P.woodLight });
      mount('W', -2.6, stickyWall, r, { w: 1.6, h: 1.0, y0: 0.95 });
      at(-5.0, 4.6, 0, draftingTable, r, A);
      wall('W', 5.6, couch, r, { w: 2.2, color: mix(A, P.cream, 0.3), pillow: 0xd9a441 });
      // the dev pod: four desks, dual monitors
      for (const x of [3.3, 4.9]) {
        at(x, 4.6, PI, workstation, r, A, { kind: 'dev', chair: 0x3d4a6b });
        at(x, 2.5, 0, workstation, r, A, { kind: 'dev', chair: 0x3d4a6b });
      }
      at(-6.4, 6.6, 0, dashboardScreen, r, A); // by the drafting table, clear of the lobby doorway
      at(-3.2, 8.0, 0, bigPlant, r, { kind: 'snake', s: 0.85, pot: P.cream });
      at(-8.1, 8.1, 0, floorLamp, {});
      wall('E', -5.2, filingCabinet, r, { h: 0.8, w: 0.55, d: 0.55, drawers: 2, color: 0xa9b8cf });
      wall('E', 5.2, planterBox, r, { w: 1.4 });
      wall('S', -5.0, planterBox, r, { w: 1.6 });
      wall('S', 5.0, sideTable, r, { top: 'books' });
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    case 'corner': { // NE cell: tall north wall, low east wall; doors west and south. The big diagonal desk.
      at(3.5, -2.9, 0, roundRug, { R: 2.8, rings: [mix(A, P.ink, 0.3), rugField, mix(A, 0xffffff, 0.2), rugField] });
      mount('N', -4.6, windowUnit, r, { w: 2.4, h: 1.5, curtain });
      mount('N', 4.6, windowUnit, r, { w: 2.4, h: 1.5, curtain });
      mount('N', 0, trophyWall, r, A, { w: 2.6 });
      const cab = wall('N', 0, lowCabinet, r, { w: 2.6, h: 0.8, d: 0.48, wood: P.woodDark, doors: 3 });
      smallPlant(G(cab, -0.95, 0.85, 0), r, P.cream);
      at(2.0, -7.9, 0, barCart, r);
      at(-7.9, -7.9, 0, bigPlant, r, { kind: 'tree', s: 1.1 });
      at(7.9, -7.9, 0, bigPlant, r, { kind: 'bush', s: 1.0 });
      at(6.6, -6.4, 0, floorGlobe);
      // the boardroom table
      at(-3.8, -4.0, 0, meetingTable, r, { w: 3.0, d: 1.2, wood: P.woodDark, chair: 0x7a4f3a });
      mount('W', -4.2, orgChart, r, A, { w: 1.4, h: 1.0, y0: 1.25 });
      wall('W', -6.6, bookshelf, r, { w: 1.6, h: 1.9, accent: A, wood: P.woodDark });
      wall('W', 2.9, bookshelf, r, { w: 2.0, h: 1.9, accent: A, wood: P.woodDark });
      wall('W', 5.0, sideTable, r, { top: 'lamp' });
      at(4.4, 4.6, 0, puttingGreen, r);
      wall('E', -4.6, lounge, r, { w: 2.4, color: 0x7a4f3a, pillow: 0xd9a441 });
      // leather armchairs round a coffee table, by the couch
      at(-5.0, 6.4, 0, rug, r, { w: 4.0, d: 3.2, border: mix(A, P.ink, 0.4), field: P.cream, motif: A, style: 'stripes', fringe: false });
      at(-6.0, 5.4, 0, armchair, r, 0x7a4f3a);
      at(-4.0, 5.4, 0, armchair, r, 0x7a4f3a);
      at(-5.0, 6.9, 0, coffeeTable, r, { w: 1.0, d: 0.5 });
      wall('S', -5.0, couch, r, { w: 1.8, color: 0x7a4f3a, pillow: A });
      wall('S', -7.4, sideTable, r, { top: 'books' });
      at(-8.1, 8.1, 0, floorLamp, {});
      at(8.1, 8.1, 0, smallPlant, r);
      wall('E', 6.4, planterBox, r, { w: 1.2 });
      wall('S', 6.2, lowCabinet, r, { w: 1.8, h: 0.7, d: 0.45, wood: P.woodDark, doors: 2 });
      at(-2.6, 4.8, 0, floorLamp, { light: false });
      at(0.6, -0.4, 0, bigPlant, r, { kind: 'tree', s: 0.9 });
      break;
    }
    case 'travel': { // SW cell: tall west wall, low south wall; doors north and east. Check-in counter faces the lobby.
      deskRug(5.0, 3.8);
      mount('W', -4.4, pinboard, r, A, { w: 3.6, h: 1.9, y0: 0.95 });
      mount('N', -4.8, wallClocks, r, A);
      at(-5.6, 0.6, 0, floorGlobe); // out from behind the room sign
      // the gate: departures board and two rows of seats
      at(4.4, -6.5, 0, departuresBoard, r, A);
      at(4.4, -3.55, PI, gateSeats, r, mix(A, P.ink, 0.25));
      at(4.4, -2.85, 0, gateSeats, r, mix(A, P.ink, 0.25));
      const cab = wall('W', 4.6, lowCabinet, r, { w: 2.2, h: 0.62, d: 0.45, wood: P.woodLight, doors: 3 });
      miniGlobe(cab, 0.6, 0.67, 0, 1.3);
      bookStack(cab, r, -0.6, 0.67, 0);
      mount('W', 1.9, sconce, 1.95);
      mount('W', 7.4, sconce, 1.95);
      at(7.8, -7.8, 0, bigPlant, r, { kind: 'palm', s: 1.0 });
      at(-4.8, 4.2, 0, modelPlane, r, A);
      at(2.4, -6.3, 0, checkinKiosk, r, A);
      at(-1.6, 6.0, 0.4, luggageTrolley, r);
      at(0.6, 7.6, 0, rug, r, { w: 3.6, d: 2.0, border: mix(A, P.ink, 0.3), field: 0xf3e6cc, motif: 0x6aaee6, style: 'checker', fringe: false });
      at(-7.2, 7.6, 0.25, suitcase, r, { color: 0xc9714f });
      at(-6.5, 7.9, -0.2, suitcase, r, { color: 0x6a86b0, w: 0.48, h: 0.62 });
      at(-5.6, 7.7, 0.1, hardCase, r, { w: 0.8, h: 0.36, d: 0.5, color: 0x9a6bd1 });
      // a sunny corner: loungers, a laptop, a palm
      at(3.0, 4.8, -0.35, deckChair, r, mix(A, 0xffffff, 0.3));
      at(4.8, 4.9, 0.3, deckChair, r, 0x6aaee6);
      at(6.6, 4.4, 0, bigPlant, r, { kind: 'palm', s: 0.9 });
      wall('S', 4.4, bench, r, { w: 1.8, cushion: A });
      wall('S', 6.6, planterBox, r, { w: 1.2 });
      at(-8.1, 2.8, 0, floorLamp, {});
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    case 'culture': { // SE cell: low east + south walls; doors west and north
      deskRug(5.0, 4.0);
      wall('N', 5.0, coffeeBar, r, { w: 3.4 });
      at(5.0, -5.6, 0, highTable, r, { w: 1.8, d: 0.6, stools: A });
      mount('N', -4.4, photoWall, r, { w: 2.4, h: 0.85, y0: 0.4, title: 'THE TEAM' });
      mount('N', -4.4, stringLights, r, { w: 5.6, y: 1.36 });
      at(-7.9, -7.9, 0, bigPlant, r, { kind: 'tree', s: 1.0 });
      at(-2.3, -8.0, 0, bigPlant, r, { kind: 'bush', s: 0.75 });
      at(7.9, -7.9, 0, bigPlant, r, { kind: 'snake', s: 0.95 });
      wall('W', -5.4, snackShelf, r, { w: 1.6, h: 1.3 });
      at(-4.4, 5.0, 0, pingPongTable, r, A);
      at(-1.0, 5.6, 0, foosball, r, A);
      at(4.2, 4.6, 0, roundRug, { R: 2.0, rings: [mix(A, P.ink, 0.2), P.cream, A, P.cream] });
      at(3.0, 3.7, 0.6, beanbag, r, P.terracotta);
      at(5.4, 3.6, -0.6, beanbag, r, P.sage);
      at(4.2, 5.9, PI, beanbag, r, 0x6a86b0);
      at(4.2, 4.6, 0, coffeeTable, r, { w: 0.9, d: 0.5 });
      wall('E', -4.4, couch, r, { w: 2.4, color: mix(A, P.terracotta, 0.4), pillow: P.cream });
      at(-8.4, 3.3, HALF_PI, arcade, r, A, 'HIRE-O');
      at(-8.4, 4.2, HALF_PI, arcade, r, 0xd23b3b, 'OFFER!');
      at(4.4, -1.4, 0, meetingTable, r, { w: 2.4, d: 1.0, wood: P.woodLight, chair: mix(A, P.terracotta, 0.3) });
      at(7.9, -1.4, 0, bigPlant, r, { kind: 'bush', s: 0.9 });
      at(7.0, 7.3, 0.5, catBed, r, {});
      const deck = wall('S', 1.6, lowCabinet, r, { w: 2.0, h: 0.6, d: 0.45, wood: P.woodLight, doors: 2 });
      recordPlayer(deck, 0.3, 0.65, 0);
      bookStack(deck, r, -0.55, 0.65, 0);
      at(-1.4, 7.9, 0, bigPlant, r, { kind: 'bush', s: 0.85 });
      at(7.6, 2.4, 0, bigPlant, r, { kind: 'tree', s: 0.9 });
      at(-2.0, 3.6, 0.3, beanbag, r, 0x9a6bd1);
      wall('S', -6.8, planterBox, r, { w: 1.2 });
      at(-8.1, 8.1, 0, floorLamp, {});
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    default:
      at(-7.95, -7.95, 0, bigPlant, r, { kind: 'bush' });
  }
  return ctx.finish();
}

// Lobby: reception, the rivals board and the mailroom corner. Positions come from layout.js.
export function decorateLobby(places) {
  const ctx = roomCtx(18);
  const { at, wall, mount } = ctx;
  const r = rng(hashStr('lobby'));
  const accent = 0xe0a45a;
  const { reception, board, mailroom } = places;

  at(0, 1.6, 0, roundRug, { R: 3.0, rings: [mix(P.terracotta, P.ink, 0.2), P.cream, 0xd9a441, P.cream] });
  at(reception.desk.x, reception.desk.z + 1.6, 0, rug, r, { w: 4.6, d: 2.4, border: 0x6a86b0, field: P.cream, motif: P.terracotta, style: 'stripes' });

  at(reception.desk.x, reception.desk.z, 0, receptionDesk, r, accent, { w: 3.6 });
  at(board.at.x, board.at.z, 0, corkboard, r);
  at(mailroom.counter.x, mailroom.counter.z, 0, mailCounter, r, accent);
  wall('E', 3.4, pigeonholes, r);
  at(mailroom.counter.x - 0.2, mailroom.counter.z + 2.0, 0, rug, r, { w: 2.8, d: 1.8, border: P.sage, field: 0xf3e6cc, motif: 0xd9a441, style: 'checker', fringe: false });

  at(-8.0, -8.0, 0, bigPlant, r, { kind: 'tree', s: 1.1 });
  at(8.0, -8.0, 0, bigPlant, r, { kind: 'snake', s: 1.05 });
  at(-2.6, -8.3, 0, bigPlant, r, { kind: 'snake', s: 0.8, pot: P.cream });
  at(2.6, -8.3, 0, bigPlant, r, { kind: 'snake', s: 0.8, pot: P.cream });
  mount('N', -6.6, sconce, 1.05);
  mount('N', 6.6, sconce, 1.05);

  wall('W', -5.0, bookshelf, r, { w: 2.0, h: 1.3, accent, wood: P.woodLight });
  wall('W', 5.0, couch, r, { w: 2.6, color: 0x6a86b0, pillow: 0xd9a441 });
  wall('W', 3.1, sideTable, r, { top: 'lamp' });
  at(-8.1, 7.9, 0, floorLamp, { intensity: 9 });
  mount('W', -2.6, sconce, 1.0);
  mount('W', 2.6, sconce, 1.0);

  wall('S', -4.4, lounge, r, { w: 2.6, color: P.sage, pillow: P.terracotta });
  wall('S', 1.6, planterBox, r, { w: 1.4 });
  at(-6.6, 6.9, 0.5, catBed, r, {});
  wall('E', -5.0, lowCabinet, r, { w: 2.0, h: 0.6, d: 0.45, wood: P.woodDark, doors: 2 });
  at(8.15, -2.6, 0, smallPlant, r);
  // waiting area: two armchairs and a magazine table
  at(4.4, -2.7, HALF_PI, armchair, r, 0x6a86b0);
  at(6.6, -2.7, -HALF_PI, armchair, r, 0x6a86b0);
  at(5.5, -2.7, 0, coffeeTable, r, { w: 0.7, d: 0.5 });
  // the mailroom's overflow
  at(8.0, 6.3, 0, mailCart, r);
  at(7.9, 7.95, 0, parcelStack, r);
  at(4.0, 4.4, 0, sortingBins, r);

  return ctx.finish();
}
