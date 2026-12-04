import { ROOM_NAMES, ROOM_CAPACITY } from '../public/shared/protocol.js';

export { ROOM_NAMES };

export const roomStub = (env, name) => env.ROOM.get(env.ROOM.idFromName(name));

export async function roomCount(env, name) {
  const res = await roomStub(env, name).fetch('https://room/count');
  return (await res.json()).n;
}

// First room with space, else the last room (which takes the overflow).
export async function pickRoom(env) {
  for (const name of ROOM_NAMES) {
    try {
      if ((await roomCount(env, name)) < ROOM_CAPACITY) return name;
    } catch (e) {
      console.error('room count failed', name, e);
    }
  }
  return ROOM_NAMES[ROOM_NAMES.length - 1];
}

// Sends msg to every socket in every room. Best effort: a failing room does not stop the others.
export async function broadcastAll(env, msg) {
  const body = JSON.stringify(msg);
  const results = await Promise.allSettled(ROOM_NAMES.map((name) =>
    roomStub(env, name).fetch('https://room/broadcast', { method: 'POST', body })));
  for (const r of results) if (r.status === 'rejected') console.error('room broadcast failed', r.reason);
}
