import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createServer } from "vite";
import * as THREE from "three";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T,
  GEAR_SLOTS, HERO_IDS, LS_HEROES, LS_COMMON, DT, locomotionRate, createInitialWorld, getHero, getSkill, parseAni, parseSkl, stepWorld,
} from "@san-saga/shared";
import { LS_MOVES } from "../../../packages/shared/dist/data/catalog/lsAttackCues.js";

const assets = new URL("../public/assets/heroes/", import.meta.url);
const manifest = new URL("manifest.json", assets);

test("combat timings match the selected ANI files", () => {
  const { clips } = JSON.parse(readFileSync(manifest));
  const timings = new Map();
  for (const [track, move] of Object.entries(LS_MOVES)) {
    const [id, key] = track.split(".");
    const file = clips[id === "human" ? "iron_knight" : id][key];
    assert.ok(file, track);
    if (!timings.has(file)) {
      const bytes = readFileSync(new URL("animations/" + file, assets));
      const ani = parseAni(bytes.buffer, bytes.byteOffset, bytes.length);
      const marks = name => ani.events.filter(e => e.type === name).map(e => Math.round(e.time));
      timings.set(file, { duration: ani.totalTimeMs, fire: marks("fire_s"), end: marks("fire_e") });
    }
    const { duration, fire, end } = move;
    assert.deepEqual(timings.get(file), { duration, fire, end }, track);
  }
});

function duel(id) {
  const world = createInitialWorld({
    mode: "training", arenaId: "colosseum01", skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0, roster: [id] },
      { id: "b", name: "B", team: 1, roster: ["iron_knight"] },
    ],
  });
  const [a, b] = world.players;
  a.pos = { x: 0, y: 0, z: 0 };
  b.pos = { x: 1.5, y: 0, z: 0 };
  a.facing = Math.PI / 2;
  b.facing = -a.facing;
  return world;
}

const skillButtons = [BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T];
const hold = (button, count) => Array(count).fill(button);
const scenarios = {
  tap: [BTN_ATTACK], hold: hold(BTN_ATTACK, 70),
  combo: Array.from({ length: 130 }, (_, i) => i % 6 ? 0 : BTN_ATTACK),
  guard: hold(BTN_GUARD, 20), dash: [BTN_DASH, 0, 0, BTN_ATTACK],
  run: [0], jump: [BTN_JUMP], high: hold(BTN_JUMP, 15),
  double: [BTN_JUMP, 0, 0, 0, 0, BTN_JUMP],
  air: [BTN_JUMP, 0, 0, 0, 0, 0, BTN_ATTACK],
  airHold: [BTN_JUMP, 0, 0, 0, 0, 0, ...hold(BTN_ATTACK, 28)],
};
for (const [i, slot] of GEAR_SLOTS.entries()) {
  scenarios[slot] = [skillButtons[i]];
  scenarios["air_" + slot] = [BTN_JUMP, 0, 0, 0, 0, 0, skillButtons[i]];
}

function checkMotion(view, id, name, inputs) {
  const world = duel(id);
  const [p] = world.players;
  const label = id + " " + name;
  let hit = false, cast = false;
  const played = new Set();
  for (let tick = 0; tick < 420; tick++) {
    const buttons = p.teleportWait > 0 ? BTN_ATTACK : inputs[tick] ?? 0;
    stepWorld(world, { a: { seq: tick + 1, moveX: name === "run" && tick < 28 ? 1 : 0, moveZ: 0, buttons } });
    const phase = view.resolveAnimClip(p);
    assert.ok(view.originHero.actions.has(phase.clip), label + " missing " + phase.clip);
    view.updateFromState(p, DT, true, world.arenaId);
    assert.equal(view.originHero.currentClip, phase.clip, label + " at tick " + tick);
    const root = view.originHero.mixer.getRoot();
    assert.ok(Number.isFinite(root.position.lengthSq()) && Number.isFinite(root.quaternion.lengthSq()), label);
    played.add(phase.clip);
    if (p.activeSkillSlot === name) cast = true;
    if (world.events.some(event => event.type === "hit")) hit = true;
    if (tick > inputs.length + 5 && p.state === "IDLE") break;
  }
  assert.equal(p.state, "IDLE", label);
  if (name === "tap") assert.ok(hit, label);
  if (name === "combo") {
    for (const move of getHero(id).basicCombo) assert.ok(played.has(move.animClip), label + " " + move.id);
  }
  if (name === "jump" || name === "high") {
    assert.ok(played.has("jump"), label);
    assert.ok(!played.has("fall"), label);
    assert.equal(played.has("jump_ready"), "jumpExtra" in LS_HEROES[id], label);
  }
  if (GEAR_SLOTS.includes(name)) {
    const skill = getSkill(getHero(id).defaultSkills[name]);
    assert.equal(cast, !skill.passive, label);
  }
}

// Check the actual Three.js tracks against the source, independently of the
// contact baker. Many heroes share the same animation file.
function rootMotionCheck({ skeleton, linkedSkeleton }) {
  const rest = file => {
    const b = readFileSync(new URL("skeletons/" + file, assets));
    return parseSkl(b.buffer, b.byteOffset, b.length).bipeds.find(bone => bone.name === "Bip01").localPos;
  };
  const base = rest(skeleton);
  const ratio = Math.hypot(...base) / Math.hypot(...rest(linkedSkeleton));
  const frames = new Map();
  return (model, id, clips) => {
    for (const [key, file] of Object.entries(clips)) {
      if (!frames.has(file)) {
        const b = readFileSync(new URL("animations/" + file, assets));
        const ani = parseAni(b.buffer, b.byteOffset, b.length);
        frames.set(file, ani.tracks.find(t => t.bipedName === "Bip01").keyFrames);
      }
      const source = frames.get(file);
      const action = model.actions.get(key);
      const track = action.getClip().tracks.find(t => t.name === "Bip01.position");
      const label = id + "." + key;
      assert.equal(track.times.length, source.length, label);
      const slide = file === "boxer_sd_jump_action.ani";
      const limitLift = slide || file === "public_change_pose.ani";
      for (const [i, { timeMs, trans }] of source.entries()) {
        const x = slide ? base[0] : trans[0] * ratio;
        const y = limitLift ? Math.min(95, trans[1] * ratio) : trans[1] * ratio;
        const z = slide ? base[2] : trans[2] * ratio;
        assert.ok(Math.abs(track.times[i] - timeMs / 1000) < 1e-5, label);
        assert.ok(Math.hypot(track.values[i*3] - x * 0.0135,
          track.values[i*3+1] - y * 0.0135, track.values[i*3+2] + z * 0.0135) < 1e-5, label);
      }
      if (key !== "atk_1") continue;
      model.playClip(key, false, true);
      const mid = Math.floor(source.length / 2);
      action.paused = true;
      action.time = track.times[mid];
      model.update(0.1);
      const expected = new THREE.Vector3().fromArray(track.values, mid * 3);
      const bone = model.root.getObjectByName("Bip01");
      assert.ok(bone.position.distanceTo(expected) < 1e-5, label + " mixer pose");
      model.playClip("idle");
      model.update(0.11);
    }
  };
}

test("each hero loads the default gear and can play the simulated actions", async t => {
  const pack = JSON.parse(readFileSync(manifest));
  const { clips, heroes, baseParts } = pack;
  const checkRootMotion = rootMotionCheck(pack);
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => vite.close());
  t.mock.method(globalThis, "fetch", async path =>
    new Response(readFileSync(new URL("../public" + path, import.meta.url))));
  const { EntityView } = await vite.ssrLoadModule("/src/game/EntityView.ts");
  for (const id of HERO_IDS) {
    const view = new EntityView(id, 0);
    try {
      // All local fetches resolve synchronously in the mock above.
      await new Promise(resolve => setImmediate(resolve));
      const model = view.originHero;
      assert.ok(model, id);
      assert.equal(model.actions.size, Object.keys(clips[id]).length, id);
      checkRootMotion(model, id, clips[id]);
      assert.notEqual(clips[id].jump, "public_super_jump_ready.ani", id);
      model.syncEquippedGear(id, getHero(id).defaultSkills);
      const part = name => model.root.getObjectByName("Part_" + name);
      for (const slot of GEAR_SLOTS) assert.ok(part(heroes[id][slot])?.visible, id + " " + slot);
      if (baseParts.bindHair) {
        const hair = { full: baseParts.hair, half: baseParts.halfHair, bind: baseParts.bindHair };
        const mode = heroes[id].hairMode;
        for (const [key, mesh] of Object.entries(hair)) assert.equal(part(mesh).visible, key === mode, id + " " + key);
        model.syncEquippedGear(id, { ...getHero(id).defaultSkills, helm: null });
        assert.ok(part(baseParts.hair).visible);
        assert.ok(!part(baseParts.halfHair).visible && !part(baseParts.bindHair).visible);
        model.syncEquippedGear(id, getHero(id).defaultSkills);
      }
      assert.equal(part(baseParts.face).material.alphaTest, 0);
      if (id === "ice_mage") assert.equal(part("ice_staff").material[1].blending, THREE.AdditiveBlending);
      if (id === "crazy_miner") assert.equal(part("crazy_helmet").material[1].blendSrc, THREE.OneMinusDstColorFactor);
      if (id === "captain_hook") assert.ok(part("captain_bomb").material[1].map);
      const runner = duel(id).players[0];
      runner.state = "RUN";
      runner.hitstopTimer = 6;
      view.updateFromState(runner, 0.04, true);
      const run = model.actions.get("run");
      assert.ok(Math.abs(run.time - 0.04 * locomotionRate(runner) * LS_COMMON.stopSpeed) < 1e-6, id);
      assert.ok(Math.abs(run.getEffectiveWeight() - 0.2) < 1e-5, id + " fade during hitstop");
      runner.state = "IDLE";
      runner.hitstopTimer = 0;
      view.updateFromState(runner, 0.11, true);
      for (const [name, inputs] of Object.entries(scenarios)) checkMotion(view, id, name, inputs);
      if (["cyber_medic", "space_trooper", "justice_defender"].includes(id) && clips[id].fly_delay) {
        const w = duel(id);
        const sample = (buttons, frames) => {
          for (let i = 0; i < frames; i++) stepWorld(w, { a: { seq: w.tick + 1, buttons, moveX: 0, moveZ: 0 } });
          return view.resolveAnimClip(w.players[0]).clip;
        };
        sample(BTN_SKILL_T, 1);
        assert.equal(sample(0, 60), "fly_delay");
        assert.equal(sample(BTN_JUMP, 10), "fly_boost");
        assert.equal(sample(0, 36), "fly_delay");
      }
      if (id === "guan_yu") {
        for (const [clip, open] of [["skill_trinket", false], ["loop_trinket", true], ["finish_trinket", false]]) {
          model.syncEquippedGear(id, getHero(id).defaultSkills, { slot: "trinket", clip, bomb: false });
          assert.equal(part("guanyu_paper_open").visible, open);
          assert.equal(part("guanyu_paper_close").visible, !open);
          assert.equal(part(heroes[id].weapon).visible, false);
        }
        model.syncEquippedGear(id, getHero(id).defaultSkills);
        assert.ok(part(heroes[id].weapon).visible);
        assert.ok(!part("guanyu_paper_open").visible && !part("guanyu_paper_close").visible);
      }
      if (id === "iron_knight") {
        const p = duel(id).players[0];
        const weapon = getHero("western_gunman").defaultSkills.weapon;
        p.equippedGear.weapon = weapon;
        p.state = "GUARD";
        p.roster[0].reloadTicks = 2;
        model.syncEquippedGear(id, p.equippedGear);
        const clip = weapon + "_reload";
        model.playClip(clip);
        assert.equal(model.currentClip, "idle");
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(view.resolveAnimClip(p).clip, "reload");
        model.playClip(clip);
        assert.equal(model.currentClip, clip);
        assert.ok(part(heroes.western_gunman.weapon).visible);
        assert.ok(!part(heroes[id].weapon).visible);
      }
    } finally {
      view.dispose();
    }
  }
});
