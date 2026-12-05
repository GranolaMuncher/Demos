// The 3D office: renderer, camera, lights, walls, rooms, player, input and the frame loop.
// Copied and adapted from the demo office (d/office-7c41e2/main.js).
//
// startWorld({ onInteract(spotId), onMove(x, z, ry, moving), canvas, inputBlocked() })
//   -> { scene, camera, player, colliders, setLook(look), addObject(obj), walkTo(x, z, spotId?),
//        spotNear(), setPaused(on), addUpdater(fn), setBoardCount(n) }
// addUpdater(fn) calls fn(dt) every drawn frame, including the slow frames behind a dialog (remote
// avatars use it). setBoardCount(n) shows how many notes are on the rivals board above it.
// inputBlocked() is asked before any key or tap moves the player or interacts (true while a dialog is open).
// setPaused(true) is for while a dialog covers the screen: the local player stops (no keys, no
// walking) and the scene draws at a quarter of the frame rate, so other visitors keep moving.
// Throws if WebGL is unavailable, so the caller can fall back to the plain form.
import * as THREE from 'three';
import {
  CELL, PALETTE, ROOMS, LINKS, SPOTS, SPAWN, LOBBY_PLACES,
  STATION_DESK, STATION_HOST, cellCenter,
} from './layout.js';
import { buildDesk, DESK_ITEMS, decorateStation, decorateLobby, makeLabel, makeHeadset } from './props.js';
import { createAvatar, disposeAvatar, randomLook } from './avatar.js';
import { screenToFloor, stepToward, nearestSpot, findPath } from './touch.js';

const HALF = CELL / 2;
const WALL_T = 0.3;
const DOOR = 3.2;
const TALL = 3.0, MID = 1.4, LOW = 0.45;
const PLAYER_R = 0.35;
const SPEED = 5.2;
export const INTERACT_DIST = 1.7;
const VIEW = 14.5; // world units visible vertically
const CAM_OFFSET = new THREE.Vector3(16, 18, 16);
const SUN_OFFSET = new THREE.Vector3(-10, 22, 8);

// Fixed looks for the staff. None of them is Nick, so none carries the mug.
const STAFF_LOOKS = {
  reception: { shirt: 0xd9536f, skin: 0xc98e66, hair: 0x2a1d17, hairStyle: 'short', pants: 0x3a3440, shoes: 0x2b2530, mug: false },
  payroll: { shirt: 0x2f8f86, skin: 0xf3cfb3, hair: 0xc98b4a, hairStyle: 'messy', glasses: true, pants: 0x2e3a52, mug: false },
  architecture: { shirt: 0x3d4a6b, skin: 0xe8b48f, hair: 0x2a1d17, hairStyle: 'cap', capColor: 0x5b8def, pants: 0x5a4a3e, mug: false },
  corner: { shirt: 0x9a6bd1, skin: 0x9c6644, hair: 0x2a1d17, hairStyle: 'short', glasses: true, pants: 0x2b2530, shoes: 0x2b2530, mug: false },
  travel: { shirt: 0xe2803f, skin: 0xe8b48f, hair: 0x7a4b2a, hairStyle: 'messy', pants: 0x40506e, mug: false },
  culture: { shirt: 0x8fb4d9, skin: 0x6b4430, hair: 0x2a1d17, hairStyle: 'bald', pants: 0x6b7a5a, shoes: 0xe0a45a, mug: false },
  mailroom: { shirt: 0x6a86b0, skin: 0xf3cfb3, hair: 0x8a8a8a, hairStyle: 'cap', capColor: 0xd23b3b, pants: 0x3a3440, mug: false },
};

const isTyping = (el) => !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName));

export function startWorld({
  onInteract = () => {}, onMove = () => {}, canvas = document.getElementById('world'), inputBlocked = () => false,
} = {}) {
  // ---------- renderer / scene ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.night);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);

  let paused = false;
  function resize() {
    // Size from the canvas's CSS box (100dvh on phones), not the window, so the drawing buffer
    // matches what is shown when browser chrome or the keyboard changes the viewport.
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const aspect = w / h;
    const view = aspect < 1 ? VIEW * 1.55 : VIEW; // portrait phones: pull back so the room fits
    camera.left = (-view * aspect) / 2;
    camera.right = (view * aspect) / 2;
    camera.top = view / 2;
    camera.bottom = -view / 2;
    camera.updateProjectionMatrix();
    if (paused) renderer.render(scene, camera); // resizing clears the canvas
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  window.visualViewport?.addEventListener('resize', resize);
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

  // ---------- layout ----------
  const byId = Object.fromEntries(ROOMS.map((c) => [c.id, c]));
  const cellAt = (col, row) => ROOMS.find((c) => c.col === col && c.row === row);
  const center = (c) => { const p = cellCenter(c); return new THREE.Vector3(p.x, 0, p.z); };
  const linked = (a, b) => !!a && !!b && LINKS.some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id));

  const colliders = []; // world AABBs {minX,maxX,minZ,maxZ}
  const addCollider = (b) => colliders.push(b);
  const wallMat = new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.wallTrim, roughness: 0.9 });

  function wallBox(x0, x1, z0, z1, h) {
    const w = x1 - x0, d = z1 - z0;
    if (w <= 0.01 || d <= 0.01) return;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    body.castShadow = body.receiveShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, d + 0.04), trimMat);
    trim.position.set((x0 + x1) / 2, h + 0.06, (z0 + z1) / 2);
    trim.castShadow = true;
    scene.add(body, trim);
    addCollider({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
  }
  // A wall along an edge, optionally with a centred doorway.
  function edgeWall(axis, fixed, from, to, h, door) {
    const t = WALL_T / 2;
    const segs = door ? [[from, (from + to) / 2 - DOOR / 2], [(from + to) / 2 + DOOR / 2, to]] : [[from, to]];
    for (const [a, b] of segs) {
      if (axis === 'x') wallBox(a, b, fixed - t, fixed + t, h);
      else wallBox(fixed - t, fixed + t, a, b, h);
    }
  }

  for (const c of ROOMS) {
    const p = center(c);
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
  for (let row = 0; row < 2; row++) {
    for (let col = -1; col < 3; col++) {
      const a = cellAt(col, row), b = cellAt(col + 1, row);
      if (!a && !b) continue;
      const outer = !a || !b;
      const h = outer ? (!a ? TALL : LOW) : MID; // west outer is tall, east outer is low
      edgeWall('z', (col - 0.5) * CELL, -row * CELL - HALF, -row * CELL + HALF, h, linked(a, b));
    }
  }
  for (let col = 0; col < 3; col++) {
    for (let row = -1; row < 2; row++) {
      const a = cellAt(col, row), b = cellAt(col, row + 1); // a south, b north
      if (!a && !b) continue;
      const outer = !a || !b;
      const h = outer ? (!b ? TALL : LOW) : MID; // north outer tall, south outer low
      edgeWall('x', -(row + 0.5) * CELL, (col - 1) * CELL - HALF, (col - 1) * CELL + HALF, h, linked(a, b));
    }
  }

  // ---------- rooms, staff, spots ----------
  const placeLocal = (group, localColliders, offset) => {
    group.position.add(offset);
    scene.add(group);
    for (const b of localColliders || []) addCollider({ minX: b.minX + offset.x, maxX: b.maxX + offset.x, minZ: b.minZ + offset.z, maxZ: b.maxZ + offset.z });
  };
  const staff = []; // avatars to animate
  const addStaff = (id, x, z, extras = []) => {
    const npc = createAvatar(STAFF_LOOKS[id]);
    npc.object3d.position.set(x, 0, z);
    for (const e of extras) npc.object3d.add(e);
    scene.add(npc.object3d);
    staff.push(npc);
    addCollider({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3 });
    return npc;
  };
  const highlights = {}; // spotId -> setHighlight(on)
  const hitboxes = [];   // invisible boxes for tapping a desk or a person
  const hitbox = (spotId, x, z, w, d, h = 2.2) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    m.position.set(x, h / 2, z);
    m.updateMatrixWorld(true);
    m.userData.spot = spotId;
    hitboxes.push(m);
  };
  const sign = (text, color, x, y, z, scale = 1.3) => {
    const s = makeLabel(text, { bg: '#' + color.toString(16).padStart(6, '0'), fg: '#ffffff', scale });
    s.position.set(x, y, z);
    scene.add(s);
    return s;
  };

  // A pulsing floor ring for spots without a desk of their own.
  function floorMarker(spotId, color) {
    const p = SPOTS[spotId];
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 4, 1), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.position.set(p.x, 0.02, p.z);
    ring.visible = false;
    scene.add(ring);
    let on = false;
    ring.onBeforeRender = () => {
      const t = performance.now() / 1000;
      mat.opacity = 0.65 + 0.25 * Math.sin(t * 5);
      ring.scale.setScalar(1 + 0.05 * Math.sin(t * 5));
    };
    highlights[spotId] = (v) => { if (v !== on) { on = v; ring.visible = v; } };
  }

  // Lobby
  let boardSign = null;
  const lobby = byId.lobby;
  const lc = center(lobby);
  {
    const room = decorateLobby(LOBBY_PLACES);
    placeLocal(room.group, room.colliders, lc);
    sign('Nick Day · Reception', 0x2b2530, lc.x - 5, 4.0, lc.z - 5, 1.15);

    const R = LOBBY_PLACES.reception;
    addStaff('reception', lc.x + R.host.x, lc.z + R.host.z, [makeHeadset()]);
    sign('Reception', lobby.color, lc.x + R.desk.x, 2.25, lc.z + R.desk.z - 0.6, 0.75);
    hitbox('reception', lc.x + R.desk.x, lc.z + R.desk.z - 0.4, 3.8, 2.4);
    floorMarker('reception', lobby.color);

    const Bd = LOBBY_PLACES.board;
    boardSign = sign('Rivals board', 0xc9714f, lc.x + Bd.at.x, 2.9, lc.z + Bd.at.z, 0.75);
    hitbox('board', lc.x + Bd.at.x, lc.z + Bd.at.z, 2.9, 0.9, 2.5);
    floorMarker('board', 0xc9714f);

    const M = LOBBY_PLACES.mailroom;
    addStaff('mailroom', lc.x + M.host.x, lc.z + M.host.z);
    sign('Mailroom', 0x6a86b0, lc.x + M.counter.x, 2.55, lc.z + M.counter.z - 0.6, 0.75);
    hitbox('mailroom', lc.x + M.counter.x, lc.z + M.counter.z - 0.4, 2.1, 2.2);
    floorMarker('mailroom', 0x6a86b0);
  }

  // Station rooms
  for (const room of ROOMS.filter((r) => r.kind === 'station')) {
    const c = center(room);
    const deco = decorateStation(room);
    placeLocal(deco.group, deco.colliders, c);
    // up-left of the desk, so it sits centred over the room on a narrow phone screen
    sign(room.name, room.color, c.x - 3.5, 3.4, c.z - 3.5, 1.2);

    const desk = buildDesk({ id: room.id, label: room.hostName || room.name, color: room.color, items: DESK_ITEMS[room.id] });
    placeLocal(desk.group, desk.colliders, c.clone().add(new THREE.Vector3(STATION_DESK.x, 0, STATION_DESK.z)));
    highlights[room.id] = desk.setHighlight;
    addStaff(room.id, c.x + STATION_HOST.x, c.z + STATION_HOST.z);
    hitbox(room.id, c.x + STATION_DESK.x, c.z + (STATION_DESK.z + STATION_HOST.z) / 2, 2.4, 2.4);
  }

  // ---------- player ----------
  let avatar = createAvatar(randomLook());
  const player = new THREE.Group(); // stable handle: setLook swaps the avatar inside it
  player.add(avatar.object3d);
  player.position.set(SPAWN.x, 0, SPAWN.z);
  player.rotation.y = Math.PI / 4; // face the camera to say hi
  scene.add(player);

  function setLook(look = {}) {
    player.remove(avatar.object3d);
    disposeAvatar(avatar.object3d);
    avatar = createAvatar({ ...look, mug: false });
    player.add(avatar.object3d);
  }

  function blocked(x, z) {
    for (const b of colliders) {
      if (x > b.minX - PLAYER_R && x < b.maxX + PLAYER_R && z > b.minZ - PLAYER_R && z < b.maxZ + PLAYER_R) return true;
    }
    return false;
  }

  // ---------- walking (tap-to-walk, routed around walls and furniture) ----------
  let path = [];          // waypoints {x,z}
  let pendingSpot = null; // spot to talk to on arrival

  // The whole building, for path finding.
  const BOUNDS = { minX: -1.5 * CELL, maxX: 1.5 * CELL, minZ: -1.5 * CELL, maxZ: HALF, step: 0.5 };

  function walkTo(x, z, spotId = null) {
    path = findPath({ x: player.position.x, z: player.position.z }, { x, z }, blocked, BOUNDS) || [{ x, z }];
    pendingSpot = spotId;
  }

  function arriveAt(spotId) {
    const s = SPOTS[spotId];
    if (!s || Math.hypot(s.x - player.position.x, s.z - player.position.z) > INTERACT_DIST) return;
    // turn to face whoever is behind the counter (they're all to the north of their spot)
    player.rotation.y = Math.PI;
    onInteract(spotId);
  }

  // ---------- input ----------
  const keys = new Set();
  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; // browser shortcuts, not walking
    if (isTyping(e.target)) return;
    if (inputBlocked()) { keys.clear(); return; }
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (k === 'e' || k === 'enter' || k === ' ') {
      if (!e.repeat) { const s = spotNear(); if (s) onInteract(s); }
      return;
    }
    keys.add(k);
  };
  const onKeyUp = (e) => keys.delete(e.key.toLowerCase());
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => keys.clear());

  const ray = new THREE.Raycaster();
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (inputBlocked()) return;
    const rect = canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const hit = ray.intersectObjects(hitboxes, false)[0];
    let spot = hit ? hit.object.userData.spot : null;
    const floor = screenToFloor(nx, ny, camera);
    if (!spot && floor) spot = nearestSpot(floor, SPOTS, INTERACT_DIST);
    if (spot) walkTo(SPOTS[spot].x, SPOTS[spot].z, spot);
    else if (floor) walkTo(floor.x, floor.z);
  });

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

  function spotNear() {
    return nearestSpot({ x: player.position.x, z: player.position.z }, SPOTS, INTERACT_DIST);
  }

  const faceToward = (dx, dz, dt) => {
    const targetYaw = Math.atan2(dx, dz);
    let dy = targetYaw - player.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    player.rotation.y += dy * Math.min(1, dt * 14);
  };

  // ---------- loop ----------
  let near = null;
  let wasMoving = false;
  const clock = new THREE.Clock();

  const updaters = new Set();
  let lowFrame = 0, lowDt = 0;
  function tick() {
    requestAnimationFrame(tick);
    let dt = Math.min(clock.getDelta(), 0.05);
    if (paused) {
      lowDt += dt;
      if (++lowFrame % 4) return; // a low frame rate behind dialogs
      dt = Math.min(lowDt, 0.2);
      lowDt = 0;
    }
    if ((paused || inputBlocked()) && keys.size) keys.clear();
    const p = player.position;

    move.set(0, 0, 0);
    if (keys.has('w') || keys.has('arrowup')) move.add(UP);
    if (keys.has('s') || keys.has('arrowdown')) move.sub(UP);
    if (keys.has('d') || keys.has('arrowright')) move.add(RIGHT);
    if (keys.has('a') || keys.has('arrowleft')) move.sub(RIGHT);
    let moving = false;
    if (move.lengthSq() > 0) {
      path = []; pendingSpot = null; // keyboard takes over from a tap
      move.normalize().multiplyScalar(SPEED * dt);
      const ox = p.x, oz = p.z;
      if (!blocked(p.x + move.x, p.z)) p.x += move.x;
      if (!blocked(p.x, p.z + move.z)) p.z += move.z;
      moving = p.x !== ox || p.z !== oz;
      faceToward(move.x, move.z, dt);
    } else if (path.length && !paused) {
      const wp = path[0];
      const step = stepToward({ x: p.x, z: p.z }, wp, SPEED, dt, blocked);
      const dx = step.pos.x - p.x, dz = step.pos.z - p.z;
      if (dx || dz) { moving = true; faceToward(dx, dz, dt); }
      p.x = step.pos.x; p.z = step.pos.z;
      if (step.arrived) {
        const reached = Math.hypot(wp.x - p.x, wp.z - p.z) < 0.05;
        if (reached) path.shift(); else path = []; // a wall: stop here
        if (!path.length) {
          const s = pendingSpot;
          pendingSpot = null;
          if (s) arriveAt(s);
        }
      }
    }
    avatar.update(dt, moving);
    for (const s of staff) s.update(dt, false);
    for (const fn of updaters) fn(dt);

    if (moving || wasMoving) onMove(p.x, p.z, player.rotation.y, moving);
    wasMoving = moving;

    const best = spotNear();
    if (best !== near) {
      if (near) highlights[near]?.(false);
      if (best) highlights[best]?.(true);
      near = best;
    }

    camTarget.lerp(p, 1 - Math.exp(-dt * 6));
    camera.position.copy(camTarget).add(CAM_OFFSET);
    camera.lookAt(camTarget);
    sun.position.copy(camTarget).add(SUN_OFFSET);
    sun.target.position.copy(camTarget);

    renderer.render(scene, camera);
  }
  tick();

  const addObject = (obj) => { scene.add(obj); return obj; };
  const setPaused = (on) => { paused = !!on; if (!paused) clock.getDelta(); };
  const addUpdater = (fn) => { updaters.add(fn); return () => updaters.delete(fn); };
  let boardCount = -1;
  function setBoardCount(n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (n === boardCount || !boardSign) return;
    boardCount = n;
    const { x, y, z } = boardSign.position;
    scene.remove(boardSign);
    boardSign.material.map?.dispose();
    boardSign.material.dispose();
    boardSign = sign(n ? `Rivals board · ${n} ${n === 1 ? 'note' : 'notes'}` : 'Rivals board', 0xc9714f, x, y, z, 0.75);
  }
  const api = {
    scene, camera, player, colliders, setLook, addObject, walkTo: (x, z, spotId = null) => walkTo(x, z, spotId), spotNear, setPaused,
    addUpdater, setBoardCount,
  };
  // Test hooks for the screenshot and e2e scripts, only with ?debug in the URL.
  if (new URLSearchParams(location.search).has('debug')) {
    window.__world = {
      ...api, SPOTS,
      teleport: (x, z) => { player.position.set(x, 0, z); path = []; pendingSpot = null; snapCamera(); },
      // Where a spot is on screen, in CSS pixels.
      screenOf: (spotId) => {
        const s = SPOTS[spotId];
        camera.updateMatrixWorld();
        const v = new THREE.Vector3(s.x, 0, s.z).project(camera);
        const r = canvas.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
    };
  }
  return api;
}
