import { floorAt } from "../data/arenas/terrain.js";
import { magazine, tickMagazine } from "./ammo.js";
import { doubles, origin } from "./wasm/origin.js";
import { ticks } from "../data/attackTiming.js";
import { LS_COMMON, LS_HEROES, LS_BUFFS, LS_GEAR, LS_MOVES } from "../data/catalog/lsAttackCues.js";
import { getArena } from "../data/arenas/sky_platform.js";
import { getHero, holdingBomb, weaponHero, findMoveDef, fighterJumpCount, combatHero } from "../data/heroes/index.js";
import { getSkill, isSkillReady } from "../data/skills/index.js";
import {
  BTN_ATTACK,
  BTN_DASH,
  BTN_GUARD,
  BTN_JUMP,
  BTN_SKILL_A,
  BTN_SKILL_H,
  BTN_SKILL_T,
  BTN_SKILL_W,
  SWAP_BUTTONS,
  SWAP_INDEX_MASK,
  BTN_SWAP_NEXT,
  GEAR_SLOTS,
  type AttackMoveDef,
  type GearSlot,
  type HeroSlotState,
  type InputFrame,
  type PlayerState,
  type SimEvent,
  type WorldState,
} from "../types/index.js";
import {
  AIR_DASH_EXIT_SPEED_SCALE,
  AIR_DASH_FRAMES,
  DASH_COOLDOWN_FRAMES,
  DASH_DURATION_FRAMES,
  DT,
  GETUP_INVULN_FRAMES,
  GRAVITY,
  GROUND_STOP_FRICTION,
  GUARD_REGEN_PER_SEC,
  INPUT_BUFFER_FRAMES,
  KNOCKDOWN_FRAMES,
  PICKUP_FRAMES,
  MOVE_ACCEL_AIR,
  MOVE_ACCEL_GROUND,
  SHOT_ASSIST_MAX_SLOPE,
  SHOT_ASSIST_MIN_DOT,
  SHOT_ASSIST_RANGE,
  SWAP_ANIM_FRAMES,
  SWAP_COOLDOWN_FRAMES,
  SWAP_INVULN_FRAMES,
  TARGET_ASSIST_RANGE,
  TICK_RATE,
  WAKEUP_ROLL_SPEED,
} from "./constants.js";
import { applyBuff, blink, CHARGE_PROFILE, emptyBuffs, spellPoint, teleportPoint } from "./techniques.js";
import { activeFlight, boosters, applyFriction, forwardFromYaw, normalizeMoveInput, yawFromDir } from "./physics.js";

const SKILL_BUTTON_MAP: Array<{ bit: number; slot: GearSlot }> = [
  { bit: BTN_SKILL_W, slot: "weapon" },
  { bit: BTN_SKILL_A, slot: "armor" },
  { bit: BTN_SKILL_H, slot: "helm" },
  { bit: BTN_SKILL_T, slot: "trinket" },
];

export function syncActiveHeroToSlot(player: PlayerState): void {
  const slot = player.roster[player.activeHeroIndex];
  if (!slot) return;
  slot.hp = player.hp;
  slot.guard = player.guard;
  slot.alive = player.hp > 0;
  slot.equippedGear = { ...player.equippedGear };
  slot.skillGauges = { ...player.skillGauges };
}

export function restoreHeroSlot(slot: HeroSlotState): void {
  slot.ammo = slot.reloadTicks = slot.ammoWeapon = undefined;
  slot.hp = slot.maxHp;
  slot.guard = slot.maxGuard;
  slot.alive = true;
  slot.equippedGear = { ...slot.defaultGear };
  slot.skillGauges = { weapon: 100, armor: 100, helm: 100, trinket: 100 };
}

// A respawn resets the fighter's actions, not the player's match stats, network
// sequence or other hero slots. The caller supplies the spawn position.
export function resetFighter(p: PlayerState, slotIndex: number): void {
  clearMoveState(p);
  p.state = "IDLE";
  p.stateFrame = 0;
  p.vel = { x: 0, y: 0, z: 0 };
  p.grounded = true;
  p.hitstunTimer = p.hitstopTimer = p.faintTimer = p.knockdownTimer = 0;
  p.guardBreakTimer = p.guardRegenDelay = p.blockCounterWindow = 0;
  p.invulnTimer = p.superArmorTimer = p.prisonerTimer = p.dropOutTimer = 0;
  p.dashTimer = p.dashCooldown = p.swapCooldown = 0;
  p.pendingSwapIndex = null;
  p.bufferedButtons = p.bufferTimer = p.attackHoldTicks = 0;
  p.comboCounter = p.comboResetTimer = p.comboIndex = p.juggleCount = 0;
  p.bouncedInJuggle = p.wallBouncedInCombo = false;
  p.nextBasic = p.woundClip = p.lastJumpPad = undefined;
  p.airAttackUsed = p.fastGetup = p.secondJump = undefined;
  p.reboundVelocity = p.reboundSpeed = p.reboundGravity = undefined;
  applySlotToActiveHero(p, slotIndex);
}

export function applySlotToActiveHero(player: PlayerState, slotIndex: number): void {
  const slot = player.roster[slotIndex];
  if (!slot) return;
  player.useRoomGravity = player.fighting = player.axeBounceUntil = undefined;
  player.flightBoostTicks = player.flightLowTicks = undefined;
  player.bombEquipMoving = player.superBomb = undefined;
  player.bombTicks = player.curseTicks = player.flightSource = player.forcedYaw = undefined;
  player.buffs = emptyBuffs();
  player.burn = undefined;
  player.burnLastSide = player.burnLastFrame = undefined;
  player.impactFloor = player.impactSide = player.warCryUntil = undefined;
  player.guardFromFrame = player.woundType = player.launchOwnerId = undefined;
  player.activeHeroIndex = slotIndex;
  player.heroId = slot.heroId;
  player.hp = slot.hp;
  player.maxHp = slot.maxHp;
  player.guard = slot.guard;
  player.maxGuard = slot.maxGuard;
  player.equippedGear = { ...slot.equippedGear };
  player.skillGauges = { ...slot.skillGauges };
  const maxJumps = fighterJumpCount(player);
  player.jumpsRemaining = player.grounded
    ? maxJumps
    : Math.min(player.jumpsRemaining, Math.max(0, maxJumps - 1));
  syncSkillCooldownsFromGauges(player);
}

export function syncSkillCooldownsFromGauges(player: PlayerState): void {
  for (const slot of GEAR_SLOTS) {
    const skillId = player.equippedGear[slot];
    if (!skillId) {
      player.skillCooldowns[slot] = 0;
      continue;
    }
    const skill = getSkill(skillId);
    player.skillCooldowns[slot] = origin.cooldown(player.skillGauges[slot], skill.costPct, skill.cooldownSec * TICK_RATE);
  }
}


export function findNextAliveHeroIndex(player: PlayerState, fromIndex: number): number | null {
  const count = player.roster.length;
  for (let i = 1; i < count; i++) {
    const idx = (fromIndex + i) % count;
    if (player.roster[idx] && player.roster[idx].alive && player.roster[idx].hp > 0) {
      return idx;
    }
  }
  return null;
}

function getRequestedSwapIndex(player: PlayerState, buttons: number): number | null {
  const slot = (buttons & SWAP_INDEX_MASK) >>> 18;
  if (slot) return slot - 1;
  const index = SWAP_BUTTONS.findIndex(bit => buttons & bit);
  if (index >= 0) return index;
  if (buttons & BTN_SWAP_NEXT) {
    return findNextAliveHeroIndex(player, player.activeHeroIndex);
  }
  return null;
}

function getSkillPress(buttons: number): GearSlot | null {
  for (const entry of SKILL_BUTTON_MAP) {
    if (buttons & entry.bit) return entry.slot;
  }
  return null;
}

function consumeBufferBit(player: PlayerState, bit: number): void {
  player.bufferedButtons &= ~bit;
}

export function clearMoveState(player: PlayerState): void {
  player.bombEquipMoving = undefined;
  player.highJumpReady = player.airGuard = undefined;
  player.airLift = player.jumpReserved = player.landingClip = undefined;
  player.trackedOpponent = undefined;
  player.reservedAttack = undefined;
  player.bowJumpReady = player.bowLift = player.bowPitch = undefined;
  player.chargePower = 0;
  player.spellTarget = null;
  player.teleportWait = undefined;
  player.activeMoveId = null;
  player.activeSkillSlot = null;
  player.hitTargets = [];
  player.nextContact = undefined;
  player.projectileSpawned = false;
}

function findNearestOpponent(world: WorldState, self: PlayerState, eligible?: (p: PlayerState) => boolean): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDist = Infinity;
  for (const p of world.players) {
    if (
      p.id === self.id ||
      p.team === self.team || p.buffs.cloak ||
      p.state === "KO" ||
      p.state === "DROP_OUT" ||
      p.state === "PRISONER" ||
      (eligible && !eligible(p))
    ) {
      continue;
    }
    const d = Math.hypot(p.pos.x - self.pos.x, p.pos.z - self.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

// Shared by the targeting indicator and the simulation. Once fired, shots
// keep their velocity so a sidestep or jump can still dodge them.
export function selectShotTarget(
  shooter: PlayerState,
  candidates: readonly PlayerState[],
  move: AttackMoveDef
): PlayerState | null {
  const spec = move.spawnProjectile;
  if (!spec) return null;
  // At fire_s keep the heading chosen by the skill. In particular the
  // second and third bullets cannot acquire another target after tracking_e.
  if (move.tracking) {
    const lock = shooter.trackedOpponent;
    return candidates.find(target => target.id === lock?.id && !target.buffs.cloak &&
      target.state !== "KO" && target.state !== "DROP_OUT" && target.state !== "PRISONER" &&
      (target.state !== "KNOCKDOWN" || move.tracking?.down)) ?? null;
  }
  const forward = forwardFromYaw(shooter.facing);
  const data = LS_HEROES[weaponHero(shooter)];
  const airShot = move.animClip === "atk_jump" || move.animClip === "jump_hold";
  const bow = data.dashType === "ROLLING_AIM" && (airShot || move.animClip.startsWith("release")) ? data : null;
  const sight = shooter.equippedGear.helm && getSkill(shooter.equippedGear.helm).source === "ExtraSight" ? 1.35 : 1;
  const minDot = bow ? Math.cos(bow.aimAngle * Math.PI / 360) : SHOT_ASSIST_MIN_DOT;
  const travel = spec.speed * (spec.lifetimeFrames * sight - 1) * DT;
  let best: PlayerState | null = null;
  let bestScore = Infinity;
  for (const target of candidates) {
    if (target.buffs.cloak || target.team === shooter.team || target.state === "KO" ||
        target.state === "DROP_OUT" || target.state === "PRISONER" ||
        (target.state === "KNOCKDOWN" && !move.canHitGrounded)) continue;
    const score = origin.shotScore(target.pos.x - shooter.pos.x, target.pos.y - shooter.pos.y,
      target.pos.z - shooter.pos.z, forward.x, forward.z, (bow?.aimRange ?? SHOT_ASSIST_RANGE) * sight,
      minDot, spec.spawnOffset.z, travel, Number(airShot), SHOT_ASSIST_MAX_SLOPE);
    if (score >= 0 && score < bestScore) {
      bestScore = score;
      best = target;
    }
  }
  return best;
}

// TrackingAutoTarget narrows the angle with squared 3D distance. Keep the
// original facing as the basis so a sidestep can leave the cone before contact.
function trackSwing(world: WorldState, player: PlayerState, tracking: NonNullable<AttackMoveDef["tracking"]>) {
  const lock = player.trackedOpponent;
  const basis = lock?.basis ?? player.facing;
  const forward = forwardFromYaw(basis);
  const target = findNearestOpponent(world, player, other => {
    if ((lock && other.id !== lock.id) || (!tracking.down && other.state === "KNOCKDOWN")) return false;
    const dx = other.pos.x - player.pos.x, dz = other.pos.z - player.pos.z;
    const ratio = (dx*dx + dz*dz + (other.pos.y - player.pos.y)**2) / tracking.range**2;
    const halfAngle = (tracking.near + (tracking.far - tracking.near) * ratio) * Math.PI / 360;
    const distance = Math.hypot(dx, dz);
    return ratio <= 1 && distance > 0.05 && dx*forward.x + dz*forward.z >= distance * Math.cos(halfAngle);
  });
  if (!target) return;
  player.trackedOpponent = lock ?? { id: target.id, basis };
  player.facing = yawFromDir(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
}

function applySoftTargetAssist(world: WorldState, player: PlayerState): void {
  const nearest = findNearestOpponent(world, player);
  if (!nearest) return;
  const dx = nearest.pos.x - player.pos.x;
  const dz = nearest.pos.z - player.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.05 && dist <= TARGET_ASSIST_RANGE) {
    player.facing = yawFromDir(dx, dz);
  }
}

export function startAttackMove(
  world: WorldState,
  player: PlayerState,
  moveId: string,
  state: PlayerState["state"],
  comboIndex: number,
  skillSlot: GearSlot | null = null,
  assistMelee = true
): void {
  const move = findMoveDef(weaponHero(player), moveId);
  if (!move) return;
  player.highJumpReady = undefined;
  player.trackedOpponent = undefined;
  if (move.tracking) {
    trackSwing(world, player, move.tracking);
  } else if (move.groundTarget) {
    player.spellTarget = spellPoint(world, player);
  } else if (move.spawnProjectile) {
    const target = selectShotTarget(player, world.players, move);
    if (target) player.facing = yawFromDir(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
  } else if (assistMelee && !move.moveAttack && move.activeFrames > 0) {
    // Desert Blader's armor swings and slides backwards in local space.
    applySoftTargetAssist(world, player);
    if (move.contactTrack?.endsWith("skill_armor") && move.contactTrack.startsWith("desert_blader.")) {
      player.facing += Math.PI;
    }
  }

  player.jumpReserved = undefined;
  player.airLift = undefined;
  if (move.liftFrames?.length) {
    // SetAirJump samples the remaining jump power once when the motion starts.
    const data = LS_HEROES[weaponHero(player)];
    const rate = Math.max(0, 1 - Math.abs(player.vel.y) / data.jump);
    if ("jumpLift" in data) player.airLift = data.jumpLift * (rate || 1);
  }
  player.state = state;
  player.stateFrame = 0;
  player.reservedAttack = undefined;
  player.activeMoveId = moveId;
  player.activeSkillSlot = skillSlot;
  player.comboIndex = comboIndex;
  player.moveHitId = world.nextMoveHitId++;
  player.hitTargets = [];
  player.nextContact = undefined;
  player.projectileSpawned = false;

  if (move.sprintSlide) {
    const forward = forwardFromYaw(player.facing);
    const speed = combatHero(player).dashSpeed;
    player.vel.x = forward.x * speed;
    player.vel.z = forward.z * speed;
  }
  if (move.selfImpulse && (move.selfImpulse.frame ?? 0) === 0) {
    const fwd = forwardFromYaw(player.facing);
    player.vel.x = fwd.x * move.selfImpulse.forward;
    player.vel.z = fwd.z * move.selfImpulse.forward;
    if (move.selfImpulse.up !== 0) {
      player.vel.y = move.selfImpulse.up;
      if (move.selfImpulse.up > 0) player.grounded = false;
    }
  }

  if (move.superArmorFrames && move.superArmorFrames[0] === 0) {
    player.superArmorTimer = Math.max(
      player.superArmorTimer,
      move.superArmorFrames[1] - move.superArmorFrames[0] + 1
    );
  }
}

function emitSwing(world: WorldState, player: PlayerState, moveId: string) {
  world.events.push({
    type: "swing",
    tick: world.tick,
    playerId: player.id,
    moveId,
    pos: { ...player.pos },
    facing: player.facing,
  });
}

function tryStartSkill(
  world: WorldState,
  player: PlayerState,
  slot: GearSlot,
  allowHitstun: boolean,
  direction: { x: number; z: number; mag: number }
): boolean {
  if (holdingBomb(player)) return false;
  const skillId = player.equippedGear[slot];
  if (!skillId) return false; // Gear is dropped!
  const skill = getSkill(skillId);
  if (!isSkillReady(skill, player.skillGauges[slot])) return false;
  if (!origin.canCast(Number(player.grounded), Number(player.state === "KNOCKDOWN"), Number(allowHitstun),
      Number(!!skill.canUseInAir), Number(!!skill.canUseWhileDown), Number(!!skill.canUseWhileHitstun),
      player.hp, skill.source === "LifeConvert" ? LS_BUFFS["020_LifeConvert_State"].hp : 0)) return false;
  const action = player.state === "KNOCKDOWN" && skill.downMove ? skill.downMove :
    !player.grounded && skill.airMove ? skill.airMove : skill.move;

  if (direction.mag && !player.spellTarget) player.facing = yawFromDir(direction.x, direction.z);
  const targeting = skill.teleport === "forward";
  if (!action.groundTarget) player.spellTarget = null;
  if (skill.protectWindup && action.preFrames) player.invulnTimer = Math.max(player.invulnTimer, action.preFrames);
  player.chargePower = 0;
  if (!targeting && (world.mode !== "training" || world.unlimitedSkillsFor !== player.id)) {
    player.skillGauges[slot] = origin.spendGauge(player.skillGauges[slot], skill.costPct);
  }
  syncSkillCooldownsFromGauges(player);

  if (skill.invulnFrames) {
    player.invulnTimer = Math.max(
      player.invulnTimer,
      skill.invulnFrames[1] - skill.invulnFrames[0] + 1
    );
  }
  if (skill.healAmount) {
    player.hp = Math.min(player.maxHp, player.hp + skill.healAmount);
  }
  if (skill.guardRestore) {
    player.guard = Math.min(player.maxGuard, player.guard + skill.guardRestore);
  }
  syncActiveHeroToSlot(player);

  player.hitstunTimer = 0;
  player.faintTimer = 0;
  player.burn = undefined;
  player.burnLastSide = player.burnLastFrame = undefined;
  player.bowJumpReady = player.bowLift = player.bowPitch = undefined;
  startAttackMove(world, player, action.id, "SKILL_CAST", 0, slot, direction.mag === 0);
  player.impactFloor = player.impactSide = undefined;
  if (action.airPunch || action.airSkillGravity) {
    // Cancel jump momentum before the ANI's extra_ani_jump marker.
    player.vel.x = player.vel.y = player.vel.z = 0;
  }
  if (skill.teleport) {
    player.vel.x = player.vel.z = 0;
    if (targeting) {
      player.teleportWait = 0;
      player.vel.y = 0;
      player.spellTarget = teleportPoint(world, player);
    }
  }

  world.events.push({
    type: "skill",
    tick: world.tick,
    playerId: player.id,
    slot,
    skillId: skill.id,
    pos: { ...player.pos },
    color: skill.color,
  });

  return true;
}

function endFlight(player: PlayerState) {
  player.buffs.flight = 0;
  player.flightSource = player.flightBoostTicks = player.flightLowTicks = undefined;
}

function restoreGauges(player: PlayerState, amount: number, exclude: GearSlot) {
  for (const slot of GEAR_SLOTS) {
    const id = player.equippedGear[slot];
    if (!id || slot === exclude) continue;
    const skill = getSkill(id);
    if (skill.passive) continue;
    const capacity = skill.cooldownSec * LS_COMMON.recovery;
    player.skillGauges[slot] = origin.restoreGauge(player.skillGauges[slot], amount, capacity);
  }
  syncSkillCooldownsFromGauges(player);
  syncActiveHeroToSlot(player);
}

function applySupportSkill(world: WorldState, player: PlayerState, source: string): void {
  if (source === "Flight" || source === "Flight2" || source === "Flight3") {
    const boost = boosters[source];
    player.flightSource = source;
    player.flightBoostTicks = player.flightLowTicks = 0;
    player.buffs.flight = ticks(Math.floor(LS_GEAR[source].cost / boost.gaugeTick) * boost.tickMs);
    player.vel.y = boost.lift;
    player.grounded = false;
  } else if (source === "Barricade" || source === "Canon") {
    const data = LS_GEAR[source].structure;
    const owned = world.projectiles.filter(p => p.structure === source && p.ownerId === player.id);
    const fwd = forwardFromYaw(player.facing);
    const x = player.pos.x + fwd.x * 1.1, z = player.pos.z + fwd.z * 1.1;
    const y = floorAt(getArena(world.arenaId), x, z, player.pos.y + 0.4);
    if (y === null || !player.activeMoveId) return;
    const move = findMoveDef(weaponHero(player), player.activeMoveId);
    if (!move) return;
    if (owned.length >= data.count) world.projectiles.splice(world.projectiles.indexOf(owned[0]), 1);
    world.projectiles.push({
      id: world.nextProjectileId++, structure: source, facing: player.facing, durability: data.hp,
      ownerId: player.id, team: player.team, moveId: move.id, move, pos: { x, y, z },
      vel: { x: 0, y: 0, z: 0 }, radius: 0.78, lifetime: ticks(data.duration),
      piercing: false, color: "#a38562", hitTargets: [],
    });
  } else if (source === "026S_FastReload") {
    tickMagazine(player, true);
  } else if (source === "LifeConvert") {
    const cost = LS_BUFFS["020_LifeConvert_State"];
    if (player.hp <= cost.hp) return;
    player.hp = origin.remainingHp(player.hp, cost.hp, 0);
    restoreGauges(player, cost.hp * cost.convert, "helm");
  } else if (source === "Morphine") {
    for (const ally of world.players) {
      if (ally.team !== player.team || !ally.hp || ["PRISONER", "KO", "DROP_OUT"].includes(ally.state)) continue;
      if (Math.hypot(ally.pos.x - player.pos.x, ally.pos.z - player.pos.z) > 3.75) continue;
      if (ally === player) ally.buffs.selfHeal = ticks(LS_BUFFS["005MB_SD_Owner"].duration);
      else ally.buffs.allyHeal = ticks(LS_BUFFS["005_TargetHeal_3hps"].duration);
    }
  }
}

function tryStartSwap(player: PlayerState, targetIndex: number | null): boolean {
  if (targetIndex === null || holdingBomb(player)) return false;
  if (player.swapCooldown > 0) return false;
  if (targetIndex === player.activeHeroIndex) return false;
  const slot = player.roster[targetIndex];
  if (!slot || !slot.alive || slot.hp <= 0) return false;

  clearMoveState(player);
  player.state = "SWAP_HERO";
  player.stateFrame = 0;
  player.pendingSwapIndex = targetIndex;
  player.nextBasic = undefined;
  player.invulnTimer = Math.max(player.invulnTimer, SWAP_INVULN_FRAMES);
  player.vel.x *= 0.25;
  player.vel.z *= 0.25;
  return true;
}

// Probe the intended route before committing to a dash. If there is no
// reachable landing across a gap, follow its edge toward a bridge.
function steerBot(world: WorldState, bot: PlayerState, moveX: number, moveZ: number, buttons: number): InputFrame {
  const frame = { seq: world.tick, moveX, moveZ, buttons };
  if (!bot.grounded || (!moveX && !moveZ) || world.arenaId === "sky_platform") return frame;
  const arena = getArena(world.arenaId);
  const hero = combatHero(bot);
  const ahead = (distance: number, x = moveX, z = moveZ) =>
    floorAt(arena, bot.pos.x + distance * x, bot.pos.z + distance * z);
  const safe = (y: number | null) => y !== null && y <= bot.pos.y + 0.32;
  if (frame.buttons & BTN_DASH) {
    for (let d = 0.5; d <= hero.dashSpeed * DASH_DURATION_FRAMES * DT + 0.6; d += 0.5) {
      if (!safe(ahead(d))) frame.buttons &= ~BTN_DASH;
    }
  }
  if (safe(ahead(0.45)) && safe(ahead(0.9))) return frame;
  for (let d = 1.1; d <= hero.moveSpeed * 0.85; d += 0.35) {
    const y = ahead(d);
    if (y !== null && y <= bot.pos.y + hero.jumpVelocity ** 2 / (2 * GRAVITY) - 0.1) {
      frame.buttons = BTN_JUMP;
      return frame;
    }
  }
  for (const turn of [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
    const { x, z } = forwardFromYaw(yawFromDir(moveX, moveZ) + turn);
    if (safe(ahead(0.5, x, z)) && safe(ahead(1.2, x, z))) {
      return { ...frame, moveX: x, moveZ: z };
    }
  }
  return { ...frame, moveX: 0, moveZ: 0 };
}

export function generateDummyInput(
  world: WorldState,
  dummy: PlayerState
): InputFrame {
  let buttons = 0;
  let moveX = 0;
  let moveZ = 0;

  if (dummy.dummyBehavior === "guard") {
    buttons |= BTN_GUARD;
    const target = findNearestOpponent(world, dummy);
    if (target) {
      const dx = target.pos.x - dummy.pos.x;
      const dz = target.pos.z - dummy.pos.z;
      if (Math.hypot(dx, dz) > 0.05) {
        dummy.facing = yawFromDir(dx, dz);
      }
    }
  } else if (dummy.dummyBehavior === "jump") {
    if (dummy.grounded && world.tick % 48 === 0) {
      buttons |= BTN_JUMP;
    }
  } else if (dummy.dummyBehavior === "attack") {
    // In Prisoner mode, prioritize rescuing a captured ally who is past lock timer
    if (world.mode === "prisoner") {
      const ally = world.players.find(
        (p) =>
          p.team === dummy.team &&
          p.id !== dummy.id &&
          p.state === "PRISONER" &&
          p.prisonerTimer <= 0
      );
      if (ally) {
        const dx = ally.pos.x - dummy.pos.x;
        const dz = ally.pos.z - dummy.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.8) {
          moveX = dx / dist;
          moveZ = dz / dist;
        }
        if (dist <= 2.3 && world.tick % 16 === 0) {
          buttons |= BTN_ATTACK;
        }
        return steerBot(world, dummy, moveX, moveZ, buttons);
      }
    }

    const target = findNearestOpponent(world, dummy);
    if (target) {
      const botSeed = dummy.id.charCodeAt(dummy.id.length - 1) || 1;
      const dummyHero = combatHero(dummy);
      const ranged = dummyHero.archetype === "ranged";
      const engageDist = ranged ? 5.2 : 1.95;
      const dx = target.pos.x - dummy.pos.x;
      const dz = target.pos.z - dummy.pos.z;
      const dy = target.pos.y - dummy.pos.y;
      const dist = Math.hypot(dx, dz);

      // The mage uses the circle at range, then switches to the staff up close.
      const staff = LS_HEROES[dummyHero.id];
      if (dummyHero.holdAttack.groundTarget && "circleRange" in staff && dist > 3 && dist <= staff.circleRange && dummy.grounded &&
          dummy.equippedGear.weapon && getSkill(dummy.equippedGear.weapon).move.groundTarget &&
          isSkillReady(getSkill(dummy.equippedGear.weapon), dummy.skillGauges.weapon) &&
          (dummy.state === "IDLE" || dummy.state === "RUN" || dummy.state === "HOLD_CHARGE" ||
           dummy.state === "HOLD_ATTACK" || (dummy.state === "ATTACK_COMBO" && !dummy.stateFrame))) {
        dummy.facing = yawFromDir(dx, dz);
        const point = dummy.spellTarget;
        const sx = point ? target.pos.x - point.x : 0;
        const sz = point ? target.pos.z - point.z : 0;
        const gap = Math.hypot(sx, sz);
        const weapon = dummy.equippedGear.weapon;
        const cast = point && gap < 0.6 && weapon && getSkill(weapon).move.groundTarget &&
          isSkillReady(getSkill(weapon), dummy.skillGauges.weapon);
        return {
          seq: world.tick, buttons: BTN_ATTACK | (cast ? BTN_SKILL_W : 0),
          moveX: gap > 0.1 ? sx / gap : 0, moveZ: gap > 0.1 ? sz / gap : 0,
        };
      }

      // Turn between shots when an opponent crosses behind the bot.
      if (ranged && dist > 0.05 && (dummy.state === "IDLE" || dummy.state === "RUN")) {
        dummy.facing = yawFromDir(dx, dz);
      }
      if (ranged && dist > 2 && dist <= engageDist && dummy.grounded &&
          (dummy.state === "IDLE" || dummy.state === "RUN" || dummy.state === "HOLD_CHARGE" ||
           (dummy.state === "ATTACK_COMBO" && !dummy.stateFrame))) {
        return { seq: world.tick, moveX: 0, moveZ: 0, buttons: dummy.chargePower === 1 ? 0 : BTN_ATTACK };
      }
      if (dist > engageDist) {
        moveX = dx / dist;
        moveZ = dz / dist;
        if (dist > 5.5 && dummy.dashCooldown === 0 && (world.tick + botSeed) % 45 === 0) {
          buttons |= BTN_DASH;
        }
      }
      if (
        dy > 0.9 &&
        dist < 5.0 &&
        (dummy.grounded || dummy.jumpsRemaining > 0) &&
        (world.tick + botSeed) % 18 === 0
      ) {
        buttons |= BTN_JUMP;
      }

      if (dummy.state === "ATTACK_COMBO" && dummy.stateFrame > 0 && dummy.stateFrame % 5 === 0) {
        buttons |= BTN_ATTACK;
      } else if (dist <= engageDist + 0.6) {
        if ((world.tick + botSeed * 7) % 90 === 0) {
          const readyEntry = SKILL_BUTTON_MAP.find(
            (e) =>
              dummy.equippedGear[e.slot] !== null &&
              isSkillReady(getSkill(dummy.equippedGear[e.slot]!), dummy.skillGauges[e.slot])
          );
          if (readyEntry) {
            buttons |= readyEntry.bit;
          } else {
            buttons |= BTN_ATTACK;
          }
        } else if ((world.tick + botSeed) % 14 === 0) {
          buttons |= BTN_ATTACK;
        }
      }
    }
  }

  return steerBot(world, dummy, moveX, moveZ, buttons);
}

// ioRestorationGaugeBuff picks a single eligible item once, excluding its own slot.
function startFighting(player: PlayerState, tick: number) {
  function eligible(slot: GearSlot) {
    const id = player.equippedGear[slot];
    return id && id !== "fighting" && !getSkill(id).passive ? player.skillGauges[slot] : -1;
  }
  const index = origin.lowestGauge(eligible("weapon"), eligible("armor"), eligible("helm"), eligible("trinket"));
  if (index < 0) return;
  const slot = GEAR_SLOTS[index];
  player.fighting = { slot, skillId: player.equippedGear[slot]!, start: tick };
}

function tickFighting(player: PlayerState, tick: number) {
  if (!player.fighting) return;
  const { slot, skillId, start } = player.fighting;
  const recovery = LS_BUFFS["019_Recovery_100mps"];
  const elapsed = tick - start;
  if (player.equippedGear[slot] !== skillId || player.state === "KO" || elapsed >= ticks(recovery.duration)) {
    player.fighting = undefined;
    return;
  }
  if (elapsed > 0 && elapsed % ticks(recovery.tick) === 0) {
    const skill = getSkill(skillId);
    const capacity = LS_GEAR[skill.source as keyof typeof LS_GEAR].gauge;
    player.skillGauges[slot] = origin.restoreGauge(player.skillGauges[slot], recovery.recovery, capacity);
    syncSkillCooldownsFromGauges(player);
  }
}

const buffKeys = Object.keys(emptyBuffs()) as (keyof PlayerState["buffs"])[];
const timerKeys = ["invulnTimer", "superArmorTimer", "dashCooldown", "swapCooldown",
  "guardRegenDelay", "blockCounterWindow", "comboResetTimer"] as const;
const timers = new Float64Array(origin.memory.buffer, origin.timerBuffer(), 64);
if (buffKeys.length + timerKeys.length > timers.length) throw Error("WASM timer buffer too small");

function advanceTimers(player: PlayerState) {
  let i = 0;
  for (const key of buffKeys) timers[i++] = player.buffs[key];
  for (const key of timerKeys) timers[i++] = player[key];
  const comboActive = player.comboResetTimer > 0;
  origin.tickTimers(i);
  i = 0;
  for (const key of buffKeys) player.buffs[key] = timers[i++];
  for (const key of timerKeys) player[key] = timers[i++];
  if (comboActive && !player.comboResetTimer) player.comboCounter = 0;
}

export function tickPlayerTimers(player: PlayerState, tick: number): void {
  tickMagazine(player);
  // Count whole ticks after ChangeToBombEquipEnd, including hitstop.
  if (player.bombTicks) player.bombTicks--;
  for (const key of ["toxic", "venom"] as const) {
    if (!player.buffs[key] || player.hp <= 1) continue;
    const poison = key === "toxic" ? LS_BUFFS["012_Toxic_10sec"] : LS_BUFFS["012MB_Poison_State"];
    const hp = origin.periodicHp(player.hp, player.maxHp, player.buffs[key],
      ticks(poison.duration), ticks(poison.poisonMs), poison.poison);
    if (hp !== player.hp) {
      player.hp = hp;
      syncActiveHeroToSlot(player);
    }
  }
  if (player.buffs.dragon) {
    const recovery = LS_BUFFS["014_Recovery_100mps"];
    const elapsed = ticks(LS_BUFFS["014MB_AS_Speed"].duration) - player.buffs.dragon + 1;
    if (elapsed <= ticks(recovery.duration) && elapsed % ticks(recovery.tick) === 0)
      restoreGauges(player, recovery.recovery, "trinket");
  }
  if (player.curseTicks && --player.curseTicks === 0 && player.hp > 0 && player.grounded &&
      !["DROP_OUT", "PRISONER", "KO", "KNOCKDOWN"].includes(player.state)) {
    clearMoveState(player);
    player.state = "FAINT";
    player.stateFrame = 0;
    player.woundType = undefined;
    player.woundClip = "effect_dark_shaman.skill_trinket";
    player.faintTimer = ticks(LS_BUFFS["020_CurseDoll_Stun"].duration);
  }
  // Fractional recovery accumulates between pulses, while HP stays integral.
  for (const key of ["selfHeal", "allyHeal"] as const) {
    const remaining = player.buffs[key];
    if (!remaining || player.hp <= 0 || player.hp >= player.maxHp) continue;
    const heal = key === "selfHeal" ? LS_BUFFS["005MB_SD_Owner"] : LS_BUFFS["005_TargetHeal_3hps"];
    player.hp = origin.periodicHp(player.hp, player.maxHp, remaining,
      ticks(heal.duration), ticks(heal.tick), heal.recovery);
  }
  advanceTimers(player);
  if (player.flightSource && !activeFlight(player)) endFlight(player);
  tickFighting(player, tick);
  // Recover in client-sized steps. At 60 Hz a 125 ms interval alternates 8 and 7 frames.
  const elapsed = origin.gaugeElapsed(tick, TICK_RATE, LS_COMMON.recoveryMs);
  if (elapsed >= LS_COMMON.recoveryMs && player.state !== "KO") {
    for (const slot of GEAR_SLOTS) {
      const skillId = player.equippedGear[slot];
      if (!skillId) {
        player.skillCooldowns[slot] = 0;
        continue;
      }
      if (player.skillGauges[slot] < 100) {
        const skill = getSkill(skillId);
        if (skill.passive) continue;
        const staff = LS_HEROES[weaponHero(player)];
        const gathering = player.state === "HOLD_CHARGE" && "gauge" in staff && slot === "weapon";
        const idle = player.state === "IDLE" || player.state === "RUN";
        const basePct = 100 * LS_COMMON.recoveryMs / (skill.cooldownSec * 1000);
        player.skillGauges[slot] = origin.recoverGauge(player.skillGauges[slot], basePct,
          Number(idle), LS_COMMON.idleRate, gathering ? staff.gauge : LS_COMMON.otherRate,
          LS_COMMON.recoveryMs, elapsed);
      }
    }
    syncSkillCooldownsFromGauges(player);
  }

  const blocked = player.state === "GUARD" || player.state === "GUARD_BREAK" || player.state === "KO";
  const guard = origin.guardRecovery(player.guard, player.maxGuard, Number(blocked),
    player.guardRegenDelay, GUARD_REGEN_PER_SEC, DT);
  if (guard !== player.guard) {
    player.guard = guard;
    syncActiveHeroToSlot(player);
  }
}

// Hitstop freezes action frames, but physical presses and releases still happen.
export function captureInput(player: PlayerState, input: InputFrame, frozen = false): void {
  const i = origin.captureInput(input.buttons, player.prevButtons, player.bufferedButtons,
    player.bufferTimer, player.attackHoldTicks, Number(frozen), SWAP_INDEX_MASK, BTN_ATTACK, INPUT_BUFFER_FRAMES) / 8;
  player.bufferedButtons = doubles[i];
  player.bufferTimer = doubles[i + 1];
  player.attackHoldTicks = doubles[i + 2];
  player.prevButtons = input.buttons;
  player.lastProcessedSeq = input.seq;
}

// ioChargeContactWeaponItem and ioChargeComboItem fire as soon as
// the branch animation reaches its threshold. Only bow and staff keep aiming.
function beginCharge(world: WorldState, player: PlayerState, move: ReturnType<typeof normalizeMoveInput>, index = 0) {
  if (move.mag) player.facing = yawFromDir(move.x, move.z);
  const hero = combatHero(player);
  const data = LS_HEROES[hero.id];
  const type = data.weaponType;
  clearMoveState(player);
  consumeBufferBit(player, BTN_ATTACK);
  world.events.push({ type: "charge_ready", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
  const gun = magazine(player);
  if (gun && gun.value < gun.cost) {
    player.state = player.grounded ? (gun.cost === 1 ? "GUARD" : "IDLE") : "FALL";
    player.stateFrame = 0;
    return;
  }
  if (type === "AUTO_SHOT") {
    startAttackMove(world, player, hero.holdAttack.id, "HOLD_ATTACK", 0, null, !move.mag);
    return;
  }
  const charging = type === "HOOK" || "gatherMs" in data || data.dashType === "ROLLING_AIM" ||
    type === "MAGIC_STAFF" || type === "HEAL_STAFF";
  if (!charging) {
    const attack = hero.chargedFinishers?.[index] ?? hero.holdAttack;
    startAttackMove(world, player, attack.id, "HOLD_ATTACK", hero.chargeCombo ? 0 : index, null, !move.mag);
    return;
  }
  player.comboIndex = index;
  player.chargePower = CHARGE_PROFILE[hero.id].full > CHARGE_PROFILE[hero.id].start ? 0 : 1;
  player.state = "HOLD_CHARGE";
  player.stateFrame = 0;
  if (type === "HOOK") player.bombEquipMoving = !!move.mag;
  if (hero.holdAttack.groundTarget) player.spellTarget = spellPoint(world, player);
}

// JS_AIM_JUMP keeps gravity active. Only the release can spend the shot.
function aimJumpBow(world: WorldState, player: PlayerState, move: ReturnType<typeof normalizeMoveInput>, held: number) {
  const hero = combatHero(player);
  const bow = LS_HEROES[hero.id];
  if (bow.jumpType !== "AIM_JUMP") return;
  const aimSpeed = "aimSpeed" in bow ? bow.aimSpeed : 0.5;
  consumeBufferBit(player, BTN_DASH);
  consumeBufferBit(player, BTN_JUMP);
  if (move.mag) player.facing = yawFromDir(move.x, move.z);
  const target = selectShotTarget(player, world.players, hero.jumpAttack);
  player.bowPitch = target ? Math.atan2(target.pos.y - player.pos.y,
    Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z)) : 0;
  if (target) player.facing = yawFromDir(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
  const accel = Math.min(1, MOVE_ACCEL_AIR * DT);
  player.vel.x += (move.x * hero.moveSpeed * aimSpeed - player.vel.x) * accel;
  player.vel.z += (move.z * hero.moveSpeed * aimSpeed - player.vel.z) * accel;
  player.chargePower = origin.chargePower(player.stateFrame, ticks(bow.aim), 0);
  if (held & BTN_ATTACK) return;

  const floor = floorAt(getArena(world.arenaId), player.pos.x, player.pos.z, player.pos.y);
  if (player.vel.y < 0 && floor !== null && player.pos.y - floor < LS_COMMON.minShotHeight) {
    clearMoveState(player);
    player.state = "FALL";
    player.stateFrame = 0;
    return;
  }
  // ioAttackableItem::SetAirJump samples the speed when the shot is released.
  player.bowLift = bow.jumpLift * Math.max(0, 1 - Math.abs(player.vel.y) / hero.jumpVelocity);
  player.airAttackUsed = true;
  startAttackMove(world, player, hero.jumpAttack.id, "JUMP_ATTACK", 0);
}

function movementRates(player: PlayerState, hero = combatHero(player)) {
  const haste = LS_BUFFS["001_Haste_100+_Own"];
  const speed = origin.movementRate(hero.moveSpeed, player.buffs.haste ? haste.speed : 0,
    player.buffs.parrot ? LS_BUFFS["002_Haste_300+"].speed : 0,
    player.buffs.dragon ? LS_BUFFS["014MB_AS_Speed"].speed : 0,
    player.buffs.small ? LS_BUFFS["021_Minimize_Speed"].speed : 0,
    player.buffs.cloak ? LS_BUFFS["012_Hiding_10sec"].speed : 0,
    player.buffs.venom ? LS_BUFFS["012MB_Poison_Slow"].speed : 0,
    player.buffs.toxic ? LS_BUFFS["012_Toxic_Slow"].speed : 0);
  const dashRate = player.buffs.haste > 0 ? speed * haste.dash : speed;
  return { speed, dashRate };
}

// ioBaseChar::GetRunDashAniRate compares the state speed cap with the
// midpoint of the movement stat range, even while accelerating.
export function locomotionRate(player: PlayerState): number {
  const hero = combatHero(player);
  const { speed, dashRate } = movementRates(player, hero);
  const cap = player.state === "SPRINT" ? hero.dashSpeed * dashRate : hero.moveSpeed * speed;
  return cap / (LS_COMMON.speed * (1 + LS_COMMON.moveSpeedWidth / 2));
}

// ProcessMoveSpeed accelerates a scalar. Turning changes the direction
// independently, so reversing does not spend a second ramp braking to zero.
function accelerateGround(player: PlayerState, direction: { x: number; z: number }, cap: number) {
  const before = Math.hypot(player.vel.x, player.vel.z);
  const magnitude = Math.hypot(direction.x, direction.z);
  const after = Math.min(before + MOVE_ACCEL_GROUND * DT, cap * Math.min(1, magnitude));
  player.groundSpeedBefore = before === after ? undefined : before;
  player.vel.x = direction.x * after / magnitude;
  player.vel.z = direction.z * after / magnitude;
}

// ProcessMapFriction removes a fixed amount of speed per second in CS_DELAY.
function slowGround(player: PlayerState) {
  const before = Math.hypot(player.vel.x, player.vel.z);
  if (!before) return;
  const after = Math.max(0, before - LS_COMMON.mapFriction * DT);
  player.groundSpeedBefore = after > 0 ? before : undefined;
  player.vel.x *= after / before;
  player.vel.z *= after / before;
}

export function updatePlayerFSM(
  world: WorldState,
  player: PlayerState,
  input: InputFrame,
  landed: boolean
): void {
  if (player.state === "KO") return;

  if (player.state === "PRISONER") {
    applyFriction(player, 24);
    if (player.prisonerTimer > 0) player.prisonerTimer--;
    player.stateFrame++;
    return;
  }

  const armed = !!player.equippedGear.weapon;
  const hero = combatHero(player);
  const jumpVelocity = hero.jumpVelocity * (player.buffs.toxic ? LS_BUFFS["012_Toxic_Jump"].jumpMul : 1);
  const maxJumps = player.buffs.small ? LS_BUFFS["021MB_ASD_State"].jumps : fighterJumpCount(player);
  const profile = CHARGE_PROFILE[hero.id];
  const data = LS_HEROES[hero.id];
  const rollTrack = LS_MOVES[(hero.id + ".dash") as keyof typeof LS_MOVES];
  const roll = rollTrack && "reserve" in rollTrack && "friction" in rollTrack && "force" in rollTrack ? rollTrack : undefined;
  const dashType = armed ? data.dashType : "DASH_ATTACK";
  const dashBranch = armed && "dashCharge" in data ? ticks(data.dashCharge) : 0;
  const holdJump = armed && hero.jumpHoldAttack && "jumpCharge" in data
    ? Math.ceil(data.jumpCharge * TICK_RATE / 1000) : Infinity;
  const { speed, dashRate } = movementRates(player, hero);
  const move = normalizeMoveInput(input.moveX, input.moveZ);
  const held = input.buttons;
  const pressed = held & ~player.prevButtons;
  captureInput(player, input);
  if (!armed || data.weaponType !== "HOOK") player.bombTicks = undefined;
  // Discard blocked inputs here so a buffered skill cannot land the player
  // through the aerial chord grace window or fire just after the throw.
  if (holdingBomb(player)) {
    player.bufferedButtons &= ~(BTN_SKILL_W | BTN_SKILL_A | BTN_SKILL_H | BTN_SKILL_T);
  }
  const activeButtons = player.bufferedButtons & (player.buffs.venom || player.buffs.toxic ? ~BTN_DASH : -1);
  if (player.nextBasic && (world.tick > player.nextBasic.until ||
      (player.state !== "RUN" && player.state !== "IDLE"))) {
    player.nextBasic = undefined;
  }

  // Leaving a platform (even mid-move) consumes the ground jump.
  if (!player.grounded) {
    player.highJumpReady = undefined;
    player.jumpsRemaining = Math.min(player.jumpsRemaining, maxJumps - 1);
    if (player.state === "RUN" || player.state === "IDLE" || player.state === "DASH" ||
        player.state === "SPRINT" || player.state === "GUARD") {
      player.state = "FALL";
      player.stateFrame = 0;
    }
  }

  if (player.axeBounceUntil !== undefined && player.axeBounceUntil <= world.tick) player.axeBounceUntil = undefined;
  if (player.grounded) player.airAttackUsed = undefined;
  if (player.state !== "AIR_JUGGLE") player.useRoomGravity = undefined;
  if (player.warCryUntil && player.warCryUntil <= world.tick) player.warCryUntil = undefined;
  if (player.state !== "AIR_JUGGLE" && player.state !== "KNOCKDOWN") player.burn = undefined;
  // Handle landing transitions first
  if (landed) {
    if (player.state === "AIR_JUGGLE") {
      // Weapon rebounds have their own speed and gravity, unlike high-fall reactions.
      if (!player.bouncedInJuggle && player.reboundSpeed) {
        player.bouncedInJuggle = true;
        player.vel.y = player.reboundSpeed;
        player.vel.x = player.reboundVelocity?.x ?? 0;
        player.vel.z = player.reboundVelocity?.z ?? 0;
        player.reboundVelocity = undefined;
        player.grounded = false;
        player.stateFrame = 0;
        player.hitstunTimer = Math.max(player.hitstunTimer, 28);
        world.events.push({
          type: "ground_bounce",
          tick: world.tick,
          targetId: player.id,
          pos: { ...player.pos },
        });
        return;
      }

      clearMoveState(player);
      player.state = "KNOCKDOWN";
      if (player.impactFloor === undefined) {
        player.woundClip = player.reboundSpeed && player.impactSide ? "bound_down_" + player.impactSide : undefined;
      }
      player.impactFloor = player.impactSide = undefined;
      player.launchOwnerId = undefined;
      player.burnLastSide = player.burnLastFrame = undefined;
      player.stateFrame = 0;
      player.knockdownTimer = player.burn?.maxTime ??
        (player.fastGetup ? Math.max(1, KNOCKDOWN_FRAMES - ticks(LS_COMMON.fastGetupMs)) : KNOCKDOWN_FRAMES);
      if (player.warCryUntil && player.warCryUntil > world.tick) {
        player.woundClip = "warcry_down";
        player.knockdownTimer = Math.max(player.knockdownTimer, player.warCryUntil - world.tick);
      }
      player.fastGetup = player.reboundSpeed = player.reboundGravity = undefined;
      player.juggleCount = 0;
      player.bouncedInJuggle = false;
      player.wallBouncedInCombo = false;
      player.vel.x *= 0.35;
      player.vel.z *= 0.35;
      return;
    }
    if (player.state === "BREAK_FALL" || (player.state === "JUMP_ATTACK" &&
        (player.activeMoveId === "vk_atk_jump" || (armed && "landMs" in data && !hero.jumpLandAttack)))) {
      const landing = player.state === "BREAK_FALL" ? "break_fall_land" : "jump_recover";
      clearMoveState(player);
      player.landingClip = landing;
      player.jumpsRemaining = maxJumps;
      player.state = "LANDING";
      player.stateFrame = 0;
      return;
    }
    if (hero.jumpLandAttack && player.activeMoveId === (hero.jumpHoldAttack ?? hero.jumpAttack).id && player.activeMoveId) {
      const struck = player.hitTargets;
      startAttackMove(world, player, hero.jumpLandAttack.id, "HOLD_ATTACK", 0, null, false);
      player.hitTargets = struck;
      return;
    }
    if (player.state === "JUMP" || player.state === "FALL" ||
        (player.state === "HOLD_CHARGE" && data.jumpType === "AIM_JUMP") ||
        player.state === "AIR_DASH" || player.state === "JUMP_ATTACK") {
      clearMoveState(player);
      player.jumpsRemaining = maxJumps;
      player.state = move.mag > 0 ? "RUN" : "IDLE";
      player.stateFrame = 0;
    }
  }

  player.stateFrame++;
  if (player.warCryUntil && (player.state === "AIR_JUGGLE" || player.state === "FAINT")) {
    player.faintTimer = player.warCryUntil - world.tick;
    return;
  }
  if (player.warCryUntil && player.state === "KNOCKDOWN") {
    player.knockdownTimer = Math.max(1, player.knockdownTimer - 1);
    return;
  }

  switch (player.state) {
    case "BREAK_FALL":
      return;
    case "LANDING": {
      const duration = player.landingClip === "break_fall_land" ? LS_COMMON.breakFallLandMs :
        "landMs" in data ? data.landMs : LS_COMMON.axeLandMs;
      if (player.stateFrame >= ticks(duration)) {
        player.landingClip = undefined;
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
      }
      return;
    }
    case "PICK_ITEM":
      if (player.stateFrame >= PICKUP_FRAMES) {
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
      }
      return;

    case "DROP_OUT": {
      player.dropOutTimer--;
      return;
    }

    case "GUARD_BREAK": {
      player.guardBreakTimer--;
      if (player.guardBreakTimer <= 0) {
        player.guard = player.maxGuard * 0.55;
        syncActiveHeroToSlot(player);
        player.state = "IDLE";
        player.stateFrame = 0;
      }
      return;
    }

    case "KNOCKDOWN": {
      const up = LS_BUFFS["027b_JumpUp_State"];
      const trinket = player.equippedGear.trinket;
      if (trinket && getSkill(trinket).source === "027s_JumpUp" && !player.burn &&
          (held & BTN_JUMP) && player.stateFrame <= ticks(up.checkMs)) {
        clearMoveState(player);
        player.knockdownTimer = player.stateFrame = player.bufferedButtons = 0;
        player.state = "JUMP";
        player.grounded = false;
        player.vel.y = jumpVelocity * up.jumpRate;
        player.jumpsRemaining = Math.max(0, maxJumps - 1);
        world.events.push({ type: "jump", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        return;
      }
      const downSlot = getSkillPress(activeButtons);
      if (downSlot && tryStartSkill(world, player, downSlot, false, move)) {
        player.knockdownTimer = 0;
        player.bufferedButtons = 0;
        return;
      }
      player.knockdownTimer--;
      // ioBaseChar's flame recovery accepts alternating horizontal directions.
      if (player.burn) {
        const side = Math.sign(move.x);
        const remaining = origin.flameRecovery(side, player.burnLastSide ?? 0,
          player.burnLastFrame ?? 0, player.stateFrame, ticks(LS_COMMON.stickGapMs),
          player.burn.minTime, ticks(LS_COMMON.fastGetupMs), player.knockdownTimer);
        if (remaining >= 0) {
          player.burnLastSide = side;
          player.burnLastFrame = player.stateFrame;
          player.knockdownTimer = remaining;
        }
      }
      // CS_DOWN_ROLLING: early directional tech-roll out of knockdown
      if (
        !player.burn && player.knockdownTimer > 0 &&
        player.knockdownTimer <= Math.floor(KNOCKDOWN_FRAMES * 0.6) &&
        move.mag > 0 &&
        (activeButtons & (BTN_JUMP | BTN_DASH))
      ) {
        consumeBufferBit(player, BTN_JUMP);
        consumeBufferBit(player, BTN_DASH);
        player.state = "GETUP_INVULN";
        player.stateFrame = 0;
        player.invulnTimer = GETUP_INVULN_FRAMES;
        player.facing = yawFromDir(move.x, move.z);
        player.vel.x = move.x * WAKEUP_ROLL_SPEED * 1.15;
        player.vel.z = move.z * WAKEUP_ROLL_SPEED * 1.15;
        return;
      }
      if (player.knockdownTimer <= 0) {
        player.state = "GETUP_INVULN";
        player.stateFrame = 0;
        player.invulnTimer = GETUP_INVULN_FRAMES;
        if (player.burn) {
          player.burn = undefined;
          player.burnLastSide = player.burnLastFrame = undefined;
        } else if (move.mag > 0) {
          player.facing = yawFromDir(move.x, move.z);
          player.vel.x = move.x * WAKEUP_ROLL_SPEED;
          player.vel.z = move.z * WAKEUP_ROLL_SPEED;
        }
      }
      return;
    }

    case "GETUP_INVULN": {
      if (player.stateFrame >= 10) {
        player.state = move.mag > 0 ? "RUN" : "IDLE";
        player.stateFrame = 0;
      }
      return;
    }

    case "FAINT":
    case "KNEEL_FAINT": {
      const escapeSlot = getSkillPress(activeButtons);
      if (escapeSlot && tryStartSkill(world, player, escapeSlot, true, move)) {
        consumeBufferBit(
          player,
          SKILL_BUTTON_MAP.find((m) => m.slot === escapeSlot)!.bit
        );
        return;
      }
      if (player.buffs.march && player.forcedYaw !== undefined) {
        const track = player.woundClip?.replace(/^(effect|march)_/, "");
        const order = track === "dark_shaman.skill_weapon" ? LS_BUFFS["020_MindContral_State"] :
          track === "infantryman.skill_helm" ? LS_BUFFS["010_Order_Move"] : LS_BUFFS["027b_Roar_Move"];
        if (player.stateFrame > ticks(order.marchDelay)) {
          player.woundClip = "march_" + track;
          player.facing = player.forcedYaw;
          const forward = forwardFromYaw(player.facing);
          const pace = LS_COMMON.speed + order.marchSpeed / 100;
          player.vel.x = forward.x * pace;
          player.vel.z = forward.z * pace;
        }
      } else if (player.woundClip === "march_wild_tiger.skill_helm") {
        player.woundClip = "effect_wild_tiger.skill_helm";
        player.vel.x = player.vel.z = 0;
      }
      player.faintTimer--;
      if (player.faintTimer <= 0) {
        // STAND_KO falls even if no follow-up arrives. A timed stun simply expires.
        if (player.grounded && (player.woundType === 5 || player.woundType === 6)) {
          player.state = "KNOCKDOWN";
          player.stateFrame = 0;
          player.knockdownTimer = KNOCKDOWN_FRAMES;
          const side = player.woundClip?.endsWith("_bk") ? "bk" : "fr";
          player.woundClip = (player.woundType === 6 ? "kneel_down_" : "stand_down_") + side;
          return;
        }
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
        player.wallBouncedInCombo = false;
      }
      return;
    }

    case "HITSTUN": {
      const escapeSlot = getSkillPress(activeButtons);
      if (escapeSlot && tryStartSkill(world, player, escapeSlot, true, move)) {
        consumeBufferBit(
          player,
          SKILL_BUTTON_MAP.find((m) => m.slot === escapeSlot)!.bit
        );
        return;
      }
      // CheckWoundedState permits a held defense key partway through a light wound.
      // Jump/attack chords stay reserved for skills, and stun/launch have separate states.
      if (player.grounded && (held & BTN_GUARD) && !(held & (BTN_ATTACK | BTN_JUMP)) &&
          player.stateFrame >= (player.guardFromFrame ?? Infinity)) {
        player.hitstunTimer = 0;
        player.state = "GUARD";
        player.stateFrame = 0;
        player.bufferedButtons = 0;
        if (move.mag) player.facing = yawFromDir(move.x, move.z);
        return;
      }
      player.hitstunTimer--;
      if (player.hitstunTimer <= 0) {
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
      }
      return;
    }

    case "AIR_JUGGLE": {
      if (player.equippedGear.helm === "break_fall" && (held & (BTN_JUMP | BTN_GUARD)) &&
          player.vel.y < 0 && player.impactFloor === undefined && world.mode !== "prisoner") {
        const floor = floorAt(getArena(world.arenaId), player.pos.x, player.pos.z, player.pos.y);
        const height = floor === null ? Infinity : player.pos.y - floor;
        const limits = LS_BUFFS["019_BreakFall_Passive"];
        if (height >= limits.heightMin && height < limits.heightMax) {
          clearMoveState(player);
          player.state = "BREAK_FALL";
          player.stateFrame = player.hitstunTimer = player.juggleCount = player.bufferedButtons = 0;
          player.bouncedInJuggle = player.wallBouncedInCombo = false;
          player.fastGetup = player.reboundSpeed = player.reboundGravity = player.reboundVelocity = undefined;
          player.woundClip = player.impactSide = player.launchOwnerId = player.burn = undefined;
          return;
        }
      }
      const escapeSlot = getSkillPress(activeButtons);
      if (escapeSlot && tryStartSkill(world, player, escapeSlot, true, move)) {
        consumeBufferBit(
          player,
          SKILL_BUTTON_MAP.find((m) => m.slot === escapeSlot)!.bit
        );
        return;
      }
      if (player.hitstunTimer > 0) player.hitstunTimer--;
      return;
    }

    case "HOLD_CHARGE": {
      if (data.weaponType === "HOOK") {
        player.bombEquipMoving = !!move.mag;
        player.chargePower = origin.chargePower(player.stateFrame, ticks(data.equipMs), 0);
        if (move.mag) {
          accelerateGround(player, move, hero.moveSpeed * speed * data.gatherSpeed);
          player.facing = yawFromDir(move.x, move.z);
        } else slowGround(player);
        if (player.stateFrame >= ticks(data.equipMs)) {
          player.bombTicks = ticks(data.fuse);
          clearMoveState(player);
          player.state = player.grounded ? "IDLE" : "FALL";
          player.stateFrame = 0;
        }
        return;
      }
      // The staff accepts the SD chord while gathering.
      const weaponChord = (held & BTN_ATTACK) && (activeButtons & BTN_GUARD) &&
        !!hero.holdAttack.groundTarget;
      const skillSlot = getSkillPress(activeButtons) ?? (weaponChord ? "weapon" : null);
      if (skillSlot && tryStartSkill(world, player, skillSlot, false, move)) {
        player.bufferedButtons = 0;
        return;
      }
      if (data.jumpType === "AIM_JUMP") {
        if (player.grounded && (activeButtons & BTN_JUMP) && (held & BTN_ATTACK)) {
          consumeBufferBit(player, BTN_JUMP);
          player.bowJumpReady = 0;
        }
        if (player.bowJumpReady !== undefined) {
          player.bowJumpReady++;
          const full = player.bowJumpReady >= ticks(data.jumpCharge);
          if ((held & BTN_JUMP) && (held & BTN_ATTACK) && !full) return;
          player.bowJumpReady = undefined;
          player.secondJump = undefined;
          player.vel.y = jumpVelocity * (full ? data.jumpExtra : 1);
          player.grounded = false;
          player.jumpsRemaining = Math.max(0, maxJumps - 1);
          world.events.push({ type: "jump", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        }
        if (!player.grounded) {
          aimJumpBow(world, player, move, held);
          return;
        }
      }
      if (weaponChord) consumeBufferBit(player, BTN_GUARD);
      if ((held & BTN_GUARD) && !hero.holdAttack.groundTarget) {
        clearMoveState(player);
        player.state = "GUARD";
        player.stateFrame = 0;
        return;
      }
      const released = !(held & BTN_ATTACK);
      player.chargePower = origin.chargePower(player.stateFrame, profile.full - profile.start, Number(released));
      if (hero.holdAttack.groundTarget) {
        // Gathering aims the staff and recovers gauge. Only a cast fires Meteor.
        if (released) {
          clearMoveState(player);
          player.state = player.grounded ? "IDLE" : "FALL";
          player.stateFrame = 0;
          return;
        }
        player.spellTarget = spellPoint(world, player, move);
        player.facing = yawFromDir(player.spellTarget.x - player.pos.x, player.spellTarget.z - player.pos.z);
        applyFriction(player, 24);
        return;
      }
      if ("gatherMs" in data) {
        player.vel.x = move.x * hero.moveSpeed * data.gatherSpeed;
        player.vel.z = move.z * hero.moveSpeed * data.gatherSpeed;
        if (move.mag) player.facing = yawFromDir(move.x, move.z);
        const full = player.chargePower >= 1;
        if (released || (full && hero.powerAttack)) {
          const attack = full && hero.powerAttack ? hero.powerAttack : hero.holdAttack;
          startAttackMove(world, player, attack.id, "HOLD_ATTACK", 0, null, !move.mag);
        }
        return;
      }
      const target = selectShotTarget(player, world.players, hero.holdAttack);
      const stepSpeed = hero.moveSpeed * ("aimSpeed" in data ? data.aimSpeed : 0.5);
      player.vel.x = move.x * stepSpeed;
      player.vel.z = move.z * stepSpeed;
      if (target) player.facing = yawFromDir(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
      else if (move.mag) player.facing = yawFromDir(move.x, move.z);
      if (released) startAttackMove(world, player, (hero.chargedFinishers?.[player.comboIndex] ?? hero.holdAttack).id, "HOLD_ATTACK", 0, null, !move.mag);
      return;
    }

    case "SWAP_HERO": {
      if (
        player.stateFrame === Math.floor(SWAP_ANIM_FRAMES / 2) &&
        player.pendingSwapIndex !== null
      ) {
        const fromHero = player.heroId;
        syncActiveHeroToSlot(player);
        applySlotToActiveHero(player, player.pendingSwapIndex);
        player.pendingSwapIndex = null;
        player.swapCooldown = SWAP_COOLDOWN_FRAMES;
        player.comboIndex = 0;
        player.juggleCount = 0;
        player.bouncedInJuggle = false;
        player.wallBouncedInCombo = false;
        world.events.push({
          type: "swap",
          tick: world.tick,
          playerId: player.id,
          fromHero,
          toHero: player.heroId,
          pos: { ...player.pos },
        } satisfies SimEvent);
      }
      if (player.stateFrame >= SWAP_ANIM_FRAMES) {
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
      }
      return;
    }

    case "ATTACK_COMBO":
    case "HOLD_ATTACK":
    case "GUARD_COUNTER":
    case "DASH_ATTACK":
    case "JUMP_ATTACK":
    case "SKILL_CAST": {
      const moveDef = player.activeMoveId
        ? findMoveDef(weaponHero(player), player.activeMoveId)
        : null;
      if (!moveDef) {
        clearMoveState(player);
        player.state = player.grounded ? "IDLE" : "FALL";
        player.stateFrame = 0;
        return;
      }

      if (player.state === "SKILL_CAST" && player.activeSkillSlot) {
        const id = player.equippedGear[player.activeSkillSlot];
        if (id) {
          const skill = getSkill(id);
          // LinearComboSkill uses a separate ANI, fresh hit list and no second gauge payment.
          if (skill.followMove && moveDef === skill.move && player.grounded) {
            const end = moveDef.startupFrames + moveDef.activeFrames + moveDef.recoveryFrames;
            const next = skill.autoFollow ? player.stateFrame >= end :
              player.stateFrame >= (moveDef.reserveFrame ?? end) && !!(activeButtons & BTN_ATTACK);
            if (next) {
              consumeBufferBit(player, BTN_ATTACK);
              if (move.mag) player.facing = yawFromDir(move.x, move.z);
              startAttackMove(world, player, skill.followMove.id, "SKILL_CAST", 1, skill.slot, !move.mag);
              return;
            }
          }
          // ioCreepSkill exits standing on a button or timeout. Direction triggers the roll attack.
          if (skill.rollMove && skill.standMove && (moveDef === skill.move || moveDef === skill.downMove) &&
              player.stateFrame > (moveDef.preFrames ?? 0)) {
            const stand = player.stateFrame >= moveDef.startupFrames ||
              (activeButtons & (BTN_ATTACK | BTN_GUARD | BTN_JUMP | BTN_SKILL_H));
            if (stand || move.mag) {
              player.bufferedButtons = 0;
              if (move.mag) player.facing = yawFromDir(move.x, move.z);
              startAttackMove(world, player, stand ? skill.standMove.id : skill.rollMove.id, "SKILL_CAST", 1, skill.slot, false);
            }
            return;
          }
          if (id === "fighting" && player.stateFrame === moveDef.preFrames) startFighting(player, world.tick);
          if (player.stateFrame === moveDef.startupFrames) applySupportSkill(world, player, skill.source);
          if (skill.buff && player.stateFrame === (skill.buff.kind === "giant" ? moveDef.preFrames : moveDef.startupFrames)) applyBuff(world, player, skill.buff);
          // ioTeleportSkill waits for a fresh confirmation on the staff.
          // Fast Teleport skips aiming, but still plays the departure motion.
          if (skill.teleport) {
            const pre = moveDef.preFrames ?? 0;
            if (player.teleportWait !== undefined) {
              player.spellTarget = teleportPoint(world, player, move);
              player.bufferedButtons = 0;
              if (player.stateFrame < pre) return;
              const confirm = pressed & (BTN_ATTACK | BTN_GUARD | BTN_JUMP | BTN_SKILL_H);
              if (!confirm && !player.isDummy) {
                player.stateFrame = pre - 1;
                player.teleportWait++;
                if (!player.grounded && player.teleportWait >= ticks(LS_GEAR.Teleort.airWait)) {
                  clearMoveState(player);
                  player.state = "FALL";
                  player.stateFrame = 0;
                }
                return;
              }
              player.teleportWait = undefined;
              if (world.mode !== "training" || world.unlimitedSkillsFor !== player.id) {
                player.skillGauges.helm = origin.spendGauge(player.skillGauges.helm, skill.costPct);
                syncSkillCooldownsFromGauges(player);
                syncActiveHeroToSlot(player);
              }
            }
            if (player.stateFrame === pre + (moveDef.motionFrames ?? 0)) {
              blink(world, player, skill.teleport === "reverse", skill.source === "Death_Tracking");
              player.spellTarget = null;
            }
          }
        }
      }

      if (moveDef.contactTrack === "grand_templar.skill_armor" && player.spellTarget) {
        const leap = LS_GEAR.LeapAttack;
        if (player.stateFrame === moveDef.preFrames) {
          const dx = player.spellTarget.x - player.pos.x;
          const dz = player.spellTarget.z - player.pos.z;
          const flightTime = (moveDef.startupFrames - player.stateFrame) * DT;
          const factor = Math.min(1, leap.range / Math.max(0.01, Math.hypot(dx, dz))) / flightTime;
          player.vel = { x: dx * factor, y: leap.landPower, z: dz * factor };
          player.grounded = false;
        } else if (player.stateFrame > (moveDef.preFrames ?? 0) && player.stateFrame <= moveDef.startupFrames) {
          if (player.grounded) {
            player.vel.x = player.vel.z = 0;
            player.spellTarget = { ...player.pos };
            player.stateFrame = moveDef.startupFrames;
          } else if (player.stateFrame === moveDef.startupFrames) {
            player.stateFrame--;
            return;
          }
        }
      }
      const threshold = player.state === "DASH_ATTACK" ? dashBranch :
        player.state === "JUMP_ATTACK" && !holdingBomb(player) && hero.jumpHoldAttack ? holdJump :
        player.state === "ATTACK_COMBO" && armed ? profile.start : 0;
      const blocked = player.state === "ATTACK_COMBO" && (!!(held & BTN_GUARD) || !!getSkillPress(activeButtons));
      const branch = threshold && origin.chargeBranch(player.stateFrame, player.attackHoldTicks, threshold, Number(blocked));
      if (branch && player.state === "DASH_ATTACK") {
        player.stateFrame = 0;
        if ("dashChargeSpeed" in data) {
          if (move.mag) player.facing = yawFromDir(move.x, move.z);
          const axis = forwardFromYaw(player.facing);
          player.vel.x = axis.x * hero.moveSpeed * data.dashChargeSpeed;
          player.vel.z = axis.z * hero.moveSpeed * data.dashChargeSpeed;
        }
        if (branch === 2) {
          startAttackMove(world, player, hero.dashHoldAttack.id, "HOLD_ATTACK", 0, null, !move.mag);
        }
        return;
      }
      // CHARGE_COMBO2 branches before the normal swing, never after a hit.
      if (branch && player.state === "JUMP_ATTACK" && hero.jumpHoldAttack) {
        player.stateFrame = 0;
        if (branch === 2) {
          startAttackMove(world, player, hero.jumpHoldAttack.id, "HOLD_ATTACK", 0, null, !move.mag);
          // SetExtendComboState clears upward momentum for the Savage swing.
          player.vel.y = "divePower" in data ? data.divePower : 0;
          world.events.push({ type: "charge_ready", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        }
        return;
      }
      if (branch && player.state === "ATTACK_COMBO") {
        player.stateFrame = 0;
        applyFriction(player, 22);
        if (branch === 2) beginCharge(world, player, move, player.comboIndex);
        return;
      }
      if (moveDef.tracking && player.trackedOpponent && player.stateFrame <= moveDef.tracking.end) {
        trackSwing(world, player, moveDef.tracking);
      }
      if (moveDef.moveAttack && player.stateFrame >= (moveDef.preFrames ?? 0)) {
        const { speedRate, turn } = moveDef.moveAttack;
        if (move.mag) {
          if (player.grounded) {
            accelerateGround(player, move, hero.moveSpeed * speed * speedRate);
          } else {
            const i = origin.steer(player.vel.x, player.vel.z, move.x, move.z, hero.moveSpeed, speed,
              speedRate, MOVE_ACCEL_AIR, DT, 1) / 8;
            player.vel.x = doubles[i];
            player.vel.z = doubles[i + 1];
          }
          if (turn) player.facing = yawFromDir(move.x, move.z);
        } else applyFriction(player, GROUND_STOP_FRICTION);
      }
      if (moveDef.rushSpeed && player.stateFrame >= moveDef.startupFrames &&
          player.stateFrame < moveDef.startupFrames + moveDef.activeFrames) {
        if (moveDef.contactTrack === "justice_defender.dash_hold" && move.mag) player.facing = yawFromDir(move.x, move.z);
        const forward = forwardFromYaw(player.facing);
        player.vel.x = forward.x * moveDef.rushSpeed;
        player.vel.z = forward.z * moveDef.rushSpeed;
      }

      // Reset hitTargets strictly once per multi-hit frame advance (never during hitstop)
      const repeat = player.stateFrame > moveDef.startupFrames &&
        moveDef.hitWindows?.some(([start]) => player.stateFrame === start);
      if (repeat) {
        player.hitTargets = [];
        player.projectileSpawned = false;
      }
      if (moveDef.activeFrames && !moveDef.groundTarget &&
          (player.stateFrame === moveDef.startupFrames || repeat)) {
        emitSwing(world, player, moveDef.id);
      }

      if (moveDef.liftFrames?.includes(player.stateFrame) && !player.grounded) {
        player.vel.y += player.airLift ?? 0;
        if ("jumpRecoil" in data) {
          const fwd = forwardFromYaw(player.facing);
          player.vel.x += fwd.x * data.jumpRecoil;
          player.vel.z += fwd.z * data.jumpRecoil;
        }
      }
      // Delayed self-impulse on active/windup frame
      const slide = moveDef.thirdImpulse?.frame === player.stateFrame ? moveDef.thirdImpulse :
        moveDef.secondImpulse?.frame === player.stateFrame ? moveDef.secondImpulse : moveDef.selfImpulse;
      if (slide?.frame === player.stateFrame) {
        if (move.mag > 0 && player.state === "ATTACK_COMBO" && !moveDef.spawnProjectile && !moveDef.tracking) {
          player.facing = yawFromDir(move.x, move.z);
        }
        const fwd = forwardFromYaw(player.facing);
        // Neutral aerial SD stays above the launch point. Steering opts into the slide.
        const impulse = moveDef.airPunch && !move.mag ? 0 : slide.forward;
        player.vel.x = fwd.x * impulse;
        player.vel.z = fwd.z * impulse;
        if (slide.up !== 0) {
          player.vel.y = slide.up;
          if (slide.up > 0) player.grounded = false;
        }
      }

      if (player.bowLift !== undefined && player.state === "JUMP_ATTACK" && data.jumpType === "AIM_JUMP") {
        const jump = LS_MOVES[(hero.id + ".atk_jump") as keyof typeof LS_MOVES];
        const liftFrame = "airJump" in jump ? Math.max(1, Math.ceil(jump.airJump * TICK_RATE / 1000)) : 1;
        if (player.stateFrame === liftFrame) {
          const fwd = forwardFromYaw(player.facing);
          player.vel.y += player.bowLift;
          player.vel.x += fwd.x * data.jumpRecoil;
          player.vel.z += fwd.z * data.jumpRecoil;
          player.bowLift = undefined;
        }
      }

      if (moveDef.airPunch?.liftFrame === player.stateFrame) {
        player.vel.y = moveDef.airPunch.lift;
        player.grounded = false;
      }

      // Super armor window
      if (
        moveDef.superArmorFrames &&
        player.stateFrame >= moveDef.superArmorFrames[0] &&
        player.stateFrame <= moveDef.superArmorFrames[1]
      ) {
        player.superArmorTimer = Math.max(player.superArmorTimer, 2);
      }

      const totalFrames =
        moveDef.startupFrames + moveDef.activeFrames + moveDef.recoveryFrames;

      // Startup chord cancel on ATTACK_COMBO (human finger-roll D -> S / D -> A)
      if (player.state === "ATTACK_COMBO" && player.stateFrame <= 4) {
        const earlySkill = getSkillPress(activeButtons);
        if (earlySkill && tryStartSkill(world, player, earlySkill, false, move)) {
          player.bufferedButtons = 0;
          return;
        }
      }

      // ioChargeContactWeaponItem only spends the jump request at input_jump_s.
      if (moveDef.jumpCancels && player.grounded) {
        if (activeButtons & BTN_JUMP) {
          player.jumpReserved = true;
          consumeBufferBit(player, BTN_JUMP);
        }
        if (player.jumpReserved && moveDef.jumpCancels.includes(player.stateFrame)) {
          clearMoveState(player);
          player.state = "JUMP";
          player.stateFrame = 0;
          player.grounded = false;
          player.jumpsRemaining = maxJumps - 1;
          player.vel.y = jumpVelocity;
          player.secondJump = undefined;
          world.events.push({ type: "jump", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
          return;
        }
      }
      const nextAir = player.state === "JUMP_ATTACK" && moveDef.nextComboId &&
        (hero.airChain?.find(a => a.id === moveDef.nextComboId) ?? hero.jumpFollowUp);
      const autoAir = data.jumpType === "AUTO_SHOT_JUMP";
      const [open, close] = moveDef.cancelWindow ?? [-1, -1];
      const pressedAttack = Number(!!(activeButtons & BTN_ATTACK));
      if (nextAir && origin.chainWindow(player.stateFrame, open, close, totalFrames, Number(autoAir),
          Number(!!(held & BTN_ATTACK)), Number(autoAir && !!magazine(player)?.value), pressedAttack)) {
        consumeBufferBit(player, BTN_ATTACK);
        if (move.mag) player.facing = yawFromDir(move.x, move.z);
        startAttackMove(world, player, nextAir.id, "JUMP_ATTACK", player.comboIndex + 1, null, !move.mag);
        return;
      }

      if (player.state === "ATTACK_COMBO" && origin.cancelGuard(player.stateFrame,
          moveDef.startupFrames, moveDef.activeFrames, Number(player.grounded),
          Number(!!((activeButtons | held) & BTN_GUARD)))) {
        consumeBufferBit(player, BTN_GUARD);
        clearMoveState(player);
        player.state = "GUARD";
        player.stateFrame = 0;
        return;
      }

      // A second tap can extend the sprint strike at its own key_reserve.
      if (armed && player.state === "DASH_ATTACK" && moveDef.cancelWindow) {
        if (moveDef.sprintSlide && (activeButtons & BTN_ATTACK)) {
          player.reservedAttack = true;
          consumeBufferBit(player, BTN_ATTACK);
        }
        if (player.stateFrame >= moveDef.cancelWindow[0] && (player.reservedAttack || (activeButtons & BTN_ATTACK))) {
          consumeBufferBit(player, BTN_ATTACK);
          if (move.mag && data.weaponType === "HOOK") player.facing = yawFromDir(move.x, move.z);
          startAttackMove(world, player, hero.dashHoldAttack.id, "HOLD_ATTACK", 0, null, !move.mag);
          return;
        }
      }
      // CheckComboAttackReserve records a press at key_reserve. CheckKeepComboAttack
      // starts the next branch only after the strike animation has finished.
      const normalChain = player.state === "ATTACK_COMBO" ||
        (player.state === "HOLD_ATTACK" && moveDef.reserveFrame !== undefined);
      if (normalChain && moveDef.reserveFrame !== undefined) {
        const reserve = origin.comboReserve(player.stateFrame, moveDef.reserveFrame, totalFrames,
          pressedAttack, Number(!!moveDef.branchCount));
        if (reserve > 0) player.reservedAttack = true;
        if (reserve !== 0) consumeBufferBit(player, BTN_ATTACK);
      }
      if ((normalChain || (player.state === "HOLD_ATTACK" && hero.chargeCombo)) &&
          origin.chainWindow(player.stateFrame, open, close, totalFrames, 0, 0, 0, 1)) {
        const swapTarget = getRequestedSwapIndex(player, activeButtons);
        if (tryStartSwap(player, swapTarget)) {
          player.bufferedButtons = 0;
          return;
        }
        const skillSlot = getSkillPress(activeButtons);
        if (skillSlot && tryStartSkill(world, player, skillSlot, false, move)) {
          player.bufferedButtons = 0;
          return;
        }
        if (moveDef.nextComboId && (player.reservedAttack || (activeButtons & BTN_ATTACK))) {
          if (player.reservedAttack) player.attackHoldTicks = held & BTN_ATTACK ? 1 : 0;
          consumeBufferBit(player, BTN_ATTACK);
          if (move.mag > 0) {
            player.facing = yawFromDir(move.x, move.z);
          }
          startAttackMove(
            world,
            player,
            moveDef.nextComboId,
            normalChain ? "ATTACK_COMBO" : "HOLD_ATTACK",
            player.comboIndex + 1,
            null,
            move.mag === 0
          );
          return;
        }
      }

      // Keep all hit windows intact. After the last hit, movement can cut
      // short the long tail of a finisher. Combo and skill inputs win above.
      const activeEnd = moveDef.startupFrames + moveDef.activeFrames;
      const dash = Number(!!(activeButtons & BTN_DASH));
      const jump = Number(!!(activeButtons & BTN_JUMP));
      if (player.grounded && (player.state === "HOLD_ATTACK" || player.state === "DASH_ATTACK") &&
          origin.recoverAttack(player.stateFrame, activeEnd, Number(dashType === "ROLLING_AIM"),
            Number(hero.id === "wild_boxer"), Number(hero.id === "iron_knight" && player.hitTargets.length > 0),
            dash, jump)) {
        clearMoveState(player);
        player.comboIndex = 0;
        player.state = "IDLE";
        player.stateFrame = 0;
        return;
      }
      const motionEnd = moveDef.reserveFrame || moveDef.branchCount
        ? (moveDef.preFrames ?? 0) + (moveDef.motionFrames ?? 0) : 0;
      const canMove = player.state === "ATTACK_COMBO" && player.grounded && origin.exitCombo(
        player.stateFrame, activeEnd, motionEnd, Number(hero.archetype === "heavy"),
        Number(!!player.reservedAttack), Number(move.mag > 0 || !!dash || !!jump));
      if (data.weaponType === "AUTO_SHOT" && player.state === "HOLD_ATTACK" &&
          player.stateFrame >= totalFrames && (held & BTN_ATTACK) && player.comboIndex + 1 < data.magazine && magazine(player)?.value) {
        const next = player.comboIndex + 1;
        const shot = hero.chargedFinishers?.[next % 2] ?? hero.holdAttack;
        startAttackMove(world, player, shot.id, "HOLD_ATTACK", next, null, !move.mag);
        return;
      }
      if (hero.jumpLandAttack && !player.grounded && player.activeMoveId === (hero.jumpHoldAttack ?? hero.jumpAttack).id) return;
      if (player.stateFrame >= totalFrames || canMove) {
        // A short step between hits should not restart the chain at hit one.
        if (normalChain && moveDef.nextComboId && player.grounded) {
          // Stepping during a combo's end delay preserves the remaining
          // time only. Finishing a swing never opens a second reserve window.
          const grace = moveDef.branchCount ? totalFrames - player.stateFrame : INPUT_BUFFER_FRAMES;
          if (grace > 0) player.nextBasic = { index: player.comboIndex + 1, until: world.tick + grace };
        }
        clearMoveState(player);
        player.comboIndex = 0;
        player.state = player.grounded ? (move.mag > 0 ? "RUN" : "IDLE") : "FALL";
        player.stateFrame = 0;
      }
      return;
    }

    case "DASH":
    case "SPRINT": {
      const swapTarget = getRequestedSwapIndex(player, activeButtons);
      if (tryStartSwap(player, swapTarget)) {
        player.bufferedButtons = 0;
        return;
      }
      // ioRollingDash::ProcessDash accepts a reserve after the ANI marker,
      // then resolves it at roll end. A held attack draws the bow.
      if (player.state === "DASH") {
        applyFriction(player, roll?.friction ?? 4);
        player.dashTimer--;
        if (roll && player.stateFrame < ticks(roll.reserve * roll.rate)) player.bufferedButtons = 0;
        if (player.dashTimer > 0) {
          if (player.bufferedButtons) player.bufferTimer = player.dashTimer + 1;
          return;
        }
        player.state = "IDLE";
        player.stateFrame = 0;
        player.bufferedButtons = 0;
        const reserved = getSkillPress(activeButtons);
        if (reserved && tryStartSkill(world, player, reserved, false, move)) return;
        const inputAtEnd = held | activeButtons;
        if (inputAtEnd & BTN_GUARD) player.state = "GUARD";
        else if (inputAtEnd & BTN_JUMP) {
          player.vel.y = jumpVelocity;
          player.grounded = false;
          player.jumpsRemaining = Math.max(0, maxJumps - 1);
          player.secondJump = undefined;
          player.state = "JUMP";
          world.events.push({ type: "jump", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        } else if (inputAtEnd & BTN_ATTACK) {
          if (move.mag) player.facing = yawFromDir(move.x, move.z);
          if (player.attackHoldTicks >= profile.start) beginCharge(world, player, move);
          else startAttackMove(world, player, hero.basicCombo[0].id, "ATTACK_COMBO", 0);
        }
        return;
      }
      // CS_DASH for contact weapons is a steerable run. Re-tapping the
      // direction doesn't grant a burst, invulnerability or super armor.
      consumeBufferBit(player, BTN_DASH);
      if (move.mag) player.facing = yawFromDir(move.x, move.z);
      if (activeButtons & BTN_ATTACK) {
        consumeBufferBit(player, BTN_ATTACK);
        startAttackMove(world, player, hero.dashAttack.id, "DASH_ATTACK", 0, null, move.mag === 0);
        return;
      }
      const skillSlot = getSkillPress(activeButtons);
      if (skillSlot && tryStartSkill(world, player, skillSlot, false, move)) {
        player.bufferedButtons = 0;
        return;
      }
      if (activeButtons & BTN_JUMP) {
        consumeBufferBit(player, BTN_JUMP);
        player.vel.y = jumpVelocity;
        player.grounded = false;
        player.jumpsRemaining = Math.max(0, maxJumps - 1);
        player.secondJump = undefined;
        player.state = "JUMP";
        player.stateFrame = 0;
        world.events.push({
          type: "jump",
          tick: world.tick,
          playerId: player.id,
          pos: { ...player.pos },
        });
        return;
      }

      if (player.stateFrame >= 4 && (held & BTN_GUARD)) {
        player.state = "GUARD";
        player.stateFrame = 0;
        player.dashTimer = 0;
        applyFriction(player, GROUND_STOP_FRICTION);
        return;
      }
      if (move.mag) {
        player.dashTimer = DASH_DURATION_FRAMES;
        accelerateGround(player, move, hero.dashSpeed * dashRate);
      } else {
        // dash_upkeep_duration is the grace period AFTER releasing direction.
        applyFriction(player, GROUND_STOP_FRICTION);
        if (--player.dashTimer <= 0) {
          player.state = "IDLE";
          player.stateFrame = 0;
        }
      }
      return;
    }

    case "GUARD": {
      applyFriction(player, 24);
      // Allow casting skills directly from GUARD (SD / R & Q/W/E/R while holding S)
      const skillSlot = getSkillPress(activeButtons);
      if (skillSlot && tryStartSkill(world, player, skillSlot, false, move)) {
        player.bufferedButtons = 0;
        return;
      }
      // Lost Saga Guard Counter! (Attack right after blocking)
      if ((activeButtons & BTN_ATTACK) && player.blockCounterWindow > 0) {
        consumeBufferBit(player, BTN_ATTACK);
        player.blockCounterWindow = 0;
        player.invulnTimer = Math.max(player.invulnTimer, 14);
        startAttackMove(world, player, hero.counterAttack.id, "GUARD_COUNTER", 0);
        world.events.push({
          type: "guard_counter",
          tick: world.tick,
          playerId: player.id,
          pos: { ...player.pos },
        });
        return;
      }
      if (!(held & BTN_GUARD)) {
        player.blockCounterWindow = 0;
        player.state = move.mag > 0 ? "RUN" : "IDLE";
        player.stateFrame = 0;
        return;
      }
      if (move.mag > 0) {
        player.facing = yawFromDir(move.x, move.z);
        if (armed && "guardSpeed" in data) {
          player.vel.x = move.x * hero.moveSpeed * data.guardSpeed;
          player.vel.z = move.z * hero.moveSpeed * data.guardSpeed;
        }
      }
      return;
    }

    case "AIR_DASH":
    case "JUMP":
    case "FALL": {
      const jet = activeFlight(player);
      if (jet) {
        // ioFlyBuff switches back to the glide clip after the boost ends.
        // Keeping the jump key down refreshes thrust, releasing it preserves inertia.
        const floor = floorAt(getArena(world.arenaId), player.pos.x, player.pos.z, player.pos.y);
        player.flightLowTicks = floor !== null && player.pos.y - floor < jet.boost.offHeight
          ? (player.flightLowTicks ?? 0) + 1 : 0;
        player.bufferedButtons = 0;
        if (player.flightLowTicks > ticks(jet.boost.offTime) || (pressed & BTN_SKILL_T)) {
          endFlight(player);
          return;
        }
        if (held & BTN_JUMP) {
          player.vel.y = jet.boost.power;
          player.flightBoostTicks = ticks(jet.boost.duration);
        } else player.flightBoostTicks = Math.max(0, (player.flightBoostTicks ?? 0) - 1);
        if (move.mag) {
          player.vel.x = move.x * jet.flight;
          player.vel.z = move.z * jet.flight;
          player.facing = yawFromDir(move.x, move.z);
        } else {
          const speed = Math.hypot(player.vel.x, player.vel.z);
          if (speed) applyFriction(player, jet.boost.friction / speed);
        }
        player.state = player.vel.y > 0 ? "JUMP" : "FALL";
        return;
      }
      if (armed && data.jumpType === "CHARGE_COMBO_DEFENSE_JUMP" && (held & BTN_GUARD) &&
          !getSkillPress(activeButtons)) {
        player.airGuard = true;
        if (move.mag) player.facing = yawFromDir(move.x, move.z);
        return;
      }
      player.airGuard = undefined;
      const takeoffFacing = player.facing;
      if (player.state === "AIR_DASH") {
        if (player.stateFrame >= AIR_DASH_FRAMES) {
          player.state = player.vel.y > 0 ? "JUMP" : "FALL";
          player.stateFrame = 0;
          const forward = forwardFromYaw(player.facing);
          player.vel.x = forward.x * hero.moveSpeed * speed * AIR_DASH_EXIT_SPEED_SCALE;
          player.vel.z = forward.z * hero.moveSpeed * speed * AIR_DASH_EXIT_SPEED_SCALE;
        }
      } else if (move.mag > 0) {
        const axis = forwardFromYaw(takeoffFacing);
        const back = move.x * axis.x + move.z * axis.z < 0;
        const airRate = armed && back && "airBackSpeed" in data ? data.airBackSpeed :
          armed && "airSpeed" in data ? data.airSpeed : 0.92;
        const i = origin.steer(player.vel.x, player.vel.z, move.x, move.z, hero.moveSpeed, speed,
          airRate, MOVE_ACCEL_AIR, DT, 1) / 8;
        player.vel.x = doubles[i];
        player.vel.z = doubles[i + 1];
        if (!player.secondJump || player.state === "FALL") player.facing = yawFromDir(move.x, move.z);
      } else if (player.stateFrame > 4) {
        applyFriction(player, 3.5);
      }

      const swapTarget = getRequestedSwapIndex(player, activeButtons);
      if (tryStartSwap(player, swapTarget)) {
        player.bufferedButtons = 0;
        return;
      }
      const skillSlot = getSkillPress(activeButtons);
      if (skillSlot) {
        // Finger-roll chord grace window (AS, AD, ASD within first 4 frames of JUMP)
        const eqSkillId = player.equippedGear[skillSlot];
        if (
          eqSkillId &&
          isSkillReady(getSkill(eqSkillId), player.skillGauges[skillSlot]) &&
          !getSkill(eqSkillId).canUseInAir &&
          player.state === "JUMP" &&
          player.stateFrame <= 4 &&
          player.vel.y > 0
        ) {
          const arena = getArena(world.arenaId);
          const supportY = floorAt(arena, player.pos.x, player.pos.z, player.pos.y, 0.3);
          if (supportY !== null && player.pos.y - supportY <= 0.85) {
            player.pos.y = supportY;
            player.vel.y = 0;
            player.grounded = true;
          }
        }
        if (tryStartSkill(world, player, skillSlot, false, move)) {
          player.bufferedButtons = 0;
          return;
        }
      }
      // The starter AirDumbling armor grants a second jump, not an evolution dash.
      // An unsupported aerial double-tap must not become a ground action on landing.
      consumeBufferBit(player, BTN_DASH);
      // The second jump becomes available after the first 50 ms.
      if (!holdingBomb(player) && (activeButtons & BTN_JUMP) && player.jumpsRemaining > 0 && player.stateFrame >= 3) {
        consumeBufferBit(player, BTN_JUMP);
        const sin = Math.sin(takeoffFacing), cos = Math.cos(takeoffFacing);
        const forward = sin * move.x + cos * move.z;
        const side = cos * move.x - sin * move.z;
        player.secondJump = Math.abs(forward) >= Math.abs(side)
          ? (forward >= 0 ? "front" : "back") : (side > 0 ? "right" : "left");
        player.jumpsRemaining--;
        player.vel.y = player.buffs.small ? LS_BUFFS["021MB_ASD_State"].jump / 100 :
          (armed && data.doubleJump) || LS_BUFFS["007_AirDumbling_Passive"].jump / 100;
        if (move.mag > 0) {
          player.vel.x = move.x * hero.moveSpeed * speed * 0.96;
          player.vel.z = move.z * hero.moveSpeed * speed * 0.96;
          player.facing = takeoffFacing;
        }
        player.state = "JUMP";
        player.stateFrame = 0;
        world.events.push({
          type: "jump",
          tick: world.tick,
          playerId: player.id,
          pos: { ...player.pos },
        });
        return;
      }
      if (activeButtons & BTN_ATTACK) {
        consumeBufferBit(player, BTN_ATTACK);
        if (!player.airAttackUsed) {
          if (!holdingBomb(player) && armed && data.jumpType === "AIM_JUMP") {
            const gun = magazine(player);
            if (gun && gun.value < gun.cost) return;
            beginCharge(world, player, move);
            aimJumpBow(world, player, move, held);
            return;
          }
          player.airAttackUsed = true;
          const aerial = holdingBomb(player) ? getHero("captain_hook").bombThrowAir! : hero.jumpAttack;
          startAttackMove(world, player, aerial.id, "JUMP_ATTACK", 0, null, move.mag === 0);
          return;
        }
      }
      if (player.state === "JUMP" && player.vel.y <= 0) {
        player.state = "FALL";
        player.stateFrame = 0;
      }
      return;
    }

    case "IDLE":
    case "RUN": {
      if (player.grounded) {
        player.jumpsRemaining = maxJumps;
      }
      const swapTarget = getRequestedSwapIndex(player, activeButtons);
      if (tryStartSwap(player, swapTarget)) {
        player.bufferedButtons = 0;
        return;
      }

      const skillSlot = getSkillPress(activeButtons);
      if (skillSlot && tryStartSkill(world, player, skillSlot, false, move)) {
        player.bufferedButtons = 0;
        return;
      }

      if (held & BTN_GUARD) {
        player.highJumpReady = undefined;
        player.state = "GUARD";
        player.stateFrame = 0;
        return;
      }

      if ((activeButtons & BTN_JUMP) || player.highJumpReady !== undefined) {
        consumeBufferBit(player, BTN_JUMP);
        player.secondJump = undefined;
        let lift = jumpVelocity;
        // HighJump, AimJump and AutoShotJump all boost a fully held ground jump.
        if (armed && "jumpExtra" in data) {
          player.highJumpReady = (player.highJumpReady ?? 0) + 1;
          if (held & BTN_JUMP) {
            if (player.highJumpReady < ticks(data.jumpCharge)) {
              applyFriction(player, 24);
              return;
            }
            lift *= data.jumpExtra;
          }
        }
        player.highJumpReady = undefined;
        player.vel.y = lift;
        player.grounded = false;
        player.jumpsRemaining = Math.max(0, maxJumps - 1);
        player.state = "JUMP";
        player.stateFrame = 0;
        world.events.push({ type: "jump", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        return;
      }

      if ((activeButtons & BTN_DASH) && player.dashCooldown === 0) {
        consumeBufferBit(player, BTN_DASH);
        if (move.mag > 0) {
          player.facing = yawFromDir(move.x, move.z);
        }
        player.dashCooldown = DASH_COOLDOWN_FRAMES;
        if (dashType === "EXTEND_ASSAULT_DASH" || dashType === "ASSAULT_DASH") {
          // ioExtendAssaultDash starts the attack directly. Its fire_sliding
          // marker supplies the only forward impulse.
          player.vel.x = player.vel.z = 0;
          startAttackMove(world, player, hero.dashAttack.id, "DASH_ATTACK", 0, null, !move.mag);
          return;
        }
        const rolling = dashType === "ROLLING_AIM";
        player.state = rolling ? "DASH" : "SPRINT";
        player.stateFrame = 0;
        player.dashTimer = rolling && roll ? ticks(roll.duration * roll.rate + roll.delay) : DASH_DURATION_FRAMES;
        const fwd = forwardFromYaw(player.facing);
        if (rolling) {
          const velocity = (roll ? roll.force / 100 : hero.dashSpeed) * dashRate;
          player.vel.x = fwd.x * velocity;
          player.vel.z = fwd.z * velocity;
          world.events.push({ type: "dash", tick: world.tick, playerId: player.id, pos: { ...player.pos } });
        } else accelerateGround(player, move.mag ? move : fwd, hero.dashSpeed * dashRate);
        return;
      }

      // Charging starts from a new press. Holding through recovery cannot
      // trigger another thrust or accidentally recast after a skill.
      if (activeButtons & BTN_ATTACK) {
        consumeBufferBit(player, BTN_ATTACK);
        if (move.mag > 0) {
          player.facing = yawFromDir(move.x, move.z);
        }
        if (holdingBomb(player)) {
          startAttackMove(world, player, getHero("captain_hook").holdAttack.id, "HOLD_ATTACK", 0, null, !move.mag);
          return;
        }
        const index = player.nextBasic?.index ?? 0;
        player.nextBasic = undefined;
        startAttackMove(world, player, hero.basicCombo[index].id, "ATTACK_COMBO", index, null, move.mag === 0);
        return;
      }

      if (move.mag > 0) {
        accelerateGround(player, move, hero.moveSpeed * speed);
        player.facing = yawFromDir(move.x, move.z);
        player.state = "RUN";
      } else {
        slowGround(player);
        player.state = "IDLE";
      }
      return;
    }
  }
}
