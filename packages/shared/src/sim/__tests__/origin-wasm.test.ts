import { impactPoint, touchesFighter } from "../contact.js";
import { normalizeMoveInput } from "../physics.js";
import { describe, expect, it } from "vitest";
import { BTN_SKILL_W, cloneWorld, createInitialWorld, getSkill, isSkillReady, stepWorld } from "../../index.js";
import { groundSlide, origin, Reaction } from "../wasm/origin.js";
import { originBytes } from "../wasm/origin.generated.js";

describe("LSClient WebAssembly", () => {
  it("loads the same standalone module without Windows or JS imports", () => {
    const module = new WebAssembly.Module(originBytes);
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    expect(Object.keys(origin).sort()).toEqual([
      "memory", "recoverGauge", "spendGauge", "guardFrame", "hitStopMs", "launch", "groundSlide",
      "followUp", "flameRecovery", "weaponDamage", "receiveDamage", "guardHit", "reflectPush", "remainingHp",
      "periodicHp", "lowestGauge", "restoreGauge", "cooldown", "reload", "spendRound", "chargePower",
      "captureInput", "skillReady", "canCast", "chargeBranch", "gaugeElapsed", "guardRecovery", "buffDuration",
      "timerBuffer", "tickTimers", "boxBuffer", "transformBox", "impactPoint", "touchesFighter", "sphereHit",
      "boxHit", "separate", "wallContact", "terrainBuffer", "floorHeight", "normalizeInput", "movementRate", "steer", "friction",
      "fallSpeed", "integrate", "shotScore", "aimPoint", "comboReserve", "chainWindow",
      "cancelGuard", "recoverAttack", "exitCombo", "woundResult", "liftSpeed",
    ].sort());
  });

  it("uses complete recovery intervals, the action rate, and the gauge limits", () => {
    const charge = (pct: number, idle: number, ms: number) =>
      origin.recoverGauge(pct, 1, idle, 1, 0.5, 125, ms);
    expect(charge(50, 1, 124)).toBe(50);
    expect(charge(50, 1, 125)).toBe(51);
    expect(charge(50, 0, 250)).toBe(51);
    expect(charge(99.9, 1, 125)).toBe(100);
    expect(origin.spendGauge(15, 18)).toBe(0);
    expect(origin.spendGauge(85, 50)).toBe(35);
  });

  it("makes Iron Knight ready on pulse 300 without losing a tick to rounding", () => {
    const w = createInitialWorld({ mode: "training", skipCountdown: true, players: [
      { id: "knight", name: "Knight", team: 0, roster: ["iron_knight"] },
      { id: "target", name: "Target", team: 1, roster: ["titan_heavy"] },
    ] });
    const p = w.players[0];
    const skill = getSkill(p.equippedGear.weapon!);
    p.skillGauges.weapon = 0;
    while (w.tick < 2249) stepWorld(w, {});
    expect(isSkillReady(skill, p.skillGauges.weapon)).toBe(false);
    const prediction = cloneWorld(w);
    const input = { knight: { seq: 2250, buttons: BTN_SKILL_W, moveX: 0, moveZ: 0 } };
    stepWorld(w, input);
    stepWorld(prediction, input);
    expect(p.state).toBe("SKILL_CAST");
    expect(p.skillGauges.weapon).toBeCloseTo(0, 8);
    expect(prediction).toEqual(w);
  });

  it("truncates fractional hit stop and opens guard after the configured fraction", () => {
    expect(origin.hitStopMs(14, 100, 0.2)).toBe(102);
    expect(origin.hitStopMs(15, 100, 0.2)).toBe(103);
    expect(origin.guardFrame(20, 0)).toBe(1);
    expect(origin.guardFrame(20, 0.4)).toBe(9);
    expect(origin.guardFrame(20, 1)).toBe(20);
  });

  it("keeps the original wound chain transitions", () => {
    expect(origin.followUp(3, 3)).toBe(Reaction.Stagger);
    expect(origin.followUp(10, 3)).toBe(Reaction.Stagger);
    expect(origin.followUp(11, 3)).toBe(Reaction.Stagger);
    expect(origin.followUp(10, 10)).toBe(Reaction.Fall);
    expect(origin.followUp(5, 0)).toBe(Reaction.Fall);
    expect(origin.followUp(6, 4)).toBe(Reaction.Fall);
    expect(origin.followUp(3, 10)).toBe(Reaction.Unchanged);
  });

  it("combines retained velocity with diminishing lift and floors the lift at zero", () => {
    expect(origin.launch(-4, 10, 0.25, 0, 0)).toBe(9);
    expect(origin.launch(4, 10, 0.25, 0.02, 2)).toBeCloseTo(10.6);
    expect(origin.launch(0, 10, 0.25, 0.02, 55)).toBe(0);
  });

  it("stops a slide without backwards motion or leaking another player's result", () => {
    const fast = groundSlide(10, 4);
    expect(groundSlide(0.25, 4)).toEqual({ distance: 0, speed: 0 });
    expect(fast.speed).toBeCloseTo(9);
    expect(fast.distance).toBeCloseTo(9.5 / 60);
  });

  it("requires alternating directions past the strict burn recovery boundaries", () => {
    const steer = (side: number, frame: number, remaining = 100) =>
      origin.flameRecovery(side, 1, 10, frame, 3, 15, 24, remaining);
    expect(steer(0, 16)).toBe(-1);
    expect(steer(1, 16)).toBe(-1);
    expect(steer(-1, 13)).toBe(-1);
    expect(steer(-1, 15)).toBe(100);
    expect(steer(-1, 16)).toBe(76);
    expect(steer(-1, 16, 12)).toBe(0);
  });
});

describe("combat and equipment through the native module", () => {
  it("applies offensive modifiers before armor, ignores passives on guard break and respects immunity", () => {
    const attack = origin.weaponDamage(10, 0.5, 2, 1.2, 1, 1);
    expect(attack).toBe(18);
    expect(origin.receiveDamage(attack, 0, 0, 1, 1, 1, 0.5, 0.5, 1)).toBe(5);
    expect(origin.receiveDamage(attack, 0, 1, 1, 1, 1, 0.5, 0.5, 1)).toBe(18);
    expect(origin.receiveDamage(attack, 1, 1, 1, 1, 1, 1, 1, 1)).toBe(0);
    expect(origin.remainingHp(5, 18, 1)).toBe(1);
    expect(origin.remainingHp(5, 18, 0)).toBe(0);
  });

  it("distinguishes a missed guard, a broken guard and a block from behind", () => {
    expect(origin.guardHit(10, 12, -1, 0.15, 0, 0)).toBe(-1);
    expect(origin.guardHit(10, 12, 1, 0.15, 0, 0)).toBe(0);
    expect(origin.guardHit(10, 4, -1, 0.15, 1, 0)).toBe(6);
    expect(origin.guardHit(10, 4, 1, 0.15, 1, 1)).toBe(-1);
    expect(origin.reflectPush(1, 20, 100, 500)).toBe(1);
    expect(origin.reflectPush(80, 20, 100, 500)).toBe(5);
  });

  it("keeps fractional healing and nonlethal poison on their tick boundaries", () => {
    expect(origin.periodicHp(10, 20, 20, 20, 2, 1.5)).toBe(10);
    expect(origin.periodicHp(10, 20, 19, 20, 2, 1.5)).toBe(11);
    expect(origin.periodicHp(11, 20, 17, 20, 2, 1.5)).toBe(13);
    expect(origin.periodicHp(19, 20, 17, 20, 2, 1.5)).toBe(20);
    expect(origin.periodicHp(2, 20, 19, 20, 2, -5)).toBe(1);
    expect(origin.periodicHp(0, 20, 19, 20, 2, 5)).toBe(0);
    expect(origin.buffDuration(15, 10, 0, 5, 3, 4, 0)).toBe(15);
    expect(origin.buffDuration(0, 10, 0, 5, 3, 4, 0)).toBe(10);
    expect(origin.buffDuration(0, 10, 0, 5, 3, 4, 1)).toBe(0);
  });

  it("uses equipment order to break ties while ignoring ineligible and full slots", () => {
    expect(origin.lowestGauge(-1, 40, 40, 100)).toBe(1);
    expect(origin.lowestGauge(100, -1, 100, -1)).toBe(-1);
    expect(origin.restoreGauge(80, 10, 40)).toBe(100);
    expect(origin.cooldown(99.99999999, 100, 2250)).toBe(0);
    expect(origin.spendRound(1499, 1500)).toBe(-1);
    expect(origin.spendRound(1500, 1500)).toBe(0);
  });

  it("distinguishes early taps, reservation and the inclusive final frame", () => {
    expect(origin.comboReserve(6, 7, 13, 1, 1)).toBe(-1);
    expect(origin.comboReserve(7, 7, 13, 1, 1)).toBe(1);
    expect(origin.comboReserve(13, 7, 13, 1, 1)).toBe(1);
    expect(origin.comboReserve(14, 7, 13, 1, 0)).toBe(0);
    expect(origin.cancelGuard(5, 5, 3, 1, 1)).toBe(0);
    expect(origin.cancelGuard(8, 5, 3, 1, 1)).toBe(1);
    expect(origin.chargeBranch(1, 7, 8, 0)).toBe(1);
    expect(origin.chargeBranch(1, 8, 8, 0)).toBe(2);
    expect(origin.chargeBranch(1, 8, 8, 1)).toBe(0);
  });
});

describe("web hitboxes and motion in WebAssembly", () => {
  it("uses the closest contact on a half-axis and never reuses a previous box", () => {
    const box = { center: { x: 0, y: 1, z: 0 }, axes: [
      { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 },
    ] };
    const target = { x: 1.5, y: 0, z: 0 };
    expect(touchesFighter(box, target, 0.5, 2)).toBe(true);
    expect(touchesFighter(box, { ...target, z: 1.5 }, 0.5, 2)).toBe(false);
    const hit = impactPoint(box, target, 2);
    expect(touchesFighter({ ...box, center: { ...box.center, x: 5 } }, target, 0.5, 2)).toBe(false);
    expect(hit).toEqual({ x: 1, y: 1, z: 0 });
    expect(impactPoint(box, target, 2)).toEqual(hit);
  });

  it("tests vertical separation and rotation for fallback shapes", () => {
    expect(origin.sphereHit(0, 3, 0, 0.5, 0, 0, 0, 0.5, 2)).toBe(1);
    expect(origin.sphereHit(0, 3.1, 0, 0.5, 0, 0, 0, 0.5, 2)).toBe(0);
    expect(origin.boxHit(0, 1, 0, 4, 1, 1, 0, 1, 2, 0, 0, 0.5, 2)).toBe(1);
    expect(origin.boxHit(0, 1, 0, 4, 1, 1, 1, 0, 2, 0, 0, 0.5, 2)).toBe(0);
  });

  it("keeps invalid input neutral and respects the analog dead zone", () => {
    expect(normalizeMoveInput(NaN, Infinity)).toEqual({ x: 0, z: 0, mag: 0 });
    expect(normalizeMoveInput(0.079, 0)).toEqual({ x: 0, z: 0, mag: 0 });
    expect(normalizeMoveInput(0.08, 0)).toEqual({ x: 0.08, z: 0, mag: 0.08 });
    expect(normalizeMoveInput(1, 1).x).toBeCloseTo(Math.SQRT1_2);
    expect(normalizeMoveInput(2, 0)).toEqual({ x: 1, z: 0, mag: 1 });
  });
});
