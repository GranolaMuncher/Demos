// STUB — replaced by the props agent.
import * as THREE from 'three';
const box = (w, h, d, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color })); m.castShadow = m.receiveShadow = true; return m; };
export function makeLabel(text, { bg = '#000', fg = '#fff', scale = 1 } = {}) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 512, 96); g.fillStyle = fg; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 48);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(4 * scale, 0.75 * scale, 1); s.renderOrder = 10; return s;
}
export function buildStation(demo, wing) {
  const g = new THREE.Group(); const d = box(2.2, 0.8, 1, 0xb98a5e); d.position.y = 0.4; g.add(d);
  const m = box(1, 0.7, 0.1, wing.color); m.position.set(0, 1.2, 0); g.add(m);
  const l = makeLabel(demo.label, { scale: 0.6 }); l.position.y = 2.2; g.add(l);
  return { group: g, colliders: [{ minX: -1.1, maxX: 1.1, minZ: -0.5, maxZ: 0.5 }], setHighlight: (on) => m.material.emissive.setHex(on ? 0x333333 : 0) };
}
export function decorateRoom(wing, { size, doors }) { return { group: new THREE.Group(), colliders: [] }; }
export function decorateLobby({ size, doors, wings }) { return { group: new THREE.Group(), colliders: [] }; }
