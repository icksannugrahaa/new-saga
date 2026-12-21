import { contactBoxes, impactPoint, touchesFighter, type ContactBox } from "./contact.js";
import { spendRound } from "./ammo.js";
import { doubles, origin, resolveWound } from "./wasm/origin.js";
import { floorAt } from "../data/arenas/terrain.js";
import { ticks, volleyMove } from "../data/attackTiming.js";
import { LS_GEAR, LS_COMMON, LS_BUFFS, LS_HEROES, LS_MOVES, LS_ATTRIBUTES } from "../data/catalog/lsAttackCues.js";
import { findMoveDef, getHero, holdingBomb, weaponHero } from "../data/heroes/index.js";
import { getArena } from "../data/arenas/sky_platform.js";
import { getSkill } from "../data/skills/index.js";
import {
  GEAR_SLOTS,
  type AttackMoveDef,
  type DroppedGear,
  type GearSlot,
  type PlayerState,
  type ProjectileState,
  type Vec3,
  type WorldState,
} from "../types/index.js";
import {
  COMBO_DISPLAY_RESET_FRAMES,
  DROP_OUT_FRAMES,
  DROP_OUT_PENALTY_DAMAGE,
  DT,
  FAINT_DURATION_FRAMES,
  GEAR_DESPAWN_FRAMES,
  GEAR_DROP_ORDER,
  GEAR_LOCK_FRAMES,
  GEAR_PICKUP_RADIUS,
  GETUP_INVULN_FRAMES,
  GRAVITY,
  GUARD_BLOCK_ANGLE_COS,
  GUARD_BREAK_FRAMES,
  GUARD_COUNTER_WINDOW_FRAMES,
  GUARD_REGEN_DELAY_FRAMES,
  JUGGLE_MIN_UP_SCALE,
  JUGGLE_UP_DECAY_PER_HIT,
  SHOT_ASSIST_MAX_SLOPE,
} from "./constants.js";
import {
  applySlotToActiveHero,
  clearMoveState,
  resetFighter,
  restoreHeroSlot,
  selectShotTarget,
  syncActiveHeroToSlot,
  syncSkillCooldownsFromGauges,
} from "./fsm.js";
import { forwardFromYaw, yawFromDir } from "./physics.js";

export function localToWorldOffset(origin: Vec3, yaw: number, local: Vec3): Vec3 {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: origin.x + local.x * cos + local.z * sin,
    y: origin.y + local.y,
    z: origin.z - local.x * sin + local.z * cos,
  };
}

function sphereIntersectsCylinder(
  center: Vec3,
  radius: number,
  cylBase: Vec3,
  cylRadius: number,
  cylHeight: number
): boolean {
  return !!origin.sphereHit(center.x, center.y, center.z, radius,
    cylBase.x, cylBase.y, cylBase.z, cylRadius, cylHeight);
}

function orientedBoxIntersectsCylinder(
  center: Vec3, size: Vec3, yaw: number, base: Vec3, radius: number, height: number
): boolean {
  return !!origin.boxHit(center.x, center.y, center.z, size.x, size.y, size.z,
    Math.sin(yaw), Math.cos(yaw), base.x, base.y, base.z, radius, height);
}

export function isMoveHitboxActive(move: AttackMoveDef, stateFrame: number): boolean {
  if (move.hitWindows) return move.hitWindows.some(([start, end]) => stateFrame >= start && stateFrame <= end);
  return (
    stateFrame >= move.startupFrames &&
    stateFrame < move.startupFrames + move.activeFrames
  );
}

export function fighterScale(player: PlayerState): number {
  if (player.buffs.small) return LS_BUFFS["021_Minimize_State"].scale;
  if (player.buffs.power) return LS_BUFFS["025_Concentration_Scale"].scale;
  return player.buffs.giant ? LS_BUFFS["006_Gaint_30sec"].scale : 1;
}

export function fighterHurtbox(player: PlayerState) {
  const box = getHero(player.heroId).hurtbox;
  const scale = fighterScale(player);
  return scale === 1 ? box : { radius: box.radius * scale, height: box.height * scale };
}

function scaleMelee(player: PlayerState, move: AttackMoveDef): AttackMoveDef {
  if (fighterScale(player) === 1 || move.spawnProjectile || move.groundTarget) return move;
  const scale = fighterScale(player);
  const grow = (v: Vec3) => ({ x: v.x * scale, y: v.y * scale, z: v.z * scale });
  const { type, size, offset } = move.hitbox;
  return { ...move, hitbox: { type, size: grow(size), offset: grow(offset) } };
}

function attackCenter(player: PlayerState, move: AttackMoveDef): Vec3 {
  if (move.groundTarget && player.spellTarget) {
    const { x, y, z } = player.spellTarget;
    return { x, y: y + move.hitbox.offset.y, z };
  }
  return localToWorldOffset(player.pos, player.facing, move.hitbox.offset);
}

export function getActiveHitboxWorld(
  player: PlayerState
): { move: AttackMoveDef; center: Vec3; yaw: number; boxes?: ContactBox[] } | null {
  if (!player.activeMoveId) return null;
  const move = findMoveDef(weaponHero(player), player.activeMoveId);
  if (!move || move.spawnProjectile) return null;
  if (!isMoveHitboxActive(move, player.stateFrame)) return null;
  if (move.followUp && move.hitWindows?.[1] && player.stateFrame >= move.hitWindows[1][0]) return null;
  const scaled = scaleMelee(player, move);
  const boxes = contactBoxes(player, move, fighterScale(player));
  return { move: scaled, center: boxes?.at(-1)?.center ?? attackCenter(player, scaled), yaw: player.facing, boxes };
}

export function countEquippedGear(player: PlayerState): number {
  let count = 0;
  for (const slot of GEAR_SLOTS) {
    if (player.equippedGear[slot]) count++;
  }
  return count;
}

export function dropOneGear(
  world: WorldState,
  player: PlayerState,
  forceSlot?: GearSlot
): GearSlot | null {
  let slotToDrop: GearSlot | null = null;
  if (forceSlot && player.equippedGear[forceSlot]) {
    slotToDrop = forceSlot;
  } else {
    for (const slot of GEAR_DROP_ORDER) {
      if (player.equippedGear[slot]) {
        slotToDrop = slot;
        break;
      }
    }
  }
  if (!slotToDrop) return null;

  const skillId = player.equippedGear[slotToDrop]!;
  const skill = getSkill(skillId);
  player.equippedGear[slotToDrop] = null;
  if ((slotToDrop === "weapon" && (player.state === "HOLD_CHARGE" ||
        (player.activeMoveId && !player.activeSkillSlot))) ||
      (player.activeSkillSlot === slotToDrop && player.state === "SKILL_CAST")) {
    clearMoveState(player);
    player.state = player.grounded ? "IDLE" : "FALL";
    player.stateFrame = 0;
  }
  if (slotToDrop === "weapon") {
    player.nextBasic = undefined;
    player.bombTicks = undefined;
  }
  player.skillCooldowns[slotToDrop] = 0;
  syncActiveHeroToSlot(player);

  // Deterministic arc velocity using tick + nextGearId (no Math.random())
  const gearId = world.nextGearId++;
  const angle = ((world.tick * 1.37 + gearId * 2.13) % (Math.PI * 2));
  // Land near the 100 cm drop ring instead of flinging equipment across the arena.
  const speed = 1.2;

  world.droppedGears.push({
    id: gearId,
    slot: slotToDrop,
    skillId,
    color: skill.color,
    pos: {
      x: player.pos.x,
      y: player.pos.y + 1.05,
      z: player.pos.z,
    },
    vel: {
      x: Math.cos(angle) * speed,
      y: 3.4,
      z: Math.sin(angle) * speed,
    },
    ownerId: player.id,
    gauge: player.skillGauges[slotToDrop],
    pickupLockTimer: GEAR_LOCK_FRAMES,
    despawnTimer: GEAR_DESPAWN_FRAMES,
  });

  world.events.push({
    type: "gear_drop",
    tick: world.tick,
    playerId: player.id,
    slot: slotToDrop,
    skillId,
    color: skill.color,
    pos: { ...player.pos },
  });

  return slotToDrop;
}

// One contact can remove at most one piece, even for an explicit disarm.
// Keep 1 HP as the living roster sentinel until the next hit with no gear.
function damageFighter(world: WorldState, target: PlayerState, damage: number, disarm = false): void {
  const lethal = damage > 0 && damage >= target.hp;
  const dropped = (disarm || lethal) && dropOneGear(world, target) !== null;
  target.hp = origin.remainingHp(target.hp, damage, Number(dropped));
  syncActiveHeroToSlot(target);
}

export function applyFallDamage(world: WorldState, target: PlayerState): void {
  const damage = LS_COMMON.fallDamage;
  damageFighter(world, target, damage);
  world.events.push({ type: "fall_damage", tick: world.tick, targetId: target.id, damage, pos: { ...target.pos } });
  if (target.hp <= 0) {
    handleHeroKo(world, target, target.launchOwnerId ?? null);
    return;
  }
  // ApplyFallDamage starts the public_fall reaction, distinct from a weapon's BOUND_BLOW.
  target.impactFloor = target.pos.y;
  target.woundClip = "impact_" + (target.impactSide ?? "fr");
  target.stateFrame = 0;
  target.grounded = false;
  target.vel.x = target.vel.y = target.vel.z = 0;
  target.bouncedInJuggle = true;
  world.events.push({ type: "ground_bounce", tick: world.tick, targetId: target.id, pos: { ...target.pos } });
}

function handleHeroKo(
  world: WorldState,
  victim: PlayerState,
  killerId: string | null
): void {
  const pos = { ...victim.pos };
  const opponent = victim.team === 0 ? 1 : 0;
  const killer = world.players.find(p => p.id === killerId && p.team === opponent);
  const training = world.mode === "training";
  const prisoner = world.mode === "prisoner";

  // Count the defeat once, regardless of how many heroes are on the bench.
  // A gear save never reaches this handler. Environmental KOs still score.
  if (!training) world.teamScores[opponent] += world.mode === "fight" ? 10 : 1;
  victim.superBomb = victim.bombTicks = undefined;
  victim.deaths++;
  if (killer) killer.kills++;
  const limitedLives = world.mode === "1v1" || world.mode === "2v2";
  if (limitedLives) {
    victim.lives = Math.max(0, victim.lives - 1);
  }

  const eliminated = limitedLives && victim.lives === 0;
  if (!prisoner) {
    world.events.push({
      type: "ko", tick: world.tick, playerId: victim.id, heroId: victim.heroId,
      killerId: killer?.id ?? null, fullKo: eliminated, pos,
    });
  }

  if (eliminated) {
    clearMoveState(victim);
    victim.hp = 0;
    syncActiveHeroToSlot(victim);
    victim.state = "KO";
    victim.stateFrame = 0;
    victim.vel = { x: 0, y: 0, z: 0 };
    return;
  }

  const floor = training || prisoner
    ? floorAt(getArena(world.arenaId), pos.x, pos.z, pos.y + 0.32)
    : null;
  if (floor !== null) {
    victim.pos = { ...pos, y: floor };
  } else {
    victim.pos = { ...teamSpawn(world, victim) };
    victim.facing = victim.team === 0 ? Math.PI / 2 : -Math.PI / 2;
  }

  if (prisoner) {
    victim.hp = 1;
    syncActiveHeroToSlot(victim);
    resetFighter(victim, victim.activeHeroIndex);
    victim.state = "PRISONER";
    victim.prisonerTimer = 90;
    world.events.push({
      type: "prisoner_captured", tick: world.tick, playerId: victim.id,
      captorId: killer?.id ?? null, pos: { ...victim.pos },
    });
    return;
  }

  restoreHeroSlot(victim.roster[victim.activeHeroIndex]);
  resetFighter(victim, victim.activeHeroIndex);
  victim.state = "GETUP_INVULN";
  victim.invulnTimer = GETUP_INVULN_FRAMES + (training ? 0 : 30);
}

function teamSpawn(world: WorldState, player: PlayerState): Vec3 {
  const spawns = getArena(world.arenaId).teamSpawns[player.team];
  const idx = world.players.filter(p => p.team === player.team).indexOf(player);
  return spawns[Math.max(0, idx) % spawns.length] ?? { x: 0, y: 0, z: 0 };
}

export function rescuePrisoner(
  world: WorldState,
  target: PlayerState,
  rescuerId: string
): void {
  if (target.state !== "PRISONER") return;
  const slot = target.roster[target.activeHeroIndex];
  if (slot) {
    slot.alive = true;
    slot.hp = Math.max(1, Math.round(slot.maxHp * 0.4));
    slot.guard = slot.maxGuard;
  }
  applySlotToActiveHero(target, target.activeHeroIndex);
  target.state = "GETUP_INVULN";
  target.stateFrame = 0;
  target.prisonerTimer = 0;
  target.invulnTimer = GETUP_INVULN_FRAMES + 20;
  target.vel = { x: 0, y: 0, z: 0 };
  world.events.push({
    type: "prisoner_rescued",
    tick: world.tick,
    playerId: target.id,
    rescuerId,
    pos: { ...target.pos },
  });
}

export function applyDropOut(world: WorldState, player: PlayerState): void {
  if (player.state === "DROP_OUT" || player.state === "KO") return;
  if (player.state === "PRISONER") {
    // Keep captured prisoners safe on the arena surface
    const arena = getArena(world.arenaId);
    const spawn = arena.teamSpawns[player.team][0] ?? { x: 0, y: 0, z: 0 };
    player.pos = { x: spawn.x, y: spawn.y, z: spawn.z };
    player.vel = { x: 0, y: 0, z: 0 };
    player.grounded = true;
    return;
  }
  clearMoveState(player);
  player.warCryUntil = player.impactFloor = player.impactSide = undefined;
  player.superBomb = player.bombTicks = undefined;
  player.ringOuts++;
  player.state = "DROP_OUT";
  player.stateFrame = 0;
  player.dropOutTimer = DROP_OUT_FRAMES;
  player.vel = { x: 0, y: 0, z: 0 };
  player.juggleCount = 0;
  player.bouncedInJuggle = false;

  const damage = DROP_OUT_PENALTY_DAMAGE;
  player.hp = origin.remainingHp(player.hp, damage, 0);
  syncActiveHeroToSlot(player);

  world.events.push({
    type: "drop_out",
    tick: world.tick,
    playerId: player.id,
    pos: { ...player.pos },
    damage,
  });

  if (player.hp <= 0) {
    handleHeroKo(world, player, player.launchOwnerId ?? null);
  }
}

export function finishDropOutRespawn(world: WorldState, player: PlayerState): void {
  if (player.state !== "DROP_OUT" || player.dropOutTimer > 0) return;
  const spawn = teamSpawn(world, player);
  player.pos = { x: spawn.x, y: spawn.y + 1.2, z: spawn.z };
  player.vel = { x: 0, y: 0, z: 0 };
  player.grounded = false;
  player.state = "GETUP_INVULN";
  player.stateFrame = 0;
  player.invulnTimer = GETUP_INVULN_FRAMES + 25;
}

function hasReflex(player: PlayerState) {
  const armor = player.equippedGear.armor;
  return armor && getSkill(armor).source === "Reflex";
}

export function counterWindowFrames(player: PlayerState) {
  return player.equippedGear.weapon && weaponHero(player) + ".counter" in LS_MOVES ? GUARD_COUNTER_WINDOW_FRAMES : 0;
}

function canReceiveWarCry(target: PlayerState): boolean {
  // Normal wake-up is vulnerable to the horn. Longer respawn and rescue
  // protection share the GETUP_INVULN animation but must remain intact.
  return target.invulnTimer <= 0 ||
    (target.state === "GETUP_INVULN" && target.invulnTimer <= GETUP_INVULN_FRAMES);
}

// War Cry applies a timed status once per target, with no damage or launch.
// War Cry preserves a falling victim's trajectory and keeps a prone victim down.
function applyWarCry(world: WorldState, target: PlayerState, duration: number): void {
  clearMoveState(target);
  target.warCryUntil = world.tick + duration;
  if (target.state === "KNOCKDOWN") {
    target.knockdownTimer = Math.max(target.knockdownTimer, duration);
    target.woundClip = "warcry_down";
  } else if (!target.grounded || target.state === "AIR_JUGGLE") {
    if (target.state !== "AIR_JUGGLE") {
      target.state = "AIR_JUGGLE";
      target.stateFrame = 0;
      target.woundClip = undefined;
    }
  } else {
    target.state = "FAINT";
    target.stateFrame = 0;
    target.woundType = undefined;
    target.woundClip = "warcry";
    target.faintTimer = duration;
    target.invulnTimer = 0;
    target.vel.x = target.vel.z = 0;
  }
  world.events.push({ type: "faint", tick: world.tick, targetId: target.id, pos: { ...target.pos } });
}

export function applyAttackHit(
  world: WorldState,
  attacker: PlayerState | null,
  attackerId: string,
  target: PlayerState,
  move: AttackMoveDef,
  attackOrigin: Vec3,
  attackYaw: number,
  contactPos?: Vec3
): void {
  if (target.state === "KO" || target.state === "DROP_OUT" || target.state === "PRISONER") return;
  if (move.warCry && move.stunFrames) {
    if (canReceiveWarCry(target)) applyWarCry(world, target, move.stunFrames);
    return;
  }
  if (target.invulnTimer > 0) return;
  if (target.buffs.coldResist && move.contactTrack?.startsWith("ice_mage.")) return;
  if (move.spawnProjectile?.speed === 0 && target.equippedGear.armor &&
      getSkill(target.equippedGear.armor).source === "MineResist") return;

  // ioBaseChar checks WF_DOWN_ATTACK_WEAPON on each new weapon. Duplicate
  // contacts belong to the swing / volley hit list, never to the victim.
  const isOtgHit = target.state === "KNOCKDOWN";
  if (isOtgHit && !move.canHitGrounded) return;

  const hitPos: Vec3 = contactPos ?? {
    x: target.pos.x,
    y: target.pos.y + 1.0,
    z: target.pos.z,
  };

  let dirX = target.pos.x - attackOrigin.x;
  let dirZ = target.pos.z - attackOrigin.z;
  const dist = Math.hypot(dirX, dirZ);
  // At point blank the projectile can already be past the target center.
  // Guard direction and knockback follow its travel, even for piercing shots.
  if (!move.spawnProjectile && dist > 0.05) {
    dirX /= dist;
    dirZ /= dist;
  } else {
    const fwd = forwardFromYaw(attackYaw);
    dirX = fwd.x;
    dirZ = fwd.z;
  }

  // The client slows both fighters on contact. A missile arriving later
  // must not interrupt its owner, especially after a swap.
  const stopsAttacker = !move.spawnProjectile && !move.groundTarget;
  // Front-arc guard check
  const canGuard = (target.state === "GUARD" && target.grounded) ||
    (target.airGuard && (target.state === "JUMP" || target.state === "FALL"));
  if (canGuard) {
    const targetFwd = forwardFromYaw(target.facing);
    const frontDot = targetFwd.x * -dirX + targetFwd.z * -dirZ;
    const guardWeapon = target.equippedGear.weapon ? LS_HEROES[weaponHero(target)] : null;
    const guardDamage = move.guardDamage;
    const guard = origin.guardHit(target.guard, guardDamage, frontDot, GUARD_BLOCK_ANGLE_COS,
      Number(!!guardWeapon?.guardBack), Number(!!move.breaksGuard));
    if (guard >= 0) {
      target.guard = guard;
      target.guardRegenDelay = GUARD_REGEN_DELAY_FRAMES;
      target.blockCounterWindow = counterWindowFrames(target);
      syncActiveHeroToSlot(target);
      target.vel.x = dirX * move.knockbackGround.forward * 0.45;
      target.vel.z = dirZ * move.knockbackGround.forward * 0.45;

      if (attacker && stopsAttacker) {
        attacker.hitstopTimer = Math.max(
          attacker.hitstopTimer,
          Math.floor(move.hitstopFrames * 0.6)
        );
      }

      // ioBaseChar pushes back weak/blow melee contacts during the opening
      // fraction of Savage's guard. It is automatic, with no D counter.
      if (target.guard > 0 && attacker && stopsAttacker && attacker.state !== "SKILL_CAST" &&
          guardWeapon && "guardPushMs" in guardWeapon && target.stateFrame < ticks(guardWeapon.guardPushMs) &&
          [0, 1, 7, 8, 9].includes(move.woundType ?? -1)) {
        const recoil = move.knockbackGround.forward * 0.5;
        attacker.vel.x = -dirX * recoil;
        attacker.vel.z = -dirZ * recoil;
        if (attacker.activeMoveId) {
          clearMoveState(attacker);
          attacker.state = "HITSTUN";
          attacker.stateFrame = 0;
          attacker.hitstunTimer = ticks(LS_COMMON.backGuardMs);
          attacker.guardFromFrame = attacker.woundType = undefined;
          attacker.woundClip = "reflect_cancel";
        }
      }
      if (target.guard <= 0) {
        target.state = "GUARD_BREAK";
        target.stateFrame = 0;
        target.guardBreakTimer = GUARD_BREAK_FRAMES;
        target.blockCounterWindow = 0;
        target.hitstopTimer = Math.max(target.hitstopTimer, move.hitstopFrames + 3);
        world.events.push({
          type: "guard_break",
          tick: world.tick,
          attackerId,
          targetId: target.id,
          pos: hitPos,
        });
      } else {
        target.hitstopTimer = Math.max(
          target.hitstopTimer,
          Math.floor(move.hitstopFrames * 0.6)
        );
        world.events.push({
          type: "block",
          tick: world.tick,
          attackerId,
          targetId: target.id,
          guardDamage,
          pos: hitPos,
          moveId: move.id,
          contactIndex: move.contactIndex,
        });
      }
      return;
    }
  }

  const facing = forwardFromYaw(target.facing);
  const fromBehind = facing.x * dirX + facing.z * dirZ > 0;
  // The shield's damage modifier depends on attack side. Only its recoil
  // requires a standing defender and a melee attack that can be cancelled.
  const backGuard = fromBehind && target.equippedGear.trinket === "back_guard";
  const shield = LS_BUFFS["016_BackGuard_Reflex"];
  const reflexActive = hasReflex(target);
  const miner = target.equippedGear.armor && getSkill(target.equippedGear.armor).source === "MineResist";
  const damage = origin.receiveDamage(move.damage, Number(!!move.fire && target.buffs.fireResist > 0),
    Number(!!move.breaksGuard), target.buffs.ward ? LS_BUFFS["009_ManaShield_Support"].incoming : 1,
    miner ? LS_BUFFS["008MB_ASD_Def"].incoming : 1, target.buffs.coldResist ? LS_BUFFS["009MB_AS_OwnDef"].incoming : 1,
    backGuard ? shield.damage : 1, reflexActive ? LS_BUFFS["001_Reflex_Passive"].damage : 1,
    target.buffs.giant ? LS_BUFFS["006MB_ASD_Protect"].damage : 1);
  // 004_Charge_Cnt is the client charge limit. Apply that ceiling to a
  // continuous burn here, including re-launches between two landings.
  const cappedBurn = move.burn && target.burn && target.burn.hits >= LS_BUFFS["004_Charge_Cnt"].count;
  if (damage > 0) target.buffs.allyHeal = target.buffs.selfHeal = 0;
  target.buffs.march = 0;
  damageFighter(world, target, damage, move.disarm && !target.buffs.lightning);
  if (target.buffs.lightning && attacker && damage && stopsAttacker && attacker.hp > 0) {
    damageFighter(world, attacker, LS_ATTRIBUTES[LS_BUFFS["024MB_AD_State"].reflectHit].damage);
    if (attacker.hp <= 0) handleHeroKo(world, attacker, target.id);
    world.events.push({ type: "reflect", tick: world.tick, pos: hitPos, backGuard: false });
  }
  if (target.hp > 0) {
    switch (move.contactTrack) {
      case "cyber_medic.skill_helm":
        for (const slot of GEAR_SLOTS) target.skillGauges[slot] *= 1 - LS_BUFFS["005MB_AD_Weapon_Clear"].clear;
        syncSkillCooldownsFromGauges(target);
        syncActiveHeroToSlot(target);
        break;
      case "shadow_assassin.release_max":
        target.buffs.toxic = 0;
        target.buffs.venom = ticks(LS_BUFFS["012MB_Poison_State"].duration);
        break;
      case "shadow_assassin.skill_trinket":
        target.buffs.venom = 0;
        target.buffs.toxic = ticks(LS_BUFFS["012_Toxic_10sec"].duration);
        break;
      case "dark_shaman.skill_trinket":
        target.curseTicks = ticks(LS_BUFFS["020_CurseDoll_State"].after);
        break;
      case "dark_shaman.skill_weapon":
      case "infantryman.skill_helm":
      case "wild_tiger.skill_helm":
        target.forcedYaw = move.contactTrack === "wild_tiger.skill_helm" ? yawFromDir(dirX, dirZ) : target.facing;
        target.buffs.march = move.contactTrack === "wild_tiger.skill_helm"
          ? ticks(LS_BUFFS["027b_Roar_Move"].after) : move.stunFrames ?? 0;
        break;
      case "space_trooper.skill_helm":
        target.pos.y += LS_BUFFS["011_WarpTerror_Return"].warp;
        target.grounded = false;
        break;
    }
  }

  const stop = ticks(origin.hitStopMs(damage, LS_COMMON.stopMs, LS_COMMON.stopRate));
  if (attacker) {
    attacker.comboCounter++;
    attacker.comboResetTimer = COMBO_DISPLAY_RESET_FRAMES;
    if (stopsAttacker && target.hp > 0) attacker.hitstopTimer = Math.max(attacker.hitstopTimer, stop);
  }

  const heavy =
    damage >= 18 ||
    move.launches ||
    Boolean(move.breaksGuard) ||
    Boolean(move.causesFaint);

  const finishHit = (launched: boolean) => {
    world.events.push({
      type: "hit", tick: world.tick, attackerId, targetId: target.id, damage, pos: hitPos,
      moveId: move.id, contactIndex: move.contactIndex, launched, heavy, combo: attacker?.comboCounter ?? 1,
    });
    if (target.hp <= 0) handleHeroKo(world, target, attackerId);
  };

  // Keep damage independent of the web combo cap. Repeated jump fire
  // uses the short 004_Fast_Getup recovery, even if the victim is airborne.
  if (cappedBurn && target.burn) {
    if (move.contactTrack === "fire_mage.atk_jump") {
      const fast = ticks(LS_BUFFS["004_Fast_Getup"].maxTime);
      target.burn = { ...target.burn, maxTime: fast, minTime: fast };
      if (isOtgHit) target.knockdownTimer = Math.min(target.knockdownTimer, fast);
    }
    return finishHit(false);
  }

  // Super armor absorbs hitstun & knockback (still takes damage)
  if ((target.superArmorTimer > 0 || target.buffs.giant > 0 || target.buffs.armor > 0) && target.hp > 0) {
    target.hitstopTimer = Math.max(target.hitstopTimer, Math.max(2, stop - 1));
    world.events.push({
      type: "super_armor",
      tick: world.tick,
      targetId: target.id,
      damage,
      pos: hitPos,
    });
    return;
  }

  clearMoveState(target);
  if (backGuard && target.grounded && !isOtgHit && attacker && stopsAttacker && attacker.state !== "SKILL_CAST") {
    const recoil = origin.reflectPush(move.damage, shield.reflect, shield.min, shield.max);
    attacker.vel.x = -dirX * recoil;
    attacker.vel.z = -dirZ * recoil;
    world.events.push({ type: "reflect", tick: world.tick, pos: hitPos, backGuard: true });
    if (attacker.activeMoveId) {
      clearMoveState(attacker);
      attacker.state = "HITSTUN";
      attacker.stateFrame = 0;
      attacker.hitstunTimer = ticks(LS_COMMON.backGuardMs);
      attacker.guardFromFrame = undefined;
      attacker.woundClip = "reflect_cancel";
    }
  }
  if (reflexActive) {
    const rate = LS_BUFFS["001MB_ASD_Push"];
    const reduce = (kb: AttackMoveDef["knockbackGround"]) => ({ forward: kb.forward * rate.push, up: kb.up * rate.blow });
    if (attacker && target.grounded && !move.spawnProjectile && !move.groundTarget && move.damage > 0) {
      const reflect = LS_BUFFS["001_Reflex_Passive"];
      const recoil = origin.reflectPush(move.damage, reflect.reflect, reflect.min, reflect.max);
      world.events.push({ type: "reflect", tick: world.tick, pos: hitPos });
      attacker.vel.x = -dirX * recoil;
      attacker.vel.z = -dirZ * recoil;
    }
    move = { ...move, knockbackGround: reduce(move.knockbackGround), knockbackAir: reduce(move.knockbackAir) };
  }

  // 016MB_Jump_Att_01 and 016MB_SD_Att_01 invoke a zero-damage bound
  // attribute on the victim. Preserve the original hit, combo and gear loss.
  const axeJump = move.contactTrack === "viking.atk_jump" && !target.grounded;
  const axeDive = move.contactTrack === "viking.jump_skill_weapon" && (isOtgHit || !target.grounded);
  if (axeJump || axeDive) {
    const repeated = axeJump && (target.axeBounceUntil ?? 0) > world.tick;
    const buff = axeDive ? LS_BUFFS["016MB_SD_Att_01"] :
      repeated ? LS_BUFFS["016MB_Jump_Balance"] : LS_BUFFS["016MB_Jump_Att_01"];
    const bound = LS_ATTRIBUTES[buff.hit];
    // ioAccumulateBuff consumes the counter when it triggers Jump_Balance.
    if (axeJump) target.axeBounceUntil = repeated ? undefined : world.tick + ticks(LS_BUFFS["016MB_Jump_Cnt"].duration);
    move = { ...move, woundType: bound.target, groundBounce: true, launches: true,
      reboundSpeed: bound.rebound, reboundPush: bound.reboundPush, reboundGravity: bound.reboundGravity,
      knockbackAir: { forward: bound.airPush, up: bound.airBlow }, downBlow: bound.downBlow, downPush: bound.downPush };
    target.bouncedInJuggle = false;
  }
  // Both burn timers start on landing.
  const burning = damage > 0 && !target.buffs.fireResist ? move.burn : undefined;
  if (burning) target.burn = { ...burning, hits: (target.burn?.hits ?? 0) + 1 };
  // Straight reverse throws use the attacker's axis even at point blank.
  // Guard side and passive recoil above still use the incoming direction.
  if (move.reversePush) {
    const facing = forwardFromYaw(attackYaw);
    dirX = -facing.x;
    dirZ = -facing.z;
  }
  target.warCryUntil = target.impactFloor = undefined;
  target.impactSide = undefined;
  target.launchOwnerId = undefined;
  target.reboundVelocity = move.reboundPush === undefined ? undefined :
    { x: dirX * move.reboundPush, z: dirZ * move.reboundPush };
  // GetBoundBlowPower is independent of the initial hit's floating reduction.
  target.reboundSpeed = move.reboundSpeed;
  target.reboundGravity = move.reboundGravity;
  const savage = move.contactTrack?.startsWith("titan_heavy.");
  target.useRoomGravity = savage || move.contactTrack?.startsWith("viking.") || move.contactTrack?.startsWith("taekwon.");
  target.fastGetup = move.fastGetup;
  const standUp = move.woundType === 11 || move.woundType === 12;
  if (standUp) target.burn = undefined;
  if (isOtgHit && !standUp) {
    if (move.groundBounce) target.impactSide = fromBehind ? "bk" : "fr";
    target.woundClip = undefined;
    target.launchOwnerId = attackerId;
    target.state = "AIR_JUGGLE";
    target.stateFrame = 0;
    target.hitstunTimer = Math.max(14, move.hitstunFrames);
    target.vel.x = dirX * move.knockbackAir.forward * (move.downPush ?? 1);
    target.vel.z = dirZ * move.knockbackAir.forward * (move.downPush ?? 1);
    target.vel.y = move.knockbackAir.up * (move.downBlow ?? 1);
    target.grounded = false;
    target.juggleCount++;
    target.hitstopTimer = Math.max(target.hitstopTimer, stop);
    return finishHit(true);
  }

  // ioBaseCharApplyWoundedNew checks the previous wound only during CS_WOUNDED.
  // STAND_KO falls on the next hit. Repeated M_BLOW also produces a fall.
  const previous = target.state === "KNEEL_FAINT" ? 6 :
    target.state === "FAINT" && target.woundType === 5 ? 5 :
    target.state === "HITSTUN" ? target.woundType : undefined;
  const kb = target.grounded ? move.knockbackGround : move.knockbackAir;
  const wound = resolveWound(previous, move, target, !!burning, kb.up);
  target.woundType = wound.type;
  const side = fromBehind ? "_bk" : "_fr";
  target.woundClip = undefined;
  const shouldLaunch = wound.state === "AIR_JUGGLE";
  if (shouldLaunch) {
    target.launchOwnerId = attackerId;
    target.impactSide = side === "_fr" ? "fr" : "bk";
    target.state = "AIR_JUGGLE";
    target.stateFrame = 0;
    target.hitstunTimer = move.hitstunFrames;
    // A strong-stiff arrow has zero ground lift. Finish an existing
    // standing KO at the victim's feet instead of applying the upright shove.
    target.vel.x = wound.collapse ? 0 : dirX * kb.forward;
    target.vel.z = wound.collapse ? 0 : dirZ * kb.forward;
    target.vel.y = origin.liftSpeed(target.vel.y, kb.up, Number(!!move.groundBounce),
      Number(wound.collapse), Number(!!savage && !target.grounded), target.juggleCount,
      LS_COMMON.forceCarry, LS_COMMON.floatingDecay, JUGGLE_MIN_UP_SCALE, JUGGLE_UP_DECAY_PER_HIT);
    if (move.groundBounce) target.bouncedInJuggle = false;
    target.grounded = false;
    target.juggleCount++;
  } else if (wound.state === "FAINT" || wound.state === "KNEEL_FAINT") {
    if (wound.airStun) {
      target.vel.y = Math.min(0, target.vel.y);
      target.hitstunTimer = target.juggleCount = 0;
      target.bouncedInJuggle = target.wallBouncedInCombo = false;
    }
    target.burn = undefined;
    target.state = wound.state;
    target.stateFrame = 0;
    if (move.stunFrames && move.contactTrack) target.woundClip = "effect_" + move.contactTrack.replace(".jump_skill_", ".skill_");
    if (target.woundType === 5) target.woundClip = "stand" + side;
    if (target.woundType === 6) target.woundClip = "kneel" + side;
    target.faintTimer = move.stunFrames ?? (target.woundType === 5 ? ticks(LS_COMMON.standMs)
      : target.woundType === 6 ? ticks(LS_COMMON.kneelMs) : FAINT_DURATION_FRAMES);
    target.vel.x = dirX * move.knockbackGround.forward * 0.65;
    target.vel.z = dirZ * move.knockbackGround.forward * 0.65;
    if (move.pull && attacker) {
      const gap = Math.hypot(target.pos.x - attacker.pos.x, target.pos.z - attacker.pos.z);
      const pull = Math.max(0, gap - 1.35);
      if (gap > 0) {
        target.pos.x -= (target.pos.x - attacker.pos.x) / gap * pull;
        target.pos.z -= (target.pos.z - attacker.pos.z) / gap * pull;
      }
      target.vel.x = target.vel.z = 0;
    }
    world.events.push({ type: "faint", tick: world.tick, targetId: target.id, pos: hitPos });
  } else {
    target.state = "HITSTUN";
    target.stateFrame = 0;
    target.woundClip = move.reactionClip && move.reactionClip + side;
    target.hitstunTimer = move.hitstunFrames;
    target.guardFromFrame = origin.guardFrame(move.hitstunFrames, move.guardRate ?? 1);
    target.vel.x = dirX * move.knockbackGround.forward;
    target.vel.z = dirZ * move.knockbackGround.forward;
  }

  const floating = move.contactTrack === "cyber_medic.skill_armor" ? LS_BUFFS["005_NonGravity_Stun"] :
    move.contactTrack === "smile_joker.skill_trinket" ? LS_BUFFS["021_FlyBalloon_State"] :
    move.contactTrack === "desert_blader.skill_trinket" ? LS_BUFFS["028b_AS_State"] : undefined;
  target.buffs.float = floating ? ticks(floating.duration) : 0;
  if (floating) {
    target.vel.y = floating.float;
    target.floatGravity = floating.floatGravity / 100;
  }
  if (move.contactTrack === "desert_blader.skill_helm") {
    target.vel.x = dirX * LS_BUFFS["028b_AD_Push"].force;
    target.vel.z = dirZ * LS_BUFFS["028b_AD_Push"].force;
  }
  target.hitstopTimer = Math.max(target.hitstopTimer, stop);

  finishHit(shouldLaunch);
}

// ioWeapon::IsAlreadyCollisioned starts a separate cooldown at each
// actual contact. Late arrivals cannot reset an earlier victim's timer.
function rememberContact(attacker: PlayerState, key: string, move: AttackMoveDef, tick: number) {
  attacker.hitTargets.push(key);
  if (move.moveAttack?.refreshTicks) {
    (attacker.nextContact ??= {})[key] = tick + move.moveAttack.refreshTicks;
  }
}

export function resolveMeleeHitsAndSpawns(world: WorldState): void {
  for (const attacker of world.players) {
    if (attacker.state === "KO" || attacker.state === "DROP_OUT") continue;
    if (attacker.bombTicks === 0) {
      attacker.bombTicks = undefined;
      if (attacker.equippedGear.weapon && weaponHero(attacker) === "captain_hook") {
        const blast = getHero("captain_hook").holdAttack;
        const radius = LS_ATTRIBUTES[206].radius;
        const pos = { ...attacker.pos };
        world.events.push({ type: "ground_impact", tick: world.tick, playerId: attacker.id, pos, radius, moveId: blast.id });
        for (const victim of world.players) {
          if (victim !== attacker && victim.team === attacker.team) continue;
          if (Math.hypot(victim.pos.x - pos.x, victim.pos.y - pos.y, victim.pos.z - pos.z) > radius + fighterHurtbox(victim).radius) continue;
          applyAttackHit(world, victim === attacker ? null : attacker, attacker.id, victim, blast, pos, attacker.facing);
        }
      }
    }
    if (!attacker.activeMoveId) continue;

    let base = findMoveDef(weaponHero(attacker), attacker.activeMoveId);
    if (!base || !isMoveHitboxActive(base, attacker.stateFrame)) continue;

    // ObjectItemSkill equips at the start of the loop. Only a later D
    // reaches the throw marker, with the item's own damage and fuse.
    if (base.contactTrack === "captain_hook.skill_armor" || base.contactTrack === "captain_hook.jump_skill_armor") {
      attacker.superBomb = true;
      continue;
    }
    const throwing = base.contactTrack === "captain_hook.release" || base.contactTrack === "captain_hook.jump_hold";
    if (throwing) {
      if (!holdingBomb(attacker) || attacker.projectileSpawned) continue;
      if (attacker.superBomb) {
        const skill = getSkill(getHero("captain_hook").defaultSkills.armor);
        base = base.contactTrack === "captain_hook.jump_hold" ? skill.airMove! : skill.move;
      }
      attacker.superBomb = attacker.bombTicks = undefined;
    }

    // Snapshot offensive modifiers on release so a later swap cannot change a flying arrow.
    const gather = base.contactTrack === "grand_templar.release" ? attacker.chargePower : 0;
    const hammer = LS_HEROES.grand_templar;
    const index = base.hitWindows?.findIndex(([start, end]) => attacker.stateFrame >= start && attacker.stateFrame <= end) ?? 0;
    const contact = base.contacts?.[index];
    let move = contact ? { ...base, ...contact, contactIndex: index } : base;
    const force = (1 + gather * (hammer.gatherForce - 1)) *
      (attacker.buffs.power ? LS_BUFFS["025_Concentration_State"].push : 1);
    if (force !== 1) {
      const scale = (k: { forward: number; up: number }) => ({ forward: k.forward * force, up: k.up * force });
      move = { ...move, knockbackGround: scale(move.knockbackGround), knockbackAir: scale(move.knockbackAir) };
    }
    // Keep opponents close until the last strike of a launching combo.
    const lastHit = move.contactTrack === "ice_mage.skill_weapon" ? undefined : move.hitWindows?.at(-1)?.[0];
    if (lastHit && attacker.stateFrame < lastHit) {
      // A later kick can carry a bounce. Never apply that reaction on an earlier contact.
      move = { ...move, groundBounce: false, reboundSpeed: undefined, reboundPush: undefined, reboundGravity: undefined };
    }
    if (lastHit && attacker.stateFrame < lastHit && !move.spawnProjectile && (move.launches || move.causesFaint)) {
      move = { ...move, launches: false, causesFaint: false, knockbackGround: { forward: 1.5, up: 0 } };
    }
    if (index === 1 && move.followUp) move = { ...move, spawnProjectile: move.followUp };
    const sight = move.spawnProjectile?.speed && attacker.equippedGear.helm &&
      getSkill(attacker.equippedGear.helm).source === "ExtraSight";
    const damage = origin.weaponDamage(move.damage, gather, hammer.gatherDamage,
      attacker.buffs.fireResist ? LS_BUFFS["004MB_AS_Power_Own"].attack : 1,
      attacker.buffs.giant ? LS_BUFFS["006_Gaint_Power"].attack : 1,
      sight ? LS_BUFFS["018MB_AD_Power"].attack : 1);
    if (damage !== move.damage) move = { ...move, damage };
    if (move.contactTrack === "ice_mage.skill_weapon" && attacker.spellTarget) {
      if (attacker.projectileSpawned) continue;
      attacker.projectileSpawned = true;
      const storm = LS_GEAR.Blizzard;
      // Deterministic disk sampling keeps prediction and the authoritative simulation in sync.
      const angle = index * Math.PI * (3 - Math.sqrt(5));
      const radius = storm.circleSize * Math.sqrt((index * 0.61803398875) % 1);
      const point = attacker.spellTarget;
      const speed = LS_ATTRIBUTES[905].speed;
      world.projectiles.push({
        id: world.nextProjectileId++, ownerId: attacker.id, team: attacker.team, moveId: move.id,
        pos: { x: point.x + radius * Math.cos(angle), y: point.y + storm.spawnHeight, z: point.z + radius * Math.sin(angle) },
        vel: { x: 0, y: -speed, z: 0 }, radius: 0.36, lifetime: Math.ceil(storm.spawnHeight / (speed * DT)) + 1,
        color: "#86e6ff", hitTargets: [], piercing: false, move,
      });
      continue;
    }
    const spec = move.spawnProjectile;
    if (spec) {
      if (attacker.projectileSpawned) continue;
      attacker.projectileSpawned = true;
      if (!throwing && !attacker.activeSkillSlot && (move.animClip.startsWith("release") || move.animClip.startsWith("atk_jump")) &&
          !spendRound(attacker)) continue;
      if (move.contactTrack === "crazy_miner.release") {
        const mines = world.projectiles.filter(p => p.ownerId === attacker.id && p.moveId === move.id);
        if (mines.length >= LS_HEROES.crazy_miner.mineCount)
          world.projectiles.splice(world.projectiles.indexOf(mines[0]), 1);
      }
      const count = spec.count ?? 1;
      const step = spec.angleStep ?? 0;
      const radial = count * step >= 2 * Math.PI;
      const target = !move.passThrough && !radial && !move.followUp && selectShotTarget(attacker, world.players, move);
      const airShot = move.animClip === "jump_hold" || move.animClip.startsWith("atk_jump");
      let aimSlope = 0;
      if (target) {
        const dx = target.pos.x - attacker.pos.x;
        const dz = target.pos.z - attacker.pos.z;
        if (!move.tracking) attacker.facing = yawFromDir(dx, dz);
        const dy = target.pos.y - attacker.pos.y;
        if (!spec.lifts) {
          const slope = dy / Math.max(0.05, Math.hypot(dx, dz));
          aimSlope = airShot ? slope : Math.max(-SHOT_ASSIST_MAX_SLOPE, Math.min(SHOT_ASSIST_MAX_SLOPE, slope));
        }
      }

      const volleyId = count > 1 ? world.nextProjectileId : undefined;
      for (let i = 0; i < count; i++) {
        const shot = count > 1 ? i : index;
        const pitch = spec.pitches?.[shot];
        const slope = pitch && aimSlope <= 0 ? -Math.tan(pitch) : aimSlope;
        const speed = (spec.speeds?.[shot] ?? spec.speed) / Math.hypot(1, slope);
        const yaw = attacker.facing + (spec.angles?.[shot] ?? (radial ? i : i - (count - 1) / 2) * step);
        // Rotate the release offset with the bow so steep shots start near the hands.
        const offset = airShot
          ? { ...spec.spawnOffset, z: spec.spawnOffset.z / Math.hypot(1, slope) } : spec.spawnOffset;
        const spawnPos = localToWorldOffset(attacker.pos, yaw, offset);
        spawnPos.y += offset.z * slope;
        const fwd = forwardFromYaw(yaw);
        world.projectiles.push({
          id: world.nextProjectileId++, volleyId,
          ownerId: attacker.id, team: attacker.team, moveId: move.id,
          pos: spawnPos,
          vel: { x: fwd.x * speed, y: spec.lifts?.[shot] ?? slope * speed, z: fwd.z * speed },
          gravity: spec.bombTrigger ? LS_COMMON.mapGravity : spec.lifts ? GRAVITY : undefined,
          collisionDelay: spec.collisionDelay,
          radius: spec.radius, lifetime: spec.lifetimeFrames, piercing: spec.piercing,
          color: spec.color, hitTargets: [], move: count > 1 ? volleyMove(move, shot) : move,
        });
      }
      continue;
    }

    if (attacker.nextContact) {
      const times = attacker.nextContact;
      attacker.hitTargets = attacker.hitTargets.filter(key => world.tick < times[key]);
    }
    move = scaleMelee(attacker, move);
    const boxes = contactBoxes(attacker, move, fighterScale(attacker));
    const hitboxCenter = attackCenter(attacker, move);
    for (const obj of world.projectiles) {
      if (!obj.structure || !obj.durability || attacker.team === obj.team) continue;
      const key = "building:" + obj.id;
      if (attacker.hitTargets.includes(key)) continue;
      const contact = boxes ? boxes.some(b => touchesFighter(b, obj.pos, obj.radius, 1.25)) :
        sphereIntersectsCylinder(hitboxCenter, move.hitbox.size.x, obj.pos, obj.radius, 1.25);
      if (contact) {
        rememberContact(attacker, key, move, world.tick);
        obj.durability = Math.max(0, obj.durability - move.damage);
      }
    }
    if (move.groundTarget && !attacker.projectileSpawned && attacker.spellTarget) {
      attacker.projectileSpawned = true;
      world.events.push({ type: "ground_impact", tick: world.tick, playerId: attacker.id,
        pos: { ...attacker.spellTarget }, radius: move.hitbox.size.x });
    }

    for (const target of world.players) {
      if (target.id === attacker.id) continue;
      const isAllyRescue =
        world.mode === "prisoner" &&
        target.team === attacker.team &&
        target.state === "PRISONER" &&
        target.prisonerTimer <= 0;
      if (target.team === attacker.team && !isAllyRescue) continue;
      if (target.state === "KO" || target.state === "DROP_OUT") continue;
      if (attacker.hitTargets.includes(target.id)) continue;
      if (move.warCry && !canReceiveWarCry(target)) continue;

      const hurtbox = fighterHurtbox(target);
      const contact = boxes?.find(box => touchesFighter(box, target.pos, hurtbox.radius, hurtbox.height));
      // The horn covers the full column above and below its 360-degree radius.
      const hit = move.warCry
        ? Math.hypot(hitboxCenter.x - target.pos.x, hitboxCenter.z - target.pos.z) <= move.hitbox.size.x
        : boxes ? !!contact
        : move.hitbox.type === "sphere"
          ? sphereIntersectsCylinder(
              hitboxCenter,
              move.hitbox.size.x,
              target.pos,
              hurtbox.radius,
              hurtbox.height
            )
          : orientedBoxIntersectsCylinder(
              hitboxCenter,
              move.hitbox.size,
              attacker.facing,
              target.pos,
              hurtbox.radius,
              hurtbox.height
            );

      if (hit) {
        rememberContact(attacker, target.id, move, world.tick);
        if (isAllyRescue) {
          rescuePrisoner(world, target, attacker.id);
        } else {
          applyAttackHit(
            world,
            attacker,
            attacker.id,
            target,
            move,
            move.groundTarget ? hitboxCenter : attacker.pos,
            attacker.facing,
            contact && impactPoint(contact, target.pos, hurtbox.height)
          );
        }
      }
    }
  }
}

export function resolveProjectiles(world: WorldState): void {
  const arena = getArena(world.arenaId);
  const survivors: ProjectileState[] = [];
  const structures = world.projectiles.filter(p => p.structure && p.durability);
  for (const obj of structures) {
    // Structures share the projectile snapshot and owner cleanup, but have their own collision.
    for (const p of world.players) {
      if (p.pos.y > obj.pos.y + 1.2 || p.pos.y < obj.pos.y - 1 || ["KO", "DROP_OUT"].includes(p.state)) continue;
      const dx = p.pos.x - obj.pos.x, dz = p.pos.z - obj.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0 && dist < 1) {
        p.pos.x += dx * (1 - dist) / dist;
        p.pos.z += dz * (1 - dist) / dist;
      }
    }
    if (obj.structure !== "Canon") continue;
    const cannon = LS_GEAR.Canon.structure;
    const age = ticks(cannon.duration) - obj.lifetime;
    if (!cannon.shots.some(ms => ticks(ms) === age)) continue;
    const spec = obj.move.spawnProjectile!;
    const fwd = forwardFromYaw(obj.facing!);
    world.projectiles.push({
      id: world.nextProjectileId++, ownerId: obj.ownerId, team: obj.team, moveId: obj.moveId, move: obj.move,
      pos: { x: obj.pos.x + fwd.x * 0.15, y: obj.pos.y + 1, z: obj.pos.z + fwd.z * 0.15 },
      vel: { x: fwd.x * spec.speed, y: spec.lifts![0], z: fwd.z * spec.speed },
      lifetime: spec.lifetimeFrames, collisionDelay: spec.collisionDelay, gravity: GRAVITY,
      radius: spec.radius, color: spec.color, piercing: false, hitTargets: [],
    });
  }
  for (const proj of world.projectiles) {
    if (proj.structure) {
      if (proj.durability && (proj.structure === "Barricade" || --proj.lifetime > 0)) survivors.push(proj);
      continue;
    }
    if (proj.move.contactTrack === "justice_defender.release_max" && proj.lifetime <= ticks(LS_ATTRIBUTES[1325].returnMs)) {
      const owner = world.players.find(p => p.id === proj.ownerId);
      if (!owner) continue;
      const dx = owner.pos.x - proj.pos.x, dz = owner.pos.z - proj.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.45) continue;
      if (proj.lifetime === ticks(LS_ATTRIBUTES[1325].returnMs)) proj.hitTargets = [];
      proj.vel.x = dx / distance * LS_ATTRIBUTES[1325].speed;
      proj.vel.z = dz / distance * LS_ATTRIBUTES[1325].speed;
    }
    const spec = proj.move.spawnProjectile;
    const bomb = spec?.bombTrigger;
    // Both Hook bomb classes translate before applying room gravity.
    const gravity = proj.gravity ?? 0;
    const previousY = proj.pos.y;
    const i = origin.integrate(proj.pos.x, proj.pos.y, proj.pos.z, proj.vel.x, proj.vel.y,
      proj.vel.z, DT, 0, 0, bomb ? 0 : gravity) / 8;
    proj.pos.x = doubles[i];
    proj.pos.y = doubles[i + 1];
    proj.pos.z = doubles[i + 2];
    proj.vel.y = doubles[i + 3] - (bomb ? gravity * DT : 0);
    proj.lifetime--;

    if (!bomb && proj.lifetime <= 0) continue;
    let detonated = false;
    if (bomb) {
      const floor = floorAt(arena, proj.pos.x, proj.pos.z, Math.max(previousY, proj.pos.y) + 0.001);
      const landed = floor !== null && proj.pos.y <= floor;
      if (landed) {
        proj.pos.y = floor;
        proj.vel.x = proj.vel.y = proj.vel.z = 0;
        proj.gravity = undefined;
      }
      // Bomb Shower bursts on landing. Thrown bombs can rest on the floor
      // until throw_explosion_duration. Their blast radius is not a flying hitbox.
      if (proj.collisionDelay) proj.collisionDelay--;
      if (proj.lifetime > 0 && !(bomb === "landing" && landed && !proj.collisionDelay)) {
        survivors.push(proj);
        continue;
      }
      detonated = true;
      world.events.push({ type: "ground_impact", moveId: proj.moveId, tick: world.tick,
        playerId: proj.ownerId, pos: { ...proj.pos }, radius: proj.radius });
    } else if (spec?.terrainGap !== undefined) {
      // Shock Wave travels on the floor and cannot bridge a void or tall step.
      const offset = spec.spawnOffset.y;
      const prev = proj.pos.y - offset;
      const gap = spec.terrainGap;
      const ground = floorAt(arena, proj.pos.x, proj.pos.z, prev + gap);
      if (ground === null || Math.abs(ground - prev) > gap) continue;
      proj.pos.y = ground + offset;
    } else if (arena.id === "cube_agora" || proj.gravity || proj.move.spawnProjectile?.pitches) {
      const floor = floorAt(arena, proj.pos.x, proj.pos.z);
      if (floor !== null && proj.pos.y < floor) {
        if (spec?.explosive) {
          proj.pos.y = floor;
          proj.vel = { x: 0, y: 0, z: 0 };
          proj.gravity = undefined;
          if (proj.collisionDelay) {
            proj.collisionDelay--;
            survivors.push(proj);
            continue;
          }
          detonated = true;
        }
        if (detonated || proj.gravity || spec?.pitches) world.events.push({ type: "ground_impact", moveId: proj.moveId, tick: world.tick,
          playerId: proj.ownerId, pos: { ...proj.pos, y: floor }, radius: proj.radius });
        if (!detonated) continue;
      }
    }
    if (proj.collisionDelay) {
      proj.collisionDelay--;
      survivors.push(proj);
      continue;
    }

    const obstacle = structures.find(obj => obj.durability && obj.team !== proj.team &&
      proj.pos.y >= obj.pos.y && proj.pos.y <= obj.pos.y + 1.25 &&
      Math.hypot(proj.pos.x - obj.pos.x, proj.pos.z - obj.pos.z) <= obj.radius + Math.min(0.3, proj.radius));
    if (obstacle) {
      obstacle.durability = Math.max(0, obstacle.durability! - proj.move.damage);
      if (!bomb) continue;
    }
    let consumed = detonated;
    const owner = world.players.find((p) => p.id === proj.ownerId) ?? null;
    const yaw = Math.atan2(proj.vel.x, proj.vel.z);

    for (const target of world.players) {
      const isAllyRescue =
        world.mode === "prisoner" &&
        target.team === proj.team &&
        target.id !== proj.ownerId &&
        target.state === "PRISONER" &&
        target.prisonerTimer <= 0;
      if (target.team === proj.team && !isAllyRescue) continue;
      if (target.state === "KO" || target.state === "DROP_OUT") continue;
      if (target.state === "KNOCKDOWN" && !proj.move.canHitGrounded) continue;
      if (proj.hitTargets.includes(target.id)) continue;

      const hurtbox = fighterHurtbox(target);
      if (
        sphereIntersectsCylinder(
          proj.pos,
          proj.radius,
          target.pos,
          hurtbox.radius,
          hurtbox.height
        )
      ) {
        // One hit per target per fan. Sequential shots have separate hit lists.
        if (proj.volleyId === undefined) proj.hitTargets.push(target.id);
        else {
          for (const sibling of world.projectiles) {
            if (sibling.volleyId === proj.volleyId) sibling.hitTargets.push(target.id);
          }
        }
        if (isAllyRescue) {
          rescuePrisoner(world, target, proj.ownerId);
        } else {
          applyAttackHit(world, owner, proj.ownerId, target, proj.move, proj.pos, yaw);
        }
        if (!proj.piercing && !detonated) {
          consumed = true;
          break;
        }
      }
    }

    if (!consumed) {
      survivors.push(proj);
    }
  }
  world.projectiles = survivors;
}

export function nearestPickup(world: WorldState, p: PlayerState): DroppedGear | undefined {
  if (holdingBomb(p) || !p.grounded || (p.state !== "IDLE" && p.state !== "RUN")) return;
  const arena = getArena(world.arenaId);
  const box = fighterHurtbox(p);
  let best: DroppedGear | undefined;
  let distance = Infinity;
  for (const gear of world.droppedGears) {
    if (gear.pickupLockTimer > 0 || gear.despawnTimer <= 0) continue;
    const ground = floorAt(arena, gear.pos.x, gear.pos.z, gear.pos.y + 0.1, 0.15);
    if (ground === null || ground > p.pos.y + box.height * 0.5 || gear.pos.y > ground + 0.9) continue;
    const dx = gear.pos.x - p.pos.x, dz = gear.pos.z - p.pos.z;
    const dy = gear.pos.y - p.pos.y - 0.35;
    const d = Math.hypot(dx, dz, dy);
    if (d <= GEAR_PICKUP_RADIUS + box.radius && d < distance) {
      distance = d;
      best = gear;
    }
  }
  return best;
}

// ioPlayStage::OnPickItem replaces the occupied slot and returns the old
// item to the field with its own gauge. Resolve once, in player order.
export function equipPickup(world: WorldState, p: PlayerState, gear: DroppedGear): void {
  const index = world.droppedGears.indexOf(gear);
  if (index < 0) return;
  world.droppedGears.splice(index, 1);
  const slot = gear.slot;
  if (p.equippedGear[slot]) dropOneGear(world, p, slot);
  p.equippedGear[slot] = gear.skillId;
  p.skillGauges[slot] = world.mode === "training" && world.unlimitedSkillsFor === p.id
    ? 100 : gear.gauge ?? 100;
  syncSkillCooldownsFromGauges(p);
  syncActiveHeroToSlot(p);
  clearMoveState(p);
  p.nextBasic = undefined;
  p.state = "PICK_ITEM";
  p.stateFrame = 0;
  p.vel.x = p.vel.z = 0;
  p.bufferedButtons = 0;
  world.events.push({
    type: "gear_pickup", tick: world.tick, playerId: p.id, slot,
    skillId: gear.skillId, stolen: gear.ownerId !== p.id, pos: { ...p.pos },
  });
}

export function resolveDroppedGears(world: WorldState): void {
  const arena = getArena(world.arenaId);
  const kept = [];

  for (const gear of world.droppedGears) {
    gear.despawnTimer--;
    if (gear.despawnTimer <= 0) continue;
    if (gear.pickupLockTimer > 0) gear.pickupLockTimer--;

    const prevY = gear.pos.y;
    const i = origin.integrate(gear.pos.x, prevY, gear.pos.z, gear.vel.x, gear.vel.y,
      gear.vel.z, DT, 0, 0, GRAVITY * 0.85) / 8;
    gear.pos.x = doubles[i];
    gear.pos.y = doubles[i + 1];
    gear.pos.z = doubles[i + 2];
    gear.vel.y = doubles[i + 3];

    const ground = floorAt(arena, gear.pos.x, gear.pos.z, prevY - 0.1, 0.15);
    if (ground !== null && gear.pos.y <= ground + 0.35 && gear.vel.y < 0) {
      gear.pos.y = ground + 0.35;
      gear.vel.y = Math.abs(gear.vel.y) > 1.8 ? -gear.vel.y * 0.45 : 0;
      gear.vel.x *= 0.6;
      gear.vel.z *= 0.6;
    }

    if (gear.pos.y < arena.dropZoneY) continue;

    kept.push(gear);
  }

  world.droppedGears = kept;
}

function crossingDuringAttack(player: PlayerState): boolean {
  if (!player.activeMoveId) return false;
  if (player.state === "SKILL_CAST") {
    const skip = findMoveDef(weaponHero(player), player.activeMoveId)?.moveAttack?.skip;
    return !!skip && player.stateFrame >= skip[0] && player.stateFrame < skip[1];
  }
  if (player.activeMoveId === "captain_hook_atk_dash") {
    const dash = LS_MOVES["captain_hook.atk_dash"];
    return player.stateFrame >= ticks(dash.skipStart * dash.rate) && player.stateFrame < ticks(dash.skipEnd * dash.rate);
  }
  if (player.activeMoveId === "desert_blader_release") {
    const attack = getHero("desert_blader").holdAttack;
    return player.stateFrame >= (attack.selfImpulse?.frame ?? 0) &&
      player.stateFrame < attack.startupFrames + attack.activeFrames;
  }
  if (player.state !== "GUARD_COUNTER") return false;
  const move = findMoveDef(weaponHero(player), player.activeMoveId);
  return !!move?.passThrough && player.stateFrame >= (move.selfImpulse?.frame ?? 0) &&
    player.stateFrame < move.startupFrames;
}

export function separateOverlappingPlayers(world: WorldState): void {
  const count = world.players.length;
  for (let i = 0; i < count; i++) {
    const a = world.players[i];
    if (a.state === "KO" || a.state === "DROP_OUT") continue;
    for (let j = i + 1; j < count; j++) {
      const b = world.players[j];
      if (b.state === "KO" || b.state === "DROP_OUT") continue;
      if (a.team !== b.team && (crossingDuringAttack(a) || crossingDuringAttack(b))) continue;
      const offset = origin.separate(b.pos.x - a.pos.x, b.pos.y - a.pos.y, b.pos.z - a.pos.z,
        fighterHurtbox(a).radius + fighterHurtbox(b).radius);
      if (!offset) continue;
      const dx = doubles[offset / 8], dz = doubles[offset / 8 + 1];
      a.pos.x -= dx;
      a.pos.z -= dz;
      b.pos.x += dx;
      b.pos.z += dz;
    }
  }
}
