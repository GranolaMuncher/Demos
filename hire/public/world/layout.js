// Office layout: a 3x2 grid of square cells. Pure data (no three.js) so it can be tested in node.
//   col 0..2 runs west -> east, row 0..1 runs south -> north.
//   A cell's centre in world space is ((col - 1) * CELL, 0, -row * CELL).
// The lobby (reception, rivals board, mailroom corner, spawn) is the south-middle cell.
// Each scored station gets one cell. Names and hosts come from criteria.js STATIONS.
import { STATIONS } from '../shared/criteria.js';

export const CELL = 18;
const HALF = CELL / 2;

export const PALETTE = {
  wall: 0xf1e6d2,
  wallTrim: 0xc9b393,
  wood: 0xb98a5e,
  woodDark: 0x8a6141,
  woodLight: 0xd9b48a,
  cream: 0xf6ecd9,
  sage: 0x9fb48f,
  leaf: 0x6f9a5b,
  leafDark: 0x4f7a43,
  terracotta: 0xc9714f,
  ink: 0x2b2530,
  metal: 0x8d8f98,
  screenOff: 0x1d2230,
  lampGlow: 0xffd9a0,
  night: 0x241d2b,
};

const station = (id) => STATIONS.find((s) => s.id === id);
const hostName = (id) => String(station(id)?.host || '').split(' ')[0];

// Cells. `kind` is 'lobby' or 'station'.
export const ROOMS = [
  { id: 'lobby',        kind: 'lobby',   name: 'Reception', col: 1, row: 0, floor: 0xc79f74, color: 0xe0a45a },
  { id: 'payroll',      kind: 'station', col: 0, row: 1, floor: 0xa7c29b, color: 0x4fa36b },
  { id: 'architecture', kind: 'station', col: 1, row: 1, floor: 0xa9b8cf, color: 0x5b8def },
  { id: 'corner',       kind: 'station', col: 2, row: 1, floor: 0xc8b2d6, color: 0x9a6bd1 },
  { id: 'travel',       kind: 'station', col: 0, row: 0, floor: 0xd6b48e, color: 0xe2803f },
  { id: 'culture',      kind: 'station', col: 2, row: 0, floor: 0xd9c08a, color: 0xd1a531 },
].map((r) => (r.kind === 'station'
  ? { ...r, name: station(r.id)?.name ?? r.id, host: station(r.id)?.host ?? '', hostName: hostName(r.id) }
  : r));

// Which cells connect with a doorway.
export const LINKS = [
  ['lobby', 'architecture'], ['lobby', 'travel'], ['lobby', 'culture'],
  ['travel', 'payroll'], ['culture', 'corner'],
  ['payroll', 'architecture'], ['architecture', 'corner'],
];

export const cellCenter = (room) => ({ x: (room.col - 1) * CELL, z: -room.row * CELL });
const roomById = (id) => ROOMS.find((r) => r.id === id);
const local = (id, x, z) => { const c = cellCenter(roomById(id)); return { x: c.x + x, z: c.z + z }; };

// Where things stand, in room-local coordinates (x east, z south; the camera looks from the south-east).
export const STATION_DESK = { x: 0, z: -1.4 };  // centre of the host's desk
export const STATION_HOST = { x: 0, z: -2.45 }; // host stands behind it, facing the visitor
export const STATION_SPOT = { x: 0, z: 0.0 };   // the visitor stands here to talk

export const LOBBY_PLACES = {
  reception: { desk: { x: -3.2, z: -4.6 }, host: { x: -3.2, z: -5.6 }, spot: { x: -3.2, z: -3.3 } },
  board: { at: { x: 3.8, z: -7.6 }, spot: { x: 3.8, z: -6.2 } },                       // freestanding corkboard
  mailroom: { counter: { x: 6.0, z: 5.3 }, host: { x: 6.0, z: 4.3 }, spot: { x: 6.0, z: 6.6 } }, // SE corner
};

// Spots the player can interact with, in world coordinates.
export const SPOTS = {
  reception: local('lobby', LOBBY_PLACES.reception.spot.x, LOBBY_PLACES.reception.spot.z),
  board: local('lobby', LOBBY_PLACES.board.spot.x, LOBBY_PLACES.board.spot.z),
  mailroom: local('lobby', LOBBY_PLACES.mailroom.spot.x, LOBBY_PLACES.mailroom.spot.z),
  ...Object.fromEntries(ROOMS.filter((r) => r.kind === 'station').map((r) => [r.id, local(r.id, STATION_SPOT.x, STATION_SPOT.z)])),
};

export const SPAWN = local('lobby', 0, 3.2);

// Who to talk to at each spot (for prompts).
export const SPOT_NAMES = {
  reception: 'the receptionist',
  board: 'the rivals board',
  mailroom: hostName('mailroom') || 'the mailroom',
  ...Object.fromEntries(ROOMS.filter((r) => r.kind === 'station').map((r) => [r.id, r.hostName || r.name])),
};

export { HALF };
