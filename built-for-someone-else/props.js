// Furniture & props, shared with the cozy voxel demo office (copied, lightly extended:
// buildStation can skip its label and reports where its chair is; helpers are exported).
//
// Exports (contract used by main.js):
//   makeLabel(text, { bg, fg, scale, accent, wrap }) -> THREE.Sprite
//   buildStation(demo, wing) -> { group, colliders, setHighlight(on) }
//   decorateRoom(wing, { size, doors }) -> { group, colliders }
//   decorateLobby({ size, doors, wings }) -> { group, colliders }
//
// Everything is built from shared Box/Cylinder geometries + cached materials,
// then the static parts of each station/room are "baked" (merged per material)
// so the whole office stays at a few hundred draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE as P } from './data.js';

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

// Merge every static mesh under root into one mesh per (material, shadow) pair.
const _m4 = new THREE.Matrix4();
function bake(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.keep || Array.isArray(o.material)) return;
    for (let a = o.parent; a && a !== root; a = a.parent) if (a.userData.keep) return;
    const key = o.material.uuid + (o.castShadow ? 'c' : 'n');
    let b = buckets.get(key);
    if (!b) { b = { mat: o.material, cast: o.castShadow, geos: [] }; buckets.set(key, b); }
    const g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
    g.applyMatrix4(_m4.multiplyMatrices(inv, o.matrixWorld));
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
function drawDashboard(g, W, H, accent, seed) {
  const r = rng(seed);
  const A = new THREE.Color(accent);
  const c = (k) => css(new THREE.Color(0x12162a).lerp(A, k));
  const light = css(A.clone().lerp(new THREE.Color(0xffffff), 0.35));
  const pale = css(A.clone().lerp(new THREE.Color(0xffffff), 0.7));
  g.fillStyle = c(0.1); g.fillRect(0, 0, W, H);
  // header
  g.fillStyle = css(A); g.fillRect(0, 0, W, 10);
  g.fillStyle = '#fff6e6'; g.fillRect(4, 3, 20 + Math.floor(r() * 14), 4);
  for (let i = 0; i < 3; i++) { g.fillStyle = ['#ffd27a', '#ff8f7a', '#9fe0a8'][i]; g.fillRect(W - 8 - i * 6, 3, 4, 4); }
  const variant = seed % 3;
  // KPI cards
  const nCards = variant === 2 ? 4 : 3;
  const cw = Math.floor((W - 8 - (nCards - 1) * 4) / nCards);
  for (let i = 0; i < nCards; i++) {
    const x = 4 + i * (cw + 4), y = 14;
    g.fillStyle = c(0.24); g.fillRect(x, y, cw, 20);
    g.fillStyle = pale; g.fillRect(x + 3, y + 3, 10 + Math.floor(r() * 8), 3);
    g.fillStyle = '#fff6e6'; g.fillRect(x + 3, y + 9, 14 + Math.floor(r() * (cw - 22)), 7);
    const up = r() > 0.3;
    g.fillStyle = up ? '#8fe39b' : '#ff8f7a';
    g.fillRect(x + cw - 7, y + (up ? 9 : 12), 4, 4);
  }
  const top = 38, bot = H - 6;
  if (variant === 0 || variant === 2) {
    // bars
    const bw = 7, n = variant === 0 ? 7 : 12, x0 = 6;
    const span = variant === 0 ? 70 : W - 12;
    g.fillStyle = c(0.18); g.fillRect(4, top, span + 4, bot - top + 2);
    for (let i = 0; i < n; i++) {
      const h = Math.floor(8 + r() * (bot - top - 12) * (0.5 + i / n / 2));
      g.fillStyle = i === n - 1 ? '#ffd27a' : (i % 2 ? light : css(A));
      g.fillRect(x0 + Math.floor(i * (span / n)), bot - h, Math.max(3, Math.floor(span / n) - 3 < bw ? Math.floor(span / n) - 3 : bw), h);
    }
    if (variant === 0) {
      // list rows on the right
      for (let i = 0; i < 5; i++) {
        const y = top + 2 + i * 10;
        g.fillStyle = c(0.22); g.fillRect(82, y, W - 86, 8);
        g.fillStyle = i === 0 ? '#ffd27a' : pale; g.fillRect(85, y + 2, 6 + Math.floor(r() * 26), 4);
      }
    }
  } else {
    // line chart w/ area
    g.fillStyle = c(0.18); g.fillRect(4, top, W - 8, bot - top + 2);
    let y = bot - 10 - r() * 10;
    const pts = [];
    for (let x = 6; x <= W - 8; x += 6) { y = Math.max(top + 4, Math.min(bot - 2, y - 2.5 + (r() - 0.35) * 9)); pts.push([x, Math.round(y)]); }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x, yy] = pts[i];
      g.fillStyle = c(0.45); g.fillRect(x, yy, 6, bot - yy + 1);
    }
    g.fillStyle = '#ffd27a';
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      for (let s = 0; s <= 6; s++) g.fillRect(x0 + s, Math.round(y0 + (y1 - y0) * s / 6) - 1, 2, 2);
    }
    const [lx, ly] = pts[pts.length - 1];
    g.fillStyle = '#ffffff'; g.fillRect(lx - 1, ly - 2, 4, 4);
  }
  // CRT scanlines + vignette
  g.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < H; y += 2) g.fillRect(0, y, W, 1);
  g.fillStyle = 'rgba(0,0,0,0.2)';
  g.fillRect(0, 0, 2, H); g.fillRect(W - 2, 0, 2, H); g.fillRect(0, H - 2, W, 2);
}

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

// ------------------------------------------------------------------ station
export function buildStation(demo, wing) {
  const seed = hashStr(demo.slug);
  const r = rng(seed);
  const accent = wing.color;
  const group = new THREE.Group();
  group.name = 'station:' + demo.slug;
  const colliders = [];
  const TOP = 0.78;

  const chairSide = r() < 0.5 ? 1 : -1;
  const pedSide = -chairSide;
  const deskWood = pick(r, [P.wood, 0xc49a6c, 0xa97b52]);
  const deskDark = shade(deskWood, -0.25);

  // --- desk ---
  B(group, deskWood, 2.2, 0.08, 1.0, 0, TOP - 0.08, 0);
  B(group, deskDark, 2.16, 0.04, 0.96, 0, TOP - 0.12, 0);
  B(group, deskDark, 0.1, TOP - 0.12, 0.9, chairSide * 1.0, 0, 0);
  B(group, deskDark, 0.06, 0.06, 0.9, chairSide * 1.0, 0, 0);
  B(group, shade(deskWood, -0.12), 1.9, 0.42, 0.05, 0, 0.24, -0.42); // modesty panel
  // drawer pedestal
  const pedX = pedSide * 0.77;
  B(group, deskDark, 0.56, TOP - 0.12, 0.86, pedX, 0, -0.02);
  const drawerC = pick(r, [P.cream, shade(accent, 0.55), P.woodLight]);
  for (let i = 0; i < 3; i++) {
    const y = 0.06 + i * 0.2;
    B(group, drawerC, 0.48, 0.17, 0.03, pedX, y, 0.42);
    B(group, P.ink, 0.14, 0.025, 0.02, pedX, y + 0.11, 0.445, { cast: false });
  }
  colliders.push({ minX: -1.1, maxX: 1.1, minZ: -0.5, maxZ: 0.5 });

  // --- CRT monitor (screen faces +z) ---
  const caseC = pick(r, [0xe9dfc8, 0xf1e8d6, mix(accent, P.cream, 0.7), 0xd8cdb4]);
  const caseD = shade(caseC, -0.14);
  const mx = pedSide * 0.08;
  const mon = G(group, mx, TOP, -0.04);
  B(mon, caseD, 0.34, 0.03, 0.3, 0, 0, 0.02);
  B(mon, caseD, 0.16, 0.1, 0.14, 0, 0.03, 0);
  B(mon, caseC, 0.9, 0.68, 0.16, 0, 0.12, 0.1);
  B(mon, caseD, 0.74, 0.56, 0.3, 0, 0.17, -0.13);
  B(mon, shade(caseC, -0.22), 0.46, 0.34, 0.14, 0, 0.27, -0.34);
  B(mon, shade(caseC, -0.08), 0.86, 0.05, 0.02, 0, 0.13, 0.185, { cast: false }); // chin trim
  B(mon, glow(0x8ff0a4), 0.035, 0.035, 0.02, 0.36, 0.135, 0.19, { cast: false }); // power LED
  B(mon, shade(caseC, -0.3), 0.06, 0.03, 0.02, -0.3, 0.14, 0.19, { cast: false });

  const screenTex = canvasTex(128, 96, (g, W, H) => drawDashboard(g, W, H, accent, seed));
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false, color: 0xdbdbdb });
  B(mon, 0x15171f, 0.78, 0.56, 0.02, 0, 0.18, 0.18, { cast: false }); // dark inner bezel
  B(mon, screenMat, 0.72, 0.5, 0.02, 0, 0.21, 0.19, { cast: false, keep: true });

  // sticky notes on the bezel
  if (r() < 0.75) {
    const n = 1 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      B(mon, pick(r, [0xfde68a, 0xfcd34d, 0xfca5a5, 0xa7f3d0, 0xbfdbfe]), 0.1, 0.1, 0.012,
        (i ? -1 : 1) * (0.4 - r() * 0.04), 0.66 - i * 0.12, 0.19, { rz: (r() - 0.5) * 0.4, cast: false });
    }
  }
  // screen light spill on the desk
  const spillMat = new THREE.MeshBasicMaterial({ color: mix(accent, 0xffffff, 0.35), transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  B(group, spillMat, 1.1, 0.004, 0.42, mx, TOP + 0.001, 0.26, { cast: false, keep: true });

  // keyboard + mouse
  const kbC = pick(r, [0xeee4cf, 0xe4d8be, P.cream]);
  B(group, kbC, 0.62, 0.035, 0.2, mx, TOP, 0.3);
  B(group, shade(kbC, -0.12), 0.56, 0.015, 0.14, mx, TOP + 0.035, 0.29, { cast: false });
  for (let i = 0; i < 3; i++) B(group, shade(kbC, 0.3), 0.5, 0.012, 0.025, mx, TOP + 0.045, 0.24 + i * 0.045, { cast: false });
  B(group, shade(accent, -0.2), 0.24, 0.008, 0.2, chairSide * 0.52, TOP, 0.28, { cast: false });
  B(group, kbC, 0.07, 0.035, 0.1, chairSide * 0.52, TOP + 0.008, 0.28);

  // --- desk props (stable per slug) ---
  const leftX = pedSide * 0.8, rightX = chairSide * 0.82;
  const big = Math.floor(r() * 4);
  if (big === 0) deskLamp(group, pick(r, [accent, P.terracotta, P.ink, 0xe7b04a]), leftX, TOP, -0.2, pedSide);
  else if (big === 1) deskPlant(group, r, leftX, TOP, -0.15);
  else if (big === 2) bookStack(group, r, leftX, TOP, -0.12);
  else { deskPlant(group, r, leftX - pedSide * 0.08, TOP, -0.25); paperStack(group, r, leftX + pedSide * 0.02, TOP, 0.18); }
  const small = Math.floor(r() * 5);
  const mugC = pick(r, [P.terracotta, P.cream, P.sage, accent, 0xe7b04a]);
  if (small === 0) mug(group, mugC, rightX, TOP, -0.1);
  else if (small === 1) { mug(group, mugC, rightX, TOP, 0.0); paperStack(group, r, rightX - chairSide * 0.04, TOP, -0.28); }
  else if (small === 2) { pencilCup(group, r, rightX, TOP, -0.25); mug(group, mugC, rightX - chairSide * 0.05, TOP, 0.05); }
  else if (small === 3) { duck(group, rightX, TOP, -0.15, -chairSide * 0.5); mug(group, mugC, rightX + chairSide * 0.06, TOP, 0.12); }
  else { photoFrame(group, r, rightX, TOP, -0.25, -chairSide * 0.4); mug(group, mugC, rightX - chairSide * 0.05, TOP, 0.08); }

  // waste bin under the desk
  if (r() < 0.6) C(group, pick(r, [P.metal, P.sage, P.ink]), 0.13, 0.11, 0.3, chairSide * 0.55, 0, -0.2, 8);

  // --- chair, swivelled to the side (never in the approach zone) ---
  {
    const front = !!demo.chairFront; // pulled in to the desk, facing the monitor
    const cx = front ? 0.0 : chairSide * 1.25, cz = front ? 0.8 : 0.12;
    const ch = G(group, cx, 0, cz, front ? PI : -chairSide * 0.55);
    const cushion = pick(r, [accent, shade(accent, -0.15), P.terracotta, P.sage]);
    B(ch, P.ink, 0.5, 0.04, 0.07, 0, 0.03, 0);
    B(ch, P.ink, 0.07, 0.04, 0.5, 0, 0.03, 0);
    for (const [a, b] of [[0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]) B(ch, 0x1c1820, 0.06, 0.04, 0.06, a, 0, b, { cast: false });
    C(ch, P.metal, 0.03, 0.03, 0.34, 0, 0.06, 0, 6);
    B(ch, P.ink, 0.42, 0.05, 0.4, 0, 0.38, 0);
    B(ch, cushion, 0.44, 0.08, 0.42, 0, 0.42, 0.01);
    B(ch, P.ink, 0.06, 0.3, 0.05, 0, 0.45, -0.2);
    B(ch, cushion, 0.42, 0.42, 0.08, 0, 0.58, -0.22, { rx: -0.08 });
    B(ch, shade(cushion, 0.15), 0.34, 0.06, 0.02, 0, 0.92, -0.18, { rx: -0.08, cast: false });
    for (const s of [1, -1]) {
      B(ch, P.ink, 0.04, 0.18, 0.04, s * 0.22, 0.47, -0.02);
      B(ch, P.ink, 0.06, 0.035, 0.24, s * 0.22, 0.64, 0.0);
    }
    if (front) colliders.push({ minX: -0.26, maxX: 0.26, minZ: 0.56, maxZ: 1.04 });
    else colliders.push(chairSide > 0
      ? { minX: 1.02, maxX: 1.48, minZ: -0.12, maxZ: 0.38 }
      : { minX: -1.48, maxX: -1.02, minZ: -0.12, maxZ: 0.38 });
  }
  const chair = demo.chairFront ? { x: 0, z: 0.8, ry: PI, side: 0 } : { x: chairSide * 1.25, z: 0.12, ry: -chairSide * 0.55, side: chairSide };
  if (!demo.label) { bake(group); return { group, colliders, chair, setHighlight() {} }; }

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
    // little chevron on the floor pointing at the desk
    B(marker, ringMat, 0.22, 0.02, 0.07, -0.06, 0.012, -0.32, { ry: -0.6, cast: false });
    B(marker, ringMat, 0.22, 0.02, 0.07, 0.06, 0.012, -0.32, { ry: 0.6, cast: false });
  }
  // floating voxel arrow
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffe2a6, toneMapped: false });
  const arrowEdge = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
  const arrow = G(group, 0, 3.0, 0.1, PI / 4);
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

  // label
  const label = makeLabel(demo.label, { bg: '#2b2530', fg: '#fff3dc', scale: 0.55, accent: css(accent), wrap: 22 });
  const labelHi = makeLabel(demo.label, { bg: css(shade(accent, -0.08)), fg: '#ffffff', scale: 0.55, accent: '#ffe2a6', wrap: 22 });
  const LABEL_Y = 2.3;
  label.position.set(0, LABEL_Y, 0);
  labelHi.position.set(0, LABEL_Y, 0);
  labelHi.renderOrder = 11;
  labelHi.material.opacity = 0;
  labelHi.visible = false;
  group.add(label, labelHi);

  bake(marker);
  bake(arrow);
  bake(group);

  // --- animation driven from the label's render callback (no engine hook needed) ---
  let target = 0, t = 0, last = performance.now();
  const baseScreen = 0.86;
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
    screenMat.color.setScalar(baseScreen + 0.4 * t);
    spillMat.opacity = 0.1 + 0.3 * t;
    const on = t > 0.01;
    marker.visible = on;
    arrow.visible = on;
    if (on) {
      ringMat.opacity = t * (0.8 + 0.2 * Math.sin(time * 5));
      fillMat.opacity = t * (0.22 + 0.06 * Math.sin(time * 5));
      const s = 1 + 0.04 * Math.sin(time * 5);
      marker.scale.set(s, 1, s);
      arrow.position.y = 3.15 + 0.12 * t + Math.sin(time * 3.2) * 0.09;
      arrow.scale.setScalar(t);
    }
  };

  return {
    group,
    colliders,
    chair,
    setHighlight(on) { target = on ? 1 : 0; },
  };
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

// ------------------------------------------------------------------ wing set pieces
function funnelSculpture(p, r, accent) {
  B(p, P.cream, 0.9, 0.5, 0.9, 0, 0, 0);
  B(p, shade(P.cream, -0.1), 0.96, 0.06, 0.96, 0, 0.5, 0);
  B(p, P.ink, 0.16, 0.2, 0.16, 0, 0.56, 0);
  const tiers = 5;
  let y = 0.76;
  for (let i = 0; i < tiers; i++) {
    const w = 0.22 + i * 0.16;
    B(p, mix(shade(accent, -0.1), 0xffffff, i * 0.14), w, 0.17, w, 0, y, 0, { ry: i * 0.12 });
    y += 0.17;
  }
  const dots = [0xffd27a, P.terracotta, P.sage, 0xffffff, accent];
  for (let i = 0; i < 7; i++) B(p, pick(r, dots), 0.09, 0.09, 0.09, (r() - 0.5) * 0.6, y, (r() - 0.5) * 0.6, { ry: r() });
  // the "converted" gem dropping out the bottom
  B(p, glow(0xffd27a), 0.1, 0.1, 0.1, 0.32, 0.56, 0.32, { ry: PI / 4, cast: false });
  return [0.96, 0.96];
}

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

function tvDashboard(p, r, accent, { w = 2.4, h = 1.35, y0 = 1.2 } = {}) {
  const tex = canvasTex(160, 90, (g, W, H) => {
    const A = new THREE.Color(accent);
    g.fillStyle = '#141a2e'; g.fillRect(0, 0, W, H);
    pixText(g, 'PIPELINE', 6, 4, 8, '#ffe2a6');
    pixText(g, '$4.2M', 6, 16, 16, '#ffffff');
    pixText(g, '+12% WoW', 6, 36, 8, '#8fe39b');
    // donut
    const cx = 128, cy = 40, R = 18;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y);
      if (d <= R && d >= R - 7) {
        const a = (Math.atan2(y, x) + PI) / (2 * PI);
        g.fillStyle = a < 0.55 ? css(A) : a < 0.8 ? '#ffd27a' : '#c9714f';
        g.fillRect(cx + x, cy + y, 1, 1);
      }
    }
    // sparkline bars
    for (let i = 0; i < 16; i++) { const hh = 6 + Math.round(Math.abs(Math.sin(i * 0.7)) * 14 + i); g.fillStyle = i === 15 ? '#ffd27a' : css(A); g.fillRect(6 + i * 6, H - 6 - hh, 4, hh); }
    g.fillStyle = 'rgba(0,0,0,0.15)';
    for (let y = 0; y < H; y += 2) g.fillRect(0, y, W, 1);
  }, { text: true });
  framed(p, tex, { w, h, y0, frame: 0x1e1b24, unlit: true, border: 0.07, tint: 0xd6d6d6 });
  return [w, 0.1, false];
}

function gong(p, r) {
  const wood = P.woodDark;
  for (const s of [1, -1]) {
    B(p, wood, 0.12, 2.0, 0.12, s * 0.75, 0.1, 0);
    B(p, wood, 0.24, 0.1, 0.62, s * 0.75, 0, 0);
    B(p, 0xc9714f, 0.18, 0.1, 0.18, s * 0.75, 2.08, 0);
  }
  B(p, wood, 1.78, 0.14, 0.14, 0, 1.92, 0);
  const bronze = mat(0xc8913a, { metal: 0.55, rough: 0.35 });
  for (const s of [1, -1]) B(p, P.ink, 0.02, 0.34, 0.02, s * 0.2, 1.6, 0);
  C(p, bronze, 0.56, 0.56, 0.06, 0, 1.08 - 0.03, 0, 16, { rx: HALF_PI });
  C(p, mat(0xe0b05a, { metal: 0.55, rough: 0.3 }), 0.4, 0.4, 0.07, 0, 1.08 - 0.035, 0.005, 16, { rx: HALF_PI });
  C(p, bronze, 0.12, 0.12, 0.08, 0, 1.08 - 0.04, 0.02, 10, { rx: HALF_PI });
  // mallet leaning on the stand
  B(p, P.woodLight, 0.04, 0.8, 0.04, 0.98, 0, 0.18, { rz: 0.25 });
  C(p, P.terracotta, 0.1, 0.1, 0.16, 0.89, 0.72, 0.18, 8, { rz: HALF_PI + 0.25 });
  return [1.9, 0.64];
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

function phoneBooth(p, r, accent) {
  const W = 1.3, D = 1.3, H = 2.15;
  const felt = shade(accent, -0.1), frame = P.ink;
  B(p, frame, W, 0.08, D, 0, 0, 0);
  B(p, felt, W, H - 0.2, 0.08, 0, 0.08, -D / 2 + 0.04); // back
  B(p, felt, 0.08, H - 0.2, D, -W / 2 + 0.04, 0.08, 0); // west side
  for (const [x, z] of [[W / 2 - 0.04, D / 2 - 0.04], [W / 2 - 0.04, -D / 2 + 0.04], [-W / 2 + 0.04, D / 2 - 0.04]]) B(p, frame, 0.08, H - 0.2, 0.08, x, 0.08, z);
  B(p, frame, W + 0.04, 0.14, D + 0.04, 0, H - 0.12, 0);
  B(p, accent, W + 0.06, 0.05, D + 0.06, 0, H - 0.04, 0);
  const glass = mat(0xbfe3f2, { opacity: 0.22, rough: 0.1 });
  B(p, glass, 0.03, H - 0.3, D - 0.12, W / 2 - 0.04, 0.12, 0, { cast: false });
  B(p, glass, W - 0.12, H - 0.3, 0.03, 0, 0.12, D / 2 - 0.04, { cast: false });
  B(p, frame, 0.04, 0.3, 0.04, W / 2 - 0.02, 1.0, D / 2 - 0.3); // handle
  // inside: little shelf desk, stool, retro phone, glow strip
  B(p, P.woodLight, W - 0.2, 0.05, 0.36, 0, 0.92, -D / 2 + 0.26);
  B(p, 0xd23b3b, 0.22, 0.08, 0.16, -0.1, 0.97, -D / 2 + 0.24);
  B(p, 0xd23b3b, 0.26, 0.05, 0.06, -0.1, 1.06, -D / 2 + 0.2);
  C(p, P.woodDark, 0.18, 0.18, 0.05, 0.1, 0.55, 0.05, 8);
  C(p, P.metal, 0.03, 0.03, 0.5, 0.1, 0.05, 0.05, 6);
  B(p, glow(P.lampGlow), W - 0.3, 0.02, 0.1, 0, H - 0.22, 0, { cast: false });
  B(p, P.cream, 0.6, 0.12, 0.01, 0, H - 0.5, D / 2 + 0.0, { cast: false });
  return [W, D];
}

function serverRack(p, r, accent) {
  const W = 0.8, H = 2.1, D = 0.8;
  B(p, 0x26222c, W, H, D, 0, 0, 0);
  B(p, 0x1a1720, W + 0.04, 0.06, D + 0.04, 0, H, 0);
  const leds = [glow(0x7dff9a), glow(0xffc44d), glow(mix(accent, 0xffffff, 0.3)), glow(0x7dff9a)];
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
    pixText(g, 'FIELD SITES', 10, 82, 8, '#2b2530');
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

function toolbox(p, x, y, z, color = 0xd23b3b, ry = 0) {
  const g = G(p, x, y, z, ry);
  B(g, color, 0.56, 0.24, 0.28, 0, 0, 0);
  B(g, shade(color, -0.2), 0.58, 0.04, 0.3, 0, 0.17, 0);
  B(g, P.metal, 0.04, 0.12, 0.04, -0.15, 0.24, 0, { metal: 0.5, rough: 0.4 });
  B(g, P.metal, 0.04, 0.12, 0.04, 0.15, 0.24, 0, { metal: 0.5, rough: 0.4 });
  B(g, P.ink, 0.34, 0.04, 0.05, 0, 0.34, 0);
  B(g, P.metal, 0.08, 0.05, 0.02, 0, 0.12, 0.145, { cast: false });
}

function hardCase(p, r, { w = 0.9, h = 0.4, d = 0.55, color = 0x4b5a3c } = {}) {
  B(p, color, w, h, d, 0, 0, 0);
  B(p, shade(color, -0.25), w + 0.02, 0.05, d + 0.02, 0, h * 0.62, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, 0xe2803f, 0.09, h + 0.02, 0.09, sx * (w / 2 - 0.03), -0.01, sz * (d / 2 - 0.03));
  for (const sx of [1, -1]) B(p, P.metal, 0.08, 0.08, 0.03, sx * w * 0.25, h * 0.55, d / 2 + 0.01, { metal: 0.5, rough: 0.4 });
  B(p, 0xf3e6cc, 0.26, 0.1, 0.01, 0, h * 0.25, d / 2 + 0.005, { cast: false });
  return [w, d];
}

function cone(p, x, z) {
  B(p, 0xe2803f, 0.34, 0.04, 0.34, x, 0, z);
  C(p, 0xf08a3c, 0.03, 0.14, 0.5, x, 0.04, z, 6);
  C(p, 0xffffff, 0.075, 0.095, 0.09, x, 0.22, z, 6, { cast: false });
}

function hardHat(p, x, y, z) {
  C(p, 0xf2c14e, 0.14, 0.15, 0.03, x, y, z, 8);
  C(p, 0xf2c14e, 0.06, 0.12, 0.11, x, y + 0.03, z, 8);
  B(p, 0xe0ad3a, 0.04, 0.03, 0.2, x, y + 0.12, z);
}

function workbench(p, r, accent) {
  const W = 2.4, D = 0.8, H = 0.92;
  B(p, P.woodLight, W, 0.08, D, 0, H - 0.08, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) B(p, P.woodDark, 0.09, H - 0.08, 0.09, sx * (W / 2 - 0.08), 0, sz * (D / 2 - 0.08));
  B(p, P.woodDark, W - 0.1, 0.05, D - 0.1, 0, 0.22, 0);
  crate(p, r, { s: 0.42 });
  // pegboard back panel
  B(p, 0xd9c7a2, W, 0.95, 0.05, 0, H, -D / 2 + 0.03);
  B(p, P.woodDark, W + 0.06, 0.06, 0.07, 0, H + 0.93, -D / 2 + 0.03);
  const tools = [0xd23b3b, P.metal, 0x4f8f8a, 0xe2803f, P.ink];
  for (let i = 0; i < 9; i++) {
    const x = -W / 2 + 0.2 + i * 0.25;
    const t = pick(r, tools);
    if (i % 3 === 0) B(p, t, 0.05, 0.35, 0.03, x, H + 0.35, -D / 2 + 0.07, { rz: 0.1 });
    else if (i % 3 === 1) { B(p, t, 0.04, 0.28, 0.03, x, H + 0.3, -D / 2 + 0.07); B(p, P.metal, 0.14, 0.06, 0.03, x, H + 0.58, -D / 2 + 0.07); }
    else C(p, t, 0.08, 0.08, 0.04, x, H + 0.5, -D / 2 + 0.06, 8, { rx: HALF_PI });
  }
  // laptop with a field dashboard
  const lg = G(p, -0.45, H, 0.05, 0.15);
  B(lg, 0x3a3440, 0.5, 0.025, 0.34, 0, 0, 0);
  B(lg, 0x3a3440, 0.5, 0.34, 0.025, 0, 0.02, -0.17, { rx: -0.25 });
  B(lg, glow(mix(accent, 0xffffff, 0.3)), 0.44, 0.27, 0.01, 0, 0.055, -0.152, { rx: -0.25, cast: false });
  toolbox(p, 0.55, H, 0.08, 0xd23b3b, -0.2);
  C(p, 0x2b2530, 0.14, 0.14, 0.06, 0.05, H, 0.2, 10); // tape roll
  C(p, 0x8f8a7c, 0.06, 0.06, 0.07, 0.05, H, 0.2, 8);
  mug(p, P.sage, -0.95, H, 0.2);
  return [W, D];
}

function projectorScreen(p, r, accent, { w = 3.4, h = 1.9, y0 = 0.75 } = {}) {
  const tex = canvasTex(170, 96, (g, W, H) => {
    g.fillStyle = '#fbf8f2'; g.fillRect(0, 0, W, H);
    g.fillStyle = css(accent); g.fillRect(0, 0, W, 18);
    pixText(g, 'AI 101 · WEEK 3', 8, 4, 10, '#ffffff');
    const items = ['Pick one boring task', 'Write the prompt', 'Check the output', 'Share what worked'];
    items.forEach((t, i) => {
      g.fillStyle = i === 1 ? '#c9714f' : css(accent); g.fillRect(10, 28 + i * 14, 6, 6);
      pixText(g, t, 22, 27 + i * 14, 8, '#2b2530', 'left', 400);
    });
    // robot buddy
    const rx = 132, ry = 36;
    g.fillStyle = '#2b2530'; g.fillRect(rx, ry, 26, 22); g.fillRect(rx + 12, ry - 6, 2, 6);
    g.fillStyle = '#ffd27a'; g.fillRect(rx + 11, ry - 9, 4, 4);
    g.fillStyle = '#8ff0a4'; g.fillRect(rx + 5, ry + 7, 5, 5); g.fillRect(rx + 16, ry + 7, 5, 5);
    g.fillStyle = '#fbf8f2'; g.fillRect(rx + 8, ry + 16, 10, 2);
    g.fillStyle = css(accent); g.fillRect(rx + 2, ry + 24, 22, 12);
  }, { text: true });
  B(p, 0x3a3440, w + 0.3, 0.16, 0.18, 0, y0 + h + 0.02, 0.1);
  B(p, texMat(tex, true, 0xe8e8e8), w, h, 0.02, 0, y0, 0.06, { cast: false });
  B(p, 0x3a3440, w, 0.05, 0.04, 0, y0 - 0.05, 0.07);
  B(p, 0x3a3440, 0.03, 0.2, 0.02, 0, y0 - 0.25, 0.07, { cast: false });
  return [w, 0.2, false];
}

function plantWall(p, r, { w = 3.0, h = 2.0 } = {}) {
  const y0 = 0.55;
  B(p, P.woodDark, w + 0.12, h + 0.12, 0.08, 0, y0 - 0.06, 0.04);
  B(p, 0x4a3a2c, w, h, 0.04, 0, y0, 0.1);
  const leaves = [P.leaf, P.leafDark, 0x7fae64, 0x5e8a4c, 0x8dbb6a, 0x3f6a39];
  const nx = 9, ny = 6;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const s = 0.26 + r() * 0.16;
    const x = -w / 2 + (i + 0.5) * (w / nx) + (r() - 0.5) * 0.08;
    const y = y0 + (j + 0.5) * (h / ny) - s / 2 + (r() - 0.5) * 0.08;
    B(p, pick(r, leaves), s, s, 0.12 + r() * 0.12, x, y, 0.16 + r() * 0.06, { ry: (r() - 0.5) * 0.6, rz: (r() - 0.5) * 0.6 });
    if (r() < 0.08) B(p, pick(r, [0xf28fa0, 0xf7d046, 0xffffff]), 0.08, 0.08, 0.06, x, y + s * 0.6, 0.3, { cast: false });
  }
  // planter trough on the floor
  B(p, P.terracotta, w, 0.42, 0.42, 0, 0, 0.3);
  B(p, shade(P.terracotta, -0.15), w + 0.04, 0.06, 0.46, 0, 0.4, 0.3);
  for (let i = 0; i < 10; i++) B(p, pick(r, leaves), 0.22, 0.22, 0.22, -w / 2 + 0.2 + i * (w - 0.4) / 9, 0.42, 0.3 + (r() - 0.5) * 0.1, { ry: r() });
  return [w, 0.55];
}

function rollingWhiteboard(p, r, accent, { w = 2.2 } = {}) {
  const tex = canvasTex(140, 76, (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    pixText(g, 'PROMPT TIPS', 6, 4, 10, css(accent));
    const tips = ['1  Give context', '2  Show examples', '3  Ask for steps', '4  Iterate!'];
    tips.forEach((t, i) => pixText(g, t, 8, 22 + i * 12, 8, '#2b2530', 'left', 400));
    g.fillStyle = '#fde68a'; g.fillRect(108, 24, 22, 22);
    g.fillStyle = '#c9714f'; g.fillRect(112, 30, 14, 2); g.fillRect(112, 36, 10, 2);
  }, { text: true });
  const y0 = 0.75, h = 1.15;
  for (const s of [1, -1]) {
    B(p, P.metal, 0.06, y0 + h + 0.1, 0.06, s * (w / 2 + 0.05), 0.08, 0, { metal: 0.4, rough: 0.5 });
    B(p, P.metal, 0.08, 0.04, 0.6, s * (w / 2 + 0.05), 0.05, 0);
    for (const z of [0.26, -0.26]) B(p, P.ink, 0.06, 0.06, 0.06, s * (w / 2 + 0.05), 0, z, { cast: false });
  }
  B(p, 0xc9ccd2, w + 0.08, h + 0.08, 0.05, 0, y0 - 0.04, 0);
  B(p, texMat(tex), w, h, 0.02, 0, y0, 0.03, { cast: false });
  B(p, 0xc9ccd2, w * 0.7, 0.04, 0.1, 0, y0 - 0.08, 0.06);
  return [w + 0.2, 0.6];
}

function cubbyShelf(p, r, { w = 2.2, h = 0.9, d = 0.45 } = {}) {
  const wood = P.woodLight;
  B(p, wood, w, h, d, 0, 0, 0);
  const nx = 4, ny = 2;
  const cw = (w - 0.1) / nx, chh = (h - 0.1) / ny;
  const bins = [P.terracotta, P.sage, 0x6a86b0, 0xd9a441, 0x9a6bd1, 0x4f8f8a];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const x = -w / 2 + 0.05 + (i + 0.5) * cw, y = 0.05 + j * chh;
    B(p, shade(wood, -0.35), cw - 0.05, chh - 0.05, 0.02, x, y + 0.025, d / 2 - 0.0);
    if (r() < 0.85) B(p, pick(r, bins), cw - 0.1, chh - 0.12, 0.05, x, y + 0.04, d / 2 + 0.02);
  }
  // globe + apple on top
  B(p, P.woodDark, 0.16, 0.04, 0.16, -w / 2 + 0.3, h, 0);
  B(p, P.ink, 0.03, 0.12, 0.03, -w / 2 + 0.3, h + 0.04, 0);
  B(p, 0x6aaee6, 0.24, 0.24, 0.24, -w / 2 + 0.3, h + 0.12, 0, { ry: 0.5, rz: 0.4 });
  B(p, P.leaf, 0.12, 0.08, 0.12, -w / 2 + 0.3, h + 0.2, 0.01, { ry: 0.9, rz: 0.4, cast: false });
  B(p, 0xd23b3b, 0.13, 0.12, 0.13, 0.3, h, 0.05);
  B(p, P.leaf, 0.04, 0.05, 0.02, 0.32, h + 0.12, 0.05);
  bookStack(p, r, w / 2 - 0.35, h, 0);
  return [w, d];
}

function podium(p, r, accent) {
  B(p, P.woodDark, 0.6, 0.06, 0.5, 0, 0, 0);
  B(p, P.wood, 0.5, 1.0, 0.4, 0, 0.06, 0);
  B(p, accent, 0.4, 0.2, 0.02, 0, 0.6, 0.21);
  B(p, P.woodLight, 0.62, 0.05, 0.5, 0, 1.1, 0.03, { rx: 0.2 });
  B(p, P.ink, 0.02, 0.22, 0.02, 0.18, 1.12, -0.05, { rx: 0.3 });
  B(p, P.ink, 0.05, 0.05, 0.08, 0.18, 1.32, 0.0);
  return [0.62, 0.55];
}

function kanbanBoard(p, r, accent, { w = 3.4 } = {}) {
  const tex = canvasTex(192, 96, (g, W, H) => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    const cols = ['TO DO', 'DOING', 'REVIEW', 'DONE'];
    const hdr = [css(accent), '#c9714f', '#6a86b0', '#6f9a5b'];
    const cw = W / 4;
    const rr = rng(99);
    cols.forEach((c, i) => {
      g.fillStyle = hdr[i]; g.fillRect(i * cw + 2, 2, cw - 4, 12);
      pixText(g, c, i * cw + cw / 2, 4, 8, '#ffffff', 'center');
      if (i) { g.fillStyle = '#d8d2c6'; g.fillRect(i * cw, 16, 1, H - 18); }
      const n = [4, 2, 3, 5][i];
      for (let k = 0; k < n; k++) {
        const x = i * cw + 5 + (k % 2) * ((cw - 10) / 2), y = 18 + Math.floor(k / 2) * 18 + (k % 2) * 3;
        g.fillStyle = pick(rr, ['#fde68a', '#fca5a5', '#a7f3d0', '#bfdbfe', '#fbcfe8']);
        g.fillRect(x, y, (cw - 14) / 2, 14);
        g.fillStyle = 'rgba(43,37,48,0.45)';
        g.fillRect(x + 2, y + 4, (cw - 22) / 2, 1); g.fillRect(x + 2, y + 8, (cw - 30) / 2, 1);
      }
    });
  }, { text: true });
  const y0 = 0.8, h = 1.25;
  for (const s of [1, -1]) {
    B(p, P.woodDark, 0.08, y0 + h + 0.12, 0.08, s * (w / 2 + 0.04), 0, 0);
    B(p, P.woodDark, 0.12, 0.06, 0.55, s * (w / 2 + 0.04), 0, 0);
  }
  B(p, P.woodDark, w + 0.16, h + 0.12, 0.05, 0, y0 - 0.06, 0);
  B(p, texMat(tex), w, h, 0.02, 0, y0, 0.035, { cast: false });
  // a few 3D cards to give it depth
  const cardCols = [0xfde68a, 0xfca5a5, 0xa7f3d0, 0xbfdbfe];
  for (let i = 0; i < 4; i++) B(p, cardCols[i], 0.24, 0.18, 0.015, -w / 2 + 0.45 + i * (w / 4), y0 + 0.2 + r() * 0.5, 0.055, { rz: (r() - 0.5) * 0.2, cast: false });
  B(p, P.woodDark, w * 0.6, 0.04, 0.1, 0, y0 - 0.1, 0.06);
  return [w + 0.2, 0.55];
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

function deskFan(p, x, y, z, ry = 0) {
  const g = G(p, x, y, z, ry);
  B(g, P.cream, 0.18, 0.04, 0.16, 0, 0, 0);
  B(g, P.cream, 0.04, 0.22, 0.04, 0, 0.04, 0);
  C(g, 0xc9ccd2, 0.15, 0.15, 0.06, 0, 0.3, 0, 10, { rx: HALF_PI });
  B(g, 0x6aaee6, 0.04, 0.04, 0.08, 0, 0.33, 0.01);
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
  // chair behind
  const ch = G(p, 0.2, 0, -D / 2 - 0.45, PI);
  B(ch, P.ink, 0.44, 0.05, 0.44, 0, 0.0, 0);
  C(ch, P.metal, 0.03, 0.03, 0.4, 0, 0.05, 0, 6);
  B(ch, P.terracotta, 0.46, 0.08, 0.44, 0, 0.45, 0);
  B(ch, P.terracotta, 0.44, 0.44, 0.08, 0, 0.53, -0.2);
  return [w + 0.16, D + 0.18];
}

function directoryPost(p, r, wings) {
  // octagonal planter
  C(p, P.woodDark, 0.95, 1.0, 0.12, 0, 0, 0, 8);
  C(p, P.cream, 0.88, 0.92, 0.36, 0, 0.12, 0, 8);
  C(p, P.terracotta, 0.92, 0.92, 0.06, 0, 0.46, 0, 8);
  C(p, 0x4a3426, 0.82, 0.82, 0.04, 0, 0.47, 0, 8, { cast: false });
  const fl = [0xf28fa0, 0xf7d046, 0xffffff, 0xe76f51, 0x9a6bd1];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2 + r() * 0.2, rad = 0.5 + r() * 0.22;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    B(p, pick(r, [P.leaf, P.leafDark, 0x7fae64]), 0.2, 0.18, 0.2, x, 0.5, z, { ry: r() });
    if (i % 2 === 0) B(p, pick(r, fl), 0.09, 0.09, 0.09, x, 0.68, z, { ry: r(), cast: false });
  }
  // post
  B(p, P.woodDark, 0.18, 2.6, 0.18, 0, 0.5, 0);
  B(p, P.wood, 0.26, 0.12, 0.26, 0, 3.08, 0);
  B(p, glow(P.lampGlow), 0.16, 0.2, 0.16, 0, 3.2, 0, { cast: false });
  B(p, P.woodDark, 0.26, 0.06, 0.26, 0, 3.4, 0);
  // arms
  const dirs = { revops: [-1, -1], sales: [0, -1], fde: [1, -1], enable: [-1, 0], ops: [1, 0] };
  const short = { revops: 'REVOPS', sales: 'SALES', fde: 'FIELD', enable: 'AI ENABLE', ops: 'OPS' };
  const order = ['sales', 'revops', 'fde', 'enable', 'ops'];
  const list = order.map((id) => wings.find((w) => w.id === id)).filter(Boolean);
  for (const w of wings) if (!list.includes(w)) list.push(w);
  list.forEach((w, i) => {
    const [dx, dz] = dirs[w.id] || [Math.cos(i), Math.sin(i)];
    const theta = Math.atan2(-dz, dx);
    const arm = G(p, 0, 2.72 - i * 0.36, 0, theta);
    const name = short[w.id] || String(w.name).toUpperCase().slice(0, 9);
    const L = 1.15, Hh = 0.34;
    const tex = canvasTex(112, 32, (g, W, H) => {
      g.fillStyle = css(w.color); g.fillRect(0, 0, W, H);
      g.fillStyle = css(shade(w.color, -0.3)); g.fillRect(0, H - 3, W, 3);
      pixText(g, name, W / 2, name.length > 7 ? 10 : 8, name.length > 7 ? 11 : 15, '#ffffff', 'center');
    }, { text: true });
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
    const edge = mat(shade(w.color, -0.2));
    const m = new THREE.Mesh(boxGeo(L, Hh, 0.06), [edge, edge, edge, edge, face, face]);
    m.position.set(0.1 + L / 2, Hh / 2, 0);
    m.castShadow = true;
    arm.add(m);
    // arrow tip
    B(arm, edge, 0.2, 0.2, 0.06, 0.1 + L, Hh / 2 - 0.1, 0, { rz: PI / 4 });
  });
  return [2.0, 2.0];
}

// ------------------------------------------------------------------ room assembly helpers
function roomCtx(size) {
  const group = new THREE.Group();
  const colliders = [];
  const IN = size / 2 - 0.15; // inner wall face
  const aabb = (x, z, w, d, ry) => {
    const q = Math.round(ry / HALF_PI);
    const swap = Math.abs(q) % 2 === 1;
    const hw = (swap ? d : w) / 2, hd = (swap ? w : d) / 2;
    return { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd };
  };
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
  const finish = () => { bake(group); group.userData.roomColliders = colliders; return { group, colliders }; };
  return { group, colliders, at, wall, mount, finish, IN };
}

// ------------------------------------------------------------------ rooms
export function decorateRoom(wing, { size = 18, doors = {} } = {}) {
  const ctx = roomCtx(size);
  const { at, wall, mount, group } = ctx;
  const r = rng(hashStr('room:' + wing.id));
  const A = wing.color;
  const tallN = wing.row === 1; // north outer wall is tall
  const tallW = wing.col === 0; // west outer wall is tall
  const rugBorder = mix(A, P.ink, 0.35);
  const rugField = mix(P.cream, A, 0.18);
  const rugMotif = mix(A, 0xffffff, 0.15);
  const nDemos = { revops: 7, sales: 4, fde: 4, enable: 3, ops: 3 }[wing.id] ?? 4;

  // main rug under the station area
  if (nDemos > 4) at(0, -0.65, 0, rug, r, { w: 14.2, d: 10.6, border: rugBorder, field: rugField, motif: rugMotif, style: 'frame' });
  else {
    at(0, -1.2, 0, rug, r, { w: nDemos === 3 ? 11.4 : 14.2, d: 5.4, border: rugBorder, field: rugField, motif: rugMotif, style: 'frame' });
    at(0, 5.0, 0, rug, r, { w: 1.7, d: 4.6, border: mix(A, P.ink, 0.15), field: mix(P.cream, A, 0.3), motif: P.cream, style: 'stripes', fringe: true });
  }

  const curtain = mix(A, P.terracotta, 0.3);
  switch (wing.id) {
    case 'revops': {
      // north wall: whiteboard of charts + dashboard TV over a media console
      mount('N', -5.0, whiteboardWall, r, A, { w: 3.4, h: 1.55, y0: 1.05 });
      wall('N', -5.0, lowCabinet, r, { w: 2.4, h: 0.6, d: 0.42, wood: P.woodLight, doors: 3 });
      mount('N', 5.0, tvDashboard, r, A, { w: 2.6, h: 1.4, y0: 1.2 });
      const con = wall('N', 5.0, lowCabinet, r, { w: 2.8, h: 0.62, d: 0.48, wood: P.woodDark, doors: 4 });
      smallPlant(G(con, 1.05, 0.67, 0), r, P.cream);
      bookStack(con, r, -0.9, 0.67, 0);
      at(-7.95, -7.95, 0, funnelSculpture, r, A);
      at(7.95, -7.95, 0, bigPlant, r, { kind: 'tree', s: 1.05 });
      // west wall: windows + bookshelves + reading corner
      mount('W', -6.4, windowUnit, r, { w: 1.7, h: 1.4, curtain });
      wall('W', -3.7, bookshelf, r, { w: 1.9, h: 2.0, accent: A });
      wall('W', 3.7, bookshelf, r, { w: 1.9, h: 2.0, accent: A });
      mount('W', 6.6, windowUnit, r, { w: 1.6, h: 1.4, curtain });
      mount('W', -7.85, sconce, 1.95);
      mount('N', -2.9, sconce, 1.95);
      mount('N', 2.9, sconce, 1.95);
      at(-8.0, 5.6, HALF_PI, sideTable, r, { top: 'plant' });
      at(-8.1, 8.1, 0, floorLamp, {});
      at(-7.1, 7.9, HALF_PI * 0.5, couch, r, { w: 1.1, color: P.terracotta, pillow: P.cream });
      // south (low): sofa + filing + printer
      wall('S', -4.6, lounge, r, { w: 2.6, color: mix(A, P.sage, 0.6), pillow: P.terracotta });
      wall('S', 4.4, filingCabinet, r, { h: 0.75, w: 0.55, d: 0.55, drawers: 2, color: 0x9aa58f });
      const pc = wall('S', 5.1, filingCabinet, r, { h: 0.75, w: 0.55, d: 0.55, drawers: 2, color: 0x9aa58f });
      printer(G(pc, 0, 0, 0), 0.75);
      wall('S', 6.3, smallPlant, r);
      // east (low): planter bench + water cooler near the NE corner
      wall('E', -6.2, waterCooler);
      wall('E', -4.2, lowCabinet, r, { w: 1.8, h: 0.55, d: 0.45, wood: P.woodLight, doors: 2 });
      wall('E', 4.6, sideTable, r, { top: 'books' });
      wall('E', 6.4, planterBox, r, { w: 1.4 });
      wall('E', 3.1, smallPlant, r);
      wall('S', 3.2, planterBox, r, { w: 1.2 });
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    case 'sales': {
      at(-7.9, -7.9, 0, phoneBooth, r, A);
      mount('N', -4.5, trophyWall, r, A, { w: 2.6 });
      const cab = wall('N', -4.5, lowCabinet, r, { w: 2.6, h: 0.85, d: 0.48, wood: P.woodDark, doors: 3 });
      dealBell(cab, 0.8, 0.9, 0.05);
      smallPlant(G(cab, -0.9, 0.9, 0), r, P.cream);
      mount('N', 4.0, tvDashboard, r, A, { w: 2.2, h: 1.25, y0: 1.25 });
      wall('N', 6.9, gong, r);
      mount('N', -2.75, sconce, 1.95);
      mount('N', 2.6, sconce, 1.95);
      at(8.05, -5.9, 0, waterCooler);
      // west: sofa nook
      wall('W', -4.6, bookshelf, r, { w: 1.8, h: 1.35, accent: A });
      wall('W', 5.0, couch, r, { w: 2.6, color: mix(A, P.terracotta, 0.4), pillow: P.cream });
      at(-8.0, 3.0, 0, smallPlant, r);
      at(-8.1, 7.75, 0, floorLamp, {});
      // south (low)
      wall('S', -4.4, lounge, r, { w: 2.2, color: mix(A, P.cream, 0.35), pillow: P.sage });
      wall('S', 4.5, couch, r, { w: 1.1, color: P.sage, pillow: A });
      wall('S', 6.0, sideTable, r, { top: 'lamp' });
      // east (low)
      wall('E', -3.6, filingCabinet, r, { h: 0.8, w: 0.55, d: 0.55, drawers: 2, color: 0xc7b79a });
      wall('E', 4.2, lowCabinet, r, { w: 1.8, h: 0.55, d: 0.45, wood: P.wood, doors: 2 });
      wall('E', -5.6, planterBox, r, { w: 1.4 });
      at(7.9, 6.3, 0.4, catBed, r, {});
      wall('S', 3.1, planterBox, r, { w: 1.1 });
      wall('S', -6.6, bench, r, { w: 1.4, cushion: A });
      at(8.1, 8.1, 0, smallPlant, r);
      break;
    }
    case 'fde': {
      wall('N', -7.85, serverRack, r, A);
      wall('N', -6.95, serverRack, r, A);
      mount('N', -4.3, windowUnit, r, { w: 1.6, h: 1.4, curtain: 0x4b5a3c });
      mount('N', 4.6, pinboard, r, A, { w: 3.2, h: 1.6, y0: 1.05 });
      wall('N', 4.6, lowCabinet, r, { w: 2.6, h: 0.6, d: 0.45, wood: P.woodLight, doors: 3 });
      at(7.95, -7.95, 0, bigPlant, r, { kind: 'snake', s: 1.1 });
      // west: workbench + crates
      wall('W', -5.0, workbench, r, A);
      at(-8.1, -2.9, 0, floorLamp, {});
      const c1 = at(-8.15, 7.0, 0.1, crate, r, { s: 0.7, stamp: 0x2b2530 });
      crate(G(c1, 0, 0.7, 0, -0.25), r, { s: 0.55 });
      at(-8.15, 8.0, 0, crate, r, { s: 0.6 });
      at(-7.3, 8.1, -0.2, crate, r, { s: 0.55, wood: 0xc49a6c });
      wall('W', 4.2, hardCase, r, { w: 1.0, h: 0.45, d: 0.6 });
      // south (low): kit crates + cones
      const c2 = wall('S', -4.6, crate, r, { s: 0.65, stamp: A });
      hardHat(c2, 0, 0.65, 0);
      wall('S', -3.7, crate, r, { s: 0.5, wood: 0xc49a6c });
      at(3.2, 8.3, 0, cone, 0, 0);
      wall('S', 4.8, hardCase, r, { w: 0.9, h: 0.4, d: 0.5, color: 0x3d4a6b });
      // east (low): toolbox on crate, case
      const c3 = wall('E', -5.0, crate, r, { s: 0.6 });
      toolbox(c3, 0, 0.6, 0, 0xd23b3b);
      wall('E', -3.6, crate, r, { s: 0.5, wood: 0xc49a6c, stamp: 0xe2803f });
      wall('E', 4.4, hardCase, r, { w: 0.9, h: 0.4, d: 0.55 });
      at(8.2, 6.4, 0, cone, 0, 0);
      wall('E', 3.0, crate, r, { s: 0.55, stamp: A });
      const c4 = wall('E', -6.7, crate, r, { s: 0.65, wood: 0xc49a6c, stamp: 0x2b2530 });
      hardCase(G(c4, 0, 0.65, 0, 0.3), r, { w: 0.5, h: 0.22, d: 0.36, color: 0x3d4a6b });
      wall('S', -6.6, bench, r, { w: 1.5, cushion: 0x4b5a3c });
      wall('S', 6.4, planterBox, r, { w: 1.0, flowers: false });
      mount('N', -2.95, wallArt, r, { w: 0.5, h: 0.7, y0: 1.3, accent: A });
      mount('N', 7.0, sconce, 2.1);
      mount('N', -5.9, sconce, 2.1);
      at(8.0, 8.0, 0, bigPlant, r, { kind: 'bush', s: 0.85 });
      break;
    }
    case 'enable': {
      mount('W', -5.2, projectorScreen, r, A, { w: 3.4, h: 1.85, y0: 0.8 });
      wall('W', 5.4, plantWall, r, { w: 3.0, h: 2.0 });
      mount('W', -2.9, sconce, 1.9);
      mount('W', 3.3, sconce, 2.3);
      mount('W', 7.5, sconce, 2.3);
      at(-7.95, -7.95, 0.3, podium, r, A);
      at(-7.7, -2.85, 0.5, beanbag, r, P.terracotta);
      // north (mid wall)
      wall('N', -5.2, bookshelf, r, { w: 2.2, h: 1.3, accent: A, wood: P.woodLight });
      wall('N', 5.0, rollingWhiteboard, r, A, { w: 2.2 });
      at(7.95, -7.95, 0, bigPlant, r, { kind: 'bush', s: 0.95 });
      // south (low): beanbag lounge
      at(-5.8, 8.0, PI + 0.3, beanbag, r, A);
      at(-4.4, 8.15, PI - 0.2, beanbag, r, P.sage);
      at(4.4, 8.1, PI + 0.2, beanbag, r, 0xd9a441);
      at(-8.1, 8.1, 0, floorLamp, {});
      wall('S', 6.0, sideTable, r, { top: 'books' });
      // east (mid wall): cubbies + tea cart
      wall('E', -5.0, cubbyShelf, r, { w: 2.2 });
      wall('E', 4.6, sideTable, r, { w: 0.8, d: 0.5, h: 0.65, top: 'plant', accent: A });
      wall('E', 6.4, planterBox, r, { w: 1.2, flowers: false });
      wall('E', -7.0, planterBox, r, { w: 0.9 });
      wall('S', 2.9, planterBox, r, { w: 0.9 });
      at(-6.9, 6.9, 0.6, catBed, r, { coat: 0x6b6470 });
      at(8.1, 8.1, 0, smallPlant, r);
      // rug for the lounge
      at(-5.0, 7.6, 0, rug, r, { w: 3.0, d: 1.6, border: P.terracotta, field: P.cream, motif: A, style: 'stripes', fringe: false });
      break;
    }
    case 'ops': {
      wall('N', -5.0, kanbanBoard, r, A, { w: 3.4 });
      mount('N', 5.0, wallClocks, r, A);
      mount('N', -2.8, sconce, 1.0);
      mount('N', 2.8, sconce, 1.0);
      const cr = wall('N', 5.0, lowCabinet, r, { w: 2.4, h: 0.55, d: 0.45, wood: P.woodDark, doors: 3 });
      printer(cr, 0.6);
      at(-7.95, -7.95, 0, bigPlant, r, { kind: 'tree', s: 1.0 });
      at(7.95, -7.95, 0, waterCooler);
      // west (mid wall): filing cabinet wall
      for (let i = 0; i < 4; i++) {
        const fc = wall('W', -6.4 + i * 0.56, filingCabinet, r, { h: 1.25, w: 0.54, d: 0.6, drawers: 3, color: i % 2 ? 0x9aa58f : 0xa9b59d, open: i === 2 });
        if (i === 0) smallPlant(G(fc, 0, 1.25, 0), r, P.cream);
        if (i === 3) bookStack(fc, r, 0, 1.25, 0);
      }
      wall('W', 4.6, couch, r, { w: 2.4, color: mix(A, P.terracotta, 0.35), pillow: P.sage });
      at(-8.05, 2.95, 0, sideTable, r, { top: 'lamp' });
      at(-8.1, 7.9, 0, floorLamp, {});
      // south (low)
      wall('S', -4.5, lounge, r, { w: 2.4, color: P.sage, pillow: A });
      wall('S', 3.6, couch, r, { w: 1.1, color: P.terracotta, pillow: P.cream });
      wall('S', 4.75, sideTable, r, { top: 'lamp' });
      wall('S', 5.9, couch, r, { w: 1.1, color: mix(A, P.cream, 0.2), pillow: P.sage });
      at(4.75, 7.3, 0, catBed, r, { coat: 0x3a3440 });
      wall('S', -6.7, bench, r, { w: 1.3, cushion: A });
      // east (low): short filing + desk fan
      const e1 = wall('E', -5.0, filingCabinet, r, { h: 0.75, w: 0.55, d: 0.55, drawers: 2, color: 0xc7b79a });
      deskFan(e1, 0, 0.75, 0.02);
      wall('E', -4.4, filingCabinet, r, { h: 0.75, w: 0.55, d: 0.55, drawers: 2, color: 0xb9a98c });
      wall('E', 4.4, lounge, r, { w: 2.0, color: 0x6a86b0, pillow: 0xd9a441 });
      wall('E', 6.5, planterBox, r, { w: 0.9 });
      wall('E', 2.9, planterBox, r, { w: 0.8 });
      wall('E', -6.6, planterBox, r, { w: 1.2 });
      at(8.0, 8.0, 0, bigPlant, r, { kind: 'bush', s: 0.85 });
      break;
    }
    default: {
      at(-7.95, -7.95, 0, bigPlant, r, { kind: 'bush' });
      at(-8.1, 7.9, 0, floorLamp, {});
      wall('S', -4.6, couch, r, { color: P.sage });
    }
  }

  return ctx.finish();
}

// ------------------------------------------------------------------ lobby
export function decorateLobby({ size = 18, doors = {}, wings = [] } = {}) {
  const ctx = roomCtx(size);
  const { at, wall, mount } = ctx;
  const r = rng(hashStr('lobby'));
  const accent = 0xe0a45a;

  // rugs
  at(0, 0.2, 0, roundRug, { R: 3.4, rings: [mix(P.terracotta, P.ink, 0.2), P.cream, 0xd9a441, P.cream] });
  at(-5.2, 7.4, 0, rug, r, { w: 3.6, d: 2.2, border: 0x6a86b0, field: P.cream, motif: P.terracotta, style: 'stripes' });
  at(5.0, 6.9, 0, rug, r, { w: 3.2, d: 2.6, border: P.sage, field: 0xf3e6cc, motif: 0xd9a441, style: 'checker', fringe: false });

  // central directory signpost
  at(0, 0, 0, directoryPost, r, wings);

  // north: reception (left of the door) + coffee bar (right)
  wall('N', -5.3, receptionDesk, r, accent, { w: 3.6 });
  wall('N', 5.2, coffeeBar, r, { w: 3.4 });
  at(-8.0, -8.0, 0, bigPlant, r, { kind: 'tree', s: 1.1 });
  at(8.0, -8.0, 0, bigPlant, r, { kind: 'snake', s: 1.05 });
  at(-2.95, -8.3, 0, bigPlant, r, { kind: 'snake', s: 0.8, pot: P.cream });
  at(2.95, -8.3, 0, bigPlant, r, { kind: 'snake', s: 0.8, pot: P.cream });

  // west: bookshelf + waiting sofa + lamp
  wall('W', -4.8, bookshelf, r, { w: 2.0, h: 1.3, accent, wood: P.woodLight });
  wall('W', 5.2, couch, r, { w: 2.6, color: 0x6a86b0, pillow: 0xd9a441 });
  at(-8.0, 3.0, 0, bigPlant, r, { kind: 'bush', s: 0.8 });
  at(-8.1, 7.6, 0, floorLamp, { intensity: 9 });
  wall('W', -6.6, sideTable, r, { top: 'books' });

  // south (low): sofa facing the room + armchairs
  wall('S', -4.4, lounge, r, { w: 2.6, color: P.sage, pillow: P.terracotta });
  wall('S', -6.4, sideTable, r, { top: 'lamp' });
  wall('S', 4.0, couch, r, { w: 1.1, color: P.terracotta, pillow: P.cream });
  wall('S', 5.4, couch, r, { w: 1.1, color: 0xd9a441, pillow: P.sage });
  at(4.7, 7.05, 0, sideTable, r, { w: 0.6, d: 0.4, h: 0.38, top: 'plant', accent: P.sage });
  at(8.1, 8.1, 0, smallPlant, r);

  // east (low): magazine cabinet + plants
  wall('E', -5.0, lowCabinet, r, { w: 2.0, h: 0.6, d: 0.45, wood: P.woodDark, doors: 2 });
  wall('E', 4.4, lowCabinet, r, { w: 1.6, h: 0.5, d: 0.45, wood: P.woodLight, doors: 2 });
  at(8.15, 3.0, 0, smallPlant, r);
  wall('E', 6.4, planterBox, r, { w: 1.4 });
  at(-6.9, 7.2, 0.5, catBed, r, {});
  mount('W', -2.8, sconce, 1.0);
  mount('W', 2.8, sconce, 1.0);
  mount('N', -7.6, sconce, 1.05);
  mount('W', 4.6, wallArt, r, { w: 0.7, h: 0.4, y0: 0.82, accent });
  mount('W', 5.8, wallArt, r, { w: 0.4, h: 0.4, y0: 0.82, accent: P.sage });

  return ctx.finish();
}

export {
  B, C, G, mat, glow, bake, rng, hashStr, pick, mix, shade, css, canvasTex, texMat, pixText, framed,
  mug, deskPlant, deskLamp, bookStack, pencilCup, paperStack, bookshelf, bigPlant, smallPlant, couch,
  sideTable, floorLamp, rug, roundRug, windowUnit, wallArt, waterCooler, filingCabinet, crate,
  lowCabinet, beanbag, printer, clockFace, planterBox, bench, coffeeTable, sconce, whiteboardWall,
  projectorScreen, rollingWhiteboard, kanbanBoard, coffeeBar, espressoMachine, receptionDesk, deskFan,
  phoneBooth,
};
