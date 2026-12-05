import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { screenToFloor, stepToward, nearestSpot, findPath } from '../public/world/touch.js';

// The office camera: orthographic, sitting at offset (16,18,16) and looking at the target.
function officeCamera(target = new THREE.Vector3(0, 0, 0), aspect = 1280 / 800) {
  const VIEW = 14.5;
  const cam = new THREE.OrthographicCamera((-VIEW * aspect) / 2, (VIEW * aspect) / 2, VIEW / 2, -VIEW / 2, 0.1, 200);
  cam.position.copy(target).add(new THREE.Vector3(16, 18, 16));
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

describe('screenToFloor', () => {
  it('maps the screen centre to the point the camera looks at', () => {
    const p = screenToFloor(0, 0, officeCamera());
    expect(p).not.toBeNull();
    expect(Math.abs(p.x)).toBeLessThan(0.01);
    expect(Math.abs(p.z)).toBeLessThan(0.01);
  });

  it('follows the camera target', () => {
    const p = screenToFloor(0, 0, officeCamera(new THREE.Vector3(5, 0, -12)));
    expect(p.x).toBeCloseTo(5, 2);
    expect(p.z).toBeCloseTo(-12, 2);
  });

  it('maps screen-up to further from the camera (towards -x,-z)', () => {
    const p = screenToFloor(0, 0.5, officeCamera());
    expect(p.x).toBeLessThan(0);
    expect(p.z).toBeLessThan(0);
    expect(p.x).toBeCloseTo(p.z, 5);
  });

  it('returns null when the ray never reaches the floor', () => {
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 5, 0);
    cam.lookAt(0, 10, 0); // looking straight up
    cam.updateMatrixWorld(true);
    expect(screenToFloor(0, 0, cam)).toBeNull();
  });
});

describe('stepToward', () => {
  const free = () => false;

  it('moves exactly speed*dt toward the target', () => {
    const { pos, arrived } = stepToward({ x: 0, z: 0 }, { x: 3, z: 4 }, 5, 0.1, free);
    expect(arrived).toBe(false);
    expect(Math.hypot(pos.x, pos.z)).toBeCloseTo(0.5, 10);
    expect(pos.x).toBeCloseTo(0.3, 10);
    expect(pos.z).toBeCloseTo(0.4, 10);
  });

  it('arrives on the target without overshooting', () => {
    const { pos, arrived } = stepToward({ x: 0, z: 0 }, { x: 0.2, z: 0 }, 5, 0.1, free);
    expect(arrived).toBe(true);
    expect(pos).toEqual({ x: 0.2, z: 0 });
  });

  it('does not mutate the input position', () => {
    const start = { x: 1, z: 1 };
    stepToward(start, { x: 5, z: 1 }, 5, 0.1, free);
    expect(start).toEqual({ x: 1, z: 1 });
  });

  it('stops with arrived:true when a wall blocks the way', () => {
    const wall = (x) => x > 1; // a wall at x = 1
    const { pos, arrived } = stepToward({ x: 0.9, z: 0 }, { x: 5, z: 0 }, 5, 0.1, wall);
    expect(arrived).toBe(true);
    expect(pos).toEqual({ x: 0.9, z: 0 });
  });

  it('slides along a wall when only one axis is blocked', () => {
    const wall = (x) => x > 1;
    const { pos, arrived } = stepToward({ x: 1, z: 0 }, { x: 4, z: 4 }, 5, 0.1, wall);
    expect(arrived).toBe(false);
    expect(pos.x).toBe(1);
    expect(pos.z).toBeGreaterThan(0);
  });
});

describe('nearestSpot', () => {
  const spots = { reception: { x: 0, z: 0 }, payroll: { x: 10, z: 0 }, board: { x: 0, z: 1.5 } };

  it('returns the closest spot within maxDist', () => {
    expect(nearestSpot({ x: 0, z: 1.2 }, spots, 1.7)).toBe('board');
    expect(nearestSpot({ x: 9, z: 0.5 }, spots, 1.7)).toBe('payroll');
  });

  it('returns null beyond maxDist', () => {
    expect(nearestSpot({ x: 5, z: 5 }, spots, 1.7)).toBeNull();
    expect(nearestSpot({ x: 11.8, z: 0 }, spots, 1.7)).toBeNull();
  });
});

describe('findPath', () => {
  const bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10, step: 0.5 };
  // a wall from x=-1..1, z=-6..6 (with no gap) between start and goal
  const wall = (x, z) => x > -1 && x < 1 && z > -6 && z < 6;
  const segClear = (a, b, blocked) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
    for (let i = 0; i <= n; i++) if (blocked(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
    return true;
  };

  it('goes straight when nothing is in the way', () => {
    expect(findPath({ x: -5, z: 0 }, { x: 5, z: 1 }, () => false, bounds)).toEqual([{ x: 5, z: 1 }]);
  });

  it('walks around a wall, every leg clear, ending on the goal', () => {
    const path = findPath({ x: -5, z: 0 }, { x: 5, z: 0 }, wall, bounds);
    expect(path).not.toBeNull();
    expect(path.length).toBeGreaterThan(1);
    expect(path[path.length - 1]).toEqual({ x: 5, z: 0 });
    let prev = { x: -5, z: 0 };
    for (const p of path) { expect(segClear(prev, p, wall)).toBe(true); prev = p; }
  });

  it('returns null when the goal cannot be reached', () => {
    const box = (x, z) => Math.abs(x - 5) < 2 && Math.abs(z) < 2 && !(Math.abs(x - 5) < 1.5 && Math.abs(z) < 1.5);
    expect(findPath({ x: -5, z: 0 }, { x: 5, z: 0 }, box, bounds)).toBeNull();
  });

  it('stops next to the goal when the goal itself is inside furniture', () => {
    const desk = (x, z) => Math.abs(x - 5) < 1 && Math.abs(z) < 1;
    const path = findPath({ x: -5, z: 0 }, { x: 5, z: 0 }, desk, bounds);
    const end = path[path.length - 1];
    expect(desk(end.x, end.z)).toBe(false);
    expect(Math.hypot(end.x - 5, end.z)).toBeLessThan(1.8);
  });
});
