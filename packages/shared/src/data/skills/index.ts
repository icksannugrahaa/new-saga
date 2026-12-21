import { origin } from "../../sim/wasm/origin.js";
import { expandedHeroes, rules, expansionMove, skillVariants } from "../expansion.js";
import { LS_BUFFS, LS_GEAR, LS_COMMON } from "../catalog/lsAttackCues.js";
import { clientMove, ticks, type MoveTemplate } from "../attackTiming.js";
import type { AttackMoveDef, GearSlot, SkillDef } from "../../types/index.js";
import { LS_STARTER_SKILLS } from "../catalog/lsStarterSkills.js";

// Keep the saved loadout keys stable. Server IDs are stable, combat values follow the Shipping client.
function gear(source: keyof typeof LS_STARTER_SKILLS, name: string, description: string) {
  const row = LS_STARTER_SKILLS[source];
  const data = LS_GEAR[source];
  if (row.itemCode !== data.code || row.equipSlot !== data.slot) throw Error("Gear mismatch " + source);
  const passive = row.skillType === 4;
  // Glacial costs 32 with a 30-point item gauge. Keep the full charge
  // attainable and use its actual cost for the recharge time.
  const capacity = Math.max(data.cost, data.gauge);
  return {
    source, name, description, passive, catalogId: row.id, itemCode: row.itemCode,
    slot: data.slot, canUseInAir: data.air, canUseWhileHitstun: data.wound,
    canUseWhileDown: data.down, protectWindup: data.protect,
    costPct: passive ? 0 : 100 * data.cost / capacity,
    cooldownSec: passive ? 0 : capacity / LS_COMMON.recovery,
  };
}

export function isSkillReady(skill: SkillDef, gauge: number): boolean {
  return !!origin.skillReady(gauge, skill.costPct, Number(!!skill.passive));
}

function utility(id: string, animClip: string): AttackMoveDef {
  return {
    id, animClip, startupFrames: 0, activeFrames: 0, recoveryFrames: 0,
    damage: 0, guardDamage: 0, hitstunFrames: 0, blockstunFrames: 0, hitstopFrames: 0,
    knockbackGround: { forward: 0, up: 0 }, knockbackAir: { forward: 0, up: 0 },
    launches: false,
    hitbox: { type: "sphere", offset: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } },
  };
}

const templates: Record<string, Omit<SkillDef, "move"> & { move: MoveTemplate }> = {
  ray_palm: {
    id: "ray_palm", color: "#fbbf24",
    ...gear("RayPalm", "Ray Palm", "Stagger a standing target or strike downward from midair."),
    move: { ...utility("skill_ray_palm", "skill_weapon"), guardDamage: 26, hitstunFrames: 24 },
  },
  twist_kick: {
    id: "twist_kick", color: "#38bdf8",
    ...gear("TwistKick", "Twist Kick", "Kick twice on the ground or three times in midair."),
    move: { ...utility("skill_twist_kick", "skill_armor"), guardDamage: 20, hitstunFrames: 24 },
  },
  break_fall: {
    id: "break_fall", color: "#e2e8f0",
    ...gear("BreakFall", "Break Fall", "Hold jump or guard just before landing to recover from a launch."),
    move: utility("skill_break_fall", "skill_helm"),
  },
  fighting: {
    id: "fighting", color: "#f97316",
    ...gear("Fighting", "Fighting", "Recharge the equipped active skill with the lowest gauge."),
    move: utility("skill_fighting", "skill_trinket"),
  },
  axe_dance: {
    id: "axe_dance",
    ...gear("AxeDance", "Axe Dance", "Swing twice on the ground or dive at a fallen target from the air."),
    color: "#2dd4bf",
    move: { ...utility("skill_axe_dance", "skill_weapon"), guardDamage: 30, hitstunFrames: 24, hitstopFrames: 5 },
  },
  body_check: {
    id: "body_check",
    ...gear("BodyCheck", "Body Check", "Charge shoulder first to stagger a foe, even in midair."),
    color: "#38bdf8",
    move: { ...utility("skill_body_check", "skill_armor"), guardDamage: 32, hitstunFrames: 26, hitstopFrames: 5 },
  },
  cow_fork: {
    id: "cow_fork",
    ...gear("CowFork", "Cow Fork", "Break out of hitstun and launch an opponent with your horns."),
    color: "#fbbf24",
    move: { ...utility("skill_cow_fork", "skill_helm"), guardDamage: 22, hitstunFrames: 28, hitstopFrames: 4 },
  },
  back_guard: {
    id: "back_guard",
    ...gear("BackGuard", "Back Guard", "Halve damage from ordinary rear attacks and repel melee attackers."),
    color: "#5eead4",
    move: utility("skill_back_guard", "skill_trinket"),
  },
  // ── IRON KNIGHT (Melee Fighter) ─────────────────────────────────────────
  tempest_slash: {
    id: "tempest_slash",
    ...gear("Triple_Bash", "Triple Bash", "Three advancing sword strikes. The final blow launches."),
    color: "#38bdf8",
    move: {
      id: "skill_tempest_slash",
      guardDamage: 16,
      hitstunFrames: 22,
      blockstunFrames: 12,
      hitstopFrames: 3,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.45 },
        size: { x: 2.6, y: 1.9, z: 2.9 },
      },
    },
  },
  aegis_counter: {
    id: "aegis_counter",
    ...gear("Reflex", "Reflex", "Reduce incoming damage and push melee attackers back."),
    color: "#60a5fa",
    move: utility("skill_aegis_counter", "skill_armor"),
  },
  sky_breaker: {
    id: "sky_breaker",
    ...gear("Head_Stun", "Head Stun", "Stun a standing or airborne opponent with a close headbutt."),
    color: "#818cf8",
    move: {
      id: "skill_sky_breaker",
      refreshStun: true,
      stunFrames: ticks(LS_BUFFS["001_Stun_3sec"].duration),
      guardDamage: 24,
      hitstunFrames: 28,
      blockstunFrames: 14,
      hitstopFrames: 5,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.25, z: 1.1 },
        size: { x: 2.2, y: 2.5, z: 2.4 },
      },
    },
  },
  phantom_step: {
    id: "phantom_step",
    ...gear("Haste", "Haste", "Speed up nearby allies and yourself for 20s."),
    buff: { kind: "haste", duration: ticks(LS_BUFFS["001_Haste_100+_Own"].duration), radius: LS_GEAR.Haste.radius },
    color: "#c084fc",
    move: utility("skill_phantom_step", "skill_trinket"),
  },

  // ── SHADOW RANGER (Ranged / Marksman) ───────────────────────────────────
  piercing_rail: {
    id: "piercing_rail",
    ...gear("MultiShot", "Multi Shot", "Fire seven arrows in a wide fan."),
    color: "#34d399",
    move: {
      id: "skill_piercing_rail",
      guardDamage: 28,
      hitstunFrames: 26,
      blockstunFrames: 16,
      hitstopFrames: 5,
      breaksGuard: true,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0.6 },
        size: { x: 0.5, y: 0.5, z: 0.5 },
      },
      spawnProjectile: {
        shape: "arrow",
        speed: 24,
        lifetimeFrames: 55,
        radius: 0.55,
        piercing: true,
        spawnOffset: { x: 0, y: 1.15, z: 1.0 },
        color: "#34d399",
      },
    },
  },
  backflip_blast: {
    id: "backflip_blast",
    ...gear("AirDumbling", "Air Tumble", "Jump a second time and tumble in the chosen direction."),
    color: "#2dd4bf",
    move: utility("skill_backflip_blast", "skill_armor"),
  },
  trap_nova: {
    id: "trap_nova",
    ...gear("SpinKick", "Spin Kick", "Kick nearby enemies into the air."),
    color: "#fbbf24",
    move: {
      id: "skill_trap_nova",
      guardDamage: 26,
      hitstunFrames: 30,
      blockstunFrames: 14,
      hitstopFrames: 5,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 0.8, z: 0 },
        size: { x: 3.1, y: 3.1, z: 3.1 },
      },
    },
  },
  gale_barrage: {
    id: "gale_barrage",
    ...gear("ArrowShot", "Arrow Shot", "Lob nine arrows in a fan that rains down ahead."),
    color: "#6ee7b7",
    move: {
      id: "skill_gale_barrage",
      guardDamage: 12,
      hitstunFrames: 18,
      blockstunFrames: 10,
      hitstopFrames: 3,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0.8 },
        size: { x: 0.45, y: 0.45, z: 0.45 },
      },
      spawnProjectile: {
        shape: "arrow",
        speed: 19,
        lifetimeFrames: 50,
        radius: 0.45,
        piercing: false,
        spawnOffset: { x: 0, y: 1.15, z: 0.9 },
        color: "#6ee7b7",
      },
    },
  },

  // ── TITAN HEAVY (Tank / Heavy) ──────────────────────────────────────────
  seismic_hammer: {
    id: "seismic_hammer",
    ...gear("ShockWave", "Shock Wave", "Smash through guard and bounce downed targets."),
    color: "#f97316",
    move: {
      id: "skill_seismic_hammer",
      guardDamage: 48,
      hitstunFrames: 32,
      blockstunFrames: 20,
      hitstopFrames: 7,
      breaksGuard: true,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 0.9, z: 1.8 },
        size: { x: 2.9, y: 2.9, z: 2.9 },
      },
    },
  },
  iron_fortress: {
    id: "iron_fortress",
    ...gear("Giant", "Giant", "Grow for 15s. Gain armor and stronger melee strikes."),
    buff: { kind: "giant", duration: ticks(LS_BUFFS["006_Gaint_30sec"].duration), radius: 0 },
    color: "#fb923c",
    move: utility("skill_iron_fortress", "skill_armor"),
  },
  war_cry: {
    id: "war_cry",
    ...gear("CrashRunner", "Crash Runner", "Charge forward and launch enemies in your path."),
    color: "#ef4444",
    move: {
      id: "skill_war_cry",
      guardDamage: 40,
      hitstunFrames: 34,
      blockstunFrames: 18,
      hitstopFrames: 6,
      breaksGuard: true,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0.9 },
        size: { x: 1.25, y: 1.25, z: 1.25 },
      },
    },
  },
  colossus_leap: {
    id: "colossus_leap",
    ...gear("WarCry", "War Cry", "Stun nearby enemies for 3s, including airborne and downed targets."),
    color: "#f59e0b",
    move: {
      id: "skill_colossus_leap",
      warCry: true,
      stunFrames: ticks(LS_BUFFS["006_Warcry_Stun"].duration),
      guardDamage: 35,
      hitstunFrames: 24,
      blockstunFrames: 10,
      hitstopFrames: 3,
      breaksGuard: true,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1, z: 0 },
        size: { x: 4, y: 4, z: 4 },
      },
    },
  },

  // ── FIRE MAGE (Pyromancer / Mage) ───────────────────────────────────────
  meteor_strike: {
    id: "meteor_strike",
    ...gear("Meteo", "Meteor", "Drop a meteor on the marked area. Hold attack to aim first."),
    color: "#ef4444",
    move: {
      id: "skill_meteor_strike",
      guardDamage: 36,
      hitstunFrames: 28,
      blockstunFrames: 18,
      hitstopFrames: 6,
      breaksGuard: true,
      groundTarget: true,
      fire: true,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 0.75, z: 0 },
        size: { x: 2.65, y: 2.65, z: 2.65 },
      },
    },
  },
  flame_barrier: {
    id: "flame_barrier",
    ...gear("FlameWave", "Flame Wave", "Send flames out in six directions."),
    color: "#f97316",
    move: {
      id: "skill_flame_barrier",
      guardDamage: 24,
      hitstunFrames: 24,
      blockstunFrames: 14,
      hitstopFrames: 4,
      fire: true,
      spawnProjectile: {
        angleStep: Math.PI / 3,
        speed: 12, lifetimeFrames: 32, radius: 0.56, piercing: true,
        spawnOffset: { x: 0, y: 0.65, z: 0.6 }, color: "#ff681b",
      },
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0 },
        size: { x: 2.9, y: 2.9, z: 2.9 },
      },
    },
  },
  inferno_pillar: {
    id: "inferno_pillar",
    ...gear("Teleort", "Teleport", "Move the marker up to 9 m. Press Teleport, attack, jump or guard to confirm."),
    teleport: "forward",
    color: "#fb923c",
    move: utility("skill_inferno_pillar", "skill_helm"),
  },
  blaze_blink: {
    id: "blaze_blink",
    ...gear("FireResist", "Fire Resist", "Protect nearby allies from fire and boost attack for 15s."),
    buff: { kind: "fireResist", duration: ticks(LS_BUFFS["004_Fire_Resist_Own"].duration), radius: LS_GEAR.FireResist.radius },
    color: "#fde047",
    move: utility("skill_blaze_blink", "skill_trinket"),
  },

  // ── KAGE NINJA (Assassin / Double Jump) ─────────────────────────────────
  leaf_whirlwind: {
    id: "leaf_whirlwind",
    ...gear("SpinAttack", "Spin Attack", "Strike three times with both blades."),
    color: "#a855f7",
    move: {
      id: "skill_leaf_whirlwind",
      guardDamage: 11,
      hitstunFrames: 19,
      blockstunFrames: 10,
      hitstopFrames: 3,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0.8 },
        size: { x: 2.3, y: 2.3, z: 2.3 },
      },
    },
  },
  shuriken_fan: {
    id: "shuriken_fan",
    ...gear("Suriken", "Shuriken", "Throw a fan of three blades or five in sequence from the air."),
    color: "#c084fc",
    move: {
      id: "skill_shuriken_fan",
      guardDamage: 5,
      hitstunFrames: 22,
      blockstunFrames: 11,
      hitstopFrames: 1,
      hitbox: {
        type: "sphere",
        offset: { x: 0, y: 1.0, z: 0.9 },
        size: { x: 0.45, y: 0.45, z: 0.45 },
      },
      spawnProjectile: {
        shape: "blade",
        speed: 25,
        lifetimeFrames: 50,
        radius: 0.45,
        piercing: true,
        spawnOffset: { x: 0, y: 1.15, z: 1.0 },
        color: "#c084fc",
      },
    },
  },
  shadow_step: {
    id: "shadow_step",
    ...gear("FastTeleport", "Fast Teleport", "Blink 2.5 m forward and turn around, even when knocked down."),
    teleport: "reverse",
    color: "#818cf8",
    move: utility("skill_shadow_step", "skill_helm"),
  },
  scarf_snare: {
    id: "scarf_snare",
    ...gear("PullingScarf", "Pulling Scarf", "Pull a standing enemy close and stun them for 0.8s."),
    color: "#e879f9",
    move: {
      id: "skill_scarf_snare",
      stunFrames: ticks(LS_BUFFS["017_PullingScarf_Stun"].duration),
      guardDamage: 22,
      hitstunFrames: 30,
      blockstunFrames: 14,
      hitstopFrames: 5,
      pull: true,
      spawnProjectile: {
        speed: 12, lifetimeFrames: 25, radius: 0.45, piercing: false,
        spawnOffset: { x: 0, y: 1.0, z: 0.8 }, color: "#e879f9",
      },
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 2.1 },
        size: { x: 1.8, y: 1.6, z: 3.4 },
      },
    },
  },

  // ── WILD BOXER (Brawler / Rushdown) ─────────────────────────────────────
  nuclear_punch: {
    id: "nuclear_punch",
    ...gear("NuclearPunch", "Nuclear Punch", "Drive a powerful guard-breaking punch forward."),
    color: "#dc2626",
    move: {
      id: "skill_nuclear_punch",
      guardDamage: 46,
      hitstunFrames: 32,
      blockstunFrames: 18,
      hitstopFrames: 7,
      breaksGuard: true,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.05, z: 1.5 },
        size: { x: 2.1, y: 1.8, z: 2.6 },
      },
    },
  },
  flash_rush: {
    id: "flash_rush",
    ...gear("FlashPunch", "Flash Punch", "Close the gap with one fast punch."),
    color: "#f87171",
    move: {
      id: "skill_flash_rush",
      guardDamage: 12,
      hitstunFrames: 20,
      blockstunFrames: 10,
      hitstopFrames: 2,
      hitbox: {
        type: "box",
        offset: { x: 0, y: 1.0, z: 1.35 },
        size: { x: 1.9, y: 1.6, z: 2.4 },
      },
    },
  },
  sway_hook: {
    id: "sway_hook",
    ...gear("inFighter", "In-Fighter", "Slip forward out of hitstun."),
    color: "#fbbf24",
    move: utility("skill_sway_hook", "skill_helm"),
  },
  champion_roar: {
    id: "champion_roar",
    ...gear("Champion", "Champion", "Knock gear off nearby opponents and stun them for 1s."),
    color: "#facc15",
    move: {
      ...utility("skill_champion_roar", "skill_trinket"),
      disarm: true, causesFaint: true, breaksGuard: true,
      stunFrames: ticks(LS_BUFFS["015_Champion_Stun"].duration),
    },
  },
};

export const SKILLS: Record<string, SkillDef> = {};
for (const [id, skill] of Object.entries(templates)) {
  const config = LS_GEAR[skill.source as keyof typeof LS_GEAR];
  const key = "skill_" + skill.slot;
  const effect = { loop: 0, ...config };
  const move = skill.passive ? utility(skill.move.id, key) : clientMove(config.hero, key, skill.move, effect);
  const airMove = config.air
    ? clientMove(config.hero, "jump_" + key, { ...skill.move, id: skill.move.id + "_air" }, effect)
    : undefined;
  SKILLS[id] = { ...skill, move, airMove };
}

for (const source of Object.keys(rules) as (keyof typeof rules)[]) {
  const { name, description, ...effects } = rules[source];
  const config = LS_GEAR[source];
  const id = config.hero + "_" + config.slot;
  const info = gear(source, name, description);
  SKILLS[id] = {
    ...info, ...effects, id, color: expandedHeroes[config.hero].primaryColor,
    move: info.passive ? utility(id + "_passive", "skill_" + config.slot) : expansionMove(source),
    airMove: config.air ? expansionMove(source, true) : undefined,
    ...skillVariants(source),
  };
}

export function getSkill(id: string): SkillDef {
  const skill = SKILLS[id];
  if (!skill) {
    throw new Error(`Unknown skill id: ${id}`);
  }
  return skill;
}

export function getSkillsBySlot(slot: GearSlot): SkillDef[] {
  return Object.values(SKILLS).filter((s) => s.slot === slot);
}
