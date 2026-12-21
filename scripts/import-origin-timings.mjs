// Run after building shared and refreshing the local hero pack.
import { readFileSync, writeFileSync } from "node:fs";
import { parseAni } from "../packages/shared/dist/io3d/parseAni.js";

import { TICK_RATE } from "../packages/shared/dist/sim/constants.js";
import { bakeContacts } from "../apps/web/scripts/bake-contacts.mjs";

const root = "apps/web/public/assets/heroes";
const manifest = JSON.parse(readFileSync(root + "/manifest.json", "utf8"));
const { clips } = manifest;
const { common, heroes, skills, attacks, buffs, bindings } = JSON.parse(readFileSync(process.argv[2] ?? "origin/unpacked/gameplay/combat.json","utf8"));
// ioStatAttribute::InitINIValue defaults change_width to FLOAT05.
// Older local packs do not include the stat attribute table.
common.moveSpeedWidth ??= 0.5;
const stand = readFileSync(root + "/animations/" + Object.values(clips)[0].stand_fr);
common.standMs = Math.round(parseAni(stand.buffer, stand.byteOffset, stand.length).totalTimeMs * common.standRate);
// The hard-landing reaction bounces inside the ANI, up to the knock_down marker.
// Bake the root height so combat and rendering agree about when the victim is airborne.
function reactionClip(key) {
  const buf = readFileSync(root + "/animations/" + Object.values(clips)[0][key]);
  return parseAni(buf.buffer, buf.byteOffset, buf.length);
}
function impactCurve(key) {
  const ani = reactionClip(key);
  const end = ani.events.find(e => e.type === "knock_down").time;
  const keys = ani.tracks.find(t => t.bipedName === "Bip01").keyFrames;
  const base = Math.min(...keys.map(k => k.trans[1]));
  return Array.from({length: Math.round(end * TICK_RATE / 1000) + 1}, (_, i) => {
    const time = i * 1000 / TICK_RATE;
    const idx = keys.findIndex(k => k.timeMs >= time);
    const b = keys[idx], a = keys[Math.max(0, idx - 1)];
    const t = (time - a.timeMs) / (b.timeMs - a.timeMs || 1);
    const height = a.trans[1] + t * (b.trans[1] - a.trans[1]);
    return !i || time >= end ? 0 : +((height - base) * 0.0135).toFixed(4);
  });
}
common.breakFallLandMs = Math.round(reactionClip("break_fall_land").totalTimeMs * buffs["019_BreakFall_Passive"].landRate);
const landing = readFileSync(root + "/animations/" + clips.viking.jump_recover);
common.axeLandMs = Math.round(parseAni(landing.buffer, landing.byteOffset, landing.length).totalTimeMs * heroes.viking.jumpLandingRate);
common.kneelMs = Math.round(reactionClip("kneel_fr").totalTimeMs * common.kneelRate);
common.backGuardMs = Math.round(reactionClip("reflect_cancel").totalTimeMs * buffs["016_BackGuard_Reflex"].cancelRate);
common.impactFrames = Math.round(reactionClip("impact_fr").totalTimeMs * TICK_RATE / 1000);
common.impact = { fr: impactCurve("impact_fr"), bk: impactCurve("impact_bk") };
common.stiffMs = Math.round(reactionClip("wound_public_wound_04_action_fr").totalTimeMs * common.stiffRate);
const lines = ["// Generated from Shipping INIs and ANI events by scripts/import-origin-timings.mjs.",
  "export const LS_COMMON = " + JSON.stringify(common) + " as const;"];
function emit(name, data) {
  lines.push("export const " + name + " = {");
  for (const [key, row] of Object.entries(data)) lines.push("  "+JSON.stringify(key)+": "+JSON.stringify(row)+",");
  lines.push("} as const;");
}
const moves = {};
const contacts = bakeContacts(root, manifest, bindings);
const tracks = {};
for (const [hero, profile] of Object.entries(heroes)) {
  if (profile.jumpLandingRate && clips[hero]?.jump_recover) {
    const b = readFileSync(root + "/animations/" + clips[hero].jump_recover);
    profile.landMs = Math.round(parseAni(b.buffer, b.byteOffset, b.length).totalTimeMs * profile.jumpLandingRate);
  }
  for (const key of ["reload", "equip_bomb"]) {
    const file = clips[hero]?.[key];
    if (!file) continue;
    const data = readFileSync(root + "/animations/" + file);
    const { totalTimeMs, events } = parseAni(data.buffer, data.byteOffset, data.length);
    if (key === "reload") profile.reloadMs = Math.round(totalTimeMs * profile.reloadRate - 100);
    else {
      const rate = profile.equipRate ?? 1;
      profile.equipMs = Math.round(totalTimeMs * rate - 100);
      profile.armMs = Math.round(events.find(e => e.type === "fire_s").time * rate);
    }
  }
  for (const [key, move] of Object.entries(profile.moves)) {
    const file = (hero === "human" ? Object.values(clips)[0] : clips[hero])[key];
    const buffer = readFileSync(root + "/animations/" + file);
    const ani = parseAni(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length));
    const { totalTimeMs, events } = ani;
    const back = (hero === "human" ? Object.values(clips)[0] : clips[hero])["return_" + key];
    if (back) {
      const buf = readFileSync(root + "/animations/" + back);
      move.returnMs = Math.round(parseAni(buf.buffer, buf.byteOffset, buf.length).totalTimeMs * (move.returnRate ?? 1));
    }
    const boxes = contacts(hero, key, ani, move);
    if (boxes) tracks[hero + "." + key] = boxes;
    const times = name => events.filter(e => e.type === name).map(e => Math.round(e.time));
    const fire = times("fire_s");
    const jump = events.find(e => e.type === "extra_ani_jump");
    if (jump && move.jumpGravity) move.jump = { at: jump.time, up: Number(jump.subInfo) / 100 };
    if (fire.some(t => t < 0 || t >= totalTimeMs)) throw Error("Invalid attack markers: " + file);
    moves[hero+"."+key] = { ...move, duration: totalTimeMs, fire, end: times("fire_e"),
      skipStart: times("col_skip_s")[0], skipEnd: times("col_skip_e")[0],
      tracking: times("tracking_e")[0], slide3: times("fire_sliding")[2],
      lifts: (profile.jumpType === "COMBO_JUMP" || hero === "viking" || hero === "taekwon" || hero === "fire_mage" ||
        (profile.airSpeed || profile.gauge) && !["AIM_JUMP","AUTO_SHOT_JUMP"].includes(profile.jumpType)) && key.startsWith("atk_jump") ? times("air_jump") : undefined,
      jumpCancels: (hero === "viking" || hero === "taekwon") && times("input_jump_s").length ? times("input_jump_s") : undefined,
      airJump: times("air_jump")[0], slide: times("fire_sliding")[0], slide2: times("fire_sliding")[1], reserve: times("key_reserve")[0] };
  }
  delete profile.moves;
}
for (const skill of Object.values(skills)) {
  if (skill === skills.ThrowAttack) {
    const loop = readFileSync(root + "/animations/" + clips[skill.hero].loop_helm);
    skill.loop = parseAni(loop.buffer, loop.byteOffset, loop.length).totalTimeMs;
  }
  const end = clips[skill.hero]["finish_"+skill.slot];
  if (!end || skill.endRate == null) continue;
  const buf = readFileSync(root + "/animations/" + end);
  const { totalTimeMs } = parseAni(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  skill.end = Math.round(totalTimeMs * skill.endRate);
}
emit("LS_HEROES", heroes);
emit("LS_GEAR", skills);
emit("LS_BUFFS", buffs);
for (const a of Object.values(attacks)) {
  delete a.sound;
  delete a.blockSound;
}
emit("LS_ATTRIBUTES", attacks);
emit("LS_MOVES", moves);
writeFileSync("packages/shared/src/data/catalog/lsAttackCues.ts", lines.join("\n") + "\n");
const data = Object.entries(tracks).map(([id, value]) => "  " + JSON.stringify(id) + ": " + JSON.stringify(value) + ",");
writeFileSync("packages/shared/src/data/catalog/lsContactBoxes.ts",
  "// Generated by import-origin-timings. Each row holds a center and three half axes.\n" +
  "export const LS_CONTACT_BOXES: Record<string, Record<number, number[][]>> = {\n" + data.join("\n") + "\n};\n");
console.log(data.length, "actions with sampled contact boxes");
