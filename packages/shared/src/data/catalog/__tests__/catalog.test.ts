import { describe, expect, it } from "vitest";
import {
  LS_EXTRA_ITEM_SUMMARY,
  LS_MODE_RULES,
  LS_SAMPLE_SKILLS,
  LS_SKILL_RECOVERY_DEFAULTS,
  LS_SKILL_SLOT_STATS,
  computeLsSkillRecoveryPerSec,
  iniFloat,
  iniInt,
  iniString,
  mapEquipTypeToGearSlot,
  parseLsIni,
} from "../index.js";

describe("Lost Saga INI parser", () => {
  it("parses sections, comments, C++ float suffixes, and fallbacks", () => {
    const sample = `
; top comment
[default]
default_recovery_gauge = 0.1f
tic = 100 ; inline comment
// slash comment
name = 137MS_SD
ratio = 5.00F
`;
    const doc = parseLsIni(sample);
    expect(iniFloat(doc["default"], "default_recovery_gauge")).toBeCloseTo(
      0.1,
      5
    );
    expect(iniFloat(doc["default"], "ratio")).toBeCloseTo(5.0, 5);
    expect(iniInt(doc["default"], "tic")).toBe(100);
    expect(iniString(doc["default"], "name")).toBe("137MS_SD");
    expect(iniInt(doc["default"], "missing", 42)).toBe(42);
    expect(iniFloat(doc["missing"], "x", 1.5)).toBe(1.5);
  });

  it("maps equip types to San Saga gear slots", () => {
    expect(mapEquipTypeToGearSlot(0)).toBe("weapon");
    expect(mapEquipTypeToGearSlot(1)).toBe("armor");
    expect(mapEquipTypeToGearSlot(2)).toBe("helm");
    expect(mapEquipTypeToGearSlot(3)).toBe("trinket");
    expect(mapEquipTypeToGearSlot(99)).toBe("weapon");
  });
});

describe("Imported Lost Saga catalog data", () => {
  it("matches catchmode.ini Prisoner rules", () => {
    expect(LS_MODE_RULES.prisoner.prisonerWaitTimeMs).toBe(5000);
    expect(LS_MODE_RULES.prisoner.roundTimeMs).toBe(180000);
    expect(LS_MODE_RULES.prisoner.winNeedRound).toBe(3);
    expect(LS_MODE_RULES.prisoner.maxPlayers).toBe(10);
  });

  it("matches fightmode.ini Fight/Champion rules", () => {
    expect(LS_MODE_RULES.fight.roundTimeMs).toBe(100000);
    expect(LS_MODE_RULES.fight.readyStateTimeMs).toBe(2000);
    expect(LS_MODE_RULES.fight.maxPlayers).toBe(8);
    expect(LS_MODE_RULES.fight.revivalDefaultTimeMs).toBe(500);
  });

  it("computes skill recovery per second from ls_skill.ini defaults", () => {
    expect(LS_SKILL_RECOVERY_DEFAULTS.defaultRecoveryGauge).toBe(0.1);
    expect(LS_SKILL_RECOVERY_DEFAULTS.defaultRecoveryGaugeTicMs).toBe(100);
    expect(
      computeLsSkillRecoveryPerSec(1.0, LS_SKILL_RECOVERY_DEFAULTS)
    ).toBeCloseTo(1.0, 5);
    expect(
      computeLsSkillRecoveryPerSec(1.5, LS_SKILL_RECOVERY_DEFAULTS)
    ).toBeCloseTo(1.5, 5);
  });

  it("summarizes all 1,034 skills and extra item codes consistently", () => {
    expect(LS_SKILL_SLOT_STATS.totalSkills).toBe(1034);
    const slotTotal =
      LS_SKILL_SLOT_STATS.countsBySlot.weapon +
      LS_SKILL_SLOT_STATS.countsBySlot.armor +
      LS_SKILL_SLOT_STATS.countsBySlot.helm +
      LS_SKILL_SLOT_STATS.countsBySlot.trinket;
    expect(slotTotal).toBe(1034);
    expect(LS_SAMPLE_SKILLS.length).toBe(8);
    expect(LS_EXTRA_ITEM_SUMMARY.totalUniqueItemCodes).toBeGreaterThan(0);
  });
});
