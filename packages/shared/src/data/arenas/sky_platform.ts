import type { ArenaDef, ArenaId } from "../../types/index.js";

export const SKY_PLATFORM_ARENA: ArenaDef = {
  id: "sky_platform",
  name: "Sky Citadel",
  halfWidth: 11,
  halfDepth: 11,
  surfaceY: 0,
  dropZoneY: -6,
  pillars: [
    { x: -10.2, z: -10.2, halfSize: 0.65, height: 2.0 },
    { x: 10.2, z: -10.2, halfSize: 0.65, height: 2.0 },
    { x: -10.2, z: 10.2, halfSize: 0.65, height: 2.0 },
    { x: 10.2, z: 10.2, halfSize: 0.65, height: 2.0 },
  ],
  platforms: [
    { id: "plat_north", x: 0, z: -7.8, halfWidth: 3.2, halfDepth: 1.6, topY: 2.0 },
    { id: "plat_south", x: 0, z: 7.8, halfWidth: 3.2, halfDepth: 1.6, topY: 2.0 },
  ],
  jumpPads: [
    { id: "pad_west", x: -6.2, z: 0, radius: 1.15, launchVy: 15.5 },
    { id: "pad_east", x: 6.2, z: 0, radius: 1.15, launchVy: 15.5 },
  ],
  railings: [
    { id: "rail_west", x: -10.65, z: 0, halfWidth: 0.28, halfDepth: 2.6, height: 1.3, maxHp: 45 },
    { id: "rail_east", x: 10.65, z: 0, halfWidth: 0.28, halfDepth: 2.6, height: 1.3, maxHp: 45 },
  ],
  teamSpawns: {
    0: [
      { x: -4.5, y: 0, z: 0 },
      { x: -4.5, y: 0, z: 3.5 },
    ],
    1: [
      { x: 4.5, y: 0, z: 0 },
      { x: 4.5, y: 0, z: -3.5 },
    ],
  },
};

export const COLOSSEUM_ARENA: ArenaDef = {
  id: "colosseum01",
  name: "Colosseum",
  halfWidth: 19,
  halfDepth: 17,
  surfaceY: 0,
  dropZoneY: -7.5,
  pillars: [],
  platforms: [],
  jumpPads: [],
  railings: [],
  teamSpawns: {
    0: [
      { x: -5.5, y: 0, z: 0 },
      { x: -5.5, y: 0, z: 3.8 },
    ],
    1: [
      { x: 5.5, y: 0, z: 0 },
      { x: 5.5, y: 0, z: -3.8 },
    ],
  },
};

export const CUBE_AGORA_ARENA: ArenaDef = {
  id: "cube_agora",
  name: "Cube Agora",
  halfWidth: 42,
  halfDepth: 41,
  surfaceY: 0,
  dropZoneY: -7.5,
  pillars: [],
  platforms: [],
  jumpPads: [
    { id: "cube_pad_w", x: -9.5, z: 4.5, radius: 1.15, launchVy: 15.0 },
    { id: "cube_pad_e", x: 1, z: -4, radius: 1.15, launchVy: 15.0 },
  ],
  railings: [],
  teamSpawns: {
    0: [
      { x: -4.8, y: 0, z: -2.5 },
      { x: -3.5, y: 0, z: -5.5 },
    ],
    1: [
      { x: 4.8, y: 0, z: -2.5 },
      { x: 4.8, y: 0, z: -5.5 },
    ],
  },
};

export const COALMINE_ARENA: ArenaDef = {
  id: "coalmine01",
  name: "Gold Mine",
  halfWidth: 38,
  halfDepth: 12,
  surfaceY: 0,
  dropZoneY: -7.5,
  pillars: [],
  platforms: [],
  jumpPads: [],
  railings: [
    { id: "mine_rail_n", x: 5, z: -7.7, halfWidth: 2.7, halfDepth: 0.28, height: 1.25, maxHp: 45 },
    { id: "mine_rail_s", x: -1, z: 9.8, halfWidth: 3.6, halfDepth: 0.28, height: 1.25, maxHp: 45 },
  ],
  teamSpawns: {
    0: [
      { x: -5.5, y: 0, z: -4 },
      { x: -5.5, y: 0, z: 3.2 },
    ],
    1: [
      { x: 5.5, y: 0, z: -4 },
      { x: 5.5, y: 0, z: 3.2 },
    ],
  },
};

export const ARENAS: Record<string, ArenaDef> = {
  [SKY_PLATFORM_ARENA.id]: SKY_PLATFORM_ARENA,
  [COLOSSEUM_ARENA.id]: COLOSSEUM_ARENA,
  [CUBE_AGORA_ARENA.id]: CUBE_AGORA_ARENA,
  [COALMINE_ARENA.id]: COALMINE_ARENA,
};

export function getArena(id: string): ArenaDef {
  return ARENAS[id] ?? SKY_PLATFORM_ARENA;
}

export function themeToArenaId(theme: string): ArenaId {
  if (
    theme === "colosseum01" ||
    theme === "cube_agora" ||
    theme === "coalmine01"
  ) {
    return theme;
  }
  return "sky_platform";
}
