import * as THREE from "three";
import {
  HERO_IDS,
  TICK_RATE,
  weaponHero,
  findMoveDef,
  getHero,
  selectShotTarget,
  type DroppedGear,
  type PlayerState,
  type ProjectileState,
  type Vec3,
} from "@san-saga/shared";
import { OriginEffects, contactKey } from "./OriginEffects";
import { loadDroppedPart } from "./OriginHeroLoader";
import { createDroppedGearPickup, disposeObjectTree } from "./GearMeshFactory";

type ActiveParticle = {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  grow: number;
  kind: "spark" | "ring" | "pillar" | "slash";
  ownsGeometry?: boolean;
};

function makeBlade() {
  const blade = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const radius = i % 2 ? 0.32 : 1;
    const x = radius * Math.cos(angle), y = radius * Math.sin(angle);
    if (i === 0) blade.moveTo(x, y);
    else blade.lineTo(x, y);
  }
  blade.closePath();
  return new THREE.ExtrudeGeometry(blade, { depth: 0.1, bevelEnabled: false }).rotateX(Math.PI / 2);
}

function makeSpellMarker() {
  const group = new THREE.Group();
  function ring(inner: number, outer: number, color: number, opacity: number) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    group.add(mesh);
    return mesh;
  }
  const fill = ring(0, 1, 0xff4200, 0.18);
  const border = ring(0.968, 1, 0xff712f, 0.94);
  ring(0, 0.055, 0xffefaf, 1);
  const progress = ring(0.976, 1, 0xffec94, 0.95);
  const meteor = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.25, 1),
    new THREE.MeshStandardMaterial({ color: 0x501c0a, emissive: 0xff4d08, emissiveIntensity: 0.78, flatShading: true })
  );
  const trail = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.35, 12),
    new THREE.MeshBasicMaterial({ color: 0xffbd36, transparent: true, opacity: 0.78, depthWrite: false })
  );
  trail.position.y = 0.72;
  meteor.add(trail);
  group.add(meteor);
  return { group, meteor, progress, fill, border };
}

export class VfxManager {
  readonly group = new THREE.Group();
  private particles: ActiveParticle[] = [];
  private impacts: { effect: OriginEffects; frame: number; key: string }[] = [];
  private flights = new Map<number, OriginEffects>();
  private circles = new Map<string, OriginEffects>();
  private meteors = new Map<string, OriginEffects>();
  private projectileMeshes = new Map<number, THREE.Mesh>();
  private gearMeshes = new Map<number, THREE.Group>();
  private spellMarkers = new Map<string, ReturnType<typeof makeSpellMarker>>();
  private aimReticleRing: THREE.Mesh;
  private aimLine: THREE.Line;

  private sparkGeom = new THREE.OctahedronGeometry(0.14, 0);
  private ringGeom = new THREE.TorusGeometry(0.55, 0.06, 8, 24);
  private pillarGeom = new THREE.CylinderGeometry(0.95, 0.65, 5.2, 16, 1, true);
  private slashGeom = new THREE.TorusGeometry(1.35, 0.09, 6, 18, Math.PI * 0.85);
  private bladeGeom = makeBlade();
  private arrowGeom = new THREE.LatheGeometry([
    new THREE.Vector2(0, -1), new THREE.Vector2(0.05, -1),
    new THREE.Vector2(0.05, 0.38), new THREE.Vector2(0.18, 0.38), new THREE.Vector2(0, 1),
  ], 8).rotateX(Math.PI / 2);
  private projGeom = new THREE.SphereGeometry(1, 14, 10);

  constructor() {
    this.aimReticleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.92, 32),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimReticleRing.rotation.x = -Math.PI / 2;
    this.aimReticleRing.visible = false;
    this.group.add(this.aimReticleRing);

    const lineGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.12, 0),
      new THREE.Vector3(0, 0.12, 1),
    ]);
    this.aimLine = new THREE.Line(
      lineGeom,
      new THREE.LineBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.45,
      })
    );
    this.aimLine.visible = false;
    this.aimLine.frustumCulled = false;
    this.group.add(this.aimLine);
  }

  syncAimReticle(local: PlayerState | undefined, opponents: PlayerState[], elapsed: number): void {
    const hero = local ? getHero(weaponHero(local)) : null;
    if (
      !local ||
      !hero || local.spellTarget ||
      (hero.archetype !== "ranged" && hero.archetype !== "mage") ||
      local.state === "KO" ||
      local.state === "PRISONER" ||
      local.state === "DROP_OUT"
    ) {
      this.aimReticleRing.visible = false;
      this.aimLine.visible = false;
      return;
    }

    (this.aimReticleRing.material as THREE.MeshBasicMaterial).color.set(hero.primaryColor);
    (this.aimLine.material as THREE.LineBasicMaterial).color.set(hero.primaryColor);

    const fwdX = Math.sin(local.facing);
    const fwdZ = Math.cos(local.facing);
    const move = local.activeMoveId
      ? findMoveDef(weaponHero(local), local.activeMoveId)
      : local.state === "HOLD_CHARGE" && local.grounded ? hero.holdAttack
      : local.grounded ? hero.basicCombo[0] : hero.jumpAttack;
    if (!move?.spawnProjectile) {
      this.aimReticleRing.visible = false;
      this.aimLine.visible = false;
      return;
    }
    const bestTarget = selectShotTarget(local, opponents, move);

    const posArr = this.aimLine.geometry.attributes.position.array as Float32Array;
    posArr[0] = local.pos.x;
    posArr[1] = local.pos.y + 0.14;
    posArr[2] = local.pos.z;

    if (bestTarget) {
      posArr[3] = bestTarget.pos.x;
      posArr[4] = bestTarget.pos.y + 0.14;
      posArr[5] = bestTarget.pos.z;
      this.aimReticleRing.visible = true;
      this.aimReticleRing.position.set(bestTarget.pos.x, bestTarget.pos.y + 0.06, bestTarget.pos.z);
      const pulse = 0.92 + Math.sin(elapsed * 9) * 0.12;
      this.aimReticleRing.scale.setScalar(pulse);
    } else {
      const shot = move.spawnProjectile;
      const range = shot.spawnOffset.z + shot.speed * (shot.lifetimeFrames - 1) / TICK_RATE;
      posArr[3] = local.pos.x + fwdX * range;
      posArr[4] = local.pos.y + 0.14;
      posArr[5] = local.pos.z + fwdZ * range;
      this.aimReticleRing.visible = false;
    }
    this.aimLine.geometry.attributes.position.needsUpdate = true;
    this.aimLine.visible = Boolean(move?.spawnProjectile);
  }

  spawnHitSparks(pos: Vec3, heavy: boolean, color = "#fde047"): void {
    const count = heavy ? 12 : 6;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
    });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeom, mat.clone());
      mesh.position.set(pos.x, pos.y, pos.z);
      const speed = heavy ? 5 + Math.random() * 6 : 3 + Math.random() * 4;
      const angle = Math.random() * Math.PI * 2;
      const up = (Math.random() - 0.15) * speed;
      const scale = heavy ? 1.25 : 0.85;
      mesh.scale.setScalar(scale);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * speed, up, Math.sin(angle) * speed),
        life: 0.28 + Math.random() * 0.14,
        maxLife: 0.4,
        grow: -1.6,
        kind: "spark",
      });
    }
    mat.dispose();

    if (heavy) {
      this.spawnRing(pos, "#fb923c", 0.34, 3.8);
    }
  }

  spawnGuardFlash(pos: Vec3, broke: boolean): void {
    this.spawnRing(pos, broke ? "#ef4444" : "#38bdf8", broke ? 0.5 : 0.25, broke ? 5.2 : 2.6);
    if (broke) {
      this.spawnHitSparks(pos, true, "#ef4444");
    }
  }

  spawnRing(pos: Vec3, color: string, duration = 0.3, grow = 3.2): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ringGeom, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.x = Math.PI / 2;
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(),
      life: duration,
      maxLife: duration,
      grow,
      kind: "ring",
    });
  }

  private buildRibbonArcGeometry(radius: number, innerWidth: number, arcRad: number, segments = 14): THREE.BufferGeometry {
    const positions: number[] = [];
    const indices: number[] = [];
    const startAngle = -arcRad * 0.5;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = startAngle + arcRad * t;
      // Taper ribbon width nicely toward tail and tip
      const width = innerWidth * Math.sin(t * Math.PI);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rOuter = radius + width * 0.65;
      const rInner = Math.max(0.15, radius - width * 0.55);
      positions.push(sin * rInner, 0.04 * (t - 0.5), cos * rInner);
      positions.push(sin * rOuter, 0.04 * (t - 0.5), cos * rOuter);
      if (i < segments) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  spawnSwingTrail(pos: Vec3, facing: number, color = "#e0f2fe"): void {
    const geom = this.buildRibbonArcGeometry(1.55, 0.62, Math.PI * 0.92, 14);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos.x, pos.y + 1.12, pos.z);
    mesh.rotation.set(0.12, facing, 0.14);
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(Math.sin(facing) * 2.4, 0, Math.cos(facing) * 2.4),
      life: 0.19,
      maxLife: 0.19,
      grow: 0.9,
      kind: "slash",
      ownsGeometry: true,
    });
  }

  spawnJumpPadRing(pos: Vec3): void {
    this.spawnRing({ x: pos.x, y: 0.14, z: pos.z }, "#38bdf8", 0.38, 4.8);
    this.spawnDustPuff(pos, 6);
  }

  spawnRailingShatter(pos: Vec3): void {
    this.spawnHitSparks(pos, true, "#f59e0b");
    this.spawnDustPuff(pos, 10);
    this.spawnRing(pos, "#fb923c", 0.4, 4.6);
  }

  spawnSwapPillar(pos: Vec3, color = "#38bdf8"): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.pillarGeom, mat);
    mesh.position.set(pos.x, pos.y + 2.6, pos.z);
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(0, 1.5, 0),
      life: 0.42,
      maxLife: 0.42,
      grow: 0.6,
      kind: "pillar",
    });
    this.spawnRing({ x: pos.x, y: pos.y + 0.1, z: pos.z }, color, 0.35, 3.6);
  }

  spawnDropSplash(pos: Vec3): void {
    this.spawnRing({ x: pos.x, y: -3.5, z: pos.z }, "#38bdf8", 0.65, 5.5);
    this.spawnHitSparks({ x: pos.x, y: -3.2, z: pos.z }, true, "#7dd3fc");
  }

  spawnDustPuff(pos: Vec3, count = 5): void {
    const baseMat = new THREE.MeshBasicMaterial({
      color: "#cbd5e1",
      transparent: true,
      opacity: 0.55,
    });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeom, baseMat.clone());
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 1.4 + Math.random() * 2.2;
      mesh.position.set(
        pos.x + Math.cos(angle) * 0.25,
        pos.y + 0.14,
        pos.z + Math.sin(angle) * 0.25
      );
      mesh.scale.setScalar(1.0 + Math.random() * 0.6);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 0.8 + Math.random() * 1.1, Math.sin(angle) * spd),
        life: 0.28 + Math.random() * 0.12,
        maxLife: 0.36,
        grow: 1.5,
        kind: "spark",
      });
    }
    baseMat.dispose();
  }

  impact(move: string, pos: Vec3) {
    const key = "hit:" + move;
    if (!OriginEffects.supports(key)) return false;
    const effect = new OriginEffects();
    this.group.add(effect.root);
    effect.root.position.copy(pos);
    effect.sync(key, 0);
    this.impacts.push({ effect, frame: 0, key });
    return true;
  }

  private follow<K>(map: Map<K, OriginEffects>, id: K, cue: string, pos: Vec3, frame: number) {
    if (!OriginEffects.supports(cue)) return;
    let effect = map.get(id);
    if (!effect) {
      effect = new OriginEffects();
      this.group.add(effect.root);
      map.set(id, effect);
    }
    effect.root.position.copy(pos);
    effect.sync(cue, frame, true);
    return effect.root;
  }

  private prune<K>(map: Map<K, OriginEffects>, alive: Set<K>) {
    for (const [id, effect] of map) {
      if (alive.has(id)) continue;
      effect.root.removeFromParent();
      effect.dispose();
      map.delete(id);
    }
  }

  syncSpellTargets(players: PlayerState[]): void {
    const targets = new Set<string>(), falling = new Set<string>();
    for (const marker of this.spellMarkers.values()) marker.group.visible = false;
    for (const player of players) {
      const point = player.spellTarget;
      if (!point || (player.projectileSpawned && player.activeMoveId !== "ice_mage_skill_weapon")) continue;
      const aiming = player.state === "HOLD_CHARGE";
      const move = aiming ? getHero(weaponHero(player)).holdAttack :
        player.activeMoveId && findMoveDef(weaponHero(player), player.activeMoveId);
      const teleport = player.teleportWait !== undefined;
      if (!move || (!move.groundTarget && !teleport)) continue;
      const frame = player.stateFrame + (player.teleportWait ?? 0);
      const descent = !aiming && !teleport ? move.descent : undefined;
      const age = frame - (move.startupFrames - (descent?.frames ?? 0));
      const fallingNow = !!descent && age >= 0;
      const height = fallingNow ? descent.height * Math.max(0, 1 - age / descent.frames) : 0;
      const trackHero = aiming ? undefined : move.contactTrack?.split(".")[0];
      const owner = HERO_IDS.find(id => id === trackHero) ?? weaponHero(player);
      const cue = teleport ? "target:teleport" : fallingNow ? (player.team === 0 ? "target:blue" : "target:red")
        : (player.skillCooldowns.weapon && aiming ? "target:" : "ready:") + owner;
      const showCircle = OriginEffects.supports(cue) && (!fallingNow || age < descent.circleFrames);
      const circle = showCircle && this.follow(this.circles, player.id, cue, point, fallingNow ? age : frame);
      if (circle) {
        circle.position.y += 0.04;
        circle.rotation.y = frame * 0.018;
        targets.add(player.id);
        if (!fallingNow) continue;
      }
      if (fallingNow) {
        const meteor = this.follow(this.meteors, player.id, "flight:" + move.id, point, age);
        if (meteor) {
          meteor.position.y += height;
          falling.add(player.id);
          continue;
        }
      }
      let marker = this.spellMarkers.get(player.id);
      if (!marker) {
        marker = makeSpellMarker();
        this.spellMarkers.set(player.id, marker);
        this.group.add(marker.group);
      }
      const { group, progress, meteor, fill, border } = marker;
      const color = getHero(owner).primaryColor;
      fill.material.color.set(color);
      border.material.color.set(color);
      group.visible = true;
      group.position.set(point.x, point.y + 0.08, point.z);
      group.scale.setScalar(teleport ? 0.75 : move.hitbox.size.x);
      const time = aiming ? player.chargePower : Math.min(1, player.stateFrame / move.startupFrames);
      progress.scale.setScalar(0.12 + time * 0.8);
      meteor.visible = fallingNow;
      meteor.position.y = height;
      meteor.rotation.y = time * Math.PI * 2;
    }
    this.prune(this.circles, targets);
    this.prune(this.meteors, falling);
    for (const [id, marker] of this.spellMarkers) {
      if (marker.group.visible) continue;
      this.group.remove(marker.group);
      disposeObjectTree(marker.group);
      this.spellMarkers.delete(id);
    }
  }

  private structures = new Map<number, THREE.Group>();

  private syncStructures(projectiles: ProjectileState[]) {
    const alive = new Set<number>();
    for (const p of projectiles) {
      if (!p.structure) continue;
      alive.add(p.id);
      if (this.structures.has(p.id)) continue;
      const model = new THREE.Group();
      const part = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.82 }));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.position.set(x, y, z);
        model.add(mesh);
        return mesh;
      };
      if (p.structure === "Canon") {
        for (const x of [-0.47, 0.47]) {
          part(new THREE.CylinderGeometry(0.44, 0.44, 0.18, 12), 0x713c22, x, 0.44, 0).rotation.z = Math.PI/2;
          part(new THREE.CylinderGeometry(0.15, 0.15, 0.25, 10), 0xcc9143, x, 0.44, 0).rotation.z = Math.PI/2;
        }
        part(new THREE.BoxGeometry(0.82, 0.44, 1.1), 0x8b512b, 0, 0.49, -0.1);
        const tilt = Math.PI/2 - 0.43;
        part(new THREE.CylinderGeometry(0.26, 0.35, 1.34, 14), 0x343845, 0, 0.87, 0.08).rotation.x = tilt;
        part(new THREE.TorusGeometry(0.25, 0.055, 7, 14), 0xddac62, 0, 1.15, 0.69).rotation.x = -0.43;
      } else {
        for (let y = 0; y < 4; y++) for (let i = 0; i < 3; i++) {
          const bag = part(new THREE.CapsuleGeometry(0.205, 0.29, 3, 8), (i + y) % 2 ? 0xab905e : 0xc9ae7d,
            (i - 1) * 0.64 + (y % 2 - 0.5) * 0.2, 0.15 + y * 0.29, 0);
          bag.scale.set(0.77, 1, 1.5);
          bag.rotation.z = Math.PI/2 + (i - 1) * 0.05;
        }
      }
      model.position.set(p.pos.x, p.pos.y, p.pos.z);
      model.rotation.y = p.facing ?? 0;
      this.group.add(model);
      this.structures.set(p.id, model);
    }
    for (const [id, model] of this.structures) {
      if (alive.has(id)) continue;
      this.group.remove(model);
      disposeObjectTree(model);
      this.structures.delete(id);
    }
  }

  syncProjectiles(projectiles: ProjectileState[]): void {
    this.syncStructures(projectiles);
    const active = new Set<number>();
    const aliveIds = new Set<number>();
    for (const proj of projectiles) {
      if (proj.structure) continue;
      const elapsed = (proj.move.spawnProjectile?.lifetimeFrames ?? proj.lifetime) - proj.lifetime;
      const flight = this.follow(this.flights, proj.id, "flight:" + contactKey(proj.move.id, proj.move.contactIndex), proj.pos, Math.max(0, elapsed));
      if (flight) {
        active.add(proj.id);
        if (proj.move.spawnProjectile?.bombTrigger && !proj.gravity) {
          flight.position.y += this.flights.get(proj.id)!.floorOffset;
        }
        const pitch = Math.atan2(proj.vel.y, Math.hypot(proj.vel.x, proj.vel.z));
        flight.rotation.set(-pitch, Math.atan2(proj.vel.x, proj.vel.z), 0, "YXZ");
        if (proj.move.spawnProjectile?.shape === "blade") flight.rotateY(elapsed * 0.45);
        continue;
      }
      aliveIds.add(proj.id);
      const shape = proj.move.spawnProjectile?.shape;
      const geometry = shape === "arrow" ? this.arrowGeom : shape === "blade" ? this.bladeGeom : this.projGeom;
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh) {
        const mat = new THREE.MeshStandardMaterial({
          color: proj.color,
          emissive: proj.color,
          emissiveIntensity: 1.8,
          roughness: 0.2,
        });
        mesh = new THREE.Mesh(geometry, mat);
        this.projectileMeshes.set(proj.id, mesh);
        this.group.add(mesh);
      }
      mesh.position.set(proj.pos.x, proj.pos.y, proj.pos.z);
      mesh.geometry = geometry;
      if (shape === "blade") {
        mesh.scale.setScalar(proj.radius);
        mesh.rotation.set(0, proj.lifetime * 0.4, Math.PI / 8);
      } else {
        if (shape === "arrow") mesh.scale.setScalar(0.68);
        else mesh.scale.set(proj.radius * 0.9, proj.radius * 0.9, proj.radius * 1.45);
        const pitch = Math.atan2(proj.vel.y, Math.hypot(proj.vel.x, proj.vel.z));
        mesh.rotation.set(-pitch, Math.atan2(proj.vel.x, proj.vel.z), 0, "YXZ");
      }
    }

    this.prune(this.flights, active);
    for (const [id, mesh] of this.projectileMeshes) {
      if (!aliveIds.has(id)) {
        this.group.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        this.projectileMeshes.delete(id);
      }
    }
  }

  syncDroppedGears(gears: DroppedGear[], elapsed: number): void {
    const aliveIds = new Set<number>();
    for (const gear of gears) {
      aliveIds.add(gear.id);
      let group = this.gearMeshes.get(gear.id);
      if (!group) {
        group = createDroppedGearPickup(gear.slot, gear.skillId, gear.color);
        this.gearMeshes.set(gear.id, group);
        this.group.add(group);
        const holder = group.getObjectByName("gearItem");
        if (holder) {
          void loadDroppedPart(gear.slot, gear.skillId).then(mesh => {
            if (!mesh) return;
            if (this.gearMeshes.get(gear.id) !== group) {
              disposeObjectTree(mesh);
              return;
            }
            disposeObjectTree(holder);
            holder.clear().add(mesh);
          });
        }
      }
      const bob = Math.sin(elapsed * 5 + gear.id) * 0.1;
      group.position.set(gear.pos.x, gear.pos.y + bob, gear.pos.z);
      const itemHolder = group.getObjectByName("gearItem");
      if (itemHolder) {
        itemHolder.rotation.y = elapsed * 2.8 + gear.id;
      }
    }

    for (const [id, group] of this.gearMeshes) {
      if (!aliveIds.has(id)) {
        this.group.remove(group);
        disposeObjectTree(group);
        this.gearMeshes.delete(id);
      }
    }
  }

  update(dt: number): void {
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const item = this.impacts[i];
      item.frame += dt * TICK_RATE;
      if (item.frame >= item.effect.duration) {
        item.effect.root.removeFromParent();
        item.effect.dispose();
        this.impacts.splice(i, 1);
      } else item.effect.sync(item.key, item.frame);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        if (p.ownsGeometry) p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.kind === "spark") {
        p.vel.y -= 14 * dt;
      }
      const s = Math.max(0.05, p.mesh.scale.x + p.grow * dt);
      if (p.kind === "pillar") {
        p.mesh.scale.set(s * 0.85, 1 + (1 - ratio) * 0.4, s * 0.85);
      } else {
        p.mesh.scale.setScalar(s);
      }
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, ratio);
    }
  }

  dispose(): void {
    this.syncSpellTargets([]);
    this.prune(this.flights, new Set());
    for (const item of this.impacts) {
      item.effect.root.removeFromParent();
      item.effect.dispose();
    }
    this.impacts.length = 0;
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      if (p.ownsGeometry) p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    for (const mesh of this.projectileMeshes.values()) {
      this.group.remove(mesh);
      (mesh.material as THREE.Material).dispose();
    }
    this.projectileMeshes.clear();
    this.syncStructures([]);
    for (const group of this.gearMeshes.values()) {
      this.group.remove(group);
      disposeObjectTree(group);
    }
    this.gearMeshes.clear();
    this.sparkGeom.dispose();
    this.ringGeom.dispose();
    this.pillarGeom.dispose();
    this.slashGeom.dispose();
    this.bladeGeom.dispose();
    this.arrowGeom.dispose();
    this.projGeom.dispose();
    this.aimReticleRing.geometry.dispose();
    (this.aimReticleRing.material as THREE.Material).dispose();
    this.aimLine.geometry.dispose();
    (this.aimLine.material as THREE.Material).dispose();
  }
}
