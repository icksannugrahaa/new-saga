import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GEAR_SLOTS, HERO_IDS, getHero } from "@san-saga/shared";
import { emptySlotIcon, portrait, skillIcon, sprite } from "../src/hud/sprites.ts";
import { ARENA_OPTIONS } from "../src/store/gameStore.ts";

const root = new URL("../public/assets/", import.meta.url);
// Compare exact names even on case-insensitive development machines.
const files = new Set(readdirSync(root, { recursive: true }).map(name => "/assets/" + name.replaceAll("\\", "/")));
const check = path => assert.ok(files.has(path), "Missing asset " + path);
const json = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));

test("all hero, effect and sound manifest references are bundled", () => {
  const hero = json("heroes/manifest.json");
  const requireFile = path => check("/assets/heroes/" + path);
  requireFile("skeletons/" + hero.skeleton);
  requireFile("skeletons/" + hero.linkedSkeleton);
  for (const part of Object.values(hero.parts)) {
    requireFile("meshes/" + part.mesh);
    if (part.material) requireFile("materials/" + part.material);
    for (const file of part.textures) requireFile("textures/" + file);
  }
  for (const clips of Object.values(hero.clips)) {
    for (const file of Object.values(clips)) requireFile("animations/" + file);
  }
  const { effects, trails } = json("heroes/effects.json");
  for (const layer of Object.values(effects).flat()) {
    requireFile("textures/" + layer.texture);
    if (layer.mesh) requireFile("meshes/" + layer.mesh + ".msh");
  }
  for (const cue of Object.values(trails).flat()) requireFile("textures/" + cue.texture);

  const { actions, hits, blocks } = json("heroes/sounds.json");
  const cues = Object.values(actions).flat().map(([, file]) => file);
  for (const file of [...cues, ...Object.values(hits), ...Object.values(blocks)]) {
    requireFile("sounds/" + file.replaceAll("/", "_"));
  }
});

test("each non-procedural arena includes its mesh, materials, collision and textures", () => {
  for (const { id } of ARENA_OPTIONS) {
    if (id === "procedural") continue;
    const map = json(`maps/${id}/manifest.json`);
    const base = `/assets/maps/${id}/`;
    for (const file of [map.meshFile, map.materialFile, map.collisionFile]) check(base + file);
    for (const file of map.textures) check(base + "textures/" + file);
  }
});

test("battle HUD and roster icons resolve to bundled images", () => {
  for (const id of HERO_IDS) {
    check(portrait(id));
    for (const slot of GEAR_SLOTS) check(skillIcon(getHero(id).defaultSkills[slot]));
  }
  for (const slot of GEAR_SLOTS) check(emptySlotIcon(slot));
  for (const side of ["Blue", "Red"]) {
    for (const name of [side + "HPGauge", side + "HPGaugeBack", "Score_Team_Number_" + side]) {
      check(sprite(name).slice(4, -1));
    }
  }
});
