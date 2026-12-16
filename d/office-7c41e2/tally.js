// Rolling whiteboard with a job-hunt tally: rejections on the left, interviews
// on the right. Counts come from TALLY in data.js.
//
// buildTallyBoard({ rejections, interviews }) -> { group, colliders }
//   Local origin at the floor under the board's center; the writing faces +z.
import * as THREE from 'three';

const W = 3.6, H = 2.1;          // board size in world units
const BOARD_Y = 1.6;            // board center height
const FONT = "'Permanent Marker', 'Comic Sans MS', cursive";

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, ...extra });
}
function box(w, h, d, m, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Deterministic wobble so the marker strokes look hand drawn but never jump.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function strokeLine(g, x0, y0, x1, y1, r) {
  const mx = (x0 + x1) / 2 + (r() - 0.5) * 6, my = (y0 + y1) / 2 + (r() - 0.5) * 6;
  g.beginPath();
  g.moveTo(x0 + (r() - 0.5) * 4, y0 + (r() - 0.5) * 4);
  g.quadraticCurveTo(mx, my, x1 + (r() - 0.5) * 4, y1 + (r() - 0.5) * 4);
  g.stroke();
}

// Tally marks: groups of four uprights crossed by a fifth diagonal. They
// shrink to fit the box (x, y, w, h), so a long hunt never runs into the
// count or the margin note below.
const STEP = 44, MARK_H = 150, GROUP_W = STEP * 4 + 56, ROW_H = 170;
export function tallyLayout(n, w, h) {
  const groups = Math.ceil(n / 5);
  let best = { perRow: 1, scale: 0 };
  for (let perRow = 1; perRow <= Math.max(1, groups); perRow++) {
    const rows = Math.ceil(groups / perRow);
    const scale = Math.min(1, w / (perRow * GROUP_W - 56 + 22), h / ((rows - 1) * ROW_H + MARK_H));
    if (scale > best.scale) best = { perRow, scale };
  }
  return best;
}

function drawTally(g, n, x, y, w, h, color, r) {
  if (n <= 0) return;
  const { perRow, scale: k } = tallyLayout(n, w, h);
  g.strokeStyle = color;
  g.lineWidth = Math.max(4, 17 * k);
  g.lineCap = 'round';
  const step = STEP * k, groupW = GROUP_W * k, rowH = ROW_H * k, markH = MARK_H * k;
  x += 22 * k; // room for the diagonal's overhang on the left
  for (let i = 0; i < n; i++) {
    const group = Math.floor(i / 5), inGroup = i % 5;
    const gx = x + (group % perRow) * groupW, gy = y + Math.floor(group / perRow) * rowH;
    if (inGroup < 4) {
      const lx = gx + inGroup * step;
      strokeLine(g, lx, gy, lx + (r() - 0.5) * 10 * k, gy + markH, r);
    } else {
      strokeLine(g, gx - 22 * k, gy + 115 * k, gx + step * 3 + 22 * k, gy + 30 * k, r);
    }
  }
}

export function drawBoard(canvas, { rejections, interviews }) {
  const g = canvas.getContext('2d');
  const cw = canvas.width, ch = canvas.height;
  const r = rng(7 + rejections * 31 + interviews * 131);

  // board surface with a soft sheen
  g.fillStyle = '#fbfbf7';
  g.fillRect(0, 0, cw, ch);
  const sheen = g.createLinearGradient(0, 0, cw, ch);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.42, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(225,232,240,0.55)');
  sheen.addColorStop(0.58, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, cw, ch);

  const red = '#c8423a', blue = '#2f5fb8', ink = '#2b2530';
  const mid = cw / 2;

  // title
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `46px ${FONT}`;
  g.fillText('THE SCOREBOARD', mid, 58);
  g.strokeStyle = ink; g.lineWidth = 5; g.lineCap = 'round';
  strokeLine(g, mid - 200, 74, mid + 200, 72, r);

  // divider down the middle
  g.lineWidth = 7;
  strokeLine(g, mid, 100, mid + 4, ch - 30, r);

  // headers + big counts
  g.font = `64px ${FONT}`;
  g.fillStyle = red;
  g.fillText('REJECTIONS', mid / 2, 160);
  g.fillStyle = blue;
  g.fillText('INTERVIEWS', mid + mid / 2, 160);

  g.font = `170px ${FONT}`;
  g.textAlign = 'right';
  g.fillStyle = red;
  g.fillText(String(rejections), mid - 36, ch - 36);
  g.fillStyle = blue;
  g.fillText(String(interviews), cw - 36, ch - 36);

  // tallies
  // Tally box: under the headers, above the count and margin note.
  const top = 200, boxH = ch - 175 - top, boxW = mid - 110;
  drawTally(g, rejections, 55, top, boxW, boxH, red, r);
  drawTally(g, interviews, mid + 55, top, boxW, boxH, blue, r);

  // margin notes
  g.textAlign = 'left';
  g.font = `50px ${FONT}`;
  if (rejections > 0) {
    g.fillStyle = red;
    g.save();
    g.translate(44, ch - 60);
    g.rotate(-0.06);
    g.fillText('(their loss)', 0, 0);
    g.restore();
  }
  if (interviews === 0) {
    g.fillStyle = blue;
    g.save();
    g.translate(mid + 50, ch - 60);
    g.rotate(-0.05);
    g.fillText('loading...', 0, 0);
    g.restore();
  }
}

export function buildTallyBoard({ rejections = 0, interviews = 0 } = {}) {
  const group = new THREE.Group();
  group.name = 'tally-board';

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round(1024 * (H / W));
  drawBoard(canvas, { rejections, interviews });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // Redraw once the marker font arrives.
  try {
    document.fonts.load(`46px ${FONT}`).then(() => {
      drawBoard(canvas, { rejections, interviews });
      tex.needsUpdate = true;
    }).catch(() => {});
  } catch { /* fonts API missing: keep the fallback */ }

  const frameM = mat(0xb9bcc4, { metalness: 0.35, roughness: 0.45 });
  const darkM = mat(0x5d6068, { metalness: 0.3, roughness: 0.5 });

  // writing surface (unlit so it stays crisp white under warm light)
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
  );
  face.position.set(0, BOARD_Y, 0.051);
  group.add(face);
  box(W, H, 0.1, mat(0xf2f2ee), 0, BOARD_Y, 0, group);              // backing
  // aluminium frame
  box(W + 0.12, 0.07, 0.14, frameM, 0, BOARD_Y + H / 2 + 0.035, 0, group);
  box(W + 0.12, 0.07, 0.14, frameM, 0, BOARD_Y - H / 2 - 0.035, 0, group);
  box(0.07, H, 0.14, frameM, -W / 2 - 0.025, BOARD_Y, 0, group);
  box(0.07, H, 0.14, frameM, W / 2 + 0.025, BOARD_Y, 0, group);
  // marker tray with markers and an eraser
  box(W * 0.7, 0.04, 0.16, frameM, 0, BOARD_Y - H / 2 - 0.08, 0.1, group);
  const markers = [0xc8423a, 0x2f5fb8, 0x2b2530];
  markers.forEach((c, i) => {
    const m = box(0.22, 0.045, 0.045, mat(c), -0.7 + i * 0.3, BOARD_Y - H / 2 - 0.04, 0.12, group);
    m.rotation.y = (i - 1) * 0.12;
  });
  box(0.3, 0.07, 0.1, mat(0x2b2530), 0.65, BOARD_Y - H / 2 - 0.03, 0.12, group);
  box(0.3, 0.025, 0.1, mat(0xe9e3d6), 0.65, BOARD_Y - H / 2 - 0.075, 0.12, group);

  // rolling stand: two uprights, feet, casters
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.06);
    box(0.08, BOARD_Y + H / 2, 0.08, frameM, x, (BOARD_Y + H / 2) / 2, 0, group);
    box(0.1, 0.06, 0.9, frameM, x, 0.16, 0, group);
    for (const sz of [-1, 1]) box(0.1, 0.1, 0.1, darkM, x, 0.06, sz * 0.4, group);
  }
  box(W + 0.1, 0.05, 0.05, frameM, 0, 0.34, 0, group); // crossbar

  // a sticky note slapped on the frame
  const note = box(0.26, 0.26, 0.01, mat(0xffe27a, { roughness: 0.9 }), W / 2 - 0.2, BOARD_Y + H / 2 - 0.25, 0.06, group);
  note.rotation.z = 0.12;

  const hw = W / 2 + 0.15;
  return { group, colliders: [{ minX: -hw, maxX: hw, minZ: -0.5, maxZ: 0.5 }] };
}
