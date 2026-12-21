#!/usr/bin/env node
/**
 * Zero-dependency CLI importer for Lost Saga server INI configs
 * (`ls_skill.ini`, `catchmode.ini`, `fightmode.ini`, `sp2_extraitem_info.ini`)
 * and optional `lostsaga-database` JSON exports.
 *
 * Outputs:
 *   - packages/shared/src/data/catalog/lsModeRules.ts
 *   - packages/shared/src/data/catalog/lsSkillStats.ts
 *   - origin/unpacked/catalog/ls-skills-full.json (gitignored local full catalog)
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_CONFIG_DIR = "origin/extracted/Server/Configs/ls_gamesvr/config";
const OUT_SHARED_DIR = "packages/shared/src/data/catalog";
const OUT_FULL_JSON = "origin/unpacked/catalog/ls-skills-full.json";

function parseArgs(argv) {
  const opts = {
    configDir: DEFAULT_CONFIG_DIR,
    lostSagaDbDir: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--config-dir") {
      opts.configDir = argv[++i];
    } else if (arg === "--lostsaga-db") {
      opts.lostSagaDbDir = argv[++i];
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/import-ls-catalog.mjs [--config-dir <dir>] [--lostsaga-db <dir>]"
      );
      process.exit(0);
    }
  }
  return opts;
}

function parseLsIni(text) {
  const doc = {};
  let current = "";
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";") || line.startsWith("//")) continue;
    if (line.startsWith("[")) {
      const end = line.indexOf("]");
      if (end > 1) {
        current = line.slice(1, end).trim();
        if (!doc[current]) doc[current] = {};
      }
      continue;
    }
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    const semi = val.indexOf(";");
    if (semi !== -1) val = val.slice(0, semi).trim();
    if (!doc[current]) doc[current] = {};
    doc[current][key] = val;
  }
  return doc;
}

function iniInt(sec, key, fallback = 0) {
  if (!sec || sec[key] === undefined) return fallback;
  const v = Number.parseInt(sec[key], 10);
  return Number.isFinite(v) ? v : fallback;
}

function iniFloat(sec, key, fallback = 0) {
  if (!sec || sec[key] === undefined) return fallback;
  const v = Number.parseFloat(String(sec[key]).replace(/[fF]$/, ""));
  return Number.isFinite(v) ? v : fallback;
}

function iniString(sec, key, fallback = "") {
  if (!sec || sec[key] === undefined) return fallback;
  return sec[key];
}

function mapEquipSlot(equipType) {
  if (equipType === 1) return "armor";
  if (equipType === 2) return "helm";
  if (equipType === 3) return "trinket";
  return "weapon";
}

function mapExtraItemSlot(code) {
  if (code >= 400000) return "trinket";
  if (code >= 300000) return "helm";
  if (code >= 200000) return "armor";
  if (code >= 100000) return "weapon";
  const prefix = Math.floor(code / 10000);
  if (prefix === 2) return "armor";
  if (prefix === 3) return "helm";
  if (prefix === 4) return "trinket";
  return "weapon";
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function readIniFile(filePath) {
  const raw = fs.readFileSync(filePath, "latin1");
  return parseLsIni(raw);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const skillIniPath = path.join(opts.configDir, "ls_skill.ini");
  const catchIniPath = path.join(opts.configDir, "catchmode.ini");
  const fightIniPath = path.join(opts.configDir, "fightmode.ini");
  const extraItemPath = path.join(opts.configDir, "sp2_extraitem_info.ini");

  const skillDoc = readIniFile(skillIniPath);
  const catchDoc = readIniFile(catchIniPath);
  const fightDoc = readIniFile(fightIniPath);
  const extraDoc = readIniFile(extraItemPath);

  // 1. Parse skill recovery defaults & max_value_info tiers
  const defSec = skillDoc["default"] || {};
  const maxTierCnt = iniInt(defSec, "max_value_info_cnt", 0);
  const maxValueTiers = [];
  for (let i = 1; i <= maxTierCnt; i++) {
    const s = skillDoc[`max_value_info${i}`];
    if (!s) continue;
    maxValueTiers.push({
      id: iniInt(s, "maxvalueid", i - 1),
      type: iniInt(s, "maxvalueType", 0),
      section1: iniFloat(s, "max_value_section1", 0),
      section2: iniFloat(s, "max_value_section2", 0),
      section3: iniFloat(s, "max_value_section3", 0),
      section1Gap: iniInt(s, "max_value_section1_gap", 0),
      section2Gap: iniInt(s, "max_value_section2_gap", 0),
    });
  }

  const recoveryDefaults = {
    defaultRecoveryGauge: iniFloat(defSec, "default_recovery_gauge", 0.1),
    defaultRecoveryGaugeTicMs: iniInt(defSec, "default_recovery_gauge_tic", 100),
    errorRate: iniFloat(defSec, "error_rate", 0.2),
    maxValueTiers,
  };

  // 2. Parse all skills in ls_skill.ini
  const baseRecoveryPerSec =
    recoveryDefaults.defaultRecoveryGauge *
    (1000 / Math.max(1, recoveryDefaults.defaultRecoveryGaugeTicMs));
  const skillCount = iniInt(defSec, "skill_cnt", 0);
  const skills = [];

  for (let i = 1; i <= skillCount; i++) {
    const s = skillDoc[`skill_${i}`];
    if (!s) continue;
    const gaugeRate = iniFloat(s, "gaugerate", 1.0);
    const maxGauge = iniFloat(s, "maxgauge", 0);
    const recPerSec = baseRecoveryPerSec * gaugeRate;
    const cooldownSec = recPerSec > 0 ? round2(maxGauge / recPerSec) : 0;

    skills.push({
      id: iniInt(s, "skillid", i),
      name: iniString(s, "skillname", `skill_${i}`),
      skillType: iniInt(s, "skilltype", 0),
      subType: iniInt(s, "sub_type", 0),
      equipSlot: mapEquipSlot(iniInt(s, "equiptype", 0)),
      buffType: iniInt(s, "bufftype", -1),
      maxValueType: iniInt(s, "max_value_type", 0),
      gaugeRate,
      needGauge: iniFloat(s, "needgauge", 0),
      maxGauge,
      cooldownSec,
    });
  }

  const slots = ["weapon", "armor", "helm", "trinket"];
  const countsBySlot = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
  const avgNeedGaugeBySlot = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
  const avgMaxGaugeBySlot = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
  const medianCooldownSecBySlot = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
  const sampleSkills = [];

  for (const slot of slots) {
    const group = skills.filter((sk) => sk.equipSlot === slot);
    countsBySlot[slot] = group.length;
    if (group.length > 0) {
      avgNeedGaugeBySlot[slot] = round2(
        group.reduce((sum, sk) => sum + sk.needGauge, 0) / group.length
      );
      avgMaxGaugeBySlot[slot] = round2(
        group.reduce((sum, sk) => sum + sk.maxGauge, 0) / group.length
      );
      medianCooldownSecBySlot[slot] = round2(
        median(group.map((sk) => sk.cooldownSec))
      );
      // Pick 2 representative skills per slot with non-zero gauge
      const candidates = group.filter((sk) => sk.maxGauge > 0);
      for (const pick of (candidates.length >= 2 ? candidates : group).slice(0, 2)) {
        sampleSkills.push(pick);
      }
    }
  }

  const skillStats = {
    totalSkills: skills.length,
    countsBySlot,
    avgNeedGaugeBySlot,
    avgMaxGaugeBySlot,
    medianCooldownSecBySlot,
  };

  // 3. Parse Prisoner (catchmode.ini) and Fight/Champion (fightmode.ini) rules
  const modeRules = {
    prisoner: {
      maxPlayers: iniInt(catchDoc["info"], "max_player", 10),
      winNeedRound: iniInt(catchDoc["round"], "win_need_round", 3),
      roundTimeMs: iniInt(catchDoc["round"], "round_time", 180000),
      readyStateTimeMs: iniInt(catchDoc["round"], "ready_state_time", 4000),
      resultStateTimeMs: iniInt(catchDoc["round"], "result_state_time", 12000),
      prisonerWaitTimeMs: iniInt(catchDoc["round"], "prisioner_wait_time", 5000),
      killDeathPoint: iniInt(catchDoc["record"], "kill_death_point", 10),
      winPoint: iniInt(catchDoc["record"], "win_point", 30),
      drawPoint: iniInt(catchDoc["record"], "draw_point", 20),
      losePoint: iniInt(catchDoc["record"], "lose_point", 10),
    },
    fight: {
      maxPlayers: iniInt(fightDoc["info"], "max_player", 8),
      roundTimeMs: iniInt(fightDoc["round"], "round_time", 100000),
      readyStateTimeMs: iniInt(fightDoc["round"], "ready_state_time", 2000),
      resultStateTimeMs: iniInt(fightDoc["round"], "result_state_time", 8000),
      victoryBonusRate: iniFloat(fightDoc["round"], "fight_victory_bonus_rate", 0.1),
      maxVictoryBonusCount: iniInt(
        fightDoc["round"],
        "max_fight_victory_bonus_count",
        10
      ),
      revivalDefaultTimeMs: iniInt(fightDoc["revival_time"], "default_time", 500),
    },
  };

  // 4. Summarize sp2_extraitem_info.ini
  const commonInfo = extraDoc["common_info"] || {};
  const uniqueCodes = new Set();
  for (const sec of Object.values(extraDoc)) {
    for (const [key, val] of Object.entries(sec)) {
      if (/^item\d+_code$/i.test(key)) {
        const code = Number.parseInt(val, 10);
        if (Number.isFinite(code) && code > 0) {
          uniqueCodes.add(code);
        }
      }
    }
  }
  const extraCountsBySlot = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
  for (const code of uniqueCodes) {
    extraCountsBySlot[mapExtraItemSlot(code)]++;
  }
  const extraItemSummary = {
    randomMachineCount: iniInt(commonInfo, "random_machine_cnt", 0),
    defaultLimitedCount: iniInt(commonInfo, "default_limited_cnt", 500),
    mortmainItemSell: iniInt(commonInfo, "mortmain_item_sell", 0),
    totalUniqueItemCodes: uniqueCodes.size,
    countsBySlot: extraCountsBySlot,
  };

  // 5. Optional lostsaga-database JSON counts
  let lostSagaDbSummary = null;
  if (opts.lostSagaDbDir && fs.existsSync(opts.lostSagaDbDir)) {
    const heroJsonPath = path.join(opts.lostSagaDbDir, "hero.json");
    const gearsJsonPath = path.join(opts.lostSagaDbDir, "gears.json");
    lostSagaDbSummary = {
      heroCount: fs.existsSync(heroJsonPath)
        ? JSON.parse(fs.readFileSync(heroJsonPath, "utf8")).length ?? 0
        : 0,
      gearCount: fs.existsSync(gearsJsonPath)
        ? JSON.parse(fs.readFileSync(gearsJsonPath, "utf8")).length ?? 0
        : 0,
    };
  }

  // Canonical base sets only. The server records alternatives and upgrades
  // under different skill names. Never join on the position of an INI row.
  const sets = [
    [1, "Triple_Bash", "Reflex", "Head_Stun", "Haste"],
    [4, "Meteo", "FlameWave", "Teleort", "FireResist"],
    [6, "ShockWave", "Giant", "CrashRunner", "WarCry"],
    [7, "MultiShot", "AirDumbling", "SpinKick", "ArrowShot"],
    [15, "NuclearPunch", "FlashPunch", "inFighter", "Champion"],
    [16, "AxeDance", "BodyCheck", "CowFork", "BackGuard"],
    [17, "SpinAttack", "Suriken", "FastTeleport", "PullingScarf"],
    [19, "RayPalm", "TwistKick", "BreakFall", "Fighting"],
    [2, "BombShower", "SUPERBOMB", "HowlTerror", "ParrotSong"],
    [3, "TripleShot", "QuickShot", "BackDodge", "CatchCow"],
    [5, "Morphine", "NonGravity", "Cleansing", "Flight"],
    [8, "TANKMINE", "MineResist", "PerfectProtect", "NUCLEAR"],
    [9, "Blizzard", "Glacial", "ManaShield", "ColdResist"],
    [10, "RandomShot", "Grenade", "Close-Order_Drill", "Barricade"],
    [11, "SonicShot", "ElectricShock", "WarpTerror", "Flight2"],
    [12, "FlashAttack", "Hiding", "ThrowAttack", "Toxic"],
    [13, "WhirlShield", "ProtectSkin", "EyeLaser", "Flight3"],
    [14, "WhirlDragon", "DragonStump", "DragonParm", "DragonScroll"],
    [18, "HeadShot", "Canon", "ExtraSight", "CloseCombat"],
    [20, "MindContral", "SkullHand", "LifeConvert", "CurseDoll"],
    [21, "BigHammer", "Minimize", "SmileBox", "FlyBalloon"],
    [22, "PiercingShot", "TorchLight", "Creeping", "FlashPhoto"],
    [23, "Death_Assualt", "Soul_Restraint", "Death_Tracking", "Summon_Spirits"],
    [24, "ThunderStorm", "Lightning", "LightningShield", "ChainLightning"],
    [25, "WindMill", "LeapAttack", "Concentration", "DivineProtect"],
    [26, "026S_FastReload", "026S_BackStep", "026S_FrontKick", "026S_KnifeTrust"],
    [27, "027s_Scratch", "027s_Rolling", "027s_Roar", "027s_JumpUp"],
    [28, "SD28", "ASD28", "AD28", "AS28"],
  ];
  const items = Object.values(readIniFile(path.join(opts.configDir, "sp2_item.ini")));
  const starterSkills = [];
  for (const [classId, ...names] of sets) {
    for (const [index, name] of names.entries()) {
      const itemCode = classId + index * 100000;
      const item = items.find(i => Number(i.code) === itemCode &&
        Number(i.set_item_code) === 700000 + classId);
      const matches = skills.filter(sk => sk.name === name && sk.equipSlot === slots[index]);
      if (!item || matches.length !== 1) throw new Error(`Missing or ambiguous gear: ${itemCode} / ${name}`);
      const { id, skillType, subType, equipSlot, needGauge, maxGauge, gaugeRate, cooldownSec } = matches[0];
      const row = { id, itemCode, skillType, subType, equipSlot, needGauge, maxGauge, gaugeRate, cooldownSec };
      starterSkills.push(`  ${JSON.stringify(name)}: ${JSON.stringify(row)},`);
    }
  }

  // Write generated TypeScript modules
  fs.mkdirSync(OUT_SHARED_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_SHARED_DIR, "lsStarterSkills.ts"),
    `// Generated from sp2_item.ini and ls_skill.ini by scripts/import-ls-catalog.mjs.
export const LS_STARTER_SKILLS = {
${starterSkills.join("\n")}
} as const;
`);
  const modeRulesTs = `// Auto-generated by scripts/import-ls-catalog.mjs — do not edit manually.
import type {
  LsExtraItemSummary,
  LsModeRulesCatalog,
  LsSkillRecoveryDefaults,
} from "./types.js";

export const LS_SKILL_RECOVERY_DEFAULTS: LsSkillRecoveryDefaults = ${JSON.stringify(
    recoveryDefaults,
    null,
    2
  )};

export const LS_MODE_RULES: LsModeRulesCatalog = ${JSON.stringify(
    modeRules,
    null,
    2
  )};

export const LS_EXTRA_ITEM_SUMMARY: LsExtraItemSummary = ${JSON.stringify(
    extraItemSummary,
    null,
    2
  )};
`;
  fs.writeFileSync(path.join(OUT_SHARED_DIR, "lsModeRules.ts"), modeRulesTs);

  const skillStatsTs = `// Auto-generated by scripts/import-ls-catalog.mjs — do not edit manually.
import type { LsSkillCatalogEntry, LsSkillSlotStats } from "./types.js";

export const LS_SKILL_SLOT_STATS: LsSkillSlotStats = ${JSON.stringify(
    skillStats,
    null,
    2
  )};

export const LS_SAMPLE_SKILLS: readonly LsSkillCatalogEntry[] = ${JSON.stringify(
    sampleSkills,
    null,
    2
  )};
`;
  fs.writeFileSync(path.join(OUT_SHARED_DIR, "lsSkillStats.ts"), skillStatsTs);

  // Write full local JSON catalog (gitignored under origin/)
  fs.mkdirSync(path.dirname(OUT_FULL_JSON), { recursive: true });
  fs.writeFileSync(
    OUT_FULL_JSON,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        recoveryDefaults,
        modeRules,
        extraItemSummary,
        lostSagaDbSummary,
        skillStats,
        skills,
      },
      null,
      2
    )
  );

  console.log(
    `Imported ${skills.length} skills, ${maxValueTiers.length} max-value tiers, ${uniqueCodes.size} unique extra item codes.`
  );
  console.log(`Slot breakdown:`, countsBySlot);
  console.log(`Median cooldown (s):`, medianCooldownSecBySlot);
  console.log(
    `Wrote ${OUT_SHARED_DIR}/lsModeRules.ts, ${OUT_SHARED_DIR}/lsSkillStats.ts, and ${OUT_FULL_JSON}`
  );
}

main();
