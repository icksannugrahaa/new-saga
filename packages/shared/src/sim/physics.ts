import { LS_BUFFS, LS_COMMON, LS_HEROES, LS_GEAR } from "../data/catalog/lsAttackCues.js";
import { floorAt } from "../data/arenas/terrain.js";
import { doubles, groundSlide, origin } from "./wasm/origin.js";
import { findMoveDef, weaponHero } from "../data/heroes/index.js";
import { EXPANSION_IDS, type HeroId } from "../types/index.js";
import type {
  ArenaDef,
  PlayerState,
  RailingState,
  Vec3,
} from "../types/index.js";
import {
  AIR_DRAG,
  DT,
  GRAVITY,
  GROUND_FRICTION,
  JUGGLE_GRAVITY_SCALE_BASE,
  JUGGLE_GRAVITY_SCALE_STEP,
  JUGGLE_MAX_GRAVITY_SCALE,
  MAX_FALL_SPEED,
  WALL_BOUNCE_MIN_SPEED,
  WALL_BOUNCE_VEL_Y,
} from "./constants.js";

export function isOverArena(pos: Vec3, arena: ArenaDef, radius = 0.2): boolean {
  return floorAt(arena, pos.x, pos.z, Infinity, radius) !== null;
}

export function normalizeMoveInput(
  moveX: number,
  moveZ: number
): { x: number; z: number; mag: number } {
  const i = origin.normalizeInput(moveX, moveZ) / 8;
  return { x: doubles[i], z: doubles[i + 1], mag: doubles[i + 2] };
}

export function yawFromDir(x: number, z: number): number {
  return Math.atan2(x, z);
}

const roomGravityWeapons = new Set<HeroId>([...EXPANSION_IDS, "viking", "taekwon", "titan_heavy", "fire_mage"]);

export function forwardFromYaw(yaw: number): { x: number; z: number } {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export const boosters = {
  Flight: LS_BUFFS["005_Flight_750+"],
  Flight2: LS_BUFFS["011_Flight_1000+"],
  Flight3: LS_BUFFS["013_Flight_1250+"],
};

export function activeFlight(player: PlayerState) {
  const source = player.flightSource;
  if (!source || !player.buffs.flight || player.grounded ||
      (player.state !== "JUMP" && player.state !== "FALL")) return;
  return { ...boosters[source], owner: LS_GEAR[source].hero };
}

export function applyFriction(player: PlayerState, rate: number): void {
  const i = origin.friction(player.vel.x, player.vel.z, rate, DT) / 8;
  player.vel.x = doubles[i];
  player.vel.z = doubles[i + 1];
}

export type PhysicsStepResult = {
  landed: boolean;
  impactSpeed?: number;
  droppedOut: boolean;
  wallBounced: boolean;
  triggeredJumpPadId: string | null;
  brokenRailing: { id: string; pos: Vec3 } | null;
};

export function integratePlayerPhysics(
  player: PlayerState,
  arena: ArenaDef,
  hurtboxRadius: number,
  railings?: Record<string, RailingState>
): PhysicsStepResult {
  const wasGrounded = player.grounded;
  let impactSpeed = 0;
  let landed = false;
  let droppedOut = false;
  let wallBounced = false;
  let triggeredJumpPadId: string | null = null;
  let brokenRailing: { id: string; pos: Vec3 } | null = null;

  const before = player.groundSpeedBefore;
  player.groundSpeedBefore = undefined;
  if (player.state === "DROP_OUT" || player.state === "KO") {
    return { landed, droppedOut, wallBounced, triggeredJumpPadId, brokenRailing };
  }

  // Sample public_fall at fixed ticks until the knock_down marker. Skip normal
  // gravity and landing damage while the impact animation drives the rebound.
  if (player.state === "AIR_JUGGLE" && player.impactFloor !== undefined) {
    const curve = LS_COMMON.impact[player.impactSide ?? "fr"];
    const next = player.stateFrame + 1;
    player.pos.y = player.impactFloor + (curve[next] ?? 0);
    landed = player.grounded = next >= curve.length - 1;
    return { landed, droppedOut, wallBounced, triggeredJumpPadId, brokenRailing };
  }

  const action = player.activeMoveId ? findMoveDef(weaponHero(player), player.activeMoveId) : null;
  let correctionX = 0, correctionZ = 0;
  // The FSM sets velocity after physics. Carry the prior scalar through
  // snapshots so ProcessCurMoveSpeed uses the mean speed on the next step.
  if (before !== undefined && (player.state === "IDLE" || player.state === "RUN" ||
      player.state === "SPRINT" || player.state === "HOLD_CHARGE" || action?.moveAttack)) {
    const after = Math.hypot(player.vel.x, player.vel.z);
    if (after > 0) {
      const correction = (before / after - 1) * DT * 0.5;
      correctionX = player.vel.x * correction;
      correctionZ = player.vel.z * correction;
    }
  }
  // Horizontal friction for states without direct movement control
  const controlledMove =
    (action?.moveAttack && player.stateFrame >= (action.preFrames ?? 0)) ||
    player.state === "DASH" ||
    player.state === "SPRINT" ||
    player.state === "HOLD_CHARGE" ||
    player.state === "RUN" ||
    player.state === "IDLE" ||
    player.state === "JUMP" ||
    player.state === "FALL";

  if (!controlledMove) {
    const impulse = action?.thirdImpulse && player.stateFrame >= action.thirdImpulse.frame ? action.thirdImpulse :
      action?.secondImpulse && player.stateFrame >= action.secondImpulse.frame ? action.secondImpulse : action?.selfImpulse;
    if (player.grounded) {
      if (!action?.rushSpeed || player.stateFrame < action.startupFrames) {
        const friction = impulse && player.stateFrame >= (impulse.frame ?? 0) ? impulse.friction : undefined;
        // Sprint attacks retain speed until fire_sliding. Savage swings and
        // Robin's crossing shot use room friction once their slide begins.
        const savageSwing = action?.branchCount && weaponHero(player) === "titan_heavy";
        const hookDash = action?.contactTrack === "captain_hook.atk_dash" || action?.contactTrack === "captain_hook.dash_hold";
        if (action?.sprintSlide || hookDash || (friction && (action?.passThrough || savageSwing))) {
          if (friction) {
            const v = Math.hypot(player.vel.x, player.vel.z);
            if (v > 0) {
              const slide = groundSlide(v, friction);
              // ProcessForceMove integrates displacement before clamping speed.
              const correction = (slide.distance - slide.speed * DT) / v;
              correctionX = player.vel.x * correction;
              correctionZ = player.vel.z * correction;
              player.vel.x *= slide.speed / v;
              player.vel.z *= slide.speed / v;
            }
          }
        } else if (player.state === "HITSTUN" && player.woundType === 4) {
          // Strong stiff uses constant floor deceleration instead of exponential drag.
          const speed = Math.hypot(player.vel.x, player.vel.z);
          if (speed) applyFriction(player, GROUND_FRICTION / speed);
        } else applyFriction(player, friction ?? GROUND_FRICTION * 0.65);
      }
    } else {
      const slide = player.state === "HOLD_ATTACK" || action?.airPunch || action?.airSkillGravity ? impulse : undefined;
      applyFriction(player, slide?.friction && player.stateFrame >= (slide.frame ?? 0)
        ? slide.friction : AIR_DRAG * 0.5);
    }
  }

  const jet = activeFlight(player);
  if (jet) {
    player.vel.y = Math.max(-MAX_FALL_SPEED, player.vel.y - jet.boost.gravity * DT);
  } else if (!player.grounded) {
    const juggle = player.state === "AIR_JUGGLE";
    const room = (juggle && player.useRoomGravity) ||
      (["JUMP", "JUMP_ATTACK", "FALL"].includes(player.state) && roomGravityWeapons.has(weaponHero(player))) ||
      player.state === "BREAK_FALL" || action?.airSkillGravity;
    const scale = juggle ? JUGGLE_GRAVITY_SCALE_BASE :
      player.activeMoveId === "ik_jump_hold_atk" ? LS_HEROES.iron_knight.diveGravity :
      action?.airPunch?.gravity ?? (player.teleportWait !== undefined ? 0 : JUGGLE_GRAVITY_SCALE_BASE);
    // A rebound uses the arena gravity after its first impact. NaN means no float override.
    player.vel.y = origin.fallSpeed(player.vel.y, GRAVITY, scale, juggle ? player.juggleCount : -1,
      JUGGLE_GRAVITY_SCALE_STEP, JUGGLE_MAX_GRAVITY_SCALE, LS_COMMON.mapGravity,
      room ? action?.airSkillGravity ?? 1 : 0,
      action?.contactTrack === "titan_heavy.jump_hold" ? LS_HEROES.titan_heavy.jumpAttackGravity : -1,
      juggle && player.reboundGravity ? player.bouncedInJuggle ? 1 : player.reboundGravity : 0,
      juggle && player.buffs.float ? player.floatGravity ?? 0 : NaN,
      juggle ? Math.max(MAX_FALL_SPEED, LS_COMMON.fallSpeed) : MAX_FALL_SPEED, DT);
  }

  const { x: prevX, y: prevY, z: prevZ } = player.pos;
  const i = origin.integrate(prevX, prevY, prevZ, player.vel.x, player.vel.y, player.vel.z,
    DT, correctionX, correctionZ, 0) / 8;
  player.pos.x = doubles[i];
  player.pos.y = doubles[i + 1];
  player.pos.z = doubles[i + 2];

  // The Sky platforms are one-way. On imported maps slide along a high
  // step until the feet clear it, without blocking a lower, overlapping deck.
  const step = wasGrounded ? 0.32 : 0.12;
  const ceiling = Math.max(prevY, player.pos.y) + step;
  if (arena.id !== "sky_platform") {
    const blocked = (x: number, z: number) =>
      floorAt(arena, x, z, ceiling) === null && floorAt(arena, x, z) !== null;
    if (blocked(player.pos.x, player.pos.z)) {
      if (!blocked(prevX, player.pos.z)) {
        player.pos.x = prevX;
        player.vel.x = 0;
      } else if (!blocked(player.pos.x, prevZ)) {
        player.pos.z = prevZ;
        player.vel.z = 0;
      } else {
        player.pos.x = prevX;
        player.pos.z = prevZ;
        player.vel.x = player.vel.z = 0;
      }
    }
  }
  const ground = floorAt(arena, player.pos.x, player.pos.z, ceiling, hurtboxRadius * 0.4);
  player.grounded = false;
  if (ground !== null && player.vel.y <= 0 && player.pos.y <= ground + (wasGrounded ? step : 0)) {
    player.pos.y = ground;
    impactSpeed = -player.vel.y;
    player.vel.y = 0;
    player.grounded = true;
    landed = !wasGrounded;
  }

  // Trigger on entering the pad. A stationary landing must allow walking off.
  if (arena.jumpPads.length) {
    const pad = arena.jumpPads.find(p => Math.hypot(player.pos.x - p.x, player.pos.z - p.z) <= p.radius);
    if (!pad) player.lastJumpPad = undefined;
    else if (player.grounded && player.lastJumpPad !== pad.id) {
      player.lastJumpPad = pad.id;
      landed = false;
      player.vel.y = pad.launchVy;
      player.grounded = false;
      player.pos.y += 0.45;
      triggeredJumpPadId = pad.id;
    }
  }

  if (player.pos.y < arena.dropZoneY) {
    droppedOut = true;
  }

  // Pillar collision & Lost Saga Wall-Bounce
  const vulnerableToBounce =
    player.state === "HITSTUN" ||
    player.state === "AIR_JUGGLE" ||
    player.state === "FAINT" ||
    player.state === "KNEEL_FAINT";

  // Negative durability denotes an unbreakable obstacle.
  function wall(x: number, z: number, width: number, depth: number, hp: number) {
    const { pos, vel } = player;
    const ptr = origin.wallContact(pos.x, pos.z, vel.x, vel.y, vel.z, hurtboxRadius,
      x, z, width, depth, hp, Number(vulnerableToBounce), Number(player.wallBouncedInCombo),
      WALL_BOUNCE_MIN_SPEED, WALL_BOUNCE_VEL_Y);
    if (!ptr) return hp;
    const j = ptr / 8;
    pos.x = doubles[j];
    pos.z = doubles[j + 1];
    vel.x = doubles[j + 2];
    vel.y = doubles[j + 3];
    vel.z = doubles[j + 4];
    if (doubles[j + 6]) {
      player.grounded = false;
      player.wallBouncedInCombo = wallBounced = true;
    }
    return doubles[j + 5];
  }

  for (const pillar of arena.pillars) {
    if (player.pos.y <= arena.surfaceY + pillar.height)
      wall(pillar.x, pillar.z, pillar.halfSize, pillar.halfSize, -1);
  }

  if (railings) {
    for (const rDef of arena.railings) {
      const rState = railings[rDef.id];
      if (!rState || rState.broken) continue;
      const railY = floorAt(arena, rDef.x, rDef.z) ?? arena.surfaceY;
      if (player.pos.y > railY + rDef.height || player.pos.y < railY - 0.5) continue;
      rState.hp = wall(rDef.x, rDef.z, rDef.halfWidth, rDef.halfDepth, rState.hp);
      if (rState.hp <= 0) {
        rState.broken = true;
        brokenRailing = { id: rDef.id, pos: { x: rDef.x, y: railY + 0.7, z: rDef.z } };
      }
    }
  }

  return { landed, droppedOut, wallBounced, triggeredJumpPadId, brokenRailing, impactSpeed };
}
