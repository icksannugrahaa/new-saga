import { LS_COMMON, LS_HEROES, LS_MOVES } from "../catalog/lsAttackCues.js";
import { clientMove } from "../attackTiming.js";
import {
  HERO_IDS,
  GEAR_SLOTS,
  type AttackMoveDef,
  type HeroDef,
  type HeroGearLoadout,
  type HeroId,
  type PlayerState,
} from "../../types/index.js";
import { expandedHeroes } from "../expansion.js";
import { SKILLS, getSkill } from "../skills/index.js";

export const IRON_KNIGHT: HeroDef = {
  id: "iron_knight",
  name: "Iron Knight",
  title: "Vanguard Striker",
  archetype: "melee",
  primaryColor: "#38bdf8",
  accentColor: "#e0f2fe",
  maxHp: LS_COMMON.hp,
  maxGuard: 110,
  moveSpeed: 5.4,
  dashSpeed: 5.4 * LS_HEROES.iron_knight.dash,
  jumpVelocity: LS_HEROES.iron_knight.jump,
  maxJumps: LS_HEROES.iron_knight.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.52, height: 1.85 },
  basicCombo: [
    clientMove("iron_knight", "atk_1", {
      id: "ik_atk_1",
      nextComboId: "ik_atk_2",
      guardDamage: 12,
      hitstunFrames: 19,
      blockstunFrames: 10,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.35 },
        size: { x: 1.7, y: 1.4, z: 2.1 },
      },
    }),
    clientMove("iron_knight", "atk_2", {
      id: "ik_atk_2",
      nextComboId: "ik_atk_3",
      guardDamage: 14,
      hitstunFrames: 21,
      blockstunFrames: 11,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.45 },
        size: { x: 1.9, y: 1.5, z: 2.25 },
      },
    }),
    clientMove("iron_knight", "atk_3", {
      id: "ik_atk_3",
      nextComboId: "ik_atk_4",
      guardDamage: 18,
      hitstunFrames: 24,
      blockstunFrames: 13,
      hitstopFrames: 4,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.15, z: 1.5 },
        size: { x: 2.0, y: 1.9, z: 2.3 },
      },
    }),
    clientMove("iron_knight", "atk_4", {
      id: "ik_atk_4",
      guardDamage: 26,
      hitstunFrames: 28,
      blockstunFrames: 15,
      hitstopFrames: 6,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.7 },
        size: { x: 2.3, y: 1.8, z: 2.7 },
      },
    }),
  ],
  holdAttack: clientMove("iron_knight", "release", {
    id: "ik_hold_atk",
    guardDamage: 34,
    hitstunFrames: 30,
    blockstunFrames: 16,
    hitstopFrames: 6,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.6 },
      size: { x: 1.9, y: 1.6, z: 2.8 },
    },
  }),
  dashHoldAttack: clientMove("iron_knight", "dash_hold", {
    id: "ik_dash_hold_atk",
    guardDamage: 36,
    hitstunFrames: 30,
    blockstunFrames: 16,
    hitstopFrames: 6,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.05, z: 1.65 },
      size: { x: 2.1, y: 1.8, z: 2.8 },
    },
  }),
  jumpHoldAttack: clientMove("iron_knight", "jump_hold", {
    id: "ik_jump_hold_atk",
    guardDamage: 28,
    hitstunFrames: 26,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.75, z: 1.0 },
      size: { x: 2.4, y: 2.4, z: 2.4 },
    },
  }),
  jumpLandAttack: clientMove("iron_knight", "jump_land", {
    id: "ik_jump_land",
    guardDamage: 28, hitstunFrames: 26, blockstunFrames: 14, hitstopFrames: 5,
    hitbox: { type: "box", offset: { x: 0, y: 0.75, z: 1 }, size: { x: 1.9, y: 1.6, z: 2.8 } },
  }),
  counterAttack: clientMove("iron_knight", "counter", {
    id: "ik_counter_atk",
    guardDamage: 24,
    hitstunFrames: 26,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.1, z: 1.45 },
      size: { x: 2.2, y: 1.9, z: 2.4 },
    },
  }),
  dashAttack: clientMove("iron_knight", "atk_dash", {
    id: "ik_dash_atk",
    guardDamage: 20,
    hitstunFrames: 24,
    blockstunFrames: 13,
    hitstopFrames: 5,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 0.95, z: 1.4 },
      size: { x: 1.8, y: 1.6, z: 2.4 },
    },
  }),
  jumpAttack: clientMove("iron_knight", "atk_jump", {
    id: "ik_jump_atk",
    guardDamage: 16,
    hitstunFrames: 20,
    blockstunFrames: 11,
    hitstopFrames: 4,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 0.85, z: 1.25 },
      size: { x: 2.0, y: 1.8, z: 2.2 },
    },
  }),
  defaultSkills: {
    weapon: "tempest_slash",
    armor: "aegis_counter",
    helm: "sky_breaker",
    trinket: "phantom_step",
  },
};

export const SHADOW_RANGER: HeroDef = {
  id: "shadow_ranger",
  name: "Shadow Ranger",
  title: "Arcane Marksman",
  archetype: "ranged",
  primaryColor: "#34d399",
  accentColor: "#d1fae5",
  maxHp: LS_COMMON.hp,
  maxGuard: 90,
  moveSpeed: 5.7,
  dashSpeed: 11,
  jumpVelocity: LS_HEROES.shadow_ranger.jump,
  maxJumps: LS_HEROES.shadow_ranger.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.48, height: 1.8 },
  basicCombo: [
    clientMove("shadow_ranger", "atk_1", {
      id: "sr_atk_1",
      nextComboId: "sr_atk_2",
      guardDamage: 9,
      hitstunFrames: 16,
      blockstunFrames: 9,
      hitstopFrames: 2,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1, z: 0.95 },
        size: { x: 1.6, y: 1.6, z: 1.8 },
      },
    }),
    clientMove("shadow_ranger", "atk_2", {
      id: "sr_atk_2",
      nextComboId: "sr_atk_3",
      guardDamage: 10,
      hitstunFrames: 17,
      blockstunFrames: 10,
      hitstopFrames: 2,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1, z: 0.95 },
        size: { x: 1.6, y: 1.6, z: 1.8 },
      },
    }),
    clientMove("shadow_ranger", "atk_3", {
      id: "sr_atk_3",
      guardDamage: 18,
      hitstunFrames: 24,
      blockstunFrames: 13,
      hitstopFrames: 4,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1, z: 0.95 },
        size: { x: 1.6, y: 1.6, z: 1.8 },
      },
    }),
  ],
  holdAttack: clientMove("shadow_ranger", "release", {
    id: "sr_hold_atk",
    guardDamage: 26,
    hitstunFrames: 28,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.1, z: 0.9 },
      size: { x: 0.5, y: 0.5, z: 0.5 },
    },
    spawnProjectile: {
      shape: "arrow",
      speed: 26,
      lifetimeFrames: 60,
      radius: 0.48,
      piercing: false,
      spawnOffset: { x: 0, y: 1.15, z: 1.0 },
      color: "#a7f3d0",
    },
  }),
  dashHoldAttack: {
    id: "sr_dash_hold_atk",
    animClip: "atk_dash",
    startupFrames: 6,
    activeFrames: 6,
    recoveryFrames: 13,
    damage: 18,
    guardDamage: 22,
    hitstunFrames: 26,
    blockstunFrames: 13,
    hitstopFrames: 4,
    knockbackGround: { forward: 8.5, up: 5.5 },
    knockbackAir: { forward: 7.5, up: 6.5 },
    selfImpulse: { forward: 13.0, up: 3.0, frame: 2 },
    launches: true,
    causesFaint: true,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.1, z: 0.9 },
      size: { x: 0.48, y: 0.48, z: 0.48 },
    },
    spawnProjectile: {
      shape: "arrow",
      speed: 24,
      lifetimeFrames: 54,
      radius: 0.46,
      piercing: true,
      spawnOffset: { x: 0, y: 1.1, z: 1.0 },
      color: "#6ee7b7",
    },
  },
  counterAttack: clientMove("shadow_ranger", "counter", {
    id: "sr_counter_atk", passThrough: true,
    guardDamage: 20,
    hitstunFrames: 24,
    blockstunFrames: 12,
    hitstopFrames: 4,
    spawnProjectile: {
      shape: "arrow", speed: 11, lifetimeFrames: 35, radius: 0.34, piercing: false,
      spawnOffset: { x: 0, y: 1.15, z: 0 }, color: "#34d399",
    },
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 1.2 },
      size: { x: 2.3, y: 2.3, z: 2.3 },
    },
  }),
  dashAttack: {
    id: "sr_dash_atk",
    animClip: "atk_dash",
    startupFrames: 6,
    activeFrames: 5,
    recoveryFrames: 13,
    damage: 14,
    guardDamage: 14,
    hitstunFrames: 20,
    blockstunFrames: 11,
    hitstopFrames: 3,
    knockbackGround: { forward: 6.5, up: 3.5 },
    knockbackAir: { forward: 6.0, up: 6.0 },
    selfImpulse: { forward: 11.5, up: 0, frame: 3 },
    launches: false,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 0.9 },
      size: { x: 0.42, y: 0.42, z: 0.42 },
    },
    spawnProjectile: {
      shape: "arrow",
      speed: 21,
      lifetimeFrames: 42,
      radius: 0.42,
      piercing: false,
      spawnOffset: { x: 0, y: 1.05, z: 1.0 },
      color: "#a7f3d0",
    },
  },
  jumpAttack: clientMove("shadow_ranger", "atk_jump", {
    id: "sr_jump_atk",
    guardDamage: 12,
    hitstunFrames: 18,
    blockstunFrames: 10,
    hitstopFrames: 3,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.9, z: 0.8 },
      size: { x: 0.38, y: 0.38, z: 0.38 },
    },
    spawnProjectile: {
      shape: "arrow",
      speed: 19,
      lifetimeFrames: 45,
      radius: 0.38,
      piercing: false,
      spawnOffset: { x: 0, y: 1.0, z: 0.9 },
      color: "#34d399",
    },
  }),
  defaultSkills: {
    weapon: "piercing_rail",
    armor: "backflip_blast",
    helm: "trap_nova",
    trinket: "gale_barrage",
  },
};

export const TITAN_HEAVY: HeroDef = {
  id: "titan_heavy",
  name: "Titan Heavy",
  title: "Siege Juggernaut",
  archetype: "heavy",
  primaryColor: "#f97316",
  accentColor: "#ffedd5",
  maxHp: LS_COMMON.hp,
  maxGuard: 150,
  moveSpeed: 4.7,
  dashSpeed: 4.7 * LS_HEROES.titan_heavy.dash,
  jumpVelocity: LS_HEROES.titan_heavy.jump,
  maxJumps: LS_HEROES.titan_heavy.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.64, height: 2.05 },
  basicCombo: [
    clientMove("titan_heavy", "atk_1", {
      id: "th_atk_1",
      nextComboId: "th_atk_2",
      guardDamage: 22,
      hitstunFrames: 23,
      blockstunFrames: 13,
      hitstopFrames: 5,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.1, z: 1.6 },
        size: { x: 2.3, y: 1.7, z: 2.6 },
      },
    }),
    clientMove("titan_heavy", "atk_2", {
      id: "th_atk_2",
      nextComboId: "th_atk_3",
      guardDamage: 28,
      hitstunFrames: 26,
      blockstunFrames: 15,
      hitstopFrames: 6,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.15, z: 1.7 },
        size: { x: 2.5, y: 2.0, z: 2.7 },
      },
    }),
    clientMove("titan_heavy", "atk_3", {
      id: "th_atk_3",
      guardDamage: 42,
      hitstunFrames: 32,
      blockstunFrames: 20,
      hitstopFrames: 7,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.1, z: 1.9 },
        size: { x: 2.8, y: 2.1, z: 3.1 },
      },
    }),
  ],
  holdAttack: clientMove("titan_heavy", "release", {
    id: "th_hold_atk",
    nextComboId: "th_atk_2",
    guardDamage: 46,
    hitstunFrames: 32,
    blockstunFrames: 18,
    hitstopFrames: 7,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.9, z: 1.85 },
      size: { x: 2.8, y: 2.8, z: 2.8 },
    },
  }),
  dashHoldAttack: clientMove("titan_heavy", "dash_hold", {
    id: "th_dash_hold_atk",
    guardDamage: 42,
    hitstunFrames: 30,
    blockstunFrames: 18,
    hitstopFrames: 7,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.6 },
      size: { x: 2.5, y: 2.0, z: 2.8 },
    },
  }),
  jumpHoldAttack: clientMove("titan_heavy", "jump_hold", {
    id: "th_jump_hold_atk",
    guardDamage: 40,
    hitstunFrames: 28,
    blockstunFrames: 16,
    hitstopFrames: 7,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.7, z: 0.6 },
      size: { x: 3.0, y: 3.0, z: 3.0 },
    },
  }),
  counterAttack: {
    id: "th_counter_atk",
    animClip: "skill_helm",
    startupFrames: 5,
    activeFrames: 10,
    recoveryFrames: 12,
    damage: 18,
    guardDamage: 32,
    hitstunFrames: 28,
    blockstunFrames: 16,
    hitstopFrames: 6,
    knockbackGround: { forward: 10.5, up: 6.8 },
    knockbackAir: { forward: 9.5, up: 7.2 },
    launches: true,
    breaksGuard: true,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 1.0 },
      size: { x: 2.7, y: 2.7, z: 2.7 },
    },
  },
  dashAttack: clientMove("titan_heavy", "atk_dash", {
    id: "th_dash_atk",
    guardDamage: 30,
    hitstunFrames: 27,
    blockstunFrames: 16,
    hitstopFrames: 6,
    superArmorFrames: [2, 16],
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.35 },
      size: { x: 2.1, y: 1.9, z: 2.5 },
    },
  }),
  jumpAttack: clientMove("titan_heavy", "atk_jump", {
    id: "th_jump_atk",
    guardDamage: 30,
    hitstunFrames: 25,
    blockstunFrames: 14,
    hitstopFrames: 6,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.75, z: 1.1 },
      size: { x: 2.4, y: 2.4, z: 2.4 },
    },
  }),
  defaultSkills: {
    weapon: "seismic_hammer",
    armor: "iron_fortress",
    helm: "war_cry",
    trinket: "colossus_leap",
  },
};

export const FIRE_MAGE: HeroDef = {
  id: "fire_mage",
  name: "Fire Mage",
  title: "Crimson Pyromancer",
  archetype: "mage",
  primaryColor: "#ef4444",
  accentColor: "#fef08a",
  maxHp: LS_COMMON.hp,
  maxGuard: 95,
  moveSpeed: 5.1,
  dashSpeed: 9.8,
  jumpVelocity: LS_HEROES.fire_mage.jump,
  maxJumps: LS_HEROES.fire_mage.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.5, height: 1.82 },
  basicCombo: [
    clientMove("fire_mage", "atk_1", {
      id: "fm_atk_1",
      nextComboId: "fm_atk_2",
      guardDamage: 12,
      hitstunFrames: 23,
      blockstunFrames: 10,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.1, z: 1.25 },
        size: { x: 2.1, y: 1.7, z: 2.5 },
      },
    }),
    clientMove("fire_mage", "atk_2", {
      id: "fm_atk_2",
      guardDamage: 22,
      hitstunFrames: 26,
      blockstunFrames: 14,
      hitstopFrames: 5,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.15, z: 1.4 },
        size: { x: 2.4, y: 2.2, z: 2.8 },
      },
    }),
  ],
  holdAttack: {
    // The staff only marks a target. The equipped weapon skill owns the impact.
    id: "fm_hold_atk",
    groundTarget: true,
    animClip: "charge",
    startupFrames: 0, activeFrames: 0, recoveryFrames: 0,
    damage: 0, guardDamage: 0, hitstunFrames: 0, blockstunFrames: 0, hitstopFrames: 0,
    knockbackGround: { forward: 0, up: 0 },
    knockbackAir: { forward: 0, up: 0 },
    launches: false,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0, z: 0 },
      size: { x: LS_HEROES.fire_mage.circleRadius, y: 0, z: LS_HEROES.fire_mage.circleRadius },
    },
  },
  dashHoldAttack: {
    id: "fm_dash_hold_atk",
    fire: true,
    animClip: "atk_dash",
    startupFrames: 7,
    activeFrames: 8,
    recoveryFrames: 14,
    damage: 19,
    guardDamage: 26,
    hitstunFrames: 26,
    blockstunFrames: 14,
    hitstopFrames: 5,
    knockbackGround: { forward: 9.0, up: 6.5 },
    knockbackAir: { forward: 8.2, up: 7.2 },
    selfImpulse: { forward: 12.0, up: 2.5, frame: 3 },
    launches: true,
    causesFaint: true,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 1.3 },
      size: { x: 2.4, y: 2.4, z: 2.4 },
    },
  },
  counterAttack: {
    id: "fm_counter_atk",
    fire: true,
    animClip: "skill_armor",
    startupFrames: 5,
    activeFrames: 8,
    recoveryFrames: 12,
    damage: 15,
    guardDamage: 24,
    hitstunFrames: 26,
    blockstunFrames: 14,
    hitstopFrames: 5,
    knockbackGround: { forward: 9.8, up: 6.5 },
    knockbackAir: { forward: 8.8, up: 7.0 },
    selfImpulse: { forward: -4.5, up: 3.0, frame: 2 },
    launches: true,
    breaksGuard: true,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 1.0 },
      size: { x: 2.6, y: 2.6, z: 2.6 },
    },
  },
  dashAttack: clientMove("fire_mage", "atk_dash", {
    id: "fm_dash_atk",
    fire: true,
    guardDamage: 16,
    hitstunFrames: 21,
    blockstunFrames: 11,
    hitstopFrames: 4,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 1.0, z: 1.2 },
      size: { x: 2.0, y: 2.0, z: 2.0 },
    },
  }),
  jumpAttack: clientMove("fire_mage", "atk_jump", {
    id: "fm_jump_atk",
    fire: true,
    guardDamage: 14,
    hitstunFrames: 19,
    blockstunFrames: 10,
    hitstopFrames: 3,
    hitbox: {
      type: "sphere",
      offset: { x: 0, y: 0.9, z: 0.85 },
      size: { x: 0.44, y: 0.44, z: 0.44 },
    },
    spawnProjectile: {
      speed: 17.5,
      lifetimeFrames: 45,
      radius: 0.44,
      piercing: false,
      spawnOffset: { x: 0, y: 1.0, z: 0.9 },
      color: "#ef4444",
    },
  }),
  defaultSkills: {
    weapon: "meteor_strike",
    armor: "flame_barrier",
    helm: "inferno_pillar",
    trinket: "blaze_blink",
  },
};

export const KAGE_NINJA: HeroDef = {
  id: "kage_ninja",
  name: "Kage Ninja",
  title: "Shadow Shinobi",
  archetype: "assassin",
  primaryColor: "#a855f7",
  accentColor: "#f3e8ff",
  maxHp: LS_COMMON.hp,
  maxGuard: 85,
  // Kage and Boxer share speed class -5 and the same base movement tier.
  moveSpeed: 6,
  dashSpeed: 6 * LS_HEROES.kage_ninja.dash,
  jumpVelocity: LS_HEROES.kage_ninja.jump,
  maxJumps: LS_HEROES.kage_ninja.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.46, height: 1.78 },
  basicCombo: [
    clientMove("kage_ninja", "atk_1", {
      id: "kn_atk_1",
      nextComboId: "kn_atk_2",
      guardDamage: 9,
      hitstunFrames: 17,
      blockstunFrames: 9,
      hitstopFrames: 2,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.2 },
        size: { x: 1.5, y: 1.3, z: 1.9 },
      },
    }),
    clientMove("kage_ninja", "atk_2", {
      id: "kn_atk_2",
      nextComboId: "kn_atk_3",
      guardDamage: 10,
      hitstunFrames: 18,
      blockstunFrames: 10,
      hitstopFrames: 2,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.25 },
        size: { x: 1.6, y: 1.4, z: 2.0 },
      },
    }),
    clientMove("kage_ninja", "atk_3", {
      id: "kn_atk_3",
      nextComboId: "kn_atk_4",
      guardDamage: 13,
      hitstunFrames: 22,
      blockstunFrames: 11,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.1, z: 1.3 },
        size: { x: 1.7, y: 1.7, z: 2.1 },
      },
    }),
    clientMove("kage_ninja", "atk_4", {
      id: "kn_atk_4",
      guardDamage: 20,
      hitstunFrames: 26,
      blockstunFrames: 13,
      hitstopFrames: 5,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.5 },
        size: { x: 2.0, y: 1.6, z: 2.4 },
      },
    }),
  ],
  holdAttack: clientMove("kage_ninja", "release", {
    id: "kn_hold_atk",
    guardDamage: 26,
    hitstunFrames: 28,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.4 },
      size: { x: 1.8, y: 1.5, z: 2.5 },
    },
  }),
  dashHoldAttack: clientMove("kage_ninja", "dash_hold", {
    id: "kn_dash_hold_atk", sprintSlide: true,
    guardDamage: 28,
    hitstunFrames: 28,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.5 },
      size: { x: 1.9, y: 1.6, z: 2.6 },
    },
  }),
  counterAttack: clientMove("kage_ninja", "counter", {
    id: "kn_counter_atk",
    guardDamage: 20,
    hitstunFrames: 24,
    blockstunFrames: 12,
    hitstopFrames: 4,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.05, z: 1.3 },
      size: { x: 2.0, y: 1.8, z: 2.2 },
    },
  }),
  dashAttack: clientMove("kage_ninja", "atk_dash", {
    id: "kn_dash_atk", sprintSlide: true,
    guardDamage: 16,
    hitstunFrames: 22,
    blockstunFrames: 11,
    hitstopFrames: 4,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 0.95, z: 1.3 },
      size: { x: 1.7, y: 1.5, z: 2.3 },
    },
  }),
  jumpAttack: clientMove("kage_ninja", "atk_jump", {
    id: "kn_jump_atk",
    guardDamage: 13,
    hitstunFrames: 19,
    blockstunFrames: 10,
    hitstopFrames: 3,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 0.85, z: 1.15 },
      size: { x: 1.8, y: 1.7, z: 2.0 },
    },
  }),
  defaultSkills: {
    weapon: "leaf_whirlwind",
    armor: "shuriken_fan",
    helm: "shadow_step",
    trinket: "scarf_snare",
  },
};

export const WILD_BOXER: HeroDef = {
  id: "wild_boxer",
  name: "Wild Boxer",
  title: "Iron Fist Champ",
  archetype: "brawler",
  primaryColor: "#dc2626",
  accentColor: "#fde047",
  maxHp: LS_COMMON.hp,
  maxGuard: 125,
  moveSpeed: 6,
  dashSpeed: 6 * LS_HEROES.wild_boxer.dash,
  jumpVelocity: LS_HEROES.wild_boxer.jump,
  maxJumps: LS_HEROES.wild_boxer.doubleJump ? 2 : 1,
  hurtbox: { radius: 0.54, height: 1.86 },
  basicCombo: [
    clientMove("wild_boxer", "atk_1", {
      id: "wb_atk_1",
      nextComboId: "wb_atk_2",
      guardDamage: 14,
      hitstunFrames: 18,
      blockstunFrames: 10,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.2 },
        size: { x: 1.6, y: 1.4, z: 1.9 },
      },
    }),
    clientMove("wild_boxer", "atk_2", {
      id: "wb_atk_2",
      nextComboId: "wb_atk_3",
      guardDamage: 16,
      hitstunFrames: 20,
      blockstunFrames: 11,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.28 },
        size: { x: 1.75, y: 1.45, z: 2.0 },
      },
    }),
    clientMove("wild_boxer", "atk_3", {
      id: "wb_atk_3",
      nextComboId: "wb_atk_4",
      guardDamage: 20,
      hitstunFrames: 23,
      blockstunFrames: 13,
      hitstopFrames: 4,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.32 },
        size: { x: 1.85, y: 1.55, z: 2.1 },
      },
    }),
    clientMove("wild_boxer", "atk_4", {
      id: "wb_atk_4",
      guardDamage: 30,
      hitstunFrames: 28,
      blockstunFrames: 16,
      hitstopFrames: 6,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.2, z: 1.4 },
        size: { x: 2.1, y: 2.1, z: 2.3 },
      },
    }),
  ],
  holdAttack: clientMove("wild_boxer", "release", {
    id: "wb_hold_atk",
    guardDamage: 38,
    hitstunFrames: 30,
    blockstunFrames: 16,
    hitstopFrames: 6,
    superArmorFrames: [2, 14],
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.45 },
      size: { x: 2.0, y: 1.7, z: 2.5 },
    },
  }),
  dashHoldAttack: clientMove("wild_boxer", "dash_hold", {
    id: "wb_dash_hold_atk",
    guardDamage: 36,
    hitstunFrames: 28,
    blockstunFrames: 16,
    hitstopFrames: 6,
    superArmorFrames: [0, 12],
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.05, z: 1.48 },
      size: { x: 2.1, y: 1.8, z: 2.5 },
    },
  }),
  counterAttack: clientMove("wild_boxer", "counter", {
    id: "wb_counter_atk",
    guardDamage: 28,
    hitstunFrames: 26,
    blockstunFrames: 14,
    hitstopFrames: 5,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.1, z: 1.35 },
      size: { x: 2.1, y: 2.0, z: 2.3 },
    },
  }),
  dashAttack: clientMove("wild_boxer", "atk_dash", {
    id: "wb_dash_atk",
    guardDamage: 22,
    hitstunFrames: 24,
    blockstunFrames: 13,
    hitstopFrames: 3,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 1.0, z: 1.35 },
      size: { x: 1.8, y: 1.6, z: 2.3 },
    },
  }),
  jumpAttack: clientMove("wild_boxer", "atk_jump", {
    id: "wb_jump_atk",
    guardDamage: 18,
    hitstunFrames: 21,
    blockstunFrames: 11,
    hitstopFrames: 4,
    hitbox: {
      type: "box",
      offset: { x: 0, y: 0.9, z: 1.15 },
      size: { x: 1.9, y: 1.75, z: 2.1 },
    },
  }),
  defaultSkills: {
    weapon: "nuclear_punch",
    armor: "flash_rush",
    helm: "sway_hook",
    trinket: "champion_roar",
  },
};

IRON_KNIGHT.chargedFinishers = {
  3: clientMove("iron_knight", "release_4", { ...IRON_KNIGHT.holdAttack, id: "ik_hold_4" }),
};

// Charge Combo uses a different set of five clips from the normal four punches.
const punchCount = LS_HEROES.wild_boxer.chargeCombo;
WILD_BOXER.chargeCombo = Array.from({ length: punchCount }, (_, index) => {
  const key = index === 0 ? "release" : "release_" + (index + 1);
  return clientMove("wild_boxer", key, {
    ...WILD_BOXER.holdAttack, id: index ? "wb_charge_" + (index + 1) : WILD_BOXER.holdAttack.id,
    nextComboId: index + 1 < punchCount ? "wb_charge_" + (index + 2) : undefined,
  });
});
WILD_BOXER.holdAttack = WILD_BOXER.chargeCombo[0];

// Class 016 uses the same axe cleave animation at all three charge branches.
function axeMove(key: string, guardDamage: number, nextComboId?: string) {
  return clientMove("viking", key, {
    id: "vk_" + key, nextComboId, guardDamage,
    hitstunFrames: 24, blockstunFrames: 13, hitstopFrames: 5,
    hitbox: { type: "box", offset: { x: 0, y: 1, z: 1.3 }, size: { x: 2.1, y: 1.8, z: 2.4 } },
  });
}

const axeOpener = axeMove("atk_1", 20, "vk_atk_2");
export const VIKING: HeroDef = {
  id: "viking",
  name: "Viking",
  title: "Axe Raider",
  archetype: "melee",
  primaryColor: "#2dd4bf",
  accentColor: "#ccfbf1",
  maxHp: LS_COMMON.hp,
  maxGuard: 120,
  moveSpeed: 5.1,
  dashSpeed: 5.1 * LS_HEROES.viking.dash,
  jumpVelocity: LS_HEROES.viking.jump,
  maxJumps: 1,
  hurtbox: { radius: 0.56, height: 1.9 },
  basicCombo: [axeOpener, axeMove("atk_2", 20, "vk_atk_3"), axeMove("atk_3", 30)],
  holdAttack: axeMove("release", 36, "vk_atk_2"),
  dashAttack: axeMove("atk_dash", 24),
  dashHoldAttack: axeMove("dash_hold", 32),
  jumpAttack: axeMove("atk_jump", 20),
  counterAttack: axeOpener,
  defaultSkills: { weapon: "axe_dance", armor: "body_check", helm: "cow_fork", trinket: "back_guard" },
};

function kick(key: string, guardDamage: number, nextComboId?: string) {
  return clientMove("taekwon", key, {
    id: "tk_" + key, nextComboId, guardDamage,
    hitstunFrames: 20, blockstunFrames: 10, hitstopFrames: 4,
    hitbox: { type: "box", offset: { x: 0, y: 1, z: 1 }, size: { x: 1.6, y: 1.6, z: 2 } },
  });
}

export const TAEKWON: HeroDef = {
  id: "taekwon", name: "Taekwon Master", title: "Martial Artist", archetype: "melee",
  primaryColor: "#ef4444", accentColor: "#fef3c7",
  maxHp: LS_COMMON.hp, maxGuard: 100, moveSpeed: 6,
  dashSpeed: 6 * LS_HEROES.taekwon.dash, jumpVelocity: LS_HEROES.taekwon.jump, maxJumps: 1,
  hurtbox: { radius: 0.5, height: 1.8 },
  basicCombo: [kick("atk_1", 12, "tk_atk_2"), kick("atk_2", 12, "tk_atk_3"),
    kick("atk_3", 15, "tk_atk_4"), kick("atk_4", 20)],
  holdAttack: kick("release", 22, "tk_atk_2"),
  dashAttack: kick("atk_dash", 14, "tk_dash_hold"), dashHoldAttack: kick("dash_hold", 18),
  jumpAttack: kick("atk_jump", 12, "tk_atk_jump_2"), jumpFollowUp: kick("atk_jump_2", 15),
  counterAttack: kick("counter", 20),
  defaultSkills: { weapon: "ray_palm", armor: "twist_kick", helm: "break_fall", trinket: "fighting" },
};

// SetNormalAttack branches again on every press. Savage uses a distinct
// animation at each index, while Viking reuses the same axe cleave.
function linkChargeBranches(hero: HeroDef, id: "titan_heavy" | "viking" | "taekwon", prefix: string) {
  const { extendCount, maxCombo } = LS_HEROES[id];
  if (hero.basicCombo.length !== maxCombo) throw Error("Combo length mismatch for " + id);
  hero.chargedFinishers = {};
  for (let i = 1; i < extendCount; i++) {
    const key = "release_" + (i + 1);
    const motion = id + "." + key in LS_MOVES ? key : "release";
    hero.chargedFinishers[i] = clientMove(id, motion, {
      ...hero.holdAttack, id: prefix + (i + 1), nextComboId: hero.basicCombo[i + 1]?.id,
    });
  }
}
linkChargeBranches(TITAN_HEAVY, "titan_heavy", "th_hold_");
linkChargeBranches(TAEKWON, "taekwon", "tk_release_");
linkChargeBranches(VIKING, "viking", "vk_release_");

export const HEROES: Record<HeroId, HeroDef> = {
  iron_knight: IRON_KNIGHT,
  shadow_ranger: SHADOW_RANGER,
  titan_heavy: TITAN_HEAVY,
  fire_mage: FIRE_MAGE,
  kage_ninja: KAGE_NINJA,
  wild_boxer: WILD_BOXER,
  viking: VIKING,
  taekwon: TAEKWON,
  ...expandedHeroes,
};

// sp2_char.ini character1 supplies a short unarmed chain and two movement
// attacks. No equipped weapon means no ranged shots or weapon charge.
function handAttack(key: string, nextComboId?: string) {
  return clientMove("human", key, {
    id: key, nextComboId,
    guardDamage: 8, hitstunFrames: 16, blockstunFrames: 9, hitstopFrames: 3,
    hitbox: { type: "box", offset: { x: 0, y: 1, z: 0.9 }, size: { x: 1.15, y: 1.25, z: 1.35 } },
  });
}
const punches = [handAttack("hand_1","hand_2"), handAttack("hand_2","hand_3"), handAttack("hand_3")];
const unarmedDash = handAttack("hand_dash_attack");
const unarmedJump = handAttack("hand_jump_attack");
const unarmed = new Map<HeroId, HeroDef>();
for (const id of HERO_IDS) {
  unarmed.set(id, {
    ...HEROES[id], archetype: "melee", basicCombo: punches, chargeCombo: undefined,
    jumpFollowUp: undefined, jumpHoldAttack: undefined, jumpLandAttack: undefined, airChain: undefined,
    powerAttack: undefined, bombThrowAir: undefined, chargedFinishers: undefined, moveSpeed: LS_COMMON.speed,
    dashSpeed: LS_COMMON.speed * LS_HEROES.human.dash, jumpVelocity: LS_HEROES.human.jump,
    maxJumps: 1, counterAttack: punches[0], holdAttack: punches[0],
    jumpAttack: unarmedJump, dashAttack: unarmedDash, dashHoldAttack: unarmedDash,
  });
}

type EquippedFighter = Pick<PlayerState, "heroId" | "equippedGear">;
export function combatHero(player: EquippedFighter): HeroDef {
  return player.equippedGear.weapon ? HEROES[weaponHero(player)] : unarmed.get(player.heroId)!;
}

export function fighterJumpCount(player: EquippedFighter): number {
  const { armor, trinket } = player.equippedGear;
  return gearJumpCount(combatHero(player), armor, trinket);
}

export const DEFAULT_ROSTER: HeroId[] = [...HERO_IDS];

// Keep a saved lead and slot order when opening older, shorter loadouts.
export function completeRoster(raw: unknown): HeroId[] {
  const slots = new Set<HeroId>();
  if (Array.isArray(raw)) {
    for (const id of raw) if (HERO_IDS.includes(id)) slots.add(id);
  }
  for (const id of HERO_IDS) slots.add(id);
  return [...slots];
}

/** The weapon determines attack chains, charge and movement, even after a trade. */
export function weaponHero(player: Pick<PlayerState, "heroId" | "equippedGear">): HeroId {
  const weapon = player.equippedGear.weapon;
  if (!weapon || HEROES[player.heroId].defaultSkills.weapon === weapon) return player.heroId;
  return HERO_IDS.find(id => HEROES[id].defaultSkills.weapon === weapon) ?? player.heroId;
}

export function holdingBomb(player: Pick<PlayerState, "superBomb" | "bombTicks">): boolean {
  return !!player.superBomb || player.bombTicks !== undefined;
}

export function getHero(id: HeroId): HeroDef {
  return HEROES[id];
}

function gearJumpCount(hero: HeroDef, armor: string | null, _trinket: string | null) {
  const base = armor && getSkill(armor).source === "AirDumbling" ? 2 : hero.maxJumps ?? 1;
  return base;
}

export function jumpCount(heroId: HeroId, armor: string | null, trinket = HEROES[heroId].defaultSkills.trinket): number {
  return gearJumpCount(HEROES[heroId], armor, trinket);
}

export function resolveHeroGearLoadout(
  heroId: HeroId,
  overrides?: Partial<HeroGearLoadout>
): HeroGearLoadout {
  const defaults = HEROES[heroId].defaultSkills;
  const resolved: HeroGearLoadout = { ...defaults };
  if (!overrides) return resolved;
  for (const slot of GEAR_SLOTS) {
    const candidate = overrides[slot];
    if (candidate && SKILLS[candidate]?.slot === slot) {
      resolved[slot] = candidate;
    }
  }
  return resolved;
}

const skillMoves = new Map<string, AttackMoveDef>();
// A borrowed Super Bomb uses Hook's throw animations even without his weapon.
for (const move of [HEROES.captain_hook.holdAttack, HEROES.captain_hook.bombThrowAir!]) {
  skillMoves.set(move.id, move);
}
for (const skill of Object.values(SKILLS)) {
  skillMoves.set(skill.move.id, skill.move);
  for (const phase of [skill.airMove, skill.downMove, skill.followMove, skill.rollMove, skill.standMove]) {
    if (phase) skillMoves.set(phase.id, phase);
  }
}

export function findMoveDef(heroId: HeroId, moveId: string): AttackMoveDef | null {
  const hero = moveId.startsWith("hand_") ? unarmed.get(heroId)! : HEROES[heroId];
  for (const m of hero.basicCombo) {
    if (m.id === moveId) return m;
  }
  if (hero.chargedFinishers) {
    for (const variant of Object.values(hero.chargedFinishers)) {
      if (variant.id === moveId) return variant;
    }
  }
  const punch = hero.chargeCombo?.find(m => m.id === moveId);
  if (punch) return punch;
  if (hero.holdAttack.id === moveId) return hero.holdAttack;
  if (hero.dashHoldAttack.id === moveId) return hero.dashHoldAttack;
  if (hero.jumpLandAttack?.id === moveId) return hero.jumpLandAttack;
  if (hero.jumpHoldAttack?.id === moveId) return hero.jumpHoldAttack;
  if (hero.counterAttack.id === moveId) return hero.counterAttack;
  if (hero.dashAttack.id === moveId) return hero.dashAttack;
  if (hero.jumpFollowUp?.id === moveId) return hero.jumpFollowUp;
  if (hero.powerAttack?.id === moveId) return hero.powerAttack;
  if (hero.bombThrowAir?.id === moveId) return hero.bombThrowAir;
  const aerial = hero.airChain?.find(a => a.id === moveId);
  if (aerial) return aerial;
  if (hero.jumpAttack.id === moveId) return hero.jumpAttack;
  return skillMoves.get(moveId) ?? null;
}

export { getSkill };
