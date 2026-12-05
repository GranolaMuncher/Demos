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
// Each station desk has its own spot and facing. `ry` turns the desk about y: its front (the side the
// visitor stands at) points along (sin ry, cos ry). ry = 0 faces south, PI/2 faces east. Keep every
// facing between south and east-ish so the host, standing behind the desk, still faces the camera.
export const STATION_POSES = {
  payroll:      { x: -3.4, z: -1.2, ry: Math.PI / 2 },   // against the window wall, facing the east door
  architecture: { x: 0,    z: -1.4, ry: 0 },             // centre of the room, facing the lobby door (south)
  corner:       { x: 3.2,  z: -3.2, ry: 0 },             // square to the walls, facing the culture door (south)
  travel:       { x: -2.6, z: -1.2, ry: Math.PI / 2 },   // check-in counter square to the walls, facing the lobby door (east)
  culture:      { x: -3.4, z: -3.0, ry: 0 },             // facing south, toward the lounge
};
export const DESK_TO_HOST = 1.05; // the host stands this far behind the desk centre
export const DESK_TO_SPOT = 1.4;  // the visitor stands this far in front of it

// World-free pose of one station: desk centre + facing, where the host stands, where the visitor stands.
export function stationPose(id) {
  const d = STATION_POSES[id] || { x: 0, z: -1.4, ry: 0 };
  const fx = Math.sin(d.ry), fz = Math.cos(d.ry);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    desk: { x: d.x, z: d.z, ry: d.ry },
    host: { x: r3(d.x - fx * DESK_TO_HOST), z: r3(d.z - fz * DESK_TO_HOST), ry: d.ry },
    spot: { x: r3(d.x + fx * DESK_TO_SPOT), z: r3(d.z + fz * DESK_TO_SPOT) },
  };
}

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
  ...Object.fromEntries(ROOMS.filter((r) => r.kind === 'station').map((r) => [r.id, local(r.id, stationPose(r.id).spot.x, stationPose(r.id).spot.z)])),
};

// Where the visitor looks on arriving at a spot (the host, or the board), in world coordinates.
export const SPOT_LOOK = {
  reception: local('lobby', LOBBY_PLACES.reception.host.x, LOBBY_PLACES.reception.host.z),
  board: local('lobby', LOBBY_PLACES.board.at.x, LOBBY_PLACES.board.at.z),
  mailroom: local('lobby', LOBBY_PLACES.mailroom.host.x, LOBBY_PLACES.mailroom.host.z),
  ...Object.fromEntries(ROOMS.filter((r) => r.kind === 'station').map((r) => [r.id, local(r.id, stationPose(r.id).host.x, stationPose(r.id).host.z)])),
};

// Everyone who works here, in world coordinates (ry: which way they face). Each one is a collider.
export const STAFF_POSES = {
  reception: { ...local('lobby', LOBBY_PLACES.reception.host.x, LOBBY_PLACES.reception.host.z), ry: 0 },
  mailroom: { ...local('lobby', LOBBY_PLACES.mailroom.host.x, LOBBY_PLACES.mailroom.host.z), ry: 0 },
  ...Object.fromEntries(ROOMS.filter((r) => r.kind === 'station').map((r) => {
    const h = stationPose(r.id).host;
    return [r.id, { ...local(r.id, h.x, h.z), ry: h.ry }];
  })),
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
