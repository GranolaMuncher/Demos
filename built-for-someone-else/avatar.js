// Voxel person (player + coworkers) — copied from the demo office and extended with
// poses for this game: sit, stim (rocking), shiver, crouch, plus headphones.
// update(dt, moving, state) where state = { sit, stim, shiver, crouch, headphones, talk }.
//
// createAvatar(opts) -> { object3d, update(dt, moving) }
//   Pivot at the feet (y = 0), ~1.5 units tall, faces +z. main.js owns
//   object3d.rotation.y; only child parts are animated here.
//
// Options (all optional; see AVATAR_DEFAULTS):
//   skin      : color   skin tone (face + hands)
//   hair      : color   hair (and eyebrow) color
//   shirt     : color   hoodie / sweater color
//   pants     : color   jeans color
//   shoes     : color   sneaker upper color (soles are a slightly darker tint)
//   glasses   : boolean draw square glasses
//   glassesColor : color frame color
//   hairStyle : 'short' | 'messy' | 'bald' | 'cap'
//   capColor  : color   only used with hairStyle 'cap'
//   mug       : boolean carry a little coffee mug (with steam when idle)
//   mugColor  : color
// Colors accept anything THREE.Color accepts (0xrrggbb, '#rrggbb', 'teal').
import * as THREE from 'three';

export const AVATAR_DEFAULTS = Object.freeze({
  skin: 0xdfa983,
  hair: 0x4a3122,
  shirt: 0xe3a93b, // warm mustard hoodie
  pants: 0x2e3a52,
  shoes: 0xf3efe6,
  glasses: false,
  glassesColor: 0x2a2320,
  hairStyle: 'messy',
  capColor: 0x2f8f86,
  mug: true,
  mugColor: 0xd9534a,
});

const mats = new Map();
function mat(color, extra = {}) {
  const key = new THREE.Color(color).getHexString() + JSON.stringify(extra);
  if (!mats.has(key)) {
    mats.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0, ...extra }));
  }
  return mats.get(key);
}

function box(w, h, d, color, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'object' && color.isMaterial ? color : mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

function shade(color, k) {
  const c = new THREE.Color(color);
  const hsl = {}; c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l * k))).getHex();
}

function blobTexture() {
  const s = 64, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.6)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createAvatar(opts = {}) {
  const o = { ...AVATAR_DEFAULTS, ...opts };
  const root = new THREE.Group();
  root.name = 'avatar';

  // ---- dimensions ----
  const HIP_Y = 0.36;
  const TORSO_H = 0.40, TORSO_W = 0.46, TORSO_D = 0.30;
  const NECK_Y = HIP_Y + TORSO_H;               // 0.76
  const HEAD = 0.64;                            // head width
  const HEAD_H = 0.56;                          // head height (a bit squat = cuter)
  const HEAD_D = 0.56;

  // ---- contact shadow ----
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 0.85),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, opacity: 0.32, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.012;
  blob.renderOrder = 1;
  root.add(blob);

  // body: everything that hops
  const body = new THREE.Group();
  root.add(body);

  // ---- legs (pivot at hip) ----
  const pantsC = o.pants, shoeC = o.shoes, soleC = shade(o.shoes, 0.78);
  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.11, HIP_Y, 0);
    box(0.16, HIP_Y - 0.08, 0.18, pantsC, 0, -(HIP_Y - 0.08) / 2, 0, pivot);
    box(0.17, 0.07, 0.25, shoeC, 0, -HIP_Y + 0.07 + 0.035 - 0.02, 0.03, pivot);   // upper
    box(0.18, 0.04, 0.26, soleC, 0, -HIP_Y + 0.02, 0.03, pivot);                  // sole
    body.add(pivot);
    return pivot;
  }
  const legL = makeLeg(1), legR = makeLeg(-1);

  // ---- torso (pivot at hip, so it can lean) ----
  const torso = new THREE.Group();
  torso.position.y = HIP_Y;
  body.add(torso);
  const shirtC = o.shirt, shirtDark = shade(o.shirt, 0.8);
  const chest = box(TORSO_W, TORSO_H, TORSO_D, shirtC, 0, TORSO_H / 2, 0, torso);
  box(TORSO_W + 0.02, 0.06, TORSO_D + 0.02, shirtDark, 0, 0.03, 0, torso);          // waistband
  box(0.24, 0.08, 0.02, shirtDark, 0, 0.12, TORSO_D / 2 + 0.005, torso);           // kangaroo pocket
  box(0.30, 0.10, 0.12, shirtDark, 0, TORSO_H - 0.02, -TORSO_D / 2 - 0.03, torso); // hood bunched at back
  box(0.025, 0.1, 0.02, 0xf4ede0, -0.06, TORSO_H - 0.07, TORSO_D / 2 + 0.008, torso); // drawstrings
  box(0.025, 0.08, 0.02, 0xf4ede0, 0.06, TORSO_H - 0.06, TORSO_D / 2 + 0.008, torso);

  // ---- arms (pivot at shoulder) ----
  const SHOULDER_Y = TORSO_H - 0.06;
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * (TORSO_W / 2 + 0.06), SHOULDER_Y, 0);
    box(0.12, 0.28, 0.14, shirtC, 0, -0.12, 0, pivot);
    box(0.13, 0.04, 0.15, shirtDark, 0, -0.27, 0, pivot); // cuff
    box(0.10, 0.09, 0.11, o.skin, 0, -0.33, 0, pivot);    // hand
    torso.add(pivot);
    return pivot;
  }
  const armL = makeArm(1), armR = makeArm(-1);

  // coffee mug in the right hand (avatar's right = -x)
  let steam = [], mugG = null;
  if (o.mug) {
    mugG = new THREE.Group();
    mugG.position.set(0, -0.34, 0.1);
    box(0.12, 0.13, 0.12, o.mugColor, 0, 0.02, 0, mugG);
    box(0.10, 0.01, 0.10, 0x4a2c1c, 0, 0.085, 0, mugG);          // coffee
    box(0.03, 0.07, 0.03, o.mugColor, -0.075, 0.02, 0, mugG);    // handle
    box(0.122, 0.025, 0.122, 0xf7f2ea, 0, 0.0, 0, mugG);         // stripe
    armR.add(mugG);
    const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.035), steamMat.clone());
      s.userData.t = i / 3;
      mugG.add(s);
      steam.push(s);
    }
  }

  // ---- head (pivot at neck) ----
  const head = new THREE.Group();
  head.position.y = TORSO_H; // relative to torso
  torso.add(head);
  const HY = HEAD_H / 2 + 0.01;   // head center above neck
  const FZ = HEAD_D / 2;        // front face z
  box(0.18, 0.04, 0.16, shade(o.skin, 0.85), 0, 0.01, 0, head); // neck
  box(HEAD, HEAD_H, HEAD_D, o.skin, 0, HY, 0, head);
  box(0.04, 0.11, 0.1, shade(o.skin, 0.92), HEAD / 2 + 0.02, HY - 0.03, -0.02, head); // ears
  box(0.04, 0.11, 0.1, shade(o.skin, 0.92), -HEAD / 2 - 0.02, HY - 0.03, -0.02, head);

  // face
  const face = new THREE.Group();
  face.position.set(0, HY, FZ);
  head.add(face);
  const eyeMat = mat(0x1d1714);
  const eyeL = box(0.08, 0.13, 0.02, eyeMat, 0.13, -0.03, 0.006, face);
  const eyeR = box(0.08, 0.13, 0.02, eyeMat, -0.13, -0.03, 0.006, face);
  box(0.03, 0.035, 0.022, 0xffffff, 0.145, 0.0, 0.008, face);   // eye sparkles
  box(0.03, 0.035, 0.022, 0xffffff, -0.115, 0.0, 0.008, face);
  for (const e of [eyeL, eyeR]) e.castShadow = false;
  const blushMat = mat(0xf08a7e, { transparent: true, opacity: 0.75 });
  box(0.1, 0.045, 0.01, blushMat, 0.215, -0.12, 0.004, face);
  box(0.1, 0.045, 0.01, blushMat, -0.215, -0.12, 0.004, face);
  // little smile: two corners + a lower bar
  const mouthC = 0x5a2e25;
  box(0.08, 0.025, 0.012, mouthC, 0, -0.165, 0.004, face);
  box(0.025, 0.025, 0.012, mouthC, 0.05, -0.145, 0.004, face);
  box(0.025, 0.025, 0.012, mouthC, -0.05, -0.145, 0.004, face);
  // brows
  box(0.09, 0.025, 0.012, o.hair, 0.13, 0.075, 0.004, face);
  box(0.09, 0.025, 0.012, o.hair, -0.13, 0.075, 0.004, face);
  if (o.glasses) {
    const g = mat(o.glassesColor);
    for (const sx of [1, -1]) {
      const cx = sx * 0.13;
      box(0.16, 0.025, 0.02, g, cx, 0.045, 0.02, face);
      box(0.16, 0.025, 0.02, g, cx, -0.105, 0.02, face);
      box(0.025, 0.17, 0.02, g, cx + 0.07, -0.03, 0.02, face);
      box(0.025, 0.17, 0.02, g, cx - 0.07, -0.03, 0.02, face);
      box(0.02, 0.025, 0.26, g, sx * (HEAD / 2 + 0.005), 0.035, -0.12, face); // arms
    }
    box(0.08, 0.025, 0.02, g, 0, 0.02, 0.02, face); // bridge
  }

  // hair
  const H = o.hair, HD = shade(o.hair, 0.8);
  const top = HY + HEAD_H / 2;
  if (o.hairStyle === 'short' || o.hairStyle === 'messy') {
    box(HEAD + 0.04, 0.12, HEAD_D + 0.04, H, 0, top + 0.0, 0, head);                 // cap of hair
    box(HEAD + 0.04, 0.32, 0.08, H, 0, top - 0.14, -FZ - 0.01, head);                 // back
    box(0.05, 0.2, HEAD_D * 0.7, H, HEAD / 2 + 0.01, top - 0.1, -0.08, head);         // sides
    box(0.05, 0.2, HEAD_D * 0.7, H, -HEAD / 2 - 0.01, top - 0.1, -0.08, head);
    box(HEAD + 0.04, 0.08, 0.06, H, 0, top - 0.06, FZ + 0.01, head);                  // fringe
    box(0.2, 0.05, 0.06, H, 0.14, top - 0.12, FZ + 0.01, head);                       // swoop
    box(0.05, 0.1, 0.06, H, 0.3, top - 0.13, FZ - 0.03, head);                        // sideburns
    box(0.05, 0.1, 0.06, H, -0.3, top - 0.13, FZ - 0.03, head);
    if (o.hairStyle === 'messy') {
      box(0.16, 0.08, 0.16, H, -0.12, top + 0.07, 0.1, head).rotation.z = 0.25;
      box(0.14, 0.09, 0.14, H, 0.08, top + 0.08, -0.06, head).rotation.z = -0.3;
      box(0.12, 0.07, 0.12, H, 0.2, top + 0.06, 0.16, head).rotation.y = 0.4;
      box(0.12, 0.07, 0.12, H, -0.2, top + 0.06, -0.16, head).rotation.x = 0.3;
      box(0.12, 0.08, 0.06, H, 0.02, top + 0.04, FZ - 0.0, head).rotation.x = -0.5; // front flick
    }
  } else if (o.hairStyle === 'cap') {
    const C = o.capColor, CD = shade(o.capColor, 0.75);
    box(HEAD + 0.04, 0.18, 0.1, H, 0, top - 0.18, -FZ + 0.03, head);                  // hair at back
    box(0.06, 0.16, HEAD_D * 0.6, H, HEAD / 2 + 0.01, top - 0.16, -0.08, head);
    box(0.06, 0.16, HEAD_D * 0.6, H, -HEAD / 2 - 0.01, top - 0.16, -0.08, head);
    box(HEAD + 0.06, 0.15, HEAD_D + 0.06, C, 0, top + 0.02, 0, head);                 // crown
    box(HEAD + 0.06, 0.05, 0.03, CD, 0, top - 0.04, FZ + 0.02, head);                  // band
    box(HEAD * 0.8, 0.04, 0.22, C, 0, top - 0.04, FZ + 0.13, head);                    // brim
    box(0.08, 0.04, 0.08, CD, 0, top + 0.11, 0, head);                                 // button
  } else {
    // bald: a little shine
    box(0.12, 0.012, 0.08, shade(o.skin, 1.15), 0.08, top + 0.006, 0.06, head);
  }

  // over-ear headphones (toggled)
  const phones = new THREE.Group();
  {
    const band = o.phonesColor ?? 0x2b2530, cup = o.phonesCup ?? 0x5b8def;
    box(HEAD + 0.14, 0.06, 0.1, band, 0, top + 0.1, -0.02, phones);
    for (const sx of [1, -1]) {
      box(0.06, 0.24, 0.08, band, sx * (HEAD / 2 + 0.07), top - 0.06, -0.02, phones);
      box(0.1, 0.2, 0.2, cup, sx * (HEAD / 2 + 0.07), HY - 0.04, -0.02, phones);
    }
  }
  phones.visible = false;
  head.add(phones);

  root.traverse((m) => { if (m.isMesh && m !== blob && !steam.includes(m)) m.castShadow = true; });
  blob.castShadow = false;
  for (const s of steam) s.castShadow = false;

  // ---- animation state ----
  let walk = 0;          // 0..1 blend
  let phase = 0;
  let time = 0;
  let blinkT = 2 + Math.random() * 3, blinkLeft = 0;

  let sitK = 0, stimK = 0, crouchK = 0;
  function update(dt, moving, st = {}) {
    dt = Math.min(dt || 0, 0.1);
    const ease = 1 - Math.exp(-dt * 8);
    sitK += ((st.sit ? 1 : 0) - sitK) * ease;
    stimK += ((st.stim ? 1 : 0) - stimK) * ease;
    crouchK += ((st.crouch ? 1 : 0) - crouchK) * ease;
    phones.visible = !!st.headphones;
    time += dt;
    walk += ((moving ? 1 : 0) - walk) * (1 - Math.exp(-dt * 10));
    phase += dt * (6 + 5 * walk);

    const s = Math.sin(phase * 1.75);
    const swing = s * 0.75 * walk;
    legL.rotation.x = swing;
    legR.rotation.x = -swing;
    armL.rotation.x = -swing * 0.9;
    armR.rotation.x = o.mug ? -0.55 * walk + swing * 0.25 : swing * 0.9; // careful mug arm
    armL.rotation.z = 0.06 + 0.04 * walk;
    armR.rotation.z = -0.06 - 0.04 * walk;

    // hop + breathing
    const hop = Math.abs(Math.cos(phase * 1.75)) * 0.06 * walk;
    const breath = Math.sin(time * 2.2) * (1 - walk);
    body.position.y = hop;
    chest.scale.y = 1 + breath * 0.025;
    chest.position.y = (TORSO_H / 2) * chest.scale.y;
    head.position.y = TORSO_H + breath * 0.012;
    torso.rotation.x = 0.09 * walk;
    torso.rotation.y = s * 0.08 * walk;
    head.rotation.z = s * 0.06 * walk + Math.sin(time * 0.7) * 0.03 * (1 - walk);
    head.rotation.x = -0.05 * walk + Math.sin(time * 1.1) * 0.015 * (1 - walk);

    // idle mug hold: arm raised a bit, gentle sip-ish sway
    if (o.mug) {
      armR.rotation.x += -0.5 * (1 - walk) + Math.sin(time * 1.3) * 0.04 * (1 - walk);
      mugG.rotation.x = -armR.rotation.x - torso.rotation.x; // keep the coffee level
    }

    // sitting: legs forward, body raised onto the seat
    if (sitK > 0.001) {
      legL.rotation.x = legL.rotation.x * (1 - sitK) - 1.45 * sitK;
      legR.rotation.x = legR.rotation.x * (1 - sitK) - 1.45 * sitK;
      body.position.y += 0.1 * sitK;
      armL.rotation.x += -0.7 * sitK; armR.rotation.x += -0.7 * sitK; // hands on the keyboard
      armL.rotation.x += Math.sin(time * 19) * 0.06 * sitK * (st.typing ? 1 : 0);
      armR.rotation.x += Math.cos(time * 17) * 0.06 * sitK * (st.typing ? 1 : 0);
    }
    // stimming: steady rocking + hand flaps
    if (stimK > 0.001) {
      torso.rotation.x += Math.sin(time * 3.4) * 0.16 * stimK;
      armL.rotation.z += (0.5 + Math.sin(time * 14) * 0.25) * stimK;
      armR.rotation.z -= (0.5 + Math.cos(time * 14) * 0.25) * stimK;
      armL.rotation.x += -0.9 * stimK; armR.rotation.x += -0.9 * stimK;
    }
    // crouch / curl up (shutdown)
    if (crouchK > 0.001) {
      body.position.y -= 0.18 * crouchK;
      legL.rotation.x -= 1.2 * crouchK; legR.rotation.x -= 1.2 * crouchK;
      torso.rotation.x += 0.55 * crouchK;
      head.rotation.x += 0.45 * crouchK;
      armL.rotation.x -= 1.6 * crouchK; armR.rotation.x -= 1.6 * crouchK;
      armL.rotation.z -= 0.5 * crouchK; armR.rotation.z += 0.5 * crouchK; // hands over ears
    }
    if (st.shiver) { torso.position.x = Math.sin(time * 60) * 0.012; } else torso.position.x = 0;
    if (st.talk) head.rotation.x += Math.sin(time * 9) * 0.05;

    blob.scale.setScalar(1 - hop * 1.6);
    blob.material.opacity = 0.32 - hop * 1.2;

    // blink
    blinkT -= dt;
    if (blinkT <= 0) { blinkLeft = 0.13; blinkT = 2.2 + Math.random() * 3.5; if (Math.random() < 0.2) blinkT = 0.25; }
    let ey = 1;
    if (blinkLeft > 0) { blinkLeft -= dt; ey = 0.12; }
    eyeL.scale.y = eyeR.scale.y = ey;

    // steam (only while idle)
    for (const st of steam) {
      st.userData.t = (st.userData.t + dt * 0.55) % 1;
      const t = st.userData.t;
      st.position.set(Math.sin(t * 6 + st.id) * 0.03, 0.1 + t * 0.3, 0);
      st.material.opacity = Math.sin(t * Math.PI) * 0.55 * (1 - walk);
      st.scale.setScalar(0.6 + t * 0.8);
    }
  }
  update(0, false);

  return { object3d: root, update };
}
