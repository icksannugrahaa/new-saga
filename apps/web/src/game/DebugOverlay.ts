import * as THREE from "three";
import {
  getActiveHitboxWorld,
  fighterHurtbox,
  type PlayerState,
  type ProjectileState,
} from "@san-saga/shared";

export class DebugOverlay {
  readonly group = new THREE.Group();
  private hurtMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    wireframe: true,
    transparent: true,
    opacity: 0.65,
  });
  private hitMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });
  private projMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });

  private pool: THREE.Mesh[] = [];
  private unitBox = new THREE.BoxGeometry(1, 1, 1);
  private unitSphere = new THREE.SphereGeometry(1, 12, 8);
  private unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12, 1);

  constructor() {
    this.group.visible = false;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  isVisible(): boolean {
    return this.group.visible;
  }

  private acquire(index: number, geom: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    let mesh = this.pool[index];
    if (!mesh) {
      mesh = new THREE.Mesh(geom, mat);
      this.pool[index] = mesh;
      this.group.add(mesh);
    } else {
      if (mesh.geometry !== geom) mesh.geometry = geom;
      if (mesh.material !== mat) mesh.material = mat;
    }
    mesh.matrixAutoUpdate = true;
    mesh.visible = true;
    return mesh;
  }

  update(players: PlayerState[], projectiles: ProjectileState[]): void {
    if (!this.group.visible) return;
    let idx = 0;

    for (const p of players) {
      if (p.state === "KO" || p.state === "DROP_OUT") continue;
      const hurtbox = fighterHurtbox(p);

      // Hurtbox (green cylinder)
      const hurt = this.acquire(idx++, this.unitCyl, this.hurtMat);
      hurt.position.set(p.pos.x, p.pos.y + hurtbox.height * 0.5, p.pos.z);
      hurt.rotation.set(0, 0, 0);
      hurt.scale.set(hurtbox.radius, hurtbox.height, hurtbox.radius);

      // Active hitbox (red box/sphere)
      const hb = getActiveHitboxWorld(p);
      if (hb?.boxes) {
        for (const { center, axes: [a,b,c] } of hb.boxes) {
          const mesh = this.acquire(idx++, this.unitBox, this.hitMat);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.set(
            2*a.x, 2*b.x, 2*c.x, center.x,
            2*a.y, 2*b.y, 2*c.y, center.y,
            2*a.z, 2*b.z, 2*c.z, center.z,
            0, 0, 0, 1
          );
          mesh.matrixWorldNeedsUpdate = true;
        }
      } else if (hb) {
        const isSphere = hb.move.hitbox.type === "sphere";
        const mesh = this.acquire(
          idx++,
          isSphere ? this.unitSphere : this.unitBox,
          this.hitMat
        );
        mesh.position.set(hb.center.x, hb.center.y, hb.center.z);
        mesh.rotation.set(0, isSphere ? 0 : hb.yaw, 0);
        if (isSphere) {
          const r = hb.move.hitbox.size.x;
          mesh.scale.set(r, r, r);
        } else {
          mesh.scale.set(
            hb.move.hitbox.size.x,
            hb.move.hitbox.size.y,
            hb.move.hitbox.size.z
          );
        }
      }
    }

    for (const proj of projectiles) {
      const mesh = this.acquire(idx++, this.unitSphere, this.projMat);
      mesh.position.set(proj.pos.x, proj.pos.y, proj.pos.z);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(proj.radius, proj.radius, proj.radius);
    }

    for (let i = idx; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }

  dispose(): void {
    this.unitBox.dispose();
    this.unitSphere.dispose();
    this.unitCyl.dispose();
    this.hurtMat.dispose();
    this.hitMat.dispose();
    this.projMat.dispose();
  }
}
