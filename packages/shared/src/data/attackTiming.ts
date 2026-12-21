import { TICK_RATE } from "../sim/constants.js";
import { EXPANSION_IDS, type AttackMoveDef, type HeroId } from "../types/index.js";
import { LS_COMMON, LS_HEROES, LS_MOVES, LS_ATTRIBUTES, LS_BUFFS } from "./catalog/lsAttackCues.js";

type Motion = {
  skipStart?: number; skipEnd?: number;
  trackingCone?: Omit<NonNullable<AttackMoveDef["tracking"]>, "end">;
  lifts?: readonly number[]; jumpCancels?: readonly number[];
  slide3?: number; force3?: number; friction3?: number;
  jumpGravity?: number; jump?: { at: number; up: number };
  returnMs?: number; reaction?: string; extraTap?: boolean; rate: number; duration: number; pre?: number; delay: number; slide?: number; tracking?: number; reserve?: number;
  fire: readonly number[]; end: readonly number[]; hits: readonly number[]; angles?: readonly number[];
  slide2?: number; force2?: number; friction2?: number;
  wound?: number; force?: number; friction?: number;
};
type Attribute = {
  refresh?: number;
  terrainGap?: number;
  reversePush?: boolean;
  guardRate?: number; down?: boolean; downPush?: number; downBlow?: number; pitch?: number; lift?: number; collisionMs?: number; burn?: Extract<keyof typeof LS_BUFFS, `004_Fire_BurnState_${string}` | "004MB_Dash_Effect">;
  rebound?: number; reboundPush?: number; reboundGravity?: number; fastGetup?: boolean;
  damage: number; push: number; blow: number; airPush: number; airBlow: number; target: number; startHeight?: number; speed?: number; range?: number; radius?: number; angle?: number; guardBreak?: number };
type Effect = {
  moveAttack?: { turn: boolean; skipCollision: boolean }; runRate?: number;
  rangeMs?: number; loop?: number; end?: number; runSpeed?: number; run?: number; circle?: number; radius?: number };

export const ticks = (ms: number) => Math.round(ms * TICK_RATE / 1000);

export type MoveTemplate = Omit<AttackMoveDef,
  "animClip" | "startupFrames" | "activeFrames" | "recoveryFrames" | "damage" |
  "knockbackGround" | "knockbackAir" | "launches">;

const launches = (target: number) => [1, 7, 8, 9, 13].includes(target);

const reaction = (attr: Attribute) => ({
  guardRate: attr.guardRate, canHitGrounded: !!attr.down, downPush: attr.downPush, downBlow: attr.downBlow, woundType: attr.target,
  burn: attr.burn ? { maxTime: ticks(LS_BUFFS[attr.burn].maxTime), minTime: ticks(LS_BUFFS[attr.burn].minTime) } : undefined,
  reversePush: attr.reversePush,
  damage: attr.damage, breaksGuard: !!attr.guardBreak,
  knockbackGround: { forward: attr.push, up: attr.blow },
  knockbackAir: { forward: attr.airPush, up: attr.airBlow },
});

// A fan shares one fire window but can use a different reaction for each arrow.
// Resolve it once at launch, without sending the entire fan in each snapshot.
export function volleyMove(move: AttackMoveDef, shot: number): AttackMoveDef {
  const track = LS_MOVES[move.contactTrack as keyof typeof LS_MOVES];
  const id = track?.hits[shot];
  if (id === undefined || id === track.hits[0]) return move;
  const attr: Attribute = LS_ATTRIBUTES[id];
  return { ...move, ...reaction(attr), damage: move.damage, launches: launches(attr.target) };
}

export function clientMove(hero: HeroId | "human", key: string, move: MoveTemplate, effect: Effect = {}): AttackMoveDef {
  const raw: Motion = LS_MOVES[(hero + "." + key) as keyof typeof LS_MOVES];
  if (!raw) throw Error("Missing client action " + hero + "." + key);
  const basic = hero !== "human" && /^atk_\d+$/.test(key);
  const pre = ticks(raw.pre ?? 0);
  const frame = (ms: number) => Math.max(1, pre + ticks(ms * raw.rate));
  const attrs: Attribute[] = raw.hits.map(id => (LS_ATTRIBUTES as Record<number, Attribute>)[id]);
  const first = attrs[0];
  // The warning circle expires independently of the falling projectile.
  const descent = move.groundTarget && first?.startHeight && first.speed ? {
    height: first.startHeight,
    frames: Math.ceil(TICK_RATE * first.startHeight / first.speed),
    circleFrames: ticks(effect.circle ?? 0),
  } : undefined;
  const windows: [number, number][] = [];
  const contacts: NonNullable<AttackMoveDef["contacts"]> = [];
  // Adjacent ANI markers can describe one fan. A timed burst has separate
  // fire windows even if each round also has its own angular offset.
  const burst = key === "skill_weapon" && (hero === "western_gunman" || hero === "infantryman");
  for (const [i, ms] of raw.fire.entries()) {
    const start = frame(ms) + (descent?.frames ?? 0);
    if (windows.at(-1)?.[0] === start || (raw.angles && !burst && windows.length)) continue;
    const end = raw.end.find(t => t >= ms);
    windows.push([start, end === undefined ? start : Math.max(start, frame(end))]);
    if (first) contacts.push(reaction(attrs[i] ?? first));
  }
  const area = !!effect.radius && move.stunFrames !== undefined;
  const startupFrames = windows[0]?.[0] ?? frame(raw.duration);
  const last = move.warCry && effect.rangeMs ? startupFrames + ticks(effect.rangeMs) - 1 :
    effect.run && !effect.moveAttack ? startupFrames + ticks(effect.run) - 1 :
    windows.at(-1)?.[1] ?? (area ? startupFrames : startupFrames - 1);
  const loopFrames = ticks(effect.loop ?? 0);
  const finishFrames = ticks(effect.end ?? 0);
  const motionEnd = frame(raw.duration);
  const returnFrames = ticks(raw.returnMs ?? 0);
  // ioMoveAttackSkill loops the native ANI for run_duration. Only fire_s
  // through fire_e deal damage, even while the player can still steer.
  const moveEnd = effect.moveAttack && effect.run ? pre + ticks(effect.run)
    : motionEnd + ticks(raw.delay) + loopFrames + finishFrames + returnFrames;
  const total = Math.max(last + 1, moveEnd);
  const reserve = frame(raw.reserve ?? raw.duration / 2);
  const branching = (hero === "titan_heavy" || hero === "viking" || hero === "taekwon") && (basic || key.startsWith("release"));
  const trackJump = (key === "atk_jump" && (hero === "titan_heavy" || hero === "viking" || hero === "taekwon")) ||
    (hero === "titan_heavy" && key === "jump_hold");
  // Only melee uses the weapon cone. Aimed shots and ground circles have
  // their own input handling, and skills must opt in via use_auto_target_value.
  const melee = !key.includes("skill_") && !move.spawnProjectile && !move.groundTarget;
  const useWeapon = melee && EXPANSION_IDS.some(id => hero === id);
  const cone = raw.trackingCone ?? (hero !== "human" && (useWeapon || branching || trackJump)
    ? LS_HEROES[hero].tracking : undefined);
  const chain = move.nextComboId && (basic || hero === "human" || branching);
  const bowShot = hero === "shadow_ranger" && first?.target === 4 && move.spawnProjectile;
  const airPunch = hero === "wild_boxer" && key === "jump_skill_weapon" && raw.jump && raw.jumpGravity
    ? { liftFrame: frame(raw.jump.at), lift: raw.jump.up, gravity: raw.jumpGravity } : undefined;
  const final = attrs.at(-1);
  // WeaponAttribute.h uses these BlowTargetType values for airborne and bounce reactions.
  const launch = final && launches(final.target);
  const ready = key.includes("skill_") ? key.replace("skill_", "ready_") :
    basic && hero !== "fire_mage" ? "ready_" + key : "idle";
  const result: AttackMoveDef = {
    airSkillGravity: hero === "viking" || hero === "taekwon" ? raw.jumpGravity : undefined,
    liftFrames: raw.lifts?.map(frame), jumpCancels: raw.jumpCancels?.map(frame),
    ...move, descent, airPunch, contactTrack: hero + "." + key, returnFrames,
    reactionClip: bowShot ? "wound_public_wound_04_action" : raw.reaction,
    branchCount: branching ? LS_HEROES[hero].extendCount : undefined,
    tracking: cone ? { ...cone, end: raw.tracking ? frame(raw.tracking) : 0 } : undefined,
    reserveFrame: chain ? reserve : undefined,
    animClip: key, preFrames: pre, preClip: pre ? ready : undefined,
    startupFrames, activeFrames: last - startupFrames + 1, recoveryFrames: total - last - 1,
    motionFrames: frame(raw.duration) - pre, loopFrames, finishFrames,
    ...(first ? reaction(first) : { damage: 0, knockbackGround: { forward: 0, up: 0 }, knockbackAir: { forward: 0, up: 0 } }),
    contacts: windows.length > 1 ? contacts : undefined,
    launches: !!launch && !move.pull,
    groundBounce: final?.target === 9,
    reboundSpeed: final?.rebound, reboundPush: final?.reboundPush, reboundGravity: final?.reboundGravity, fastGetup: final?.fastGetup,
    causesFaint: !!move.stunFrames || final?.target === 5 || final?.target === 6,
    moveAttack: effect.moveAttack && {
      speedRate: effect.runRate ?? 1, turn: effect.moveAttack.turn,
      refreshTicks: ticks(first?.refresh ?? 0),
      skip: effect.moveAttack.skipCollision ? [pre, total] :
        raw.skipStart != null && raw.skipEnd != null ? [frame(raw.skipStart), frame(raw.skipEnd)] : undefined,
    },
    rushSpeed: effect.runSpeed,
    hitWindows: windows.length > 1 ? windows : undefined,
    cancelWindow: chain ? [motionEnd, total] :
      move.nextComboId || raw.extraTap ? [Math.max(last+1, reserve), total-1] : undefined,
    hitstunFrames: bowShot ? ticks(LS_COMMON.stiffMs) : raw.wound ? ticks(raw.wound) : move.hitstunFrames,
    breaksGuard: first ? !!first.guardBreak : move.breaksGuard,
    thirdImpulse: raw.force3 != null && raw.slide3 != null
      ? { forward: raw.force3 / 100, up: 0, frame: frame(raw.slide3), friction: raw.friction3 } : undefined,
    secondImpulse: raw.force2 != null && raw.slide2 != null
      ? { forward: raw.force2 / 100, up: 0, frame: frame(raw.slide2), friction: raw.friction2 } : undefined,
    selfImpulse: raw.force != null && raw.slide != null
      ? { forward: raw.force / 100, up: 0, frame: frame(raw.slide), friction: raw.friction } : undefined,
  };
  // The hammer's first contact is melee. The second travels along the floor.
  if (attrs[1]?.speed && attrs[1].range && !move.spawnProjectile && windows.length === 2) {
    const { speed, range } = attrs[1];
    result.followUp = {
      terrainGap: attrs[1].terrainGap,
      speed, lifetimeFrames: Math.ceil(TICK_RATE * range / speed), piercing: true, radius: 0.85,
      spawnOffset: { x: 0, y: 0.45, z: 0.8 }, color: "#fb923c",
    };
  }
  const radius = area ? effect.radius : move.groundTarget ? first?.radius : undefined;
  if (radius) result.hitbox = { type: "sphere", offset: { x: 0, y: 1, z: 0 }, size: { x: radius, y: radius, z: radius } };
  if (move.spawnProjectile && first) {
    const spec = move.spawnProjectile;
    const speed = first.speed ?? spec.speed;
    const count = windows.length > 1 ? 1 : attrs.length;
    const angles = raw.angles ?? attrs.map(a => a.angle ?? 0);
    result.spawnProjectile = {
      ...spec, speed, count, angles: angles.map(a => a * Math.PI / 180),
      speeds: attrs.map(a => a.speed ?? speed),
      pitches: attrs.some(a => a.pitch) ? attrs.map(a => (a.pitch ?? 0) * Math.PI / 180) : undefined,
      lifts: first.lift ? attrs.map(a => a.lift ?? 0) : undefined,
      collisionDelay: first.lift ? ticks(first.collisionMs ?? 0) : undefined,
      lifetimeFrames: first.lift ? 3 * TICK_RATE : first.range ? Math.ceil(first.range * TICK_RATE / speed) : spec.lifetimeFrames,
    };
  }
  return result;
}
