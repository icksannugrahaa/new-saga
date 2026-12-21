import { describe, expect, it } from "vitest";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SKILL_W, BTN_SWAP_NEXT,
  createInitialWorld, dropOneGear, getHero, nearestPickup, stepWorld,
  LS_COMMON, TICK_RATE, type WorldState,
} from "../../index.js";

function duel(range = 6) {
  const w = createInitialWorld({
    mode: "training", arenaId: "colosseum01", skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0, roster: ["captain_hook", "iron_knight"] },
      { id: "b", name: "B", team: 1, roster: ["iron_knight"] },
    ],
  });
  const [a, b] = w.players;
  a.pos = { x: 0, y: 0, z: 0 };
  b.pos = { x: range, y: 0, z: 0 };
  a.facing = Math.PI / 2;
  return w;
}

function advance(w: WorldState, frames: number, buttons = 0) {
  const impacts = [];
  for (let i = 0; i < frames; i++) {
    stepWorld(w, { a: { seq: w.tick + 1, buttons, moveX: 0, moveZ: 0 } });
    for (const event of w.events) if (event.type === "ground_impact") impacts.push(event);
  }
  return impacts;
}

function arm(w: WorldState) {
  advance(w, 12, BTN_ATTACK);
  expect(w.players[0].state).toBe("HOLD_CHARGE");
  advance(w, 23);
  expect(w.players[0].bombTicks).toBeUndefined();
  advance(w, 1);
  expect(w.players[0].bombTicks).toBe(30 * TICK_RATE);
}

describe("Captain Hook", () => {
  it("starts the in-hand fuse after equip and never throws on the initial release", () => {
    const w = duel();
    arm(w);
    const [p] = w.players;
    advance(w, 30 * TICK_RATE - 1);
    expect(p.bombTicks).toBe(1);
    expect(w.nextProjectileId).toBe(1);
    expect(advance(w, 1)).toHaveLength(1);
    expect(p.bombTicks).toBeUndefined();
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it("retains the bomb until fire_s and detonates a grounded throw exactly once", () => {
    const w = duel(2.5);
    const [p, target] = w.players;
    arm(w);
    advance(w, 1, BTN_ATTACK);
    advance(w, getHero("captain_hook").holdAttack.startupFrames - 1);
    expect(p.bombTicks).toBeGreaterThan(0);
    expect(w.projectiles).toHaveLength(0);
    advance(w, 1);
    expect(p.bombTicks).toBeUndefined();
    const bomb = w.projectiles[0];
    expect(bomb.gravity).toBe(LS_COMMON.mapGravity);
    expect(bomb.pos.y).toBeCloseTo(1 + 1 / TICK_RATE);
    expect(bomb.lifetime).toBe(59);
    expect(advance(w, 58)).toHaveLength(0);
    expect(bomb.pos.y).toBeCloseTo(0);
    expect(target.hp).toBe(target.maxHp);
    expect(advance(w, 1)).toHaveLength(1);
    expect(target.hp).toBeLessThan(target.maxHp);
    expect(w.projectiles).toHaveLength(0);
    expect(advance(w, 80)).toHaveLength(0);
  });

  it("cannot duplicate a bomb if the hand fuse expires during windup", () => {
    const w = duel();
    arm(w);
    w.players[0].bombTicks = 5;
    advance(w, 1, BTN_ATTACK);
    expect(advance(w, 45)).toHaveLength(1);
    expect(w.nextProjectileId).toBe(1);
  });

  it("blocks skills, swap and pickup while armed but permits an aerial throw", () => {
    const w = duel();
    const [p, other] = w.players;
    arm(w);
    for (const button of [BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SWAP_NEXT]) {
      advance(w, 1, button);
      expect(p.state).toBe("IDLE");
    }
    dropOneGear(w, other);
    const gear = w.droppedGears[0];
    gear.pos = { ...p.pos };
    gear.pickupLockTimer = 0;
    expect(nearestPickup(w, p)).toBeUndefined();
    advance(w, 1, BTN_JUMP);
    advance(w, 5);
    expect(p.grounded).toBe(false);
    advance(w, 1, BTN_ATTACK);
    advance(w, 9);
    const bomb = w.projectiles[0];
    expect(bomb.moveId).toBe("captain_hook_jump_hold");
    expect(bomb.vel.y).toBeLessThan(0);
    expect(bomb.lifetime).toBe(56);
    expect(advance(w, 56)).toHaveLength(1);
  });

  it("scatters Bomb Shower around the middle throw and bursts all five on landing", () => {
    const w = duel();
    advance(w, 1, BTN_SKILL_W);
    advance(w, 24);
    expect(w.projectiles).toHaveLength(5);
    expect(w.projectiles[2].vel.x).toBeCloseTo(3);
    expect(w.projectiles[2].vel.z).toBeCloseTo(0);
    for (const bomb of w.projectiles) expect(bomb.gravity).toBe(LS_COMMON.mapGravity);
    const impacts = advance(w, 60);
    expect(impacts).toHaveLength(5);
    for (const impact of impacts) expect(impact.pos.y).toBeCloseTo(0);
  });

  it("holds Super Bomb until the next D and starts its 800 ms timer at fire_s", () => {
    const w = duel(3);
    const [p, target] = w.players;
    advance(w, 1, BTN_SKILL_A);
    expect(advance(w, 120)).toHaveLength(0);
    expect(target.hp).toBe(target.maxHp);
    expect(w.nextProjectileId).toBe(1);
    expect(p.superBomb).toBe(true);
    expect(p.bombTicks).toBeUndefined();
    for (const button of [BTN_SKILL_W, BTN_SWAP_NEXT]) {
      advance(w, 1, button);
      expect(p.state).toBe("IDLE");
    }
    const gauge = p.skillGauges.armor;
    advance(w, 1, BTN_ATTACK);
    advance(w, 13);
    expect(p.superBomb).toBe(true);
    expect(w.projectiles).toHaveLength(0);
    advance(w, 1);
    expect(p.superBomb).toBeUndefined();
    expect(p.skillGauges.armor).toBeGreaterThanOrEqual(gauge);
    expect(w.projectiles[0].lifetime).toBe(47);
    expect(advance(w, 46)).toHaveLength(0);
    expect(advance(w, 1)).toMatchObject([{ radius: 2, moveId: "captain_hook_skill_armor" }]);
    expect(target.hp).toBeLessThan(target.maxHp);
    expect(w.nextProjectileId).toBe(2);
  });

  it("keeps airborne ASD equipped after landing and allows an aerial throw", () => {
    const w = duel();
    const [p] = w.players;
    advance(w, 1, BTN_JUMP);
    advance(w, 5);
    advance(w, 1, BTN_SKILL_A);
    expect(p.activeMoveId).toBe("captain_hook_jump_skill_armor");
    advance(w, 90);
    expect(p.superBomb).toBe(true);
    expect(w.nextProjectileId).toBe(1);
    advance(w, 1, BTN_JUMP);
    advance(w, 5);
    advance(w, 1, BTN_ATTACK);
    advance(w, 9);
    expect(p.superBomb).toBeUndefined();
    expect(w.projectiles).toMatchObject([{ moveId: "captain_hook_jump_skill_armor", lifetime: 47, radius: 2 }]);
    expect(w.projectiles[0].vel.y).toBeLessThan(3);
  });

  it.each([false, true])("slams only the victim and rebounds once on floor contact (airborne opponent %s)", airborne => {
    const w = duel(1.5);
    const [p, target] = w.players;
    advance(w, 1, BTN_JUMP);
    advance(w, 24);
    advance(w, 1, BTN_ATTACK);
    advance(w, 2);
    if (airborne) stepWorld(w, { b: { seq: w.tick + 1, buttons: BTN_JUMP, moveX: 0, moveZ: 0 } });
    else advance(w, 1);
    advance(w, 8);
    expect(p.vel.y).toBeLessThan(0);
    expect(target.grounded).toBe(!airborne);
    expect(p.pos.y).toBeGreaterThan(target.pos.y);
    for (let i = 0; i < 3 && target.hp === target.maxHp; i++) advance(w, 1);
    expect(target.hp).toBeLessThan(target.maxHp);
    expect(p.state).toBe("JUMP_ATTACK");
    expect(p.airAttackUsed).toBe(true);
    expect(p.vel.y).toBeLessThan(0);
    expect(target.state).toBe("AIR_JUGGLE");
    expect(target.vel.y).toBeLessThan(0);
    expect(target.bouncedInJuggle).toBe(false);
    const hpAfterHit = target.hp;
    const bounces = [];
    for (let i = 0; i < 90; i++) {
      advance(w, 1);
      for (const event of w.events) {
        if (event.type !== "ground_bounce") continue;
        bounces.push(event.targetId);
        expect(event.pos.y).toBeCloseTo(0);
        expect(target.vel.y).toBeGreaterThan(0);
        expect(target.bouncedInJuggle).toBe(true);
      }
      expect(p.vel.y).toBeLessThanOrEqual(0);
    }
    expect(bounces).toEqual([target.id]);
    expect(target.hp).toBe(hpAfterHit);
    expect(target.grounded).toBe(true);
    expect(p.grounded).toBe(true);
  });

  it("does not slam a guarding target or reset Hook's jump", () => {
    const w = duel(1.5);
    const [p, target] = w.players;
    target.facing = -Math.PI / 2;
    let blocked = false;
    for (let t = 1; t <= 60; t++) {
      const buttons = t === 1 ? BTN_JUMP : t === 26 ? BTN_ATTACK : 0;
      stepWorld(w, {
        a: { seq: t, buttons, moveX: 0, moveZ: 0 },
        b: { seq: t, buttons: BTN_GUARD, moveX: 0, moveZ: 0 },
      });
      if (w.events.some(event => event.type === "block")) blocked = true;
      expect(target.grounded).toBe(true);
      expect(w.events.some(event => event.type === "ground_bounce")).toBe(false);
    }
    expect(blocked).toBe(true);
    expect(p.grounded).toBe(true);
  });

  it("does not bounce on a whiff", () => {
    const w = duel();
    advance(w, 1, BTN_JUMP);
    advance(w, 24);
    advance(w, 1, BTN_ATTACK);
    advance(w, 14);
    expect(w.players[0].vel.y).toBeLessThan(0);
    advance(w, 12);
    expect(w.players[0].grounded).toBe(true);
  });

  it("integrates the dash and follow-up kick using room friction", () => {
    const w = duel(9);
    const [p] = w.players;
    advance(w, 1, BTN_DASH);
    advance(w, 8);
    expect(p.pos.x).toBeCloseTo(2.04167, 4);
    advance(w, 1, BTN_ATTACK);
    advance(w, 10);
    expect(p.pos.x).toBeCloseTo(3.54167, 4);
  });

  it("passes through a nearby enemy during the dash collision skip", () => {
    const w = duel(1.2);
    advance(w, 1, BTN_DASH);
    advance(w, 9);
    expect(w.players[0].pos.x).toBeCloseTo(2.04167, 4);
    expect(w.players[1].pos.x).toBeCloseTo(1.2);
  });
});
