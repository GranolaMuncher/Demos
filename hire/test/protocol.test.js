import { describe, it, expect } from 'vitest';
import { encode, decodeClient, noteIdFor, CLIENT_TYPES, ROOM_NAMES, MAX_COORD, MOVE_INTERVAL_MS } from '../public/shared/protocol.js';

const look = { shirt: 0x3b82f6, pants: 0x333333, hair: 0x222222, skin: 0xdfa983, hairStyle: 'short' };

describe('protocol', () => {
  it('encode is JSON', () => {
    expect(JSON.parse(encode({ t: 'count', n: 3 }))).toEqual({ t: 'count', n: 3 });
  });

  it('rejects bad JSON, non-strings, oversize frames and non-objects', () => {
    expect(decodeClient('{nope')).toBeNull();
    expect(decodeClient(new ArrayBuffer(4))).toBeNull();
    expect(decodeClient('x'.repeat(5000))).toBeNull();
    expect(decodeClient('null')).toBeNull();
    expect(decodeClient('[1,2]')).toBeNull();
    expect(decodeClient('"move"')).toBeNull();
  });

  it('rejects unknown and server-only types', () => {
    expect(decodeClient(encode({ t: 'punch' }))).toBeNull();
    expect(decodeClient(encode({ t: 'welcome', you: 'x' }))).toBeNull();
    expect(decodeClient(encode({ t: '__proto__' }))).toBeNull();
    expect(decodeClient(encode({ x: 1 }))).toBeNull();
    expect(Object.keys(CLIENT_TYPES).sort()).toEqual(['hello', 'move']);
  });

  it('move: rejects non-number coordinates, NaN-ish values and non-boolean moving', () => {
    expect(decodeClient(encode({ t: 'move', x: '1', z: 0, ry: 0, moving: true }))).toBeNull();
    expect(decodeClient(encode({ t: 'move', x: 1, z: null, ry: 0, moving: true }))).toBeNull();
    expect(decodeClient(encode({ t: 'move', x: 1, z: 0, ry: 'up', moving: true }))).toBeNull();
    expect(decodeClient(encode({ t: 'move', x: 1, z: 0, ry: 0, moving: 'yes' }))).toBeNull();
    expect(decodeClient('{"t":"move","x":1e999,"z":0,"ry":0,"moving":false}')).toBeNull();
    expect(decodeClient(encode({ t: 'move', x: 1, z: 0, moving: false }))).toBeNull();
  });

  it('move: clamps x/z to ±40 and strips extra fields', () => {
    expect(MAX_COORD).toBe(40);
    expect(decodeClient(encode({ t: 'move', x: 999, z: -999, ry: 1.5, moving: true, evil: '<script>' })))
      .toEqual({ t: 'move', x: 40, z: -40, ry: 1.5, moving: true });
    expect(decodeClient(encode({ t: 'move', x: 3.25, z: -2, ry: 0, moving: false })))
      .toEqual({ t: 'move', x: 3.25, z: -2, ry: 0, moving: false });
  });

  it('hello: keeps a valid look and an optional token', () => {
    expect(decodeClient(encode({ t: 'hello', token: 'abc', look }))).toEqual({ t: 'hello', token: 'abc', look });
    expect(decodeClient(encode({ t: 'hello', look }))).toEqual({ t: 'hello', token: null, look });
  });

  it('hello: rejects a non-string or huge token', () => {
    expect(decodeClient(encode({ t: 'hello', token: 42, look }))).toBeNull();
    expect(decodeClient(encode({ t: 'hello', token: 'a'.repeat(3000), look }))).toBeNull();
  });

  it('hello: junk look values fall back to safe defaults', () => {
    const m = decodeClient(encode({ t: 'hello', look: { shirt: '<img onerror=x>', pants: -1, hair: 0x1000000, skin: 1.5, hairStyle: 'mohawk', extra: 'x' } }));
    expect(m.t).toBe('hello');
    for (const k of ['shirt', 'pants', 'hair', 'skin']) {
      expect(Number.isInteger(m.look[k])).toBe(true);
      expect(m.look[k]).toBeGreaterThanOrEqual(0);
      expect(m.look[k]).toBeLessThanOrEqual(0xffffff);
    }
    expect(['short', 'messy', 'bald', 'cap']).toContain(m.look.hairStyle);
    expect(m.look.extra).toBeUndefined();
    expect(decodeClient(encode({ t: 'hello' })).look.hairStyle).toBeTypeOf('string');
  });

  it('constants', () => {
    expect(ROOM_NAMES).toEqual(['room-1', 'room-2', 'room-3', 'room-4', 'room-5']);
    expect(MOVE_INTERVAL_MS).toBeCloseTo(1000 / 12, 5);
  });

  it('noteIdFor is the first 12 hex chars of SHA-256(email), never the email', async () => {
    const { createHash } = await import('node:crypto');
    const want = createHash('sha256').update('a@x.com').digest('hex').slice(0, 12);
    const id = await noteIdFor('a@x.com');
    expect(id).toBe(want);
    expect(id).toMatch(/^[0-9a-f]{12}$/);
  });
});
