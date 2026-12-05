import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { connectRoom, BACKOFF_MS } from '../public/app/net.js';
import { createBoard, signature } from '../public/app/board.js';

class FakeSocket {
  static all = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.handlers = {};
    FakeSocket.all.push(this);
  }
  addEventListener(t, fn) { (this.handlers[t] ||= []).push(fn); }
  fire(t, e = {}) { for (const fn of this.handlers[t] || []) fn(e); }
  open() { this.readyState = 1; this.fire('open'); }
  drop() { this.readyState = 3; this.fire('close'); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const loc = { protocol: 'https:', host: 'hire.test' };

describe('connectRoom', () => {
  beforeEach(() => { FakeSocket.all = []; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  async function start(o = {}) {
    const api = { room: vi.fn(async () => ({ room: 'room-2' })) };
    let t = 0;
    const msgs = [];
    const room = connectRoom({ api, WebSocketImpl: FakeSocket, loc, now: () => t, onMessage: (m) => msgs.push(m), look: { shirt: 1 }, ...o });
    await vi.advanceTimersByTimeAsync(0);
    return { room, api, msgs, tick: (ms) => { t += ms; } };
  }

  it('opens the picked room over wss and says hello as a spectator', async () => {
    const { msgs } = await start();
    const s = FakeSocket.all[0];
    expect(s.url).toBe('wss://hire.test/api/room/room-2/ws');
    s.open();
    expect(s.sent).toEqual([{ t: 'hello', look: { shirt: 1 } }]);
    s.fire('message', { data: JSON.stringify({ t: 'count', n: 2 }) });
    s.fire('message', { data: 'not json' });
    expect(msgs).toEqual([{ t: 'count', n: 2 }]);
  });

  it('re-sends hello only when the token changes (spectator -> checked in)', async () => {
    let token = null;
    const { room } = await start({ token: () => token });
    const s = FakeSocket.all[0];
    s.open();
    room.hello();
    expect(s.sent).toHaveLength(1);
    token = 'tok';
    room.hello();
    room.hello();
    expect(s.sent.map((m) => m.token)).toEqual([undefined, 'tok']);
  });

  it('reconnects with 1s, 2s, 5s, then 10s backoff, and resets after a good connection', async () => {
    expect(BACKOFF_MS).toEqual([1000, 2000, 5000, 10000]);
    const statuses = [];
    await start({ onStatus: (o) => statuses.push(o) });
    const waits = [1000, 2000, 5000, 10000, 10000];
    for (const w of waits) {
      const n = FakeSocket.all.length;
      FakeSocket.all[n - 1].drop();
      await vi.advanceTimersByTimeAsync(w - 1);
      expect(FakeSocket.all).toHaveLength(n);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeSocket.all).toHaveLength(n + 1);
    }
    const last = FakeSocket.all.at(-1);
    last.open();
    last.drop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all.at(-1)).not.toBe(last);
    expect(statuses).toContain(true);
    expect(statuses).toContain(false);
  });

  it('a failed room lookup also retries', async () => {
    const api = { room: vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ room: 'room-1' }) };
    connectRoom({ api, WebSocketImpl: FakeSocket, loc });
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('throttles moves while walking, always sends a flip and the final stop', async () => {
    const { room, tick } = await start();
    const s = FakeSocket.all[0];
    s.open();
    s.sent = [];
    room.sendMove(0, 0, 0, true);  // flip: sent
    tick(16); room.sendMove(0.1, 0, 0, true); // too soon
    tick(16); room.sendMove(0.2, 0, 0, true); // too soon
    tick(80); room.sendMove(0.5, 0, 0, true); // 112ms later: sent
    tick(16); room.sendMove(0.6, 0, 0, false); // stop: always sent
    expect(s.sent.map((m) => [m.x, m.moving])).toEqual([[0, true], [0.5, true], [0.6, false]]);
  });

  it('close() stops reconnecting', async () => {
    const { room } = await start();
    room.close();
    FakeSocket.all[0].drop();
    await vi.advanceTimersByTimeAsync(20000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe('board store', () => {
  const note = (id, at, extra = {}) => ({ noteId: id, first_name: 'Ada', company: 'Acme', text: `note ${id}`, emoji: null, updated_at: at, ...extra });
  const flow = { canPin: false, submissions: [] };

  it('loads, then keeps live notes newest first, replacing a recruiter\'s old note', async () => {
    const api = { getNotes: vi.fn(async () => ({ notes: [note('a', 2), note('b', 1)] })) };
    const board = createBoard({ api, flow });
    const seen = vi.fn();
    board.on(seen);
    await board.load();
    expect(board.notes.map((n) => n.noteId)).toEqual(['a', 'b']);
    board.apply({ t: 'note', note: note('b', 3, { text: 'edited' }) });
    expect(board.notes.map((n) => [n.noteId, n.text])).toEqual([['b', 'edited'], ['a', 'note a']]);
    board.apply({ t: 'note_removed', noteId: 'a' });
    expect(board.notes.map((n) => n.noteId)).toEqual(['b']);
    expect(board.apply({ t: 'note_removed', noteId: 'zzz' })).toBe(false);
    expect(board.apply({ t: 'note', note: { bad: true } })).toBe(false);
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it('keeps at most 50 notes', () => {
    const board = createBoard({ api: {}, flow });
    for (let i = 0; i < 60; i++) board.apply({ t: 'note', note: note(`n${i}`, i) });
    expect(board.notes).toHaveLength(50);
    expect(board.notes[0].noteId).toBe('n59');
  });

  it('a note that arrives live while the board is loading is kept', async () => {
    let resolve;
    const api = { getNotes: () => new Promise((r) => { resolve = r; }) };
    const board = createBoard({ api, flow });
    const p = board.load();
    board.apply({ t: 'note', note: note('live', 5) });
    resolve({ notes: [note('old', 1)] });
    await p;
    expect(board.notes.map((n) => n.noteId)).toEqual(['live', 'old']);
  });

  it("my own note comes from the flow (/api/me), not from this browser's storage", async () => {
    const { createFlow } = await import('../public/app/state.js');
    const api = {
      hasToken: () => true,
      clearToken: () => {},
      me: async () => ({ recruiter: { first_name: 'Ada' }, submissions: [{ id: 's1', tier: 'front_runner' }], note: { noteId: 'n1', text: 'hi', show_tier: true } }),
      getDraft: async () => ({}),
      getNotes: async () => ({ notes: [note('n1', 1)] }),
      putNote: vi.fn(async (b) => ({ note: note('n1', 2, { text: b.text }) })),
      deleteNote: vi.fn(async () => ({ ok: true })),
    };
    const f = createFlow(api, { storage: null });
    const board = createBoard({ api, flow: f });
    const seen = vi.fn();
    board.on(seen);
    expect(board.mine).toBeNull();
    await f.restore();
    expect(seen).toHaveBeenCalled(); // re-render once the server says which note is mine
    expect(board.mine).toEqual({ noteId: 'n1', text: 'hi', show_tier: true });
    await board.pin('edited', false);
    expect(f.myNote).toEqual({ noteId: 'n1', text: 'edited', show_tier: false });
    await board.unpin();
    expect(f.myNote).toBeNull();
    expect(board.notes.find((n) => n.noteId === 'n1')).toBeUndefined();
    f.signOut();
    expect(board.mine).toBeNull();
  });

  it('a live note_removed for my own note (admin, or another device) forgets it', () => {
    const f = { canPin: true, submissions: [], myNote: { noteId: 'n1', text: 'hi', show_tier: false },
      setMyNote: vi.fn((n) => { f.myNote = n; }) };
    const board = createBoard({ api: {}, flow: f });
    board.apply({ t: 'note', note: note('n1', 1) });
    board.apply({ t: 'note', note: note('n2', 2) });
    board.apply({ t: 'note_removed', noteId: 'n2' }); // someone else's: mine stays
    expect(f.setMyNote).not.toHaveBeenCalled();
    board.apply({ t: 'note_removed', noteId: 'n1' });
    expect(f.setMyNote).toHaveBeenCalledWith(null);
    expect(board.mine).toBeNull();
  });

  it('signs notes with first name, company and the opt-in tier emoji', () => {
    expect(signature(note('a', 1))).toBe('Ada · Acme');
    expect(signature(note('a', 1, { company: '', emoji: '🔥' }))).toBe('Ada 🔥');
    expect(signature(note('a', 1, { first_name: '', company: '' }))).toBe('A recruiter');
  });
});
