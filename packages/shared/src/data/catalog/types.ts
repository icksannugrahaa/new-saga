import type { GearSlot } from "../../types/index.js";

export type LsSkillMaxValueTier = {
  id: number;
  type: number;
  section1: number;
  section2: number;
  section3: number;
  section1Gap: number;
  section2Gap: number;
};

export type LsSkillRecoveryDefaults = {
  defaultRecoveryGauge: number;
  defaultRecoveryGaugeTicMs: number;
  errorRate: number;
  maxValueTiers: LsSkillMaxValueTier[];
};

export type LsSkillCatalogEntry = {
  id: number;
  name: string;
  skillType: number;
  subType: number;
  equipSlot: GearSlot;
  buffType: number;
  maxValueType: number;
  gaugeRate: number;
  needGauge: number;
  maxGauge: number;
  cooldownSec: number;
};

export type LsSkillSlotStats = {
  totalSkills: number;
  countsBySlot: Record<GearSlot, number>;
  avgNeedGaugeBySlot: Record<GearSlot, number>;
  avgMaxGaugeBySlot: Record<GearSlot, number>;
  medianCooldownSecBySlot: Record<GearSlot, number>;
};

export type LsPrisonerModeRules = {
  maxPlayers: number;
  winNeedRound: number;
  roundTimeMs: number;
  readyStateTimeMs: number;
  resultStateTimeMs: number;
  prisonerWaitTimeMs: number;
  killDeathPoint: number;
  winPoint: number;
  drawPoint: number;
  losePoint: number;
};

export type LsFightModeRules = {
  maxPlayers: number;
  roundTimeMs: number;
  readyStateTimeMs: number;
  resultStateTimeMs: number;
  victoryBonusRate: number;
  maxVictoryBonusCount: number;
  revivalDefaultTimeMs: number;
};

export type LsModeRulesCatalog = {
  prisoner: LsPrisonerModeRules;
  fight: LsFightModeRules;
};

export type LsExtraItemSummary = {
  randomMachineCount: number;
  defaultLimitedCount: number;
  mortmainItemSell: number;
  totalUniqueItemCodes: number;
  countsBySlot: Record<GearSlot, number>;
};

export function mapEquipTypeToGearSlot(equipType: number): GearSlot {
  if (equipType === 1) return "armor";
  if (equipType === 2) return "helm";
  if (equipType === 3) return "trinket";
  return "weapon";
}

export function computeLsSkillRecoveryPerSec(
  gaugeRate: number,
  defaults: LsSkillRecoveryDefaults
): number {
  if (defaults.defaultRecoveryGaugeTicMs <= 0) return 0;
  return (
    defaults.defaultRecoveryGauge *
    (1000 / defaults.defaultRecoveryGaugeTicMs) *
    gaugeRate
  );
}
