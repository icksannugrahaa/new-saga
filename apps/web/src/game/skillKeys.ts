import type { GearSlot } from "@san-saga/shared";

export const CLASSIC_KEYS = {
  trinket: "Q",
  helm: "W",
  armor: "E",
  weapon: "R",
} as const;

export const CLASSIC_LABELS: Record<GearSlot, string> = {
  trinket: `${CLASSIC_KEYS.trinket} / AS`,
  helm: `${CLASSIC_KEYS.helm} / AD`,
  armor: `${CLASSIC_KEYS.armor} / ASD`,
  weapon: `${CLASSIC_KEYS.weapon} / SD`,
};

export const MODERN_KEYS: Record<GearSlot, string> = {
  trinket: "Q",
  helm: "E",
  armor: "F",
  weapon: "R",
};
