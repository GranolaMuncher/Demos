// STUB — replaced by the avatar agent.
import * as THREE from 'three';
export function createAvatar() {
  const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.5, 0.4), new THREE.MeshStandardMaterial({ color: 0x3355aa })); b.position.y = 0.75; b.castShadow = true; g.add(b);
  return { object3d: g, update() {} };
}
