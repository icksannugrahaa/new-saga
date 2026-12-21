#!/usr/bin/env node
/**
 * Zero-dependency extractor that pulls Lost Saga's real skeleton pair (`human_man.skl` + `normal.skl`),
 * shared base parts (`human_body`, `human_face_1`, `hair_01`, `halfhair_01`),
 * base mercenary gear sets,
 * and their `.ani` clips from `Shipping/rs.iop` and `Shipping/map.iop` into gitignored
 * `apps/web/public/assets/origin/heroes/`.
 */

import { expansion } from "./expansion.mjs";
import { clientConfig, ini } from "./origin-combat.mjs";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const RS_IOP = "origin/extracted/src/src/io3DEngine/Shipping/rs.iop";
const MAP_IOP = "origin/extracted/src/src/io3DEngine/Shipping/map.iop";
const OUT_DIR = "apps/web/public/assets/origin/heroes";
const DEFAULT_PASSWORDS = [
  "iosuccess#@",
  "eE39DkE!%E0",
  "Efedf12-Asv",
  "T*$f40FRjfoe*(fl304d",
];

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LFH = 0x04034b50;

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32Byte(crc, b) {
  return ((crc >>> 8) ^ CRC_TABLE[(crc ^ b) & 0xff]) >>> 0;
}

function zipCryptoDecrypt(buf, password) {
  let k0 = 0x12345678;
  let k1 = 0x23456789;
  let k2 = 0x34567890;
  const update = (b) => {
    k0 = crc32Byte(k0, b);
    k1 = (Math.imul((k1 + (k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k2 = crc32Byte(k2, k1 >>> 24);
  };
  for (let i = 0; i < password.length; i++) update(password.charCodeAt(i) & 0xff);
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const t = (k2 | 2) & 0xffff;
    const p = buf[i] ^ ((Math.imul(t, t ^ 1) >>> 8) & 0xff);
    out[i] = p;
    update(p);
  }
  return out;
}

function openIop(iopPath) {
  const fd = fs.openSync(iopPath, "r");
  const st = fs.fstatSync(fd);
  const eocd = Buffer.allocUnsafe(22);
  fs.readSync(fd, eocd, 0, 22, st.size - 22);
  if (eocd.readUInt32LE(0) !== SIG_EOCD) {
    throw new Error(`Invalid EOCD signature in ${iopPath}`);
  }
  const total = eocd.readUInt16LE(10);
  const cdSize = eocd.readUInt32LE(12);
  const cdOff = eocd.readUInt32LE(16);
  const cd = Buffer.allocUnsafe(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOff);

  const byLowerPath = new Map();
  const byLowerBase = new Map();
  let pos = 0;
  for (let i = 0; i < total && pos + 46 <= cdSize; i++) {
    if (cd.readUInt32LE(pos) !== SIG_CD) break;
    const nameLen = cd.readUInt16LE(pos + 4);
    const extraLen = cd.readUInt16LE(pos + 6);
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    const compSize = cd.readUInt32LE(pos + 20);
    const uncompSize = cd.readUInt32LE(pos + 24);
    const commentLen = cd.readUInt16LE(pos + 32);
    const localOff = cd.readUInt32LE(pos + 42);
    const name = cd.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;

    const entry = { name, flags, method, compSize, uncompSize, localOff };
    const lower = name.toLowerCase();
    byLowerPath.set(lower, entry);
    const base = path.posix.basename(lower);
    if (!byLowerBase.has(base)) byLowerBase.set(base, entry);
  }

  const pwRef = { value: null };
  return {
    fd,
    byLowerPath,
    byLowerBase,
    read(entry) {
      const lfh = Buffer.allocUnsafe(30);
      fs.readSync(fd, lfh, 0, 30, entry.localOff);
      if (lfh.readUInt32LE(0) !== SIG_LFH) {
        throw new Error(`Bad LFH for ${entry.name}`);
      }
      const dataOff =
        entry.localOff + 30 + lfh.readUInt16LE(4) + lfh.readUInt16LE(6);
      const raw = Buffer.allocUnsafe(entry.compSize);
      fs.readSync(fd, raw, 0, entry.compSize, dataOff);
      const dec = (pw) => {
        const payload =
          entry.flags & 1 ? zipCryptoDecrypt(raw, pw).subarray(12) : raw;
        return entry.method === 8 ? zlib.inflateRawSync(payload) : payload;
      };
      if (pwRef.value !== null || !(entry.flags & 1)) {
        return dec(pwRef.value ?? "");
      }
      for (const pw of DEFAULT_PASSWORDS) {
        try {
          const out = dec(pw);
          pwRef.value = pw;
          return out;
        } catch {
          // try next password
        }
      }
      throw new Error(`Cannot decrypt ${entry.name}`);
    },
    close() {
      fs.closeSync(fd);
    },
  };
}

function extractReferencedTextures(matText) {
  const names = new Set();
  const re = /^\s*texture\s+(?:[^\s/\\;]+[/\\])*([^\s/\\;]+)/gim;
  let m;
  while ((m = re.exec(matText)) !== null) {
    names.add(m[1].trim());
  }
  return Array.from(names);
}

const SHARED_PARTS = ["human_body", "human_face_1", "hair_01", "halfhair_01", "bindhair_01"];

const HERO_GEAR_SETS = {
  iron_knight: {
    armor: "knight_body",
    helm: "knight_helmet",
    trinket: "knight_cloak",
    weapon: "knight_sword",
    hairMode: "none",
  },
  shadow_ranger: {
    armor: "walker_body",
    helm: "walker_hat",
    trinket: "walker_arrow_magazine",
    weapon: "walker_longbow",
    hairMode: "half",
  },
  titan_heavy: {
    armor: "savage_body",
    helm: "savage_helmet",
    trinket: "horn",
    weapon: "savage_sword",
    hairMode: "none",
  },
  fire_mage: {
    armor: "fire_body",
    helm: "fire_hat",
    trinket: "fire_cloak",
    weapon: "fire_staff",
    hairMode: "half",
  },
  kage_ninja: {
    armor: "ninja_body",
    helm: "ninja_hat",
    trinket: "ninja_cloak",
    weapon: "ninja_tando",
    hairMode: "none",
  },
  taekwon: {
    armor: "fighter_body",
    helm: "fighter_band",
    trinket: "fighter_sign",
    weapon: "fighter_glove",
    hairMode: "bind",
  },
  viking: {
    armor: "viking_body",
    helm: "viking_cap",
    trinket: "viking_shield",
    weapon: "viking_axe",
    hairMode: "half",
  },
  wild_boxer: {
    armor: "boxer_body",
    helm: "boxer_headgear",
    trinket: "boxer_belt",
    weapon: "boxer_glove",
    hairMode: "bind",
  },
};

const SHARED_ANIS = {
  pickup: ["public_pickup.ani"],
  jump: ["public_jumpping.ani"],
  fall: ["public_jumpping.ani", "public_jump_end.ani"],
  guard_break: ["public_standstun_01.ani"],
  juggle: ["public_blow_screw.ani", "public_fall_01_fr.ani"],
  knockdown: ["public_downstun_01_fr.ani"],
  getup: ["public_getup_01_fr.ani"],
  ko: ["public_ko_down_01_fr.ani", "public_downstun_01_fr.ani"],
  swap_in: ["public_change_pose.ani"],
  dash_fallback: ["public_dash_run.ani"],
  guard_fallback: ["public_defense_loop.ani"],
  hitstun_fallback: ["public_defense_normal_wounded.ani"],
};

const HERO_ANIS = {
  taekwon: {
    hitstun: ["fighter_wounded_weak_fr.ani", "public_defense_normal_wounded.ani"],
  },
  viking: {
    hitstun: ["viking_wounded_weak_fr.ani"],
  },
  iron_knight: {
    idle: ["knight_delay.ani", "public_delay.ani"],
    run: ["knight_normal_run.ani", "public_normal_run.ani"],
    dash: ["knight_dash_run.ani", "public_dash_run.ani"],
    guard: ["knight_defense.ani", "public_defense_loop.ani"],
    hitstun: ["knight_wounded_weak.ani", "public_defense_normal_wounded.ani"],
    atk_1: ["knight_normal_attack_01.ani"],
    atk_2: ["knight_normal_attack_02.ani"],
    atk_3: ["knight_normal_attack_03.ani"],
    atk_4: ["knight_normal_attack_04.ani"],
    atk_dash: ["knight_dash_attack_01.ani"],
    atk_jump: ["knight_jump_attack_01.ani"],
    skill_weapon: ["knight_special_attack_01.ani", "knight_charge_attack_01.ani", "knight_normal_attack_04.ani"],
    skill_helm: ["knight_cap_special_action.ani", "knight_counter_attack_01.ani", "knight_normal_attack_03.ani"],
    skill_armor: ["knight_dash_attack_02.ani", "knight_dash_attack_01.ani"],
    skill_trinket: ["knight_cloak_special_start.ani", "knight_jump_charge_attack_01.ani", "knight_jump_attack_01.ani"],
    skill_r: ["knight_special_attack_01.ani", "knight_charge_attack_01.ani", "knight_normal_attack_04.ani"],
    skill_e: ["knight_cap_special_action.ani", "knight_counter_attack_01.ani", "knight_normal_attack_03.ani"],
    skill_w: ["knight_dash_attack_02.ani", "knight_dash_attack_01.ani"],
    skill_q: ["knight_cloak_special_start.ani", "knight_jump_charge_attack_01.ani", "knight_jump_attack_01.ani"],
    charge: ["knight_branch.ani"],
    release: ["knight_charge_attack_01.ani"],
    counter: ["knight_counter_attack_01.ani"],
  },
  shadow_ranger: {
    idle: ["hunter_delay.ani", "public_delay.ani"],
    run: ["hunter_normal_run.ani", "public_normal_run.ani"],
    dash: ["public_dash_run.ani"],
    jump_ready: ["public_super_jump_ready.ani"],
    guard: ["public_defense_loop.ani"],
    hitstun: ["public_defense_normal_wounded.ani"],
    atk_1: ["hunter_fire_center.ani"],
    atk_2: ["hunter_fire_up.ani", "hunter_fire_center.ani"],
    atk_3: ["hunter_zero_fire_center.ani", "hunter_fire_center.ani"],
    atk_4: ["hunter_zero_fire_center.ani", "hunter_fire_center.ani"],
    atk_dash: ["hunter_fire_down.ani", "hunter_fire_center.ani"],
    atk_jump: ["hunter_jump_fire_up.ani", "hunter_fire_center.ani"],
    skill_weapon: ["hunter_special_attack_01.ani", "hunter_zero_fire_center.ani", "hunter_fire_center.ani"],
    skill_helm: ["hunter_cap_special_action.ani", "hunter_fire_up.ani", "hunter_fire_center.ani"],
    skill_armor: ["hunter_double_jump_bk.ani", "public_double_jump_bk.ani", "public_jump_ready.ani"],
    skill_trinket: ["hunter_quver_special_action.ani", "hunter_fire_center.ani"],
    skill_r: ["hunter_special_attack_01.ani", "hunter_zero_fire_center.ani", "hunter_fire_center.ani"],
    skill_e: ["hunter_cap_special_action.ani", "hunter_fire_up.ani", "hunter_fire_center.ani"],
    skill_w: ["hunter_double_jump_bk.ani", "public_double_jump_bk.ani", "public_jump_ready.ani"],
    skill_q: ["hunter_quver_special_action.ani", "hunter_fire_center.ani"],
    charge: ["hunter_aim_center.ani"],
    release: ["hunter_zero_fire_center.ani"],
    counter: ["hunter_counter_att_01.ani"],
  },
  titan_heavy: {
    idle: ["savage_delay.ani", "public_delay.ani"],
    run: ["savage_normal_run.ani", "public_normal_run.ani"],
    dash: ["knight_dash_run.ani", "public_dash_run.ani"],
    guard: ["savage_defense.ani", "public_defense_loop.ani"],
    hitstun: ["savage_wounded_weak.ani", "public_defense_normal_wounded.ani"],
    atk_1: ["savage_normal_attack01.ani"],
    atk_2: ["savage_normal_attack02.ani"],
    atk_3: ["savage_normal_attack03.ani"],
    atk_4: ["savage_charge_attack03.ani", "savage_normal_attack03.ani"],
    atk_dash: ["savage_dash_attack_01.ani"],
    atk_jump: ["savage_jump_attack_01.ani"],
    skill_weapon: ["savage_special_attack_01.ani", "savage_charge_attack01.ani", "savage_normal_attack03.ani"],
    skill_helm: ["savage_cap_special_action.ani", "savage_dash_ex_attack_01.ani", "savage_dash_attack_01.ani"],
    skill_armor: ["savage_armor_special_action.ani", "savage_charge_attack02.ani", "savage_charge_attack01.ani"],
    skill_trinket: ["savage_horn_special_start.ani", "savage_jump_ex_attack_01.ani", "savage_jump_attack_01.ani"],
    skill_r: ["savage_special_attack_01.ani", "savage_charge_attack01.ani", "savage_normal_attack03.ani"],
    skill_e: ["savage_cap_special_action.ani", "savage_dash_ex_attack_01.ani", "savage_dash_attack_01.ani"],
    skill_w: ["savage_armor_special_action.ani", "savage_charge_attack02.ani", "savage_charge_attack01.ani"],
    skill_q: ["savage_horn_special_start.ani", "savage_jump_ex_attack_01.ani", "savage_jump_attack_01.ani"],
    charge: ["savage_branch_01.ani"],
    charge_2: ["savage_branch_02.ani"],
    charge_3: ["savage_branch_03.ani"],
    release: ["savage_charge_attack01.ani"],
    release_2: ["savage_charge_attack02.ani"],
    release_3: ["savage_charge_attack03.ani"],
  },
  fire_mage: {
    idle: ["fire_delay.ani", "public_delay.ani"],
    run: ["fire_normal_run.ani", "public_normal_run.ani"],
    dash: ["public_dash_run.ani"],
    guard: ["public_defense_loop.ani"],
    hitstun: ["fire_wounded_weak_fr.ani", "public_defense_normal_wounded.ani"],
    atk_1: ["fire_normal_attack_01.ani"],
    atk_2: ["fire_normal_attack_02.ani", "fire_normal_attack_01.ani"],
    atk_3: ["fire_special_attack_01.ani", "fire_normal_attack_02.ani"],
    atk_4: ["fire_special_attack_01.ani"],
    atk_dash: ["fire_dash_attack_01.ani"],
    atk_jump: ["fire_jump_att_01.ani"],
    skill_weapon: ["fire_special_attack_01.ani"],
    skill_armor: ["fire_robe_special_action.ani", "fire_special_attack_01.ani"],
    skill_helm: ["fire_hat_special_action01.ani", "fire_special_attack_01.ani"],
    skill_trinket: ["fire_cloak_special_start.ani", "fire_double_jump.ani"],
    charge: ["fire_charge_loop.ani"],
    release: ["fire_special_attack_01.ani"],
  },
  kage_ninja: {
    idle: ["ninja_delay.ani", "public_delay.ani"],
    run: ["shadow_normal_run.ani", "public_normal_run.ani"],
    dash: ["ninja_dash_run.ani", "public_dash_run.ani"],
    guard: ["public_defense_loop.ani"],
    hitstun: ["public_defense_normal_wounded.ani"],
    atk_1: ["ninja_normal_attack_01.ani"],
    atk_2: ["ninja_normal_attack_02.ani"],
    atk_3: ["ninja_normal_attack_03.ani"],
    atk_4: ["ninja_normal_attack_04.ani"],
    atk_dash: ["ninja_dash_attack_01.ani"],
    atk_jump: ["ninja_jump_attack_01.ani"],
    skill_weapon: ["ninja_sd_action.ani", "ninja_normal_attack_04.ani"],
    skill_armor: ["ninja_asd_jump_action.ani", "ninja_asd_action.ani"],
    skill_helm: ["ninja_ad_end.ani", "ninja_dash_attack_01.ani"],
    skill_trinket: ["ninja_as_action.ani", "ninja_normal_attack_03.ani"],
    charge: ["ninja_powerup_charge_gathering.ani"],
    release: ["ninja_charge_attack_01.ani"],
    release_3: ["ninja_powerup_charge_max_att.ani"],
    counter: ["ninja_counter_att_01.ani"],
  },
  wild_boxer: {
    idle: ["boxer_delay.ani", "public_delay.ani"],
    run: ["boxer_normal_run.ani", "public_normal_run.ani"],
    dash: ["boxer_dash_run.ani", "public_dash_run.ani"],
    guard: ["boxer_defense.ani", "public_defense_loop.ani"],
    hitstun: ["public_defense_normal_wounded.ani"],
    atk_1: ["boxer_normal_attack_01.ani"],
    atk_2: ["boxer_normal_attack_02.ani"],
    atk_3: ["boxer_normal_attack_03.ani"],
    atk_4: ["boxer_normal_attack_04.ani"],
    atk_dash: ["boxer_dash_attack_01.ani"],
    atk_jump: ["boxer_jump_attack_01.ani"],
    skill_weapon: ["boxer_sd_action.ani", "boxer_normal_attack_04.ani"],
    skill_armor: ["boxer_asd_action.ani", "boxer_normal_attack_03.ani"],
    skill_helm: ["boxer_ad_action.ani", "boxer_counter_attack_01.ani"],
    skill_trinket: ["boxer_as_start.ani", "boxer_charge_attack_01.ani"],
    charge: ["boxer_branch.ani"],
    release: ["boxer_charge_attack_01.ani"],
    release_2: ["boxer_charge_attack_03.ani"],
    release_3: ["boxer_charge_attack_05.ani"],
    counter: ["boxer_counter_attack_01.ani"],
  },
};

function main() {
  const rs = openIop(RS_IOP);
  const mp = openIop(MAP_IOP);

  try {
    const skelDir = path.join(OUT_DIR, "skeletons");
    const meshDir = path.join(OUT_DIR, "meshes");
    const matDir = path.join(OUT_DIR, "materials");
    const texDir = path.join(OUT_DIR, "textures");
    const aniDir = path.join(OUT_DIR, "animations");
    for (const d of [skelDir, meshDir, matDir, texDir, aniDir]) {
      fs.mkdirSync(d, { recursive: true });
    }

    // 1. Skeletons
    for (const sklName of ["human_man.skl", "normal.skl"]) {
      const entry =
        rs.byLowerPath.get(`resource/skeleton/${sklName}`) ??
        mp.byLowerPath.get(`resource/skeleton/${sklName}`);
      if (!entry) throw new Error(`Missing skeleton ${sklName}`);
      fs.writeFileSync(path.join(skelDir, sklName), rs.read(entry));
    }
    console.log("Extracted skeletons: human_man.skl, normal.skl");

    // 2. Parts (.msh + .txt + .dds)
    for (const [hero, id] of Object.entries(expansion)) {
      const { item1, item2, item3, item4 } = ini(rs, `mercenary/${id}/${id}_item`);
      HERO_GEAR_SETS[hero] = {
        weapon: item1.equip_mesh0, armor: item2.body_mesh0,
        helm: item3.equip_mesh0, trinket: item4.equip_mesh0,
        // ioHelmetItem::HelmetHair on the human_man skeleton.
        hairMode: ["half", "none", "bind", "full"][item3.hair_change_all0_hm ?? 0],
      };
      HERO_ANIS[hero] = { hitstun: ["public_defense_normal_wounded.ani"] };
    }
    const castEffects = {};
    const combat = clientConfig(rs, HERO_ANIS, castEffects, SHARED_ANIS);
    const partNames = new Set(SHARED_PARTS);
    for (const source of Object.values(castEffects)) {
      if (source.bombPart) partNames.add(source.bombPart);
      for (const prop of Object.values(source.props ?? {}).flat()) partNames.add(prop);
    }
    for (const set of Object.values(HERO_GEAR_SETS)) {
      partNames.add(set.armor);
      partNames.add(set.helm);
      partNames.add(set.trinket);
      partNames.add(set.weapon);
    }

    const partsManifest = {};
    const extractedTextures = new Set();
    let missingTexCount = 0;

    for (const partName of partNames) {
      const lower = partName.toLowerCase();
      const mshSrc = mp.byLowerPath.get(`resource/mesh/${lower}.msh`)
        ? { iop: mp, entry: mp.byLowerPath.get(`resource/mesh/${lower}.msh`) }
        : rs.byLowerPath.get(`resource/mesh/${lower}.msh`)
          ? { iop: rs, entry: rs.byLowerPath.get(`resource/mesh/${lower}.msh`) }
          : null;
      const matSrc = rs.byLowerPath.get(`resource/material/${lower}.txt`)
        ? { iop: rs, entry: rs.byLowerPath.get(`resource/material/${lower}.txt`) }
        : mp.byLowerPath.get(`resource/material/${lower}.txt`)
          ? { iop: mp, entry: mp.byLowerPath.get(`resource/material/${lower}.txt`) }
          : null;

      if (!mshSrc) {
        console.warn(`WARN missing mesh: ${partName}.msh`);
        continue;
      }
      fs.writeFileSync(path.join(meshDir, `${partName}.msh`), mshSrc.iop.read(mshSrc.entry));

      const texList = [];
      let matFile = null;
      if (matSrc) {
        const matBuf = matSrc.iop.read(matSrc.entry);
        matFile = `${partName}.txt`;
        fs.writeFileSync(path.join(matDir, matFile), matBuf);
        const refs = extractReferencedTextures(matBuf.toString("latin1"));
        for (const texName of refs) {
          const texLower = texName.toLowerCase();
          if (extractedTextures.has(texLower)) {
            texList.push(texName);
            continue;
          }
          const texSrc = mp.byLowerPath.get(`resource/texture/${texLower}`)
            ? { iop: mp, entry: mp.byLowerPath.get(`resource/texture/${texLower}`) }
            : mp.byLowerPath.get(`resource/mesh/${texLower}`)
              ? { iop: mp, entry: mp.byLowerPath.get(`resource/mesh/${texLower}`) }
              : rs.byLowerPath.get(`resource/texture/${texLower}`)
                ? { iop: rs, entry: rs.byLowerPath.get(`resource/texture/${texLower}`) }
                : mp.byLowerBase.get(texLower)
                  ? { iop: mp, entry: mp.byLowerBase.get(texLower) }
                  : rs.byLowerBase.get(texLower)
                    ? { iop: rs, entry: rs.byLowerBase.get(texLower) }
                    : null;
          if (!texSrc) {
            console.warn(`WARN missing texture "${texName}" for ${partName}`);
            missingTexCount++;
            continue;
          }
          fs.writeFileSync(path.join(texDir, texName), texSrc.iop.read(texSrc.entry));
          extractedTextures.add(texLower);
          texList.push(texName);
        }
      } else {
        console.warn(`WARN missing material: ${partName}.txt`);
      }

      partsManifest[partName] = {
        mesh: `${partName}.msh`,
        material: matFile,
        textures: texList,
      };
    }

    // 3. Animations
    const extractedAnis = new Set();
    const resolveAni = (candidates, label) => {
      for (const name of candidates) {
        const lower = name.toLowerCase();
        const entry =
          rs.byLowerPath.get(`resource/animation/${lower}`) ??
          mp.byLowerPath.get(`resource/animation/${lower}`);
        if (!entry) continue;
        if (!extractedAnis.has(lower)) {
          const iop = rs.byLowerPath.get(`resource/animation/${lower}`) ? rs : mp;
          fs.writeFileSync(path.join(aniDir, name), iop.read(entry));
          extractedAnis.add(lower);
        }
        return name;
      }
      console.warn(`WARN missing animation for ${label}:`, candidates);
      return null;
    };

    const sharedClips = {};
    for (const [clipKey, candidates] of Object.entries(SHARED_ANIS)) {
      const file = resolveAni(candidates, `shared.${clipKey}`);
      if (file) sharedClips[clipKey] = file;
    }

    const combatPath = process.argv[2] ?? "origin/unpacked/gameplay/combat.json";
    fs.mkdirSync(path.dirname(combatPath), { recursive: true });
    fs.writeFileSync(combatPath, JSON.stringify(combat, null, 2));
    const heroClips = {};
    for (const [heroId, clipMap] of Object.entries(HERO_ANIS)) {
      heroClips[heroId] = { ...sharedClips };
      for (const [clipKey, candidates] of Object.entries(clipMap)) {
        const file = resolveAni(candidates, `${heroId}.${clipKey}`);
        if (file) heroClips[heroId][clipKey] = file;
      }
    }

    const manifest = {
      skeleton: "human_man.skl",
      linkedSkeleton: "normal.skl",
      baseParts: {
        body: "human_body",
        face: "human_face_1",
        hair: "hair_01",
        halfHair: "halfhair_01",
        bindHair: "bindhair_01",
      },
      parts: partsManifest,
      heroes: HERO_GEAR_SETS,
      clips: heroClips,
      castEffects,
    };

    fs.writeFileSync(
      path.join(OUT_DIR, "manifest.json"),
      JSON.stringify(manifest, null, 2)
    );

    console.log(
      `Extracted ${Object.keys(partsManifest).length} parts, ${extractedTextures.size} unique textures (${missingTexCount} missing), ${extractedAnis.size} unique .ani clips -> ${OUT_DIR}`
    );
  } finally {
    rs.close();
    mp.close();
  }
}

main();
