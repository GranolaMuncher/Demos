import { env, SELF, evictDurableObject } from 'cloudflare:test';
import { describe, it, expect, afterEach } from 'vitest';
import { signSession } from '../worker/session.js';
import { upsertRecruiter, putDraft, insertSubmission } from '../worker/store.js';
import { pickRoom, broadcastAll } from '../worker/rooms.js';

const look = { shirt: 0x3b82f6, pants: 0x333333, hair: 0x222222, skin: 0xdfa983, hairStyle: 'short' };
let seq = 0;
const open = [];

const stubFor = (name) => env.ROOM.get(env.ROOM.idFromName(name));

// A test WebSocket client that records every message it receives.
function wrap(ws) {
  ws.accept();
  const msgs = [];
  ws.addEventListener('message', (e) => { msgs.push(JSON.parse(e.data)); });
  const c = {
    ws, msgs,
    send: (m) => ws.send(JSON.stringify(m)),
    async until(pred, ms = 3000) {
      const end = Date.now() + ms;
      for (;;) {
        const m = msgs.find(pred);
        if (m) return m;
        if (Date.now() > end) throw new Error(`timed out; got ${JSON.stringify(msgs)}`);
        await new Promise((r) => setTimeout(r, 5));
      }
    },
    close() { try { ws.close(1000, 'bye'); } catch {} },
  };
  open.push(c);
  return c;
}

async function connectDirect(name) {
  const res = await stubFor(name).fetch('https://room/ws', { headers: { Upgrade: 'websocket' } });
  expect(res.status).toBe(101);
  return wrap(res.webSocket);
}

async function connectRoute(name) {
  const res = await SELF.fetch(`https://hire.test/api/room/${name}/ws`, { headers: { Upgrade: 'websocket' } });
  expect(res.status).toBe(101);
  return wrap(res.webSocket);
}

async function recruiter(o = {}) {
  const email = `room${++seq}@example.com`;
  await upsertRecruiter(env.DB, { email, first_name: 'Rita', last_name: 'Secret', recruiter_type: 'agency', agency: 'Hays', ...o });
  return { email, token: await signSession(env, email) };
}

const draftMeta = (email, meta, updated_at) => putDraft(env.DB, {
  draft_id: crypto.randomUUID(), email, meta_json: JSON.stringify({ meta, done: [] }), answers_json: '{}', updated_at,
});

const ofType = (t) => (m) => m.t === t;
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  for (const c of open.splice(0)) c.close();
  await settle(50);
});

describe('room routes', () => {
  it('rejects room names other than room-1..room-5', async () => {
    for (const bad of ['room-0', 'room-6', 'lobby', 'room-1x', '..%2Froom-1']) {
      const res = await SELF.fetch(`https://hire.test/api/room/${bad}/ws`, { headers: { Upgrade: 'websocket' } });
      expect(res.status).toBe(400);
    }
  });

  it('needs a WebSocket upgrade', async () => {
    const res = await SELF.fetch('https://hire.test/api/room/room-1/ws');
    expect(res.status).toBe(426);
  });

  it('GET /api/room returns a room name', async () => {
    const res = await SELF.fetch('https://hire.test/api/room');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect((await res.json()).room).toMatch(/^room-[1-5]$/);
  });
});

describe('Room durable object', () => {
  it('two shown players: welcome, players list, join then move', async () => {
    const a = await recruiter({ first_name: 'Ana' });
    const b = await recruiter({ first_name: 'Ben', agency: null, recruiter_type: 'in_house' });
    await draftMeta(b.email, { hiring_company: 'Acme', confidential: false, role_title: 'AE' }, 1000);

    const ca = await connectDirect('t-two');
    ca.send({ t: 'hello', token: a.token, look });
    const wa = await ca.until(ofType('welcome'));
    expect(wa.players).toEqual([{ id: wa.you, name: 'Ana', company: 'Hays', look }]);
    expect(wa.count).toBe(1);

    const cb = await connectDirect('t-two');
    await ca.until((m) => m.t === 'count' && m.n === 2);
    cb.send({ t: 'hello', token: b.token, look });
    const wb = await cb.until(ofType('welcome'));
    expect(wb.count).toBe(2);
    expect(wb.you).not.toBe(wa.you);
    expect(wb.players.map((p) => p.id).sort()).toEqual([wa.you, wb.you].sort());
    expect(wb.players.find((p) => p.id === wa.you)).toMatchObject({ name: 'Ana', company: 'Hays' });
    for (const p of wb.players) expect(JSON.stringify(p)).not.toContain('example.com');

    const join = await ca.until(ofType('join'));
    expect(join.player).toEqual({ id: wb.you, name: 'Ben', company: 'Acme', look });

    cb.send({ t: 'move', x: 999, z: 2, ry: 0.5, moving: true });
    const mv = await ca.until(ofType('move'));
    expect(mv).toEqual({ t: 'move', id: wb.you, x: 40, z: 2, ry: 0.5, moving: true });
    expect(ca.msgs.indexOf(join)).toBeLessThan(ca.msgs.indexOf(mv));
    // The mover does not get its own move echoed.
    await settle();
    expect(cb.msgs.some((m) => m.t === 'move')).toBe(false);

    // A late joiner sees the last known position.
    const cc = await connectDirect('t-two');
    cc.send({ t: 'hello', look });
    const wc = await cc.until(ofType('welcome'));
    expect(wc.players.find((p) => p.id === wb.you).pos).toEqual({ x: 40, z: 2, ry: 0.5 });

    cb.close();
    const leave = await ca.until(ofType('leave'));
    expect(leave.id).toBe(wb.you);
    await ca.until((m) => m.t === 'count' && m.n === 2 && ca.msgs.indexOf(m) > ca.msgs.indexOf(leave));
  });

  it('a spectator raises count but never joins or moves', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-spec');
    ca.send({ t: 'hello', token: a.token, look });
    const wa = await ca.until(ofType('welcome'));

    const cs = await connectDirect('t-spec');
    await ca.until((m) => m.t === 'count' && m.n === 2);
    cs.send({ t: 'hello', look });
    const ws = await cs.until(ofType('welcome'));
    expect(ws.count).toBe(2);
    expect(ws.players.map((p) => p.id)).toEqual([wa.you]);
    cs.send({ t: 'move', x: 1, z: 1, ry: 0, moving: true });

    // Spectators still receive everything.
    ca.send({ t: 'move', x: 5, z: 5, ry: 0, moving: false });
    expect(await cs.until(ofType('move'))).toMatchObject({ id: wa.you, x: 5, z: 5 });
    await settle();
    expect(ca.msgs.some((m) => m.t === 'join' || m.t === 'move')).toBe(false);

    cs.close();
    await ca.until((m) => m.t === 'count' && m.n === 1);
    expect(ca.msgs.some((m) => m.t === 'leave')).toBe(false);
  });

  it('a tampered token is treated as a spectator', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-forge');
    ca.send({ t: 'hello', token: a.token, look });
    const wa = await ca.until(ofType('welcome'));

    const v = await recruiter({ first_name: 'Mallory' });
    const parts = v.token.split('.');
    const forgedEmail = btoa(a.email).replace(/=+$/, '');
    const tampered = [`${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}${parts[2].endsWith('AA') ? 'BB' : 'AA'}`,
      `${forgedEmail}.${parts[1]}.${parts[2]}`];
    for (const token of tampered) {
      const cf = await connectDirect('t-forge');
      cf.send({ t: 'hello', token, look });
      const wf = await cf.until(ofType('welcome'));
      expect(wf.players.map((p) => p.id)).toEqual([wa.you]);
      cf.send({ t: 'move', x: 1, z: 1, ry: 0, moving: true });
    }
    await settle();
    expect(ca.msgs.some((m) => m.t === 'join' || m.t === 'move')).toBe(false);
  });

  it('a spectator who checks in later is upgraded by a second hello', async () => {
    const a = await recruiter({ first_name: 'Ana' });
    const b = await recruiter({ first_name: 'Ben' });
    const ca = await connectDirect('t-upgrade');
    ca.send({ t: 'hello', token: a.token, look });
    const wa = await ca.until(ofType('welcome'));

    const cb = await connectDirect('t-upgrade');
    cb.send({ t: 'hello', look });
    const w1 = await cb.until(ofType('welcome'));
    expect(w1.players.map((p) => p.id)).toEqual([wa.you]);

    cb.send({ t: 'hello', token: b.token, look });
    const join = await ca.until(ofType('join'));
    expect(join.player).toMatchObject({ id: w1.you, name: 'Ben', company: 'Hays' });
    const w2 = await cb.until((m) => m.t === 'welcome' && m !== w1);
    expect(w2.you).toBe(w1.you);
    expect(w2.players.map((p) => p.id).sort()).toEqual([wa.you, w1.you].sort());

    // Once shown, further hellos are ignored.
    cb.send({ t: 'hello', token: b.token, look });
    cb.send({ t: 'move', x: 2, z: 2, ry: 0, moving: true });
    await ca.until(ofType('move'));
    expect(cb.msgs.filter((m) => m.t === 'welcome')).toHaveLength(2);
    expect(ca.msgs.filter((m) => m.t === 'join')).toHaveLength(1);
  });

  it('a failed lookup does not stick: the next hello can still show the player', async () => {
    const ghost = await signSession(env, 'nobody-yet@example.com');
    const ca = await connectDirect('t-retry');
    ca.send({ t: 'hello', look });
    await ca.until(ofType('welcome'));
    const cb = await connectDirect('t-retry');
    cb.send({ t: 'hello', token: ghost, look }); // valid token, no recruiter row yet -> spectator
    const w1 = await cb.until(ofType('welcome'));
    expect(w1.players).toEqual([]);
    await upsertRecruiter(env.DB, { email: 'nobody-yet@example.com', first_name: 'Nell', agency: 'Hays' });
    cb.send({ t: 'hello', token: ghost, look });
    expect((await ca.until(ofType('join'))).player).toMatchObject({ id: w1.you, name: 'Nell' });
  });

  it('ignores junk frames, a second hello and moves before hello', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-junk');
    ca.ws.send('{not json');
    ca.send({ t: 'punch', target: 'x' });
    ca.send({ t: 'move', x: 1, z: 1, ry: 0, moving: true });
    ca.send({ t: 'hello', token: a.token, look });
    await ca.until(ofType('welcome'));
    ca.send({ t: 'hello', token: a.token, look });
    await settle();
    expect(ca.msgs.filter((m) => m.t === 'welcome')).toHaveLength(1);
    expect(ca.ws.readyState).toBe(WebSocket.READY_STATE_OPEN);
  });

  it('throttles moves to 12 per second per socket', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-throttle');
    ca.send({ t: 'hello', token: a.token, look });
    await ca.until(ofType('welcome'));
    const cs = await connectDirect('t-throttle');
    cs.send({ t: 'hello', look });
    await cs.until(ofType('welcome'));

    for (let i = 0; i < 50; i++) ca.send({ t: 'move', x: i % 40, z: 0, ry: 0, moving: true });
    await settle(300);
    const got = cs.msgs.filter((m) => m.t === 'move').length;
    expect(got).toBeGreaterThanOrEqual(1);
    expect(got).toBeLessThanOrEqual(5); // 50 sent in ~instant burst over ≤300ms: at most ~4 accepted
  });

  it('a stop (moving:false) inside the throttle window is still relayed', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-stop');
    ca.send({ t: 'hello', token: a.token, look });
    await ca.until(ofType('welcome'));
    const cs = await connectDirect('t-stop');
    cs.send({ t: 'hello', look });
    await cs.until(ofType('welcome'));

    for (let i = 0; i < 10; i++) ca.send({ t: 'move', x: i, z: 0, ry: 0, moving: true });
    ca.send({ t: 'move', x: 9, z: 0, ry: 0, moving: false });
    const stop = await cs.until((m) => m.t === 'move' && m.moving === false);
    expect(stop).toMatchObject({ x: 9, moving: false });
    const moves = cs.msgs.filter((m) => m.t === 'move');
    expect(moves[moves.length - 1]).toBe(stop);
    expect(moves.length).toBeLessThanOrEqual(4);
  });

  it('stop -> start -> stop inside one interval still relays the final stop', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-stop2');
    ca.send({ t: 'hello', token: a.token, look });
    await ca.until(ofType('welcome'));
    const cs = await connectDirect('t-stop2');
    cs.send({ t: 'hello', look });
    await cs.until(ofType('welcome'));

    ca.send({ t: 'move', x: 1, z: 0, ry: 0, moving: true });
    await cs.until((m) => m.t === 'move' && m.x === 1);
    await settle(120);
    ca.send({ t: 'move', x: 2, z: 0, ry: 0, moving: false });
    ca.send({ t: 'move', x: 3, z: 0, ry: 0, moving: true });
    ca.send({ t: 'move', x: 4, z: 0, ry: 0, moving: false });
    const last = await cs.until((m) => m.t === 'move' && m.x === 4);
    expect(last.moving).toBe(false);
    const moves = cs.msgs.filter((m) => m.t === 'move');
    expect(moves[moves.length - 1]).toBe(last);
  });

  it('flipping moving true/false cannot flood past the throttle', async () => {
    const a = await recruiter();
    const ca = await connectDirect('t-flip');
    ca.send({ t: 'hello', token: a.token, look });
    await ca.until(ofType('welcome'));
    const cs = await connectDirect('t-flip');
    cs.send({ t: 'hello', look });
    await cs.until(ofType('welcome'));
    for (let i = 0; i < 60; i++) ca.send({ t: 'move', x: i % 40, z: 0, ry: 0, moving: i % 2 === 0 });
    await settle(300);
    expect(cs.msgs.filter((m) => m.t === 'move').length).toBeLessThanOrEqual(12);
  });

  it('name tag: hiring company of the newest draft or submission, Stealth when confidential, else agency', async () => {
    const r1 = await recruiter({ first_name: 'Cara' });
    await draftMeta(r1.email, { hiring_company: 'Old Co', confidential: false, role_title: 'AE' }, 1000);
    await insertSubmission(env.DB, { id: crypto.randomUUID(), draft_id: crypto.randomUUID(), email: r1.email, first_name: 'Cara',
      hiring_company: 'Secret Co', confidential: 1, role_title: 'AE', answers_json: '{}', score: 1, breakdown_json: '{}',
      tier: 'long_shot', disqualifiers_json: '[]', created_at: 2000 });
    const r2 = await recruiter({ first_name: 'x'.repeat(10000), agency: '<script>alert(1)</script>' });

    const c = await connectDirect('t-names');
    c.send({ t: 'hello', token: r1.token, look });
    const w1 = await c.until(ofType('welcome'));
    expect(w1.players[0]).toMatchObject({ name: 'Cara', company: 'Stealth' });

    await draftMeta(r1.email, { hiring_company: 'New Co', confidential: false, role_title: 'AE' }, 3000);
    const c2 = await connectDirect('t-names');
    c2.send({ t: 'hello', token: r1.token, look });
    const w2 = await c2.until(ofType('welcome'));
    expect(w2.players.find((p) => p.id === w2.you)).toMatchObject({ name: 'Cara', company: 'New Co' });

    const c3 = await connectDirect('t-names');
    c3.send({ t: 'hello', token: r2.token, look });
    const w3 = await c3.until(ofType('welcome'));
    const me = w3.players.find((p) => p.id === w3.you);
    expect(me.name.length).toBeLessThanOrEqual(40);
    expect(me.company).toBe('<script>alert(1)</script>'); // data, rendered as text by the client
  });

  it('survives hibernation: attachments keep identity and position', async () => {
    const a = await recruiter({ first_name: 'Hana' });
    const ca = await connectDirect('t-hib');
    ca.send({ t: 'hello', token: a.token, look });
    const wa = await ca.until(ofType('welcome'));
    ca.send({ t: 'move', x: 3, z: 4, ry: 1, moving: false });
    await settle();
    await evictDurableObject(stubFor('t-hib'));

    const cs = await connectDirect('t-hib');
    cs.send({ t: 'hello', look });
    const ws = await cs.until(ofType('welcome'));
    expect(ws.players).toEqual([{ id: wa.you, name: 'Hana', company: 'Hays', look, pos: { x: 3, z: 4, ry: 1 } }]);
    expect(ws.count).toBe(2);
    await settle(100);
    ca.send({ t: 'move', x: 6, z: 4, ry: 1, moving: true });
    expect(await cs.until(ofType('move'))).toMatchObject({ id: wa.you, x: 6 });
  });

  it('/count and /broadcast', async () => {
    const stub = stubFor('t-count');
    expect(await (await stub.fetch('https://room/count')).json()).toEqual({ n: 0 });
    const c = await connectDirect('t-count');
    expect(await (await stub.fetch('https://room/count')).json()).toEqual({ n: 1 });
    const res = await stub.fetch('https://room/broadcast', { method: 'POST', body: JSON.stringify({ t: 'note_removed', noteId: 'abc123abc123' }) });
    expect(res.status).toBe(204);
    expect(await c.until(ofType('note_removed'))).toEqual({ t: 'note_removed', noteId: 'abc123abc123' });
  });
});

describe('rooms', () => {
  it('pickRoom fills room-1 up to 30 then overflows to room-2', async () => {
    expect(await pickRoom(env)).toBe('room-1');
    const many = [];
    for (let i = 0; i < 30; i++) many.push(await connectRoute('room-1'));
    expect(await pickRoom(env)).toBe('room-2');
    const res = await SELF.fetch('https://hire.test/api/room');
    expect(await res.json()).toEqual({ room: 'room-2' });
    for (const c of many) c.close();
    await settle(200);
    expect(await pickRoom(env)).toBe('room-1');
  });

  it('broadcastAll delivers a note to a connected client', async () => {
    const c = await connectRoute('room-3');
    const note = { noteId: 'abcdef012345', first_name: 'Rita', company: 'Acme', text: 'Hi Nick', emoji: null, updated_at: 1 };
    await broadcastAll(env, { t: 'note', note });
    expect(await c.until(ofType('note'))).toEqual({ t: 'note', note });
  });
});
