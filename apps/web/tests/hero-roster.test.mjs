import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createServer } from "vite";
import * as THREE from "three";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T,
  GEAR_SLOTS, HERO_IDS, LS_HEROES, createInitialWorld, getHero, getSkill, parseAni, stepWorld,
} from "@san-saga/shared";
import { LS_MOVES } from "../../../packages/shared/dist/data/catalog/lsAttackCues.js";

const assets = new URL("../public/assets/origin/heroes/", import.meta.url);
const manifest = new URL("manifest.json", assets);
const options = { skip: !existsSync(manifest) && "Local hero pack unavailable" };

test("combat timings match the selected ANI files", options, () => {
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

test("each hero loads the default gear and can play the simulated actions", options, async t => {
  const { clips, heroes, baseParts } = JSON.parse(readFileSync(manifest));
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => vite.close());
  t.mock.method(globalThis, "fetch", async path =>
    new Response(readFileSync(new URL("../public" + path, import.meta.url))));
  const { EntityView } = await vite.ssrLoadModule("/src/game/EntityView.ts");
  const { loadOriginCharacter } = await vite.ssrLoadModule("/src/game/OriginHeroLoader.ts");
  for (const id of HERO_IDS) {
    const model = await loadOriginCharacter(id);
    assert.ok(model, id);
    try {
      assert.equal(model.actions.size, Object.keys(clips[id]).length, id);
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
      const view = Object.create(EntityView.prototype);
      view.originHero = model;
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
      model.dispose();
    }
  }
});
