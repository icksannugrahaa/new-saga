import * as THREE from "three";

// Shared by the fallback GLB exporter and dropped / borrowed gear.
export function vikingGear(slot: "helm" | "trinket" | "weapon") {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9cbd0, metalness: 0.6, roughness: 0.35 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0xca934a, metalness: 0.45, roughness: 0.4 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x593b26 });
  const green = new THREE.MeshStandardMaterial({ color: 0x16685c });
  function add(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }
  if (slot === "helm") {
    add(new THREE.SphereGeometry(0.29, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), green, 0, 0.24, 0);
    add(new THREE.CylinderGeometry(0.29, 0.3, 0.07, 12), bronze, 0, 0.24, 0);
    for (const side of [-1, 1]) {
      add(new THREE.ConeGeometry(0.09, 0.38, 7), steel, side * 0.3, 0.42, 0).rotation.z = -0.76 * side;
    }
  } else if (slot === "trinket") {
    add(new THREE.CylinderGeometry(0.39, 0.39, 0.09, 16), green, 0, -0.25, -0.07).rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(0.37, 0.035, 6, 16), bronze, 0, -0.25, -0.12);
    add(new THREE.SphereGeometry(0.13, 10, 6), steel, 0, -0.25, -0.12);
  } else {
    add(new THREE.CylinderGeometry(0.047, 0.055, 1.2, 9), wood, 0, 0, 0.42).rotation.x = Math.PI / 2;
    const blade = new THREE.Shape();
    blade.moveTo(0, -0.1);
    blade.quadraticCurveTo(0.25, -0.1, 0.34, -0.31);
    blade.quadraticCurveTo(0.53, 0, 0.34, 0.31);
    blade.quadraticCurveTo(0.25, 0.1, 0, 0.1);
    blade.closePath();
    const geometry = new THREE.ExtrudeGeometry(blade, { depth: 0.045, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
    geometry.translate(0, 0, -0.0225);
    for (const side of [-1, 1]) {
      add(geometry, steel, 0, 0, 0.82).rotation.x = side * Math.PI / 2;
    }
    add(new THREE.BoxGeometry(0.17, 0.12, 0.29), bronze, 0, 0, 0.82);
  }
  return group;
}
