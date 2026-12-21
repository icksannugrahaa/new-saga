import * as THREE from "three";

// Used for loose gear and the optional GLB when the origin bundle is absent.
export function taekwonGear(slot: "helm" | "trinket" | "weapon") {
  const group = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x201923 });
  const red = new THREE.MeshStandardMaterial({ color: 0xa51422 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffbf55, metalness: 0.55 });
  function box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.castShadow = true;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }
  if (slot === "helm") {
    box(dark, 0.46, 0.09, 0.44, 0, 0.29, 0);
    box(gold, 0.05, 0.05, 0.018, 0, 0.29, 0.223).rotation.z = Math.PI / 4;
    box(dark, 0.06, 0.48, 0.025, -0.26, 0.12, -0.23).rotation.z = -0.46;
    box(dark, 0.06, 0.34, 0.025, -0.14, 0.16, -0.28).rotation.x = 0.5;
  } else if (slot === "trinket") {
    box(gold, 0.35, 0.5, 0.06, 0, -0.24, -0.07);
    box(dark, 0.31, 0.46, 0.07, 0, -0.24, -0.07);
    box(red, 0.16, 0.16, 0.02, 0, -0.24, -0.11).rotation.z = Math.PI / 4;
  } else {
    box(dark, 0.19, 0.17, 0.32, 0, 0, 0.095);
    box(red, 0.21, 0.19, 0.1, 0, 0, 0.015);
    for (let i = 0; i < 4; i++) box(gold, 0.04, 0.055, 0.065, i * 0.049 - 0.074, 0.07, 0.225);
  }
  return group;
}
