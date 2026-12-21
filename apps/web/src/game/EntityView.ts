import * as THREE from "three";
import {
  activeFlight,
  CHARGE_PROFILE,
  LS_COMMON,
  locomotionRate,
  LS_HEROES,
  PICKUP_FRAMES,
  weaponHero,
  AIR_DASH_FRAMES,
  DASH_DURATION_FRAMES,
  GEAR_SLOTS,
  TICK_RATE,
  fighterScale,
  findMoveDef,
  floorAt,
  getArena,
  getHero,
  type GearSlot,
  type HeroId,
  type PlayerState,
} from "@san-saga/shared";
import { createGearAttachment, disposeObjectTree } from "./GearMeshFactory";
import { applyToonCelShading } from "./io3d/io3dThreeBridge";
import { loadModelInstance, type ModelInstance } from "./ModelLoader";
import {
  loadOriginCharacter,
  type OriginCharacterInstance,
} from "./OriginHeroLoader";

export class EntityView {
  readonly group = new THREE.Group();
  private bodyPivot = new THREE.Group();
  private glbHolder = new THREE.Group();
  private glbModel: ModelInstance | null = null;
  private originHero: OriginCharacterInstance | null = null;
  private modelLoadToken = 0;
  private torsoMesh!: THREE.Mesh;
  private headGroup = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private leftLeg = new THREE.Group();
  private rightLeg = new THREE.Group();
  private weaponGroup = new THREE.Group();
  private teamRing: THREE.Mesh;
  private groundShadow: THREE.Mesh;
  private shieldBubble: THREE.Mesh;
  private armorAura: THREE.Mesh;
  private chargeRing: THREE.Mesh;
  private faintStars: THREE.Group;
  private prisonerRings: THREE.Group;
  private currentHeroId: HeroId;
  private animTime = 0;
  private hitFlashTimer = 0;
  private prevState: PlayerState["state"] = "IDLE";
  private lastMoveHitId = -1;
  private baseTorsoEmissive = new THREE.Color(0x000000);
  private dynamicGearMeshes = new Map<GearSlot, THREE.Group>();
  private lastSyncedGearKey = "";

  constructor(heroId: HeroId, team: 0 | 1) {
    this.currentHeroId = heroId;
    this.group.add(this.bodyPivot);
    this.group.add(this.glbHolder);

    // Team indicator ring on floor
    const ringGeom = new THREE.RingGeometry(0.62, 0.8, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: team === 0 ? 0x38bdf8 : 0xf43f5e,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    this.teamRing = new THREE.Mesh(ringGeom, ringMat);
    this.teamRing.rotation.x = -Math.PI / 2;
    this.teamRing.position.y = 0.04;
    this.group.add(this.teamRing);

    // Crisp ground shadow blob pinned at arena surface y=0.03 for airborne depth perception
    const shadowGeom = new THREE.CircleGeometry(0.68, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.groundShadow = new THREE.Mesh(shadowGeom, shadowMat);
    this.groundShadow.rotation.x = -Math.PI / 2;
    this.groundShadow.position.y = 0.03;
    this.group.add(this.groundShadow);

    // Guard shield dome
    const shieldGeom = new THREE.SphereGeometry(1.15, 20, 14);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      wireframe: false,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.shieldBubble = new THREE.Mesh(shieldGeom, shieldMat);
    this.shieldBubble.position.y = 1.05;
    this.shieldBubble.visible = false;
    this.group.add(this.shieldBubble);

    // Super armor golden aura
    const auraGeom = new THREE.CylinderGeometry(0.9, 1.0, 2.0, 14, 1, true);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.armorAura = new THREE.Mesh(auraGeom, auraMat);
    this.armorAura.position.y = 1.0;
    this.armorAura.visible = false;
    this.group.add(this.armorAura);

    // Hold-D charge aura ring
    const chargeGeom = new THREE.TorusGeometry(0.95, 0.08, 8, 28);
    const chargeMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
    });
    this.chargeRing = new THREE.Mesh(chargeGeom, chargeMat);
    this.chargeRing.rotation.x = Math.PI / 2;
    this.chargeRing.position.y = 0.25;
    this.chargeRing.visible = false;
    this.group.add(this.chargeRing);

    // Spinning dizzy stars for FAINT state
    this.faintStars = new THREE.Group();
    this.faintStars.position.y = 2.28;
    const starGeom = new THREE.OctahedronGeometry(0.11, 0);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let i = 0; i < 3; i++) {
      const a = (Math.PI * 2 * i) / 3;
      const star = new THREE.Mesh(starGeom, starMat);
      star.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      this.faintStars.add(star);
    }
    this.faintStars.visible = false;
    this.group.add(this.faintStars);

    // Spinning Prisoner mode binding rings
    this.prisonerRings = new THREE.Group();
    const prGeom = new THREE.TorusGeometry(0.68, 0.06, 8, 24);
    const prMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
    });
    const rLow = new THREE.Mesh(prGeom, prMat);
    rLow.rotation.x = Math.PI / 2;
    rLow.position.y = 0.72;
    const rHigh = new THREE.Mesh(prGeom, prMat);
    rHigh.rotation.x = Math.PI / 2;
    rHigh.position.y = 1.28;
    this.prisonerRings.add(rLow, rHigh);
    this.prisonerRings.visible = false;
    this.group.add(this.prisonerRings);

    this.buildCharacterMesh(heroId);
    this.tryLoadHeroGlb(heroId);
  }

  private tryLoadHeroGlb(heroId: HeroId): void {
    const token = ++this.modelLoadToken;
    if (this.originHero) {
      this.glbHolder.remove(this.originHero.root);
      this.originHero.dispose();
      this.originHero = null;
    }
    if (this.glbModel) {
      this.glbHolder.remove(this.glbModel.root);
      this.glbModel.dispose();
      this.glbModel = null;
    }
    this.bodyPivot.visible = true;

    // Prefer real locally extracted Lost Saga character bundle when present; fallback to built-in .glb
    void loadOriginCharacter(heroId).then((originInstance) => {
      if (token !== this.modelLoadToken) {
        originInstance?.dispose();
        return;
      }
      if (originInstance) {
        this.originHero = originInstance;
        this.glbHolder.add(originInstance.root);
        this.bodyPivot.visible = false;
        this.lastSyncedGearKey = "";
        return;
      }
      void loadModelInstance(`/assets/models/${heroId}.glb`).then((instance) => {
        if (token !== this.modelLoadToken) {
          instance?.dispose();
          return;
        }
        if (!instance) return;
        applyToonCelShading(instance.root, true, 1.035);
        this.glbModel = instance;
        this.glbHolder.add(instance.root);
        this.bodyPivot.visible = false;
        this.lastSyncedGearKey = ""; // force gear sync on freshly loaded GLB
      });
    });
  }

  private clearDynamicGear(slot: GearSlot): void {
    const existing = this.dynamicGearMeshes.get(slot);
    if (!existing) return;
    existing.parent?.remove(existing);
    disposeObjectTree(existing);
    this.dynamicGearMeshes.delete(slot);
  }

  private clearAllDynamicGear(): void {
    for (const slot of GEAR_SLOTS) {
      this.clearDynamicGear(slot);
    }
    this.lastSyncedGearKey = "";
  }

  private syncGearVisuals(player: PlayerState): void {
    if (!this.glbModel) return;
    const key = `${player.heroId}|${player.equippedGear.weapon ?? ""}|${player.equippedGear.armor ?? ""}|${player.equippedGear.helm ?? ""}|${player.equippedGear.trinket ?? ""}`;
    if (key === this.lastSyncedGearKey) return;
    this.lastSyncedGearKey = key;

    const hero = getHero(player.heroId);
    const root = this.glbModel.root;

    const builtInNames: Record<GearSlot, string[]> = {
      helm: ["GearSlot_helm"],
      armor: ["GearSlot_armor_chest", "GearSlot_armor_shoulderL", "GearSlot_armor_shoulderR"],
      trinket: ["GearSlot_trinket"],
      weapon: ["GearSlot_weapon"],
    };
    const mountJointNames: Record<GearSlot, string> = {
      helm: "Head",
      armor: "Chest",
      trinket: "BackAccent",
      weapon: "WeaponMount",
    };

    for (const slot of GEAR_SLOTS) {
      const equippedSkill = player.equippedGear[slot];
      const isDefault = equippedSkill === hero.defaultSkills[slot];
      const isDropped = equippedSkill === null;

      // Toggle built-in gear groups from the hero GLB
      for (const nodeName of builtInNames[slot]) {
        const node = root.getObjectByName(nodeName);
        if (node) {
          node.visible = isDefault;
        }
      }

      // Attach or clear stolen/mixed 3D gear on the matching skeleton joint
      this.clearDynamicGear(slot);
      if (!isDropped && !isDefault && equippedSkill) {
        const joint = root.getObjectByName(mountJointNames[slot]);
        if (joint) {
          const attachment = createGearAttachment(slot, equippedSkill);
          applyToonCelShading(attachment, true, 1.035);
          joint.add(attachment);
          this.dynamicGearMeshes.set(slot, attachment);
        }
      }
    }
  }

  private resolveAnimClip(player: PlayerState) {
    const phase = this.baseAnimClip(player);
    if (player.superBomb && this.originHero && !player.activeMoveId &&
        ["IDLE", "RUN", "JUMP", "FALL", "LANDING", "SPRINT", "DASH"].includes(player.state)) {
      phase.clip = this.originHero.carryClip(phase.clip, player.equippedGear.armor);
    }
    return phase;
  }

  private baseAnimClip(player: PlayerState): {
    clip: string; loop: boolean; frames?: number; frame?: number;
  } {
    const actions = this.originHero?.actions;
    const pitch = player.bowPitch ?? 0;
    const axis = pitch > 0 ? "up" : pitch < 0 ? "down" : "center";
    const id = weaponHero(player);
    const weaponPrefix = id !== player.heroId ? player.equippedGear.weapon + "_" : "";
    const hasWeaponClip = (name: string) => actions?.has(weaponPrefix + name);
    const frame = player.stateFrame;
    if (activeFlight(player)) {
      const clip = player.flightBoostTicks ? "fly_boost" : "fly_delay";
      if (actions?.has(clip)) return { clip, loop: true };
    }
    if (!player.equippedGear.weapon) {
      if (player.state === "IDLE") return { clip: "hand_idle", loop: true };
      if (player.state === "RUN") return { clip: "hand_run", loop: true };
      if (player.state === "GUARD") return { clip: "hand_guard", loop: true };
      if (player.state === "DASH" || player.state === "SPRINT") return { clip: "hand_dash", loop: true };
    }
    if (player.highJumpReady !== undefined && hasWeaponClip("jump_ready")) {
      const data = LS_HEROES[id];
      if ("jumpExtra" in data) return { clip: "jump_ready", loop: false, frame: player.highJumpReady,
        frames: data.jumpCharge * TICK_RATE / 1000 };
    }
    if (player.airGuard && hasWeaponClip("jump_guard")) return { clip: "jump_guard", loop: true };
    if (player.state === "GUARD" && hasWeaponClip("guard_front") && Math.hypot(player.vel.x, player.vel.z) > 0.2) {
      const sin = Math.sin(player.facing), cos = Math.cos(player.facing);
      const forward = sin * player.vel.x + cos * player.vel.z;
      const side = cos * player.vel.x - sin * player.vel.z;
      const dir = Math.abs(forward) > Math.abs(side) ? (forward > 0 ? "front" : "back") : (side > 0 ? "right" : "left");
      return { clip: "guard_" + dir, loop: true };
    }
    if (player.state === "PICK_ITEM") return { clip: "pickup", loop: false, frame, frames: PICKUP_FRAMES };
    if (player.state === "GUARD" && player.roster[player.activeHeroIndex]?.reloadTicks && hasWeaponClip("reload")) {
      const moving = Math.hypot(player.vel.x, player.vel.z) > 0.2;
      return { clip: moving && hasWeaponClip("reload_move") ? "reload_move" : "reload", loop: true };
    }
    if (player.state === "HOLD_CHARGE" && id === "captain_hook" && hasWeaponClip("equip_bomb")) {
      // Both equip clips share one clock, including when direction changes.
      const moving = player.bombEquipMoving && hasWeaponClip("charge_move");
      return { clip: moving ? "charge_move" : "equip_bomb", loop: true,
        frame: frame / LS_HEROES.captain_hook.equipRate };
    }
    if (player.state === "HOLD_CHARGE" && hasWeaponClip("charge_move") && Math.hypot(player.vel.x, player.vel.z) > 0.2)
      return { clip: "charge_move", loop: true };
    if (player.state === "HOLD_CHARGE" && hasWeaponClip("charge")) {
      const weapon = LS_HEROES[id];
      if (player.bowJumpReady !== undefined && weapon.jumpType === "AIM_JUMP") {
        return { clip: "jump_aim_ready", frame: player.bowJumpReady, frames: weapon.jumpCharge * TICK_RATE / 1000, loop: false };
      }
      if (player.bowPitch !== undefined) return { clip: "jump_aim_" + axis, loop: true, frame };
      if (hasWeaponClip("aim_front") && Math.hypot(player.vel.x, player.vel.z) > 0.2) {
        const sin = Math.sin(player.facing), cos = Math.cos(player.facing);
        const forward = sin * player.vel.x + cos * player.vel.z;
        const side = cos * player.vel.x - sin * player.vel.z;
        const direction = Math.abs(forward) > Math.abs(side)
          ? (forward > 0 ? "front" : "back") : (side > 0 ? "right" : "left");
        return { clip: "aim_" + direction, loop: true };
      }
      return { clip: "charge", loop: true };
    }
    if (player.activeMoveId) {
      const move = findMoveDef(id, player.activeMoveId);
      if (move) {
        if (player.equippedGear.weapon && player.state === "ATTACK_COMBO" && !frame && actions) {
          const ready = "ready_atk_" + (player.comboIndex + 1);
          const clip = hasWeaponClip("branch") ? "branch" : hasWeaponClip("charge_start") ? "charge_start" :
            hasWeaponClip(ready) ? ready : move.animClip;
          return { clip, frame: player.attackHoldTicks, loop: false, frames: CHARGE_PROFILE[id].start };
        }
        const data = LS_HEROES[id];
        if (player.equippedGear.weapon && player.state === "DASH_ATTACK" && !frame && "dashCharge" in data) {
          return { clip: "dash_branch", frame: player.attackHoldTicks, loop: false, frames: data.dashCharge * TICK_RATE / 1000 };
        }
        if (player.state === "JUMP_ATTACK" && !frame && "jumpCharge" in data && (data.jumpType === "CHARGE_COMBO2" || hasWeaponClip("jump_branch"))) {
          return { clip: "jump_branch", frame: player.attackHoldTicks, loop: false, frames: data.jumpCharge * TICK_RATE / 1000 };
        }
        const pre = move.preFrames ?? 0;
        const elapsed = frame - pre;
        const motion = move.motionFrames ?? move.startupFrames + move.activeFrames + move.recoveryFrames;
        if (player.state === "JUMP_ATTACK" && player.bowPitch !== undefined) {
          if (elapsed < 0) return { clip: "jump_aim_" + axis, loop: true };
          return { clip: "jump_fire_" + axis, frames: motion, frame: elapsed, loop: false };
        }
        if (elapsed < 0 && move.preClip) {
          // Skill preparations loop at native speed, even while awaiting a teleport target.
          if (player.activeSkillSlot) return { clip: move.preClip, loop: true, frame: frame + (player.teleportWait ?? 0) };
          return { clip: move.preClip, loop: false, frames: pre, frame };
        }
        if (move.moveAttack || move.contactTrack === "treasure_hunter.skill_helm" || move.contactTrack === "treasure_hunter.down_skill_helm")
          return { clip: move.animClip, loop: true, frame: elapsed };
        if (elapsed >= motion && move.returnFrames) {
          return { clip: "return_" + move.animClip, loop: false, frames: move.returnFrames, frame: elapsed - motion };
        }
        if (elapsed >= motion && player.activeSkillSlot) {
          const loop = move.loopFrames ?? 0;
          if (elapsed < motion + loop) {
            const clip = "loop_" + player.activeSkillSlot;
            return { clip, loop: true, frame: elapsed - motion };
          }
          if (move.finishFrames) {
            return { clip: "finish_" + player.activeSkillSlot, loop: false, frames: move.finishFrames,
              frame: elapsed - motion - loop };
          }
        }
        if (move.rushSpeed && elapsed >= motion) return { clip: "dash", loop: true };
        return { clip: move.animClip, frames: move.clipFrames ?? motion, frame: elapsed, loop: false };
      }
    }
    switch (player.state) {
      case "BREAK_FALL":
        return { clip: "break_fall", frame, loop: false };
      case "LANDING": {
        const data = LS_HEROES[id];
        const ms = player.landingClip === "break_fall_land" ? LS_COMMON.breakFallLandMs :
          "landMs" in data ? data.landMs : LS_COMMON.axeLandMs;
        return { clip: player.landingClip ?? "idle", frame, frames: Math.round(ms * TICK_RATE / 1000), loop: false };
      }
      case "RUN":
        return { clip: "run", loop: true };
      case "AIR_DASH":
        return { clip: "tumble_front", frame, loop: false, frames: AIR_DASH_FRAMES };
      case "DASH":
        return { clip: "dash", frame, loop: false, frames: player.stateFrame + player.dashTimer || DASH_DURATION_FRAMES };
      case "SPRINT":
        return { clip: "dash", loop: true };
      case "PRISONER":
        return { clip: "guard_break", loop: true };
      case "JUMP":
        if (player.secondJump) {
          const prefix = player.equippedGear.weapon && getHero(id).maxJumps === 2 ? "double_jump_" : "tumble_";
          return { clip: prefix + player.secondJump, loop: false };
        }
        return { clip: "jump", loop: false };
      case "FALL":
        // A normal jump is one continuous action through the apex. Starting
        // the shared fall clip here replayed the first frame of the same ANI.
        if (hasWeaponClip("jump") && !player.secondJump) return { clip: "jump", loop: false };
        return { clip: "fall", loop: true };
      case "GUARD":
        return { clip: "guard", loop: true };
      case "GUARD_COUNTER":
        return { clip: "atk_3", loop: false };
      case "HOLD_CHARGE":
        return { clip: "guard", loop: true };
      case "HOLD_ATTACK":
        return { clip: "atk_dash", loop: false };
      case "FAINT":
        if (player.woundClip?.startsWith("march_"))
          return { clip: actions?.has(player.woundClip) ? player.woundClip : "run", loop: true };
        if (player.woundClip?.startsWith("effect_") && actions?.has(player.woundClip))
          return { clip: player.woundClip, loop: true };
        if (player.woundClip === "warcry") return { clip: "warcry", loop: true };
        if (player.woundClip && player.woundType === 5)
          return { clip: player.woundClip, loop: false, frame, frames: player.faintTimer + frame };
        return { clip: "guard_break", loop: true };
      case "KNEEL_FAINT":
        return { clip: player.woundClip ?? "kneel_fr", frame, frames: frame + player.faintTimer, loop: false };
      case "GUARD_BREAK":
        return { clip: "guard_break", loop: false };
      case "HITSTUN":
        return { clip: player.woundClip ?? "hitstun", loop: false, frame, frames: frame + player.hitstunTimer };
      case "AIR_JUGGLE":
      case "KNOCKDOWN": {
        if (player.woundClip?.startsWith("impact_")) {
          const offset = player.state === "KNOCKDOWN" ? LS_COMMON.impact.fr.length - 1 : 0;
          return { clip: player.woundClip, frame: frame + offset, frames: LS_COMMON.impactFrames, loop: false };
        }
        if (player.state === "AIR_JUGGLE" && player.reboundSpeed && player.impactSide) {
          return { clip: (player.bouncedInJuggle ? "rebound_" : "bound_") + player.impactSide, loop: false };
        }
        if (player.state === "AIR_JUGGLE") return { clip: "juggle", loop: true };
        return { clip: player.woundClip ?? "knockdown", loop: player.woundClip === "warcry_down" };
      }
      case "GETUP_INVULN":
        return { clip: "getup", loop: false };
      case "SWAP_HERO":
        return { clip: "swap_in", loop: false };
      case "KO":
        return { clip: "ko", loop: false };
      default:
        return { clip: "idle", loop: true };
    }
  }

  private clearPivot(pivot: THREE.Object3D): void {
    while (pivot.children.length > 0) {
      const child = pivot.children[0];
      pivot.remove(child);
    }
  }

  private buildCharacterMesh(heroId: HeroId): void {
    this.currentHeroId = heroId;
    this.clearPivot(this.bodyPivot);

    const hero = getHero(heroId);
    const primaryMat = new THREE.MeshStandardMaterial({
      color: hero.primaryColor,
      roughness: 0.35,
      metalness: heroId === "shadow_ranger" ? 0.15 : 0.45,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: hero.accentColor,
      roughness: 0.4,
      metalness: 0.2,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.25,
    });
    const emissiveMat = new THREE.MeshStandardMaterial({
      color: hero.primaryColor,
      emissive: hero.primaryColor,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

    const isHeavy = heroId === "titan_heavy";
    const isRanger = heroId === "shadow_ranger";

    const torsoW = isHeavy ? 0.92 : isRanger ? 0.62 : 0.72;
    const torsoH = isHeavy ? 0.86 : 0.72;
    const torsoD = isHeavy ? 0.58 : 0.42;

    // Legs
    this.leftLeg = new THREE.Group();
    this.rightLeg = new THREE.Group();
    const legGeom = new THREE.BoxGeometry(isHeavy ? 0.28 : 0.22, 0.6, isHeavy ? 0.3 : 0.24);
    const lLegMesh = new THREE.Mesh(legGeom, darkMat);
    lLegMesh.position.y = -0.3;
    lLegMesh.castShadow = true;
    const rLegMesh = new THREE.Mesh(legGeom, darkMat);
    rLegMesh.position.y = -0.3;
    rLegMesh.castShadow = true;
    this.leftLeg.position.set(isHeavy ? -0.24 : -0.18, 0.6, 0);
    this.rightLeg.position.set(isHeavy ? 0.24 : 0.18, 0.6, 0);
    this.leftLeg.add(lLegMesh);
    this.rightLeg.add(rLegMesh);
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    // Torso
    const torsoGeom = new THREE.BoxGeometry(torsoW, torsoH, torsoD);
    this.torsoMesh = new THREE.Mesh(torsoGeom, primaryMat);
    this.torsoMesh.position.y = 0.62 + torsoH * 0.5;
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    this.bodyPivot.add(this.torsoMesh);

    // Chest emblem / core
    const chestCore = new THREE.Mesh(
      new THREE.BoxGeometry(torsoW * 0.42, 0.22, 0.12),
      emissiveMat
    );
    chestCore.position.set(0, 0.08, torsoD * 0.5 + 0.02);
    this.torsoMesh.add(chestCore);

    // Cape / Scarf / Pauldrons
    if (heroId === "iron_knight") {
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.08), darkMat);
      cape.position.set(0, -0.1, -torsoD * 0.55 - 0.05);
      cape.rotation.x = 0.18;
      this.torsoMesh.add(cape);
    } else if (isHeavy) {
      const pauldronGeom = new THREE.BoxGeometry(0.42, 0.38, 0.54);
      const lP = new THREE.Mesh(pauldronGeom, accentMat);
      lP.position.set(-torsoW * 0.62, 0.32, 0);
      lP.castShadow = true;
      const rP = new THREE.Mesh(pauldronGeom, accentMat);
      rP.position.set(torsoW * 0.62, 0.32, 0);
      rP.castShadow = true;
      this.torsoMesh.add(lP, rP);
    } else if (isRanger) {
      const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.68), emissiveMat);
      scarf.position.set(0, 0.36, -0.18);
      scarf.rotation.x = -0.25;
      this.torsoMesh.add(scarf);
    }

    // Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 0.62 + torsoH + 0.26;
    const headMesh = new THREE.Mesh(
      new THREE.BoxGeometry(isHeavy ? 0.46 : 0.42, 0.42, 0.42),
      accentMat
    );
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Glowing visor facing +z
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), emissiveMat);
    visor.position.set(0, 0.04, 0.2);
    this.headGroup.add(visor);

    if (heroId === "iron_knight") {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.48), primaryMat);
      crest.position.set(0, 0.28, -0.02);
      this.headGroup.add(crest);
    } else if (isRanger) {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.48, 4), primaryMat);
      hood.position.set(0, 0.22, -0.06);
      hood.rotation.y = Math.PI / 4;
      hood.rotation.x = -0.25;
      this.headGroup.add(hood);
    } else if (isHeavy) {
      const hornGeom = new THREE.ConeGeometry(0.09, 0.32, 6);
      const lH = new THREE.Mesh(hornGeom, primaryMat);
      lH.position.set(-0.24, 0.24, 0.06);
      lH.rotation.z = 0.6;
      const rH = new THREE.Mesh(hornGeom, primaryMat);
      rH.position.set(0.24, 0.24, 0.06);
      rH.rotation.z = -0.6;
      this.headGroup.add(lH, rH);
    }
    this.bodyPivot.add(this.headGroup);

    // Arms
    this.leftArm = new THREE.Group();
    this.rightArm = new THREE.Group();
    const armGeom = new THREE.BoxGeometry(isHeavy ? 0.26 : 0.19, 0.56, isHeavy ? 0.26 : 0.19);
    const lArmMesh = new THREE.Mesh(armGeom, darkMat);
    lArmMesh.position.y = -0.24;
    lArmMesh.castShadow = true;
    const rArmMesh = new THREE.Mesh(armGeom, darkMat);
    rArmMesh.position.y = -0.24;
    rArmMesh.castShadow = true;
    this.leftArm.position.set(-(torsoW * 0.5 + 0.14), 0.62 + torsoH - 0.12, 0);
    this.rightArm.position.set(torsoW * 0.5 + 0.14, 0.62 + torsoH - 0.12, 0);
    this.leftArm.add(lArmMesh);
    this.rightArm.add(rArmMesh);
    this.bodyPivot.add(this.leftArm, this.rightArm);

    // Weapon
    this.weaponGroup = new THREE.Group();
    this.weaponGroup.position.set(0, -0.45, 0.16);
    if (heroId === "iron_knight") {
      // Greatsword
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), darkMat);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.06), accentMat);
      blade.position.y = 0.72;
      blade.castShadow = true;
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.25, 0.08), emissiveMat);
      edge.position.set(0, 0.7, 0);
      this.weaponGroup.add(hilt, blade, edge);
      this.weaponGroup.rotation.x = Math.PI / 2 - 0.3;
    } else if (isRanger) {
      // Arcane Bow
      const bow = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.055, 6, 16, Math.PI * 1.15),
        emissiveMat
      );
      bow.rotation.y = Math.PI / 2;
      bow.rotation.z = -Math.PI * 0.58;
      bow.position.z = 0.25;
      this.weaponGroup.add(bow);
      this.weaponGroup.rotation.x = 0.1;
    } else if (isHeavy) {
      // Massive Warhammer
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.5, 8), darkMat);
      shaft.position.y = 0.6;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.76), primaryMat);
      head.position.y = 1.32;
      head.castShadow = true;
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.78), emissiveMat);
      glow.position.y = 1.32;
      this.weaponGroup.add(shaft, head, glow);
      this.weaponGroup.rotation.x = Math.PI / 2 - 0.4;
    }
    this.rightArm.add(this.weaponGroup);
  }

  updateFromState(
    player: PlayerState,
    dt: number,
    isLocal: boolean,
    arenaId = "sky_platform"
  ): void {
    this.animTime += dt;

    if (player.heroId !== this.currentHeroId) {
      this.clearAllDynamicGear();
      this.buildCharacterMesh(player.heroId);
      this.tryLoadHeroGlb(player.heroId);
    }

    // Trigger short hit-flash on entering HITSTUN or AIR_JUGGLE
    if (
      (player.state === "HITSTUN" || player.state === "AIR_JUGGLE") &&
      this.prevState !== player.state
    ) {
      this.hitFlashTimer = 0.14;
    }
    const changedState = this.prevState !== player.state;
    this.prevState = player.state;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }

    const { x: px, y: py, z: pz } = player.pos;
    const yaw = player.facing;

    this.group.position.set(px, py, pz);
    this.group.rotation.y = yaw;
    const size = fighterScale(player);
    this.group.scale.setScalar(size);
    this.group.visible = player.state !== "KO" && player.state !== "DROP_OUT";

    // Pin ground shadow blob & team ring to active arena surface y
    const arena = getArena(arenaId);
    const ground = floorAt(arena, px, pz, py + 0.15, 0.25);
    this.groundShadow.visible = ground !== null;
    if (ground !== null) {
      const h = Math.max(0, py - ground);
      this.groundShadow.position.y = (-py + ground + 0.03) / size;
      const shScale = Math.max(0.45, 1.0 - h * 0.09);
      this.groundShadow.scale.setScalar(shScale);
      (this.groundShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0.16,
        0.58 - h * 0.07
      );
    }

    // Team ring highlights local player slightly brighter
    const ringMat = this.teamRing.material as THREE.MeshBasicMaterial;
    if (isLocal) {
      ringMat.color.setHex(0x38bdf8);
      ringMat.opacity = 0.92;
      const pulse = 1 + Math.sin(this.animTime * 4) * 0.05;
      this.teamRing.scale.setScalar(pulse);
    } else {
      ringMat.color.setHex(player.team === 0 ? 0x60a5fa : 0xf43f5e);
      ringMat.opacity = 0.65;
      this.teamRing.scale.setScalar(1);
    }

    // Guard shield & Super armor aura & Hold-D Charge & Faint stars
    this.shieldBubble.visible = player.state === "GUARD";
    this.armorAura.visible = player.superArmorTimer > 0 || player.buffs.giant > 0 || player.buffs.armor > 0 || player.buffs.lightning > 0 || player.buffs.ward > 0 || player.buffs.power > 0;
    if (this.armorAura.visible) {
      this.armorAura.rotation.y += dt * 6;
    }
    this.chargeRing.visible = !this.originHero && player.state === "HOLD_CHARGE";
    if (this.chargeRing.visible) {
      const pulse = 0.7 + player.chargePower * 0.55 + Math.sin(this.animTime * 18) * 0.08;
      this.chargeRing.scale.setScalar(pulse);
      this.chargeRing.position.y = 0.25 + (Math.sin(this.animTime * 12) + 1) * 0.35;
    }
    this.faintStars.visible =
      player.state === "FAINT" || player.state === "KNEEL_FAINT";
    if (this.faintStars.visible) {
      this.faintStars.position.y = player.state === "KNEEL_FAINT" ? 1.85 : 2.28;
      this.faintStars.rotation.y +=
        dt * (player.state === "KNEEL_FAINT" ? 9.5 : 6.5);
    }
    this.prisonerRings.visible = player.state === "PRISONER";
    if (this.prisonerRings.visible) {
      this.prisonerRings.rotation.y += dt * 4.5;
      const pulse = 0.96 + Math.sin(this.animTime * 6) * 0.08;
      this.prisonerRings.scale.set(pulse, 1, pulse);
    }

    // Invulnerability blink & hit-flash
    const blinkVisible = player.buffs.cloak && !isLocal ? false :
      player.invulnTimer > 0 && player.state !== "SKILL_CAST" ? Math.floor(this.animTime * 22) % 2 === 0 : true;

    const model = this.originHero ?? this.glbModel;
    if (model) {
      this.bodyPivot.visible = false;
      this.glbHolder.visible = blinkVisible;
      // The fall clip already contains the full vertical travel sampled by physics.
      this.glbHolder.position.y = this.originHero && player.impactFloor !== undefined
        ? (player.impactFloor - py) / size : 0;
      const phase = this.resolveAnimClip(player);
      // The mesh appears at fire_s, before the in-hand fuse begins.
      const equipping = phase.clip === "equip_bomb" ||
        (phase.clip === "charge_move" && weaponHero(player) === "captain_hook");
      const bomb = !!player.bombTicks || (equipping &&
        player.stateFrame >= Math.round(LS_HEROES.captain_hook.armMs * TICK_RATE / 1000));
      if (this.originHero) this.originHero.syncEquippedGear(player.heroId, player.equippedGear, {
        clip: phase.clip, slot: player.activeSkillSlot, bomb, superBomb: player.superBomb, frame: player.stateFrame,
      });
      else this.syncGearVisuals(player);
      const { loop, frames, frame } = phase;
      const itemThrow = weaponHero(player) !== "captain_hook" &&
        (player.activeMoveId === "captain_hook_release" || player.activeMoveId === "captain_hook_jump_hold");
      const gear = player.equippedGear[itemThrow || phase.clip.startsWith("tumble_") ? "armor" : player.activeSkillSlot ?? "weapon"];
      const override = gear && gear + "_" + phase.clip;
      const clip = override && model.actions.has(override) ? override : phase.clip;
      const isNewMove = Boolean(player.activeMoveId) && player.moveHitId !== this.lastMoveHitId;
      if (player.activeMoveId) this.lastMoveHitId = player.moveHitId;
      const clipChanged = model.currentClip !== clip;
      const restart = isNewMove || (phase.clip === "dash" && !loop && changedState);
      model.playClip(clip, loop, restart);
      const action = model.actions.get(clip.toLowerCase());
      if (action && loop && frame !== undefined) {
        action.paused = true;
        action.time = (frame / TICK_RATE) % Math.max(0.001, action.getClip().duration);
      } else if (action && frames) {
        if (frame !== undefined) {
          // Sample attacks from the simulation clock. Dropped render frames,
          // hitstop and reconciliation must not move contact ahead of the pose.
          action.paused = true;
          action.time = action.getClip().duration * THREE.MathUtils.clamp(frame / frames, 0, 1);
        } else if (restart || clipChanged) action.setDuration(frames / TICK_RATE);
      }
      // ioBowItem::GetAimedUpDownWeight interpolates from level to 85 degrees.
      if (action && player.bowPitch && (phase.clip.startsWith("jump_aim_") || phase.clip.startsWith("jump_fire_"))) {
        const center = model.actions.get(clip.replace(/_(up|down)$/, "_center"));
        if (center && center !== action) {
          const weight = Math.min(1, Math.abs(player.bowPitch) / THREE.MathUtils.degToRad(85));
          if (clipChanged || restart) center.reset().setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1).play();
          center.paused = true;
          center.time = action.time;
          center.setEffectiveWeight(1 - weight);
          action.setEffectiveWeight(weight);
        }
      }
      if (loop && (player.state === "RUN" || player.state === "SPRINT")) {
        action?.setEffectiveTimeScale(locomotionRate(player));
      }
      // Paused attacks already follow stateFrame. The mixer clock drives
      // free-running loops, non-sampled clips and cross-fades.
      model.update(dt * (player.hitstopTimer > 0 ? LS_COMMON.stopSpeed : 1));
      const aiming = player.state === "HOLD_CHARGE";
      const effect = aiming ? (player.spellTarget ? "gather:" : "draw:") + weaponHero(player) : player.activeMoveId;
      this.originHero?.effects.sync(effect, player.stateFrame, aiming, action?.getClip());
      // Burn emitters follow individual limbs through the launch and the knockdown.
      const burning = player.burn && (player.state === "AIR_JUGGLE" || player.state === "KNOCKDOWN");
      const flight = activeFlight(player);
      const status = flight ? phase.clip + ":" + flight.owner : burning ? "burn" : bomb ? "bomb:captain_hook" : player.buffs.fireResist > 0 ? "fire_resist" : null;
      this.originHero?.statusEffects.sync(status, Math.floor(this.animTime * TICK_RATE), true);
      return;
    }

    this.bodyPivot.visible = blinkVisible;
    const torsoMat = this.torsoMesh.material as THREE.MeshStandardMaterial;
    if (this.hitFlashTimer > 0) {
      torsoMat.emissive.setHex(0xffffff);
      torsoMat.emissiveIntensity = 0.9 * (this.hitFlashTimer / 0.14);
    } else {
      torsoMat.emissive.copy(this.baseTorsoEmissive);
      torsoMat.emissiveIntensity = 0;
    }

    // Reset procedural pose
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
    this.leftLeg.rotation.set(0, 0, 0);
    this.rightLeg.rotation.set(0, 0, 0);
    this.leftArm.rotation.set(0, 0, 0);
    this.rightArm.rotation.set(0, 0, 0);

    // State-driven procedural animation
    const t = this.animTime;
    const f = player.stateFrame;

    switch (player.state) {
      case "IDLE": {
        this.bodyPivot.position.y = Math.sin(t * 3.6) * 0.035;
        this.rightArm.rotation.x = -0.25 + Math.sin(t * 3.6) * 0.05;
        this.leftArm.rotation.x = 0.15;
        break;
      }
      case "SPRINT":
      case "RUN": {
        const phase = t * 14;
        this.bodyPivot.position.y = Math.abs(Math.sin(phase)) * 0.09;
        this.bodyPivot.rotation.x = 0.2;
        this.leftLeg.rotation.x = Math.sin(phase) * 0.78;
        this.rightLeg.rotation.x = -Math.sin(phase) * 0.78;
        this.leftArm.rotation.x = -Math.sin(phase) * 0.65;
        this.rightArm.rotation.x = Math.sin(phase) * 0.45 - 0.3;
        break;
      }
      case "AIR_DASH":
      case "DASH": {
        this.bodyPivot.rotation.x = 0.52;
        this.bodyPivot.position.y = 0.08;
        this.leftArm.rotation.x = 0.85;
        this.rightArm.rotation.x = 0.9;
        this.leftLeg.rotation.x = 0.65;
        this.rightLeg.rotation.x = -0.5;
        break;
      }
      case "JUMP": {
        this.leftLeg.rotation.x = -0.45;
        this.rightLeg.rotation.x = 0.3;
        this.leftArm.rotation.x = -0.5;
        this.rightArm.rotation.x = -0.6;
        break;
      }
      case "FALL": {
        this.leftLeg.rotation.x = 0.2;
        this.rightLeg.rotation.x = -0.2;
        this.leftArm.rotation.z = -0.5;
        this.rightArm.rotation.z = 0.5;
        break;
      }
      case "ATTACK_COMBO":
      case "DASH_ATTACK":
      case "JUMP_ATTACK":
      case "SKILL_CAST": {
        const swing = Math.sin(Math.min(1, f / 10) * Math.PI);
        const side = player.comboIndex % 2 === 0 ? 1 : -1;
        this.bodyPivot.rotation.y = side * (swing * 0.65 - 0.25);
        this.bodyPivot.rotation.x = 0.25 * swing;
        this.rightArm.rotation.x = -1.65 + swing * 2.15;
        this.rightArm.rotation.z = side * (0.55 - swing * 1.1);
        this.leftArm.rotation.x = -0.5;
        break;
      }
      case "GUARD": {
        this.bodyPivot.position.y = -0.06;
        this.rightArm.rotation.x = -1.1;
        this.leftArm.rotation.x = -1.1;
        this.rightArm.rotation.z = -0.35;
        this.leftArm.rotation.z = 0.35;
        break;
      }
      case "GUARD_BREAK": {
        this.bodyPivot.rotation.x = -0.35;
        this.bodyPivot.rotation.z = Math.sin(t * 24) * 0.14;
        this.leftArm.rotation.z = -0.85;
        this.rightArm.rotation.z = 0.85;
        break;
      }
      case "HITSTUN": {
        this.bodyPivot.rotation.x = -0.45;
        this.bodyPivot.rotation.z = Math.sin(t * 36) * 0.1;
        this.leftArm.rotation.x = -0.8;
        this.rightArm.rotation.x = -0.6;
        break;
      }
      case "AIR_JUGGLE": {
        this.bodyPivot.rotation.x = -1.15 - (f * 0.08);
        this.bodyPivot.position.y = 0.6;
        this.leftArm.rotation.z = -1.1;
        this.rightArm.rotation.z = 1.1;
        break;
      }
      case "KNEEL_FAINT": {
        this.bodyPivot.position.y = -0.35;
        this.bodyPivot.rotation.x = 0.42;
        this.leftLeg.rotation.x = -0.9;
        this.rightLeg.rotation.x = 0.8;
        this.leftArm.rotation.x = 0.3;
        this.rightArm.rotation.x = 0.3;
        break;
      }
      case "KNOCKDOWN": {
        this.bodyPivot.position.y = 0.28;
        this.bodyPivot.rotation.x = -Math.PI / 2;
        break;
      }
      case "SWAP_HERO": {
        this.bodyPivot.rotation.y = f * 0.45;
        this.bodyPivot.scale.setScalar(0.85 + Math.sin(f * 0.35) * 0.25);
        return;
      }
      default:
        break;
    }

    this.bodyPivot.scale.setScalar(1);
  }

  dispose(): void {
    this.modelLoadToken++;
    this.clearAllDynamicGear();
    if (this.originHero) {
      this.glbHolder.remove(this.originHero.root);
      this.originHero.dispose();
      this.originHero = null;
    }
    if (this.glbModel) {
      this.glbHolder.remove(this.glbModel.root);
      this.glbModel.dispose();
      this.glbModel = null;
    }
    this.teamRing.geometry.dispose();
    (this.teamRing.material as THREE.Material).dispose();
    this.groundShadow.geometry.dispose();
    (this.groundShadow.material as THREE.Material).dispose();
    this.shieldBubble.geometry.dispose();
    (this.shieldBubble.material as THREE.Material).dispose();
    this.armorAura.geometry.dispose();
    (this.armorAura.material as THREE.Material).dispose();
    this.chargeRing.geometry.dispose();
    (this.chargeRing.material as THREE.Material).dispose();
    this.faintStars.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    this.prisonerRings.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
  }
}
