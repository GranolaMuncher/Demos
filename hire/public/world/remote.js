// Other recruiters in the room: their avatars, name tags and smoothed movement.
//
// createRemotes(scene) -> { upsert(player), move(id, x, z, ry, moving), remove(id), update(dt),
//                           sync(players), clear(), list() }
//   player = {id, name, company, look, pos?: {x, z, ry}} (from the room's welcome/join messages).
//   Each move glides from where the avatar is now to the new position over about 100ms (moves
//   arrive ~10 times a second), so walking looks continuous. Big jumps (a reconnect) snap.
//   Name tags are canvas text via makeLabel ("First · Company", or just "First"), never HTML.
import { createAvatar, disposeAvatar } from './avatar.js';
import { makeLabel } from './props.js';
import { SPAWN } from './layout.js';

const GLIDE = 0.1;  // seconds to reach the latest position
const SNAP = 8;     // world units: further than this, jump straight there
const TAG_Y = 2.05; // above the head

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const tagText = (p) => {
  const name = String(p?.name ?? '').trim() || 'A recruiter';
  const company = String(p?.company ?? '').trim();
  return company ? `${name} · ${company}` : name;
};

export function createRemotes(scene) {
  const all = new Map(); // id -> remote

  function place(r, x, z, ry) {
    r.group.position.set(x, 0, z);
    r.group.rotation.y = ry;
    r.from = { x, z, ry };
    r.to = { x, z, ry };
    r.t = GLIDE;
  }

  function upsert(player) {
    if (!player || typeof player.id !== 'string') return null;
    let r = all.get(player.id);
    const tag = tagText(player);
    if (r && r.tag === tag && JSON.stringify(r.look) === JSON.stringify(player.look ?? null)) {
      if (player.pos) place(r, num(player.pos.x, r.to.x), num(player.pos.z, r.to.z), num(player.pos.ry, r.to.ry));
      return r;
    }
    const keep = r ? { ...r.to } : null;
    if (r) remove(player.id);

    const avatar = createAvatar({ ...(player.look || {}), mug: false });
    const label = makeLabel(tag, { scale: 0.72, wrap: 28 });
    label.position.set(0, TAG_Y, 0);
    avatar.object3d.add(label);
    r = { id: player.id, tag, look: player.look ?? null, avatar, label, group: avatar.object3d, moving: false, from: null, to: null, t: 0 };
    const pos = player.pos || keep || { x: SPAWN.x, z: SPAWN.z, ry: Math.PI / 4 };
    place(r, num(pos.x, SPAWN.x), num(pos.z, SPAWN.z), num(pos.ry, 0));
    scene.add(r.group);
    all.set(player.id, r);
    return r;
  }

  function move(id, x, z, ry, moving) {
    const r = all.get(id);
    if (!r) return;
    x = num(x, r.to.x); z = num(z, r.to.z); ry = num(ry, r.to.ry);
    const p = r.group.position;
    if (Math.hypot(x - p.x, z - p.z) > SNAP) place(r, x, z, ry);
    else {
      r.from = { x: p.x, z: p.z, ry: r.group.rotation.y };
      r.to = { x, z, ry };
      r.t = 0;
    }
    r.moving = !!moving;
  }

  function remove(id) {
    const r = all.get(id);
    if (!r) return;
    all.delete(id);
    scene.remove(r.group);
    r.label.material.map?.dispose();
    r.label.material.dispose();
    disposeAvatar(r.group);
  }

  function update(dt) {
    for (const r of all.values()) {
      let gliding = false;
      if (r.t < GLIDE) {
        r.t = Math.min(GLIDE, r.t + dt);
        const k = r.t / GLIDE;
        r.group.position.x = r.from.x + (r.to.x - r.from.x) * k;
        r.group.position.z = r.from.z + (r.to.z - r.from.z) * k;
        r.group.rotation.y = r.from.ry + wrapAngle(r.to.ry - r.from.ry) * k;
        gliding = true;
      }
      r.avatar.update(dt, r.moving || gliding);
    }
  }

  // A fresh welcome: keep the avatars still in the room, drop the rest, add the newcomers.
  function sync(players) {
    const ids = new Set(players.map((p) => p.id));
    for (const id of [...all.keys()]) if (!ids.has(id)) remove(id);
    for (const p of players) upsert(p);
  }

  const clear = () => { for (const id of [...all.keys()]) remove(id); };

  const list = () => [...all.values()].map((r) => ({ id: r.id, tag: r.tag, x: r.to.x, z: r.to.z }));

  return { upsert, move, remove, update, sync, clear, list };
}
