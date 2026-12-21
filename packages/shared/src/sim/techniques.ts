import { doubles, origin } from "./wasm/origin.js";
import { floorAt } from "../data/arenas/terrain.js";
import { getArena } from "../data/arenas/sky_platform.js";
import type { HeroId, PlayerState, SkillBuff, SkillDef, Vec3, WorldState } from "../types/index.js";
import { DT } from "./constants.js";
import { forwardFromYaw } from "./physics.js";

import { LS_GEAR, LS_HEROES } from "../data/catalog/lsAttackCues.js";
import { EXPANSION_IDS } from "../types/index.js";
import { weaponHero } from "../data/heroes/index.js";
import { ticks } from "../data/attackTiming.js";

function charge(id: HeroId, label: string) {
  const data = LS_HEROES[id];
  const start = Math.ceil(data.charge / (1000 * DT));
  return { start, full: start + ("gatherMs" in data ? ticks(data.gatherMs) : "equipMs" in data ? ticks(data.equipMs) : "aim" in data ? ticks(data.aim) : 0), label };
}

export const CHARGE_PROFILE: Record<HeroId, ReturnType<typeof charge>> = {
  ...Object.fromEntries(EXPANSION_IDS.map(id => {
    const data = LS_HEROES[id];
    const label = data.weaponType === "HEAL_STAFF" ? "Heal" : data.weaponType === "MAGIC_STAFF" ? "Target" :
      data.dashType === "ROLLING_AIM" ? "Aim" : data.weaponType === "MINE" ? "Mine" : data.weaponType === "HOOK" ? "Arm bomb" : "Strike";
    return [id, charge(id, label)];
  })) as Record<typeof EXPANSION_IDS[number], ReturnType<typeof charge>>,
  iron_knight: charge("iron_knight", "Thrust"),
  shadow_ranger: charge("shadow_ranger", "Aim"),
  titan_heavy: charge("titan_heavy", "Crush"),
  fire_mage: charge("fire_mage", "Target"),
  kage_ninja: charge("kage_ninja", "Lunge"),
  taekwon: charge("taekwon", "Launch"),
  viking: charge("viking", "Cleave"),
  wild_boxer: charge("wild_boxer", "Step"),
};

export function emptyBuffs(): Record<SkillBuff, number> {
  return { parrot: 0, dragon: 0, armor: 0, lightning: 0, toxic: 0, venom: 0, march: 0, float: 0, flight: 0,
    selfHeal: 0, allyHeal: 0, ward: 0, power: 0, small: 0, cloak: 0, coldResist: 0, haste: 0, giant: 0, fireResist: 0 };
}

export function applyBuff(world: WorldState, player: PlayerState, buff: NonNullable<SkillDef["buff"]>) {
  for (const ally of world.players) {
    if (ally.team !== player.team || ["KO", "PRISONER", "DROP_OUT"].includes(ally.state)) continue;
    ally.buffs[buff.kind] = origin.buffDuration(ally.buffs[buff.kind], buff.duration,
      Number(ally === player), buff.radius ?? 0, ally.pos.x - player.pos.x,
      ally.pos.y - player.pos.y, ally.pos.z - player.pos.z);
  }
}

function arenaPoint(world: WorldState, from: Vec3, x: number, z: number): Vec3 {
  const arena = getArena(world.arenaId);
  x = Math.max(-arena.halfWidth + 0.6, Math.min(arena.halfWidth - 0.6, x));
  z = Math.max(-arena.halfDepth + 0.6, Math.min(arena.halfDepth - 0.6, z));
  // A blink can cross gaps but must end on a real surface.
  const steps = Math.ceil(Math.hypot(x - from.x, z - from.z) / 0.2);
  for (let i = steps; i > 0; i--) {
    const tx = from.x + (x - from.x) * i / steps;
    const tz = from.z + (z - from.z) * i / steps;
    const y = floorAt(arena, tx, tz);
    if (y !== null) return { x: tx, y, z: tz };
  }
  return { ...from };
}

export function spellPoint(world: WorldState, player: PlayerState, move?: { x: number; z: number }): Vec3 {
  const data = LS_HEROES[weaponHero(player)];
  if (data.weaponType === "HEAL_STAFF") return { ...player.pos };
  const staff = "circleRange" in data ? data : LS_HEROES.fire_mage;
  let x = player.spellTarget?.x;
  let z = player.spellTarget?.z;
  if (x === undefined || z === undefined) {
    const forward = forwardFromYaw(player.facing);
    x = player.pos.x + forward.x * staff.circleOffset;
    z = player.pos.z + forward.z * staff.circleOffset;
    let nearest: number = staff.circleRange;
    for (const enemy of world.players) {
      if (enemy.team === player.team || enemy.buffs.cloak || ["KO", "DROP_OUT", "PRISONER"].includes(enemy.state)) continue;
      const dx = enemy.pos.x - player.pos.x;
      const dz = enemy.pos.z - player.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance > nearest || dx * forward.x + dz * forward.z < distance * 0.5) continue;
      nearest = distance;
      x = enemy.pos.x;
      z = enemy.pos.z;
    }
  }
  const speed = "circleSpeed" in staff ? staff.circleSpeed : LS_HEROES.fire_mage.circleSpeed;
  const i = origin.aimPoint(x - player.pos.x, z - player.pos.z, move?.x ?? 0, move?.z ?? 0,
    speed, DT, staff.circleRange) / 8;
  return arenaPoint(world, player.pos, player.pos.x + doubles[i], player.pos.z + doubles[i + 1]);
}

export function teleportPoint(world: WorldState, player: PlayerState, move?: { x: number; z: number }) {
  const { offset, speed, range } = LS_GEAR.Teleort;
  const fwd = forwardFromYaw(player.facing);
  const prev = player.spellTarget;
  const i = prev && move
    ? origin.aimPoint(prev.x - player.pos.x, prev.z - player.pos.z, move.x, move.z, speed, DT, range) / 8
    : origin.aimPoint(fwd.x * offset, fwd.z * offset, 0, 0, 0, DT, range) / 8;
  return arenaPoint(world, player.pos, player.pos.x + doubles[i], player.pos.z + doubles[i + 1]);
}

export function blink(world: WorldState, player: PlayerState, reverse: boolean, track = false) {
  if (track) {
    const distance = (p: PlayerState) => Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
    const target = world.players.filter(p => p.team !== player.team && !p.buffs.cloak && p.hp > 0 &&
      !["KO", "DROP_OUT", "PRISONER"].includes(p.state) && distance(p) <= LS_GEAR.Death_Tracking.radius / 100)
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!target) return false;
    const face = forwardFromYaw(target.facing);
    const gap = LS_GEAR.Death_Tracking.backMove;
    player.spellTarget = arenaPoint(world, player.pos, target.pos.x - gap * face.x, target.pos.z - gap * face.z);
    player.facing = target.facing;
    reverse = false;
  }
  const forward = forwardFromYaw(player.facing);
  const { offset } = reverse ? LS_GEAR.FastTeleport : LS_GEAR.Teleort;
  const dest = player.spellTarget ?? arenaPoint(world, player.pos,
    player.pos.x + forward.x * offset, player.pos.z + forward.z * offset);
  if (getArena(world.arenaId).pillars.some(p => Math.abs(p.x - dest.x) < p.halfSize + 0.6 &&
      Math.abs(p.z - dest.z) < p.halfSize + 0.6)) return false;
  if (!player.grounded) dest.y = Math.max(player.pos.y, dest.y);
  player.pos = dest;
  player.vel = { x: 0, y: 0, z: 0 };
  if (reverse) player.facing += Math.PI;
  return true;
}
