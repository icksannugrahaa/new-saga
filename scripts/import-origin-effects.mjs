// Build a small, deterministic subset of the particle scripts for the starter loadouts.
// Run after extract-origin-heroes, import-origin-timings and the shared build.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEROES, SKILLS, TICK_RATE, parseAni, parseDds, parseMsh } from "../packages/shared/dist/index.js";

const root = "apps/web/public/assets/heroes";
const { clips, castEffects, heroes, parts } = JSON.parse(readFileSync(join(root, "manifest.json")));
const { skills, heroes: profiles, attacks } = JSON.parse(readFileSync(process.argv[2] ?? "origin/unpacked/gameplay/combat.json"));
const tmp = mkdtempSync(join(tmpdir(), "san-effects-"));
const models = new Set();
const opaque = new Set();
const solidModels = new Set(["captain_throw_bomb", "drop_pirate_bomb"]);
const glowMaps = new Map();
const maps = new Map();
const ticks = ms => Math.round(ms * TICK_RATE / 1000);
const cues = {}, effects = {}, textures = new Set();
const trails = {}, scales = {}, direct = new Set();
const sounds = { actions: {}, hits: {}, blocks: {} };
const waves = new Set();
function wave(name) {
  if (!name) return;
  const file = name.toLowerCase().replaceAll("\\", "/");
  if (!/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+[.]wav$/.test(file)) throw Error("Invalid wave " + file);
  waves.add(file);
  return file;
}
const anchors = {};
for (const [hero, loadout] of Object.entries(heroes)) {
  const buf = readFileSync(join(root, "meshes", parts[loadout.weapon].mesh));
  const { controlPoints } = parseMsh(buf.buffer, buf.byteOffset, buf.length);
  anchors[hero] = controlPoints.flatMap(cp => {
    const match = /^trailstart_(\d+)$/.exec(cp.typeIndex);
    if (!match) return [];
    const index = Number(match[1]);
    const end = controlPoints.find(x => x.typeIndex === "trailend_" + index);
    if (!end || end.linkedBipedName !== cp.linkedBipedName) throw Error("Invalid trail: " + hero);
    return [{ index, bone: cp.linkedBipedName, from: cp.point, to: end.point }];
  });
}

function extract(pack, dir, files) {
  const names = [...files].map(name => {
    if (!/^(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+$/i.test(name)) throw Error("Invalid resource path " + name);
    return name.replaceAll(".", "[.]");
  });
  execFileSync(process.execPath, ["scripts/unpack-iop.mjs", "--extract",
    "origin/extracted/src/src/io3DEngine/Shipping/" + pack + ".iop",
    "--filter", "^resource/" + dir + "/(" + names.join("|") + ")$", "--out", tmp]);
}

function register(name) {
  if (!name) return;
  const file = name.toLowerCase();
  effects[file] ??= [];
  return file;
}
function schedule(hero, move, skill) {
  const key = move.animClip;
  const events = cues[move.id] = [];
  const ribbons = trails[move.id] = [];
  const sizes = scales[move.id] = [];
  function add(frame, name, list = events) {
    if (name) list.push([frame, register(name)]);
  }
  const pre = move.preFrames ?? 0, duration = move.motionFrames ?? 0;
  const source = castEffects[hero];
  const cast = source[key];
  if (skill && cast) {
    for (const name of cast.ready) add(0, name);
    add(pre, cast.action);
    add(pre, cast.out);
    add(pre + duration, cast.into);
    add(pre + duration, cast.area);
    if (skill.teleport === "forward") add(0, cast.circle, cues["target:teleport"] = []);
  }
  const audio = sounds.actions[move.id] = [];
  // A pair of daggers can share a fire time. Match the simulator's
  // distinct contact windows rather than playing both sounds on top of each other.
  const contactFrames = new Set();
  function contact(n, start) {
    if (contactFrames.has(start)) return;
    const id = contactFrames.size ? move.id + "#" + contactFrames.size : move.id;
    contactFrames.add(start);
    const attrs = source.hits[key];
    const hit = attrs?.[n] ?? attrs?.[0];
    const indices = profiles[hero].moves[key]?.hits;
    const attr = attacks[indices?.[n] ?? indices?.[0]];
    if (attr?.sound) sounds.hits[id] = wave(attr.sound);
    if (attr?.blockSound) sounds.blocks[id] = wave(attr.blockSound);
    if (!hit) return;
    const impact = cues["hit:" + id] = [];
    add(0, hit.hit, impact);
    add(0, hit.extra, impact);
    if (hit.weapon) add(0, hit.weapon, cues["flight:" + id] = []);
  }
  function markers(clip, start, length) {
    if (!length || !clips[hero][clip]) return;
    const buf = readFileSync(join(root, "animations", clips[hero][clip]));
    const { events, totalTimeMs } = parseAni(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    // Skill preparations and sustained loops run at native speed until the next phase.
    const native = skill && (clip === move.preClip || clip.startsWith("loop_"));
    const at = ms => start + (native ? ticks(ms) : Math.round(length * ms / totalTimeMs));
    let fire = 0;
    for (const ev of events) {
      if (native && at(ev.time) >= start + length) continue;
      if (ev.type === "fire_s" && clip === key) contact(fire++, at(ev.time));
      if (ev.type === "auto_sound") audio.push([at(ev.time), wave(ev.subInfo)]);
      if (ev.type === "auto_effect") add(at(ev.time), ev.subInfo);
      if (ev.type === "trail_s") {
        const [file, , segments, span, , sampleHz, , range] = ev.subInfo.trim().split(/\s+/);
        const texture = file.toLowerCase();
        const [first, last] = range ? range.split("-").map(Number) : [0, Infinity];
        const end = events.find(e => e.type === "trail_e" && e.time > ev.time)?.time ?? totalTimeMs;
        for (const anchor of anchors[hero]) {
          if (anchor.index < first || anchor.index > last) continue;
          direct.add(texture);
          ribbons.push({ ...anchor, texture, clip, segments: Number(segments), sampleHz: Number(sampleHz),
            start: ev.time, end, span: Number(span), pre: start, frames: length });
        }
      }
      if (ev.type === "scale_s") {
        const [target, x, y, z, time] = ev.subInfo.trim().split(/\s+/);
        if (!time) continue;
        const end = events.find(e => e.type === "scale_e" && e.time > ev.time)?.time ?? totalTimeMs;
        const bone = target.startsWith("l_") ? "Bip01 L Hand" : "Bip01 R Hand";
        sizes.push({ bone, start: at(ev.time), end: at(end), ramp: Math.max(1, at(Number(time)) - start),
          size: [Number(x), Number(y), Number(z)] });
      }
    }
  }
  if (skill) markers(move.preClip, 0, pre);
  markers(key, pre, duration);
  if (!contactFrames.size) contact(0, pre);
  if (skill) {
    markers("loop_" + skill.slot, pre + duration, move.loopFrames);
    markers("finish_" + skill.slot, pre + duration + (move.loopFrames ?? 0), move.finishFrames);
  }
  if (!audio.length) delete sounds.actions[move.id];
}

function layers(script, sustained) {
  const result = [];
  for (const block of script.matchAll(/^(?:particle|model)\s*\{([\s\S]*?)^\}/gm)) {
    const fields = {};
    for (const line of block[1].split(/\r?\n/)) {
      const [name, ...values] = line.trim().split(/\s+/);
      if (values.length) fields[name] = values;
    }
    const numbers = key => fields[key]?.map(Number) ?? [];
    const mesh = fields.mesh_file?.[0];
    if (mesh && !maps.has(mesh)) continue;
    const texture = maps.get(mesh) ?? fields.texture?.[0].split("/").pop().toLowerCase();
    const [w] = numbers("default_width"), [h] = numbers("default_height");
    const [min, max = min] = numbers("emit_live_time");
    if (!texture || (!mesh && (!w || !h)) || !max) continue;
    if (!mesh) textures.add(texture);
    const pos = numbers("pos_offset");
    const origin = numbers("emit_pos");
    for (let i = 0; i < pos.length; i++) pos[i] += origin[i] || 0;
    result.push({ texture, mesh, w, h, bone: fields.link_biped_name?.join(" "),
      wait: ticks(numbers("emit_wait_time")[0] || 0), life: Math.max(1, ticks((min + max) / 2)),
      offset: pos, plane: !mesh && fields.billboard_type?.[0] === "common" && Math.abs(numbers("common_dir")[1]) > 0.9,
      angles: numbers("emit_start_tex_rotation"), speed: numbers("emit_speed")[0], dir: numbers("emit_dir"), spread: numbers("emit_angle")[0],
      emitRate: sustained ? numbers("emit_rate")[0] : undefined,
      detached: sustained && fields.follow_parent?.[0] === "none" || undefined,
      count: mesh ? 1 : Math.min(4, numbers("start_create_particles")[0] || 1),
      rotation: mesh ? numbers("rot_offset") : undefined,
      yaw: mesh ? numbers("start_rot_angle")[0] : undefined, alpha: numbers("alpha_rate"), color: numbers("color_rate"),
      scale: numbers("scale_rate"), add: mesh ? !opaque.has(mesh) : ["add", "screen"].includes(fields.render_type?.[0]),
      solid: solidModels.has(mesh) || undefined, glow: glowMaps.get(mesh) });
  }
  return result;
}

try {
  for (const skill of Object.values(SKILLS)) {
    if (skill.passive) continue;
    const { hero } = skills[skill.source];
    schedule(hero, skill.move, skill);
    for (const phase of [skill.airMove, skill.downMove, skill.followMove, skill.rollMove, skill.standMove]) {
      if (phase) schedule(hero, phase, skill);
    }
  }
  for (const hero of Object.values(HEROES)) {
    for (const move of [...hero.basicCombo, hero.dashAttack, hero.jumpAttack, hero.holdAttack,
      hero.powerAttack, hero.bombThrowAir, ...(hero.airChain ?? []), hero.dashHoldAttack, hero.jumpHoldAttack, hero.jumpLandAttack, hero.counterAttack,
      ...Object.values(hero.chargedFinishers ?? {}), ...(hero.chargeCombo ?? [])]) {
      if (move && clips[hero.id][move.animClip]) schedule(hero.id, move);
    }
  }
  extract("map", "wave", waves);
  mkdirSync(join(root, "sounds"), { recursive: true });
  for (const file of waves) {
    const data = readFileSync(join(tmp, "resource/wave", file));
    if (data.toString("ascii", 0, 4) !== "RIFF") throw Error("Invalid wave " + file);
    writeFileSync(join(root, "sounds", file.replaceAll("/", "_")), data);
  }
  writeFileSync(join(root, "sounds.json"), JSON.stringify(sounds));
  console.log(waves.size, "sounds,", Object.keys(sounds.actions).length, "action timelines");
  cues.burn = [[0, register(castEffects.fire_mage.burn)]];
  cues["hit:back_guard"] = [[0, register(castEffects.viking.reflect)]];
  cues["hit:reflect"] = [[0, register(castEffects.iron_knight.reflect)]];
  cues.draw = [[0, register(castEffects.shadow_ranger.draw)]];
  for (const [id, source] of Object.entries(castEffects)) {
    if (source.fly) {
      cues["fly_delay:" + id] = [[0, register(source.fly[0])]];
      cues["fly_boost:" + id] = [[0, register(source.fly[1])]];
    }
    if (source.bomb) cues["bomb:" + id] = [[0, register(source.bomb)]];
    if (source.gather) cues["gather:" + id] = [[0, register(source.gather)]];
    if (source.draw) cues["draw:" + id] = [[0, register(source.draw)]];
    if (source.aim?.[0]) cues["target:" + id] = [[0, register(source.aim[0])]];
    if (source.aim?.[1]) cues["ready:" + id] = [[0, register(source.aim[1])]];
  }
  const staff = castEffects.fire_mage;
  cues["target:blue"] = [[0, register("fire_circle_blue.txt")]];
  cues["target:red"] = [[0, register("fire_circle.txt")]];
  cues.fire_resist = [[0, register("fire_cloak_skill_resist.txt")]];
  cues.gather = [[0, register(staff.gather)]];
  cues["target:meteor"] = [[0, register(staff.aim[0])]];
  cues["target:ready"] = [[0, register(staff.aim[1])]];
  extract("rs", "effect", Object.keys(effects));
  for (const name of Object.keys(effects)) {
    const text = readFileSync(join(tmp, "resource/effect", name), "latin1");
    for (const m of text.matchAll(/^\s*mesh_file\s+([a-z0-9_-]+)/gmi)) models.add(m[1]);
  }
  extract("rs", "material", [...models].map(m => m + ".txt"));
  extract("map", "mesh", [...models].map(m => m + ".msh"));
  mkdirSync(join(root, "meshes"), { recursive: true });

  for (const mesh of models) {
    const material = join(tmp, "resource/material", mesh + ".txt");
    const src = join(tmp, "resource/mesh", mesh + ".msh");
    if (!existsSync(material) || !existsSync(src)) throw Error("Missing: " + mesh);
    const mat = readFileSync(material, "latin1");
    if (solidModels.has(mesh) || !mat.includes("scene_blend add")) opaque.add(mesh);
    const matches = [...mat.matchAll(/^\s*texture\s+(\S+[.]dds)/gmi)];
    // Keep the bomb shell and the additive fuse in separate submeshes.
    const files = solidModels.has(mesh) ? matches : matches.slice(-1);
    for (const [index, match] of files.entries()) {
      const path = match[1].replaceAll("\\", "/").toLowerCase();
      const name = path.split("/").pop();
      (path.startsWith("effecttexture/") ? textures : direct).add(name);
      (index === 0 ? maps : glowMaps).set(mesh, name);
    }
    const buf = readFileSync(src);
    parseMsh(buf.buffer, buf.byteOffset, buf.length);
    copyFileSync(src, join(root, "meshes", mesh + ".msh"));
  }
  extract("map", "texture", direct);
  for (const name of Object.keys(effects)) {
    effects[name] = layers(readFileSync(join(tmp, "resource/effect", name), "latin1"), name === castEffects.fire_mage.burn);
  }
  extract("map", "texture/effecttexture", textures);
  for (const name of [...direct, ...textures]) {
    const file = join(tmp, "resource/texture", direct.has(name) ? "" : "effecttexture", name);
    const data = readFileSync(file);
    try { parseDds(data.buffer, data.byteOffset, data.length); } catch (error) { throw Error(name + ": " + error); }
    copyFileSync(file, join(root, "textures", name));
  }
  for (const [key, list] of Object.entries(cues)) {
    cues[key] = list.filter(([,file]) => effects[file]?.length);
    if (!cues[key].length) delete cues[key];
  }
  for (const list of [trails, scales]) {
    for (const id of Object.keys(list)) if (!list[id].length) delete list[id];
  }
  console.log(Object.keys(trails).length, "moves with trails,", Object.keys(scales).length, "moves with hand scaling");
  console.log(maps.size, "effect models");
  writeFileSync(join(root, "effects.json"), JSON.stringify({ cues, effects, trails, scales }));
  console.log(Object.keys(cues).length, "cue lists,", Object.values(effects).filter(x=>x.length).length,
    "effect scripts,", direct.size + textures.size, "textures");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
