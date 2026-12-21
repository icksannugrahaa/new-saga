import { describe, expect, it } from "vitest";
import {
  BTN_ATTACK, BTN_DASH, BTN_JUMP, BTN_PICKUP, HERO_IDS, PICKUP_FRAMES,
  createInitialWorld, dropOneGear, getHero, nearestPickup, stepWorld, weaponHero,
  type HeroId, type WorldState,
} from "../../index.js";

function setup(hero: HeroId = "iron_knight") {
  return createInitialWorld({
    mode: "1v1", arenaId: "colosseum01", skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0, roster: [hero] },
      { id: "b", name: "B", team: 1, roster: ["shadow_ranger"] },
    ],
  });
}

function step(world: WorldState, buttons = 0, moveX = 0, rival = 0) {
  stepWorld(world, {
    a: { buttons, moveX, moveZ: 0, seq: world.tick },
    b: { buttons: rival, moveX: 0, moveZ: 0, seq: world.tick },
  });
}

describe("Manual ground gear pickup", () => {
  it.each(HERO_IDS)("%s can recover a settled drop without walking, once unlocked", hero => {
    const w = setup(hero);
    const p = w.players[0];
    const helmet = p.equippedGear.helm;
    dropOneGear(w, p, "helm");
    expect(nearestPickup(w, p)).toBeUndefined();
    for (let i = 0; i < 90; i++) step(w);
    expect(p.equippedGear.helm).toBeNull();
    expect(nearestPickup(w, p)?.skillId).toBe(helmet);
    step(w, BTN_JUMP);
    expect(p.state).toBe("PICK_ITEM");
    expect(p.equippedGear.helm).toBe(helmet);
    expect(w.droppedGears).toHaveLength(0);
    for (let i = 0; i < PICKUP_FRAMES; i++) step(w, BTN_JUMP);
    expect(p.state).toBe("IDLE");
  });

  it.each(HERO_IDS)("%s loses weapon attacks while disarmed", hero => {
    const w = setup(hero);
    const p = w.players[0];
    dropOneGear(w, p, "weapon");
    for (let i = 0; i < 12; i++) step(w, BTN_ATTACK);
    expect(p.activeMoveId).toBe("hand_1");
    expect(w.projectiles).toHaveLength(0);
  });

  it.each([[BTN_DASH, "hand_dash_attack"], [BTN_JUMP, "hand_jump_attack"]] as const)(
    "routes movement attack %i to %s after dropping the bow", (button, move) => {
      const w = setup("shadow_ranger");
      const p = w.players[0];
      dropOneGear(w, p, "weapon");
      step(w, button, 1);
      for (let i = 0; i < 5; i++) step(w);
      step(w, BTN_ATTACK);
      expect(p.activeMoveId).toBe(move);
    }
  );

  it("clears a held bow draw when disarmed", () => {
    const w = setup("shadow_ranger");
    for (let i = 0; i < 14; i++) step(w, BTN_ATTACK);
    expect(w.players[0].state).toBe("HOLD_CHARGE");
    dropOneGear(w, w.players[0], "weapon");
    step(w);
    expect(w.players[0].state).toBe("IDLE");
    expect(w.projectiles).toHaveLength(0);
  });

  it("keeps both gauges on exchange and attacks with the new weapon", () => {
    const w = setup();
    const [p, b] = w.players;
    const original = p.equippedGear.weapon;
    p.skillGauges.weapon = 34;
    b.skillGauges.weapon = 12;
    dropOneGear(w, b, "weapon");
    const gear = w.droppedGears[0];
    gear.pos = { ...p.pos, y: 0.35 };
    gear.pickupLockTimer = 0;
    step(w, BTN_PICKUP);
    expect(weaponHero(p)).toBe("shadow_ranger");
    expect(p.skillGauges.weapon).toBeCloseTo(12, 0);
    expect(p.skillCooldowns.weapon).toBeGreaterThan(0);
    expect(w.droppedGears).toHaveLength(1);
    expect(w.droppedGears[0].skillId).toBe(original);
    expect(w.droppedGears[0].gauge).toBeCloseTo(34, 0);
    expect(w.droppedGears[0].pickupLockTimer).toBeGreaterThan(0);
    for (let i = 0; i < PICKUP_FRAMES; i++) step(w);
    step(w, BTN_ATTACK);
    expect(p.activeMoveId).toBe(getHero("shadow_ranger").basicCombo[0].id);
  });

  it("selects the nearest reachable item and leaves a directional jump alone", () => {
    const w = setup();
    const p = w.players[0];
    for (const slot of ["armor", "helm", "trinket"] as const) dropOneGear(w, p, slot);
    for (const [i, item] of w.droppedGears.entries()) {
      item.pickupLockTimer = 0;
      item.pos = { ...p.pos, x: p.pos.x + [0.7, 0.3, 0][i], y: i === 2 ? 2.3 : 0.35 };
    }
    expect(nearestPickup(w, p)?.slot).toBe("helm");
    step(w, BTN_JUMP, 1);
    expect(p.state).toBe("JUMP");
    expect(w.droppedGears).toHaveLength(3);
    expect(nearestPickup(w, p)).toBeUndefined();
  });

  it("only awards a contested drop once per tick", () => {
    const w = setup();
    const [a,b] = w.players;
    a.pos.x = -0.7;
    b.pos.x = 0.7;
    dropOneGear(w, b, "armor");
    const item = w.droppedGears[0];
    item.pos = { x: 0, y: 0.35, z: 0 };
    item.pickupLockTimer = 0;
    step(w, BTN_PICKUP, 0, BTN_PICKUP);
    expect(w.events.filter(ev => ev.type === "gear_pickup")).toHaveLength(1);
    expect(a.equippedGear.armor).toBe(item.skillId);
    expect(b.equippedGear.armor).toBeNull();
  });
});
