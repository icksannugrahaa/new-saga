import { EXPANSION_IDS, type AttackMoveDef, type ExpansionId, type HeroArchetype, type HeroDef, type SkillDef } from "../types/index.js";
import { LS_BUFFS as B, LS_ATTRIBUTES, LS_COMMON, LS_GEAR, LS_HEROES, LS_MOVES } from "./catalog/lsAttackCues.js";
import { TICK_RATE } from "../sim/constants.js";
import { clientMove, ticks } from "./attackTiming.js";

// Presentation and balance values not present in the attack tracks.
const profiles: Record<ExpansionId, [string, string, HeroArchetype, string, number]> = {
  captain_hook: ["Captain Hook", "Bomb Specialist", "melee", "#fb923c", 5.5],
  western_gunman: ["Western Gunman", "Quick Draw", "ranged", "#eab308", 5.7],
  cyber_medic: ["Cyber Medic", "Field Healer", "mage", "#34d399", 5.4],
  crazy_miner: ["Crazy Miner", "Mine Layer", "melee", "#f97316", 5.2],
  ice_mage: ["Ice Mage", "Frost Caller", "mage", "#67e8f9", 5.2],
  infantryman: ["Infantryman", "Rifle Specialist", "ranged", "#a3e635", 5.5],
  space_trooper: ["Space Trooper", "Laser Gunner", "ranged", "#38bdf8", 5.4],
  shadow_assassin: ["Shadow Assassin", "Venom Blade", "assassin", "#c084fc", 6],
  justice_defender: ["Justice Defender", "Shield Fighter", "heavy", "#60a5fa", 5.1],
  guan_yu: ["Guan Yu", "Dragon General", "melee", "#10b981", 5.4],
  musketeer: ["Musketeer", "Sharpshooter", "ranged", "#f59e0b", 5.3],
  dark_shaman: ["Dark Shaman", "Curse Weaver", "mage", "#a78bfa", 5.3],
  smile_joker: ["Smile Joker", "Trickster", "melee", "#f472b6", 5.7],
  treasure_hunter: ["Treasure Hunter", "Expedition Scout", "ranged", "#fbbf24", 5.6],
  grim_reaper: ["Grim Reaper", "Soul Hunter", "assassin", "#818cf8", 5.8],
  lightning_mage: ["Lightning Mage", "Storm Caller", "mage", "#fde047", 5.3],
  grand_templar: ["Grand Templar", "Holy Guardian", "heavy", "#facc15", 5],
  mafia_boss: ["Mafia Boss", "Twin Pistols", "ranged", "#f87171", 5.7],
  wild_tiger: ["Wild Tiger", "Claw Fighter", "brawler", "#fb923c", 6],
  desert_blader: ["Desert Blader", "Sand Dancer", "melee", "#fcd34d", 5.8],
};

type Source = keyof typeof LS_GEAR;
type Rules = {
  name: string;
  description: string;
  radius?: number;
  target?: boolean;
  damage?: number;
  lift?: number;
  stun?: number;
  buff?: SkillDef["buff"];
  invulnFrames?: [number, number];
  teleport?: SkillDef["teleport"];
  guardRestore?: number;
  piercing?: boolean;
  pull?: boolean;
};

const ward = (duration: number, radius = 0): SkillDef["buff"] => ({ kind: "ward", duration, radius });

// The client also triggers effects via buff scripts and summoned objects.
// Model these independently of the ANI weapon contacts.
export const rules = {
  BombShower: { name: "Bomb Shower", description: "Scatter five bombs around you." },
  SUPERBOMB: { name: "Super Bomb", description: "Equip a Super Bomb. Attack to throw it on the ground or in the air." },
  HowlTerror: { name: "Terror Howl", description: "Frighten nearby enemies.", radius: LS_GEAR.HowlTerror.radius, stun: ticks(B["002_Terror_Stun"].duration) },
  ParrotSong: { name: "Parrot Song", description: "Increase your movement speed.", buff: { kind: "parrot", duration: 360, radius: 0 } },
  TripleShot: { name: "Triple Shot", description: "Fire three shots in succession." },
  QuickShot: { name: "Quick Shot", description: "Draw fast and stagger an enemy." },
  BackDodge: { name: "Back Dodge", description: "Evade backwards.", invulnFrames: [1, 26] },
  CatchCow: { name: "Lasso", description: "Pull a target into reach.", pull: true, stun: ticks(B["003_Catch_8sec"].duration) },
  Morphine: { name: "Morphine", description: "Gradually heal yourself and nearby allies until hit." },
  NonGravity: { name: "Zero Gravity", description: "Lift nearby enemies into the air.", radius: 2, lift: B["005_NonGravity_Stun"].float },
  Cleansing: { name: "Cleansing", description: "Stun nearby enemies and drain their skill gauges.", radius: LS_GEAR.Cleansing.radius, stun: ticks(B["005_Cleansing_Stun"].duration) },
  Flight: { name: "Flight", description: "Use the booster to gain altitude." },
  TANKMINE: { name: "Tank Mine", description: "Plant a heavy explosive at your feet." },
  MineResist: { name: "Mine Resistance", description: "Ignore enemy mines." },
  PerfectProtect: { name: "Perfect Protection", description: "Briefly block incoming attacks.", invulnFrames: [1, 120] },
  NUCLEAR: { name: "Nuclear Strike", description: "Bombard the targeted area.", target: true, radius: 3 },
  Blizzard: { name: "Blizzard", description: "Strike the targeted area with waves of ice.", target: true, radius: LS_GEAR.Blizzard.circleSize, stun: ticks(B["009_Ice_FrozenState"].duration) },
  Glacial: { name: "Glacial", description: "Erupt in a burst of ice.", radius: 1.75 },
  ManaShield: { name: "Mana Shield", description: "Reinforce guard and reduce damage.", buff: ward(300), guardRestore: 100 },
  ColdResist: { name: "Cold Resistance", description: "Protect nearby allies from ice.", buff: { kind: "coldResist", duration: ticks(B["009_Ice_Resist_Own"].duration), radius: 3.5 } },
  RandomShot: { name: "Rapid Fire", description: "Fire a burst from your rifle." },
  Grenade: { name: "Grenade", description: "Lob an explosive over obstacles." },
  "Close-Order_Drill": { name: "Close Order Drill", description: "Force nearby enemies to march.", radius: 2, stun: ticks(B["010_Order_Move"].duration) },
  Barricade: { name: "Barricade", description: "Build a barrier that blocks projectiles." },
  SonicShot: { name: "Sonic Shot", description: "Fire a powerful energy shot.", piercing: true, stun: ticks(B["011_SonicShot_Electric"].duration) },
  ElectricShock: { name: "Electric Shock", description: "Shock nearby enemies.", radius: 1.25, stun: ticks(B["011_ElectricShock_3sec"].duration) },
  WarpTerror: { name: "Warp Terror", description: "Warp nearby enemies into the air.", radius: 2.25, lift: 1 },
  Flight2: { name: "Jet Pack", description: "Boost into the air." },
  FlashAttack: { name: "Flash Attack", description: "Strike quickly with both blades." },
  Hiding: { name: "Hiding", description: "Fade from sight and evade automatic aim.", buff: { kind: "cloak", duration: 300, radius: 0 } },
  ThrowAttack: { name: "Throw Dagger", description: "Launch a throwing knife." },
  Toxic: { name: "Toxic", description: "Poison and slow nearby enemies.", radius: LS_GEAR.Toxic.radius },
  WhirlShield: { name: "Whirl Shield", description: "Strike three times with your shield." },
  ProtectSkin: { name: "Iron Skin", description: "Harden your armor.", buff: { kind: "armor", duration: ticks(B["013_ProtectSkin_10sec"].duration), radius: 0 } },
  EyeLaser: { name: "Eye Laser", description: "Fire twin beams through enemies.", piercing: true },
  Flight3: { name: "Hero Flight", description: "Soar above the battle." },
  WhirlDragon: { name: "Whirling Dragon", description: "Sweep twice with the polearm." },
  DragonStump: { name: "Dragon Stomp", description: "Launch nearby enemies with a stomp.", radius: 2 },
  DragonParm: { name: "Dragon Palm", description: "Strike with a wave of energy." },
  DragonScroll: { name: "Dragon Scroll", description: "Recover skill gauges and gain movement speed.", buff: { kind: "dragon", duration: ticks(B["014MB_AS_Speed"].duration), radius: 0 } },
  HeadShot: { name: "Headshot", description: "Snipe an enemy at long range." },
  Canon: { name: "Cannon", description: "Deploy a cannon that fires three rounds." },
  ExtraSight: { name: "Extra Sight", description: "Increase shot damage." },
  CloseCombat: { name: "Close Combat", description: "Repel a nearby enemy." },
  MindContral: { name: "Mind Control", description: "Force enemies in a targeted circle to walk.", target: true, radius: LS_GEAR.MindContral.area.radius, stun: ticks(B["020_MindContral_State"].duration) },
  SkullHand: { name: "Skull Hand", description: "Raise skeletal hands around you.", radius: 3 },
  LifeConvert: { name: "Life Conversion", description: "Trade health for skill charge." },
  CurseDoll: { name: "Cursed Doll", description: "Curse and stagger nearby enemies.", radius: 1.75, stun: ticks(B["020_CurseDoll_Stun"].duration) },
  BigHammer: { name: "Big Hammer", description: "Smash your opponent with a hammer." },
  Minimize: { name: "Minimize", description: "Shrink your body to evade attacks.", buff: { kind: "small", duration: ticks(B["021_Minimize_State"].duration), radius: 0 } },
  SmileBox: { name: "Smile Box", description: "Send a stunning surprise box forward.", stun: ticks(B["021_SmileBox_Stun"].duration) },
  FlyBalloon: { name: "Flying Balloon", description: "Carry an enemy upward.", lift: B["021_FlyBalloon_State"].float },
  PiercingShot: { name: "Piercing Shot", description: "Shoot through multiple targets.", piercing: true },
  TorchLight: { name: "Torch", description: "Throw a burning torch." },
  Creeping: { name: "Creeping", description: "Advance low and strike." },
  FlashPhoto: { name: "Flash Photo", description: "Daze enemies with a camera flash.", radius: 2.5, stun: ticks(B["022_Photo_Stun"].duration) },
  Death_Assualt: { name: "Death Assault", description: "Launch enemies with your scythe." },
  Soul_Restraint: { name: "Soul Restraint", description: "Pull an enemy toward you.", pull: true, stun: ticks(B["023_DeathWave_Catch"].duration) },
  Death_Tracking: { name: "Death Tracking", description: "Blink behind the nearest enemy.", teleport: "reverse" },
  Summon_Spirits: { name: "Summon Spirits", description: "Launch two spirits." },
  ThunderStorm: { name: "Thunderstorm", description: "Send a storm forward.", piercing: true, stun: ticks(B["024MB_SD_Stun"].duration) },
  Lightning: { name: "Lightning", description: "Shock enemies around you.", radius: LS_GEAR.Lightning.area.radius, stun: ticks(B["024MB_ASD_Stun"].duration) },
  LightningShield: { name: "Lightning Shield", description: "Shock attackers on contact.", buff: { kind: "lightning", duration: 300, radius: 0 } },
  ChainLightning: { name: "Chain Lightning", description: "Shock a group of enemies.", radius: LS_GEAR.ChainLightning.radius, stun: ticks(B["024MB_AS_Stun"].duration) },
  WindMill: { name: "Windmill", description: "Spin your hammer repeatedly.", radius: 2.2 },
  LeapAttack: { name: "Leap Attack", description: "Slam the ground at your target.", target: true, radius: 2.3 },
  Concentration: { name: "Concentration", description: "Strengthen attacks.", buff: { kind: "power", duration: ticks(B["025_Concentration_State"].duration), radius: 0 } },
  DivineProtect: { name: "Divine Protection", description: "Protect nearby allies.", buff: { kind: "armor", duration: ticks(B["025_DivineProtect_State"].duration), radius: 3.5 } },
  "026S_FastReload": { name: "Fast Reload", description: "Refill the current magazine." },
  "026S_BackStep": { name: "Back Step", description: "Retreat while firing." },
  "026S_FrontKick": { name: "Front Kick", description: "Kick a target into the air." },
  "026S_KnifeTrust": { name: "Knife Thrust", description: "Stab forward." },
  "027s_Scratch": { name: "Scratch", description: "Attack with a flurry of claws." },
  "027s_Rolling": { name: "Rolling", description: "Roll through enemies." },
  "027s_Roar": { name: "Roar", description: "Drive nearby enemies away.", radius: 1.75, stun: ticks(B["027b_Roar_Move"].after + B["027b_Roar_Stun"].duration) },
  "027s_JumpUp": { name: "Jump Up", description: "Jump back up immediately after knockdown." },
  SD28: { name: "Desert Dance", description: "Cut three times with twin blades." },
  ASD28: { name: "Rising Sand", description: "Launch a foe with a rising slash." },
  AD28: { name: "Sand Blast", description: "Blind nearby enemies.", radius: 1.25, stun: ticks(B["028b_AD_Stun"].duration) },
  AS28: { name: "Sandstorm", description: "Send a whirlwind through enemies.", lift: B["028b_AS_State"].float, piercing: true },
} satisfies Partial<Record<Source, Rules>>;

function attack(id: ExpansionId, key: string, nextComboId?: string, source?: keyof typeof rules): AttackMoveDef {
  const raw = LS_MOVES[(id + "." + key) as keyof typeof LS_MOVES];
  const attr: { damage: number; speed?: number; radius?: number; blastMs?: number; jumpAngle?: number } | undefined = raw.hits.length ? LS_ATTRIBUTES[raw.hits[0]!] : undefined;
  const skill: Rules | undefined = source && rules[source];
  const gear = source && LS_GEAR[source];
  const color = profiles[id][3];
  const radius = skill?.radius;
  const mine = id === "crazy_miner" && (key === "release" || source === "TANKMINE");
  const speed = source === "ThunderStorm" ? LS_GEAR.ThunderStorm.area.speed : source === "Summon_Spirits" ? 7 : attr?.speed;
  const move = clientMove(id, key, {
    id: id + "_" + key, nextComboId, guardDamage: source ? 25 : 14,
    hitstunFrames: 20, blockstunFrames: 10, hitstopFrames: 3,
    stunFrames: skill?.stun, groundTarget: skill?.target, pull: skill?.pull,
    hitbox: { type: "box", offset: { x: 0, y: 1, z: 1.2 }, size: { x: 1.65, y: 1.8, z: 2.25 } },
    spawnProjectile: speed && !radius ? {
      speed, color, piercing: !!skill?.piercing, lifetimeFrames: 60,
      radius: attr?.radius ?? 0.32, spawnOffset: { x: 0, y: 1, z: 0.65 },
    } : undefined,
  }, gear ? { loop: 0, ...gear } : {});
  if (source === "SUPERBOMB") {
    // ioObjectItemSkill::SetActionState overlaps the final 100 ms of the
    // start ANI with SetLoopState, where the object is equipped.
    const lead = Math.max(1, ticks(raw.duration * raw.rate - 100));
    move.clipFrames = move.motionFrames;
    move.motionFrames = lead;
    move.startupFrames = (move.preFrames ?? 0) + lead;
  }
  if (id === "captain_hook" && key === "atk_jump") {
    // Hook's bundled 204 has damage and push but no bound parameters.
    // Use the aerial bound from 613 for the slam and one floor rebound.
    const bound = LS_ATTRIBUTES[613];
    move.woundType = bound.target;
    move.launches = move.groundBounce = true;
    move.knockbackGround.up = move.knockbackAir.up = -bound.airBlow;
    move.reboundSpeed = bound.rebound;
    move.reboundPush = bound.reboundPush;
    move.reboundGravity = bound.reboundGravity;
  }
  const shot = move.spawnProjectile;
  if (shot?.lifts) {
    shot.explosive = true;
    if (id === "captain_hook") {
      shot.bombTrigger = source === "BombShower" ? "landing" : "timer";
      if (attr?.blastMs) shot.lifetimeFrames = ticks(attr.blastMs);
      if (key === "jump_hold" || (source === "SUPERBOMB" && key === "jump_skill_armor")) {
        // SetJumpThrow rotates the velocity toward the floor before adding
        // float_power. Older packs use ioThrowBombWeapon's 20 degree default.
        const angle = (attr?.jumpAngle ?? 20) * Math.PI / 180;
        shot.lifts[0] -= shot.speed * Math.sin(angle);
        shot.speed *= Math.cos(angle);
        shot.speeds = [shot.speed];
      }
      if (source === "BombShower") {
        // ioScatterBombSkill centers the middle bomb on the owner's facing.
        const step = LS_GEAR.BombShower.scatter * Math.PI / 180 / raw.hits.length;
        shot.angles = raw.hits.map((_, i) => (i - (raw.hits.length - 1) / 2) * step);
        shot.angleStep = step;
      }
    }
  }
  if (mine) {
    move.spawnProjectile = { speed: 0, lifetimeFrames: 480, collisionDelay: ticks(LS_ATTRIBUTES[805].mineDelay),
      radius: attr?.radius ?? 1, color, piercing: false, spawnOffset: { x: 0, y: 0.35, z: 0.9 } };
  }
  if (shot && source === "ThunderStorm") {
    const storm = LS_GEAR.ThunderStorm.area;
    shot.radius = storm.radius;
    shot.lifetimeFrames = Math.ceil(storm.range * TICK_RATE / storm.speed);
  }
  if (shot && id === "justice_defender" && key === "release_max") {
    shot.piercing = true;
    shot.lifetimeFrames += ticks(LS_ATTRIBUTES[1325].returnMs);
  }
  if (id === "desert_blader" && key === "release") move.passThrough = true;
  if (id === "ice_mage" && key === "atk_jump") {
    move.causesFaint = true;
    move.stunFrames = ticks(B["009MB_Jump_Frozen"].duration);
  }
  if (id === "justice_defender" && key === "dash_hold") move.rushSpeed = LS_HEROES.justice_defender.runAttackSpeed;
  if (!skill) return move;
  if (source === "Grenade" && key === "skill_armor" && "reserve" in raw)
    move.reserveFrame = (move.preFrames ?? 0) + ticks(raw.reserve * raw.rate);
  if (source === "HowlTerror" || source === "NUCLEAR") move.disarm = true;
  if ("jumpGravity" in raw && raw.jumpGravity) move.airSkillGravity = raw.jumpGravity;
  if (source === "Summon_Spirits" && move.spawnProjectile) {
    move.spawnProjectile.lifetimeFrames = ticks(B["023_Summon_Spirits"].duration);
  }
  if (source === "TorchLight") {
    move.fire = true;
    move.burn = { maxTime: ticks(B["022_Torch_BurnState"].maxTime), minTime: ticks(B["022_Torch_BurnState"].minTime) };
  }
  if (radius) move.hitbox = { type: "sphere", offset: { x: 0, y: 1, z: 0 }, size: { x: radius, y: radius, z: radius } };
  if (skill.damage) move.damage = skill.damage;
  if (skill.lift) {
    move.launches = true;
    move.knockbackGround = move.knockbackAir = { forward: 1.5, up: skill.lift };
  }
  // Buff-only animations can have a fire marker but must not deal a melee hit.
  const duration = move.startupFrames + move.activeFrames + move.recoveryFrames;
  if ((!radius && !attr) || source === "Canon") {
    move.activeFrames = 0;
  } else if (!move.activeFrames) {
    move.activeFrames = 1;
  }
  move.recoveryFrames = Math.max(0, duration - move.activeFrames - move.startupFrames);
  if (source === "Creeping" && (key === "skill_helm" || key === "down_skill_helm")) {
    move.startupFrames = (move.preFrames ?? 0) + ticks(LS_GEAR.Creeping.creepMs);
    move.activeFrames = move.recoveryFrames = 0;
    move.hitWindows = move.selfImpulse = undefined;
  }
  if (source === "Blizzard") {
    // Each generation marker spawns a separate shard. Only the first aims at the circle center.
    const storm = LS_GEAR.Blizzard;
    const windows: [number, number][] = [];
    for (let ms = 0; ms < storm.circle; ms += windows.length % 2 ? storm.minInterval : storm.maxInterval) {
      const frame = move.startupFrames + ticks(ms);
      windows.push([frame, frame]);
    }
    move.hitWindows = windows;
    move.activeFrames = ticks(storm.circle);
    move.recoveryFrames = 0;
  }
  if (source === "LeapAttack") {
    const leap = LS_GEAR.LeapAttack;
    move.airSkillGravity = leap.leapGravity;
    move.startupFrames = (move.preFrames ?? 0) + Math.ceil(2 * leap.landPower * TICK_RATE / (LS_COMMON.mapGravity * leap.leapGravity));
    move.motionFrames = move.startupFrames - (move.preFrames ?? 0);
    move.recoveryFrames = ticks(leap.end);
    move.hitWindows = undefined;
  }
  if (source === "BackDodge") move.selfImpulse = { forward: -11, up: 0, frame: 1, friction: 3 };
  return move;
}

export function expansionMove(source: keyof typeof rules, air = false) {
  const gear = LS_GEAR[source];
  return attack(gear.hero, (air ? "jump_skill_" : "skill_") + gear.slot, undefined, source);
}

export function skillVariants(source: keyof typeof rules) {
  const gear = LS_GEAR[source];
  const variant = (phase: string) => {
    const key = phase + "_skill_" + gear.slot;
    return gear.hero + "." + key in LS_MOVES ? attack(gear.hero, key, undefined, source) : undefined;
  };
  return {
    downMove: variant("down"),
    followMove: variant("follow"),
    autoFollow: "automatic" in gear && gear.automatic,
    standMove: variant("stand"),
    rollMove: variant("attack"),
  };
}

function buildHero(id: ExpansionId): HeroDef {
  const [name, title, archetype, primaryColor, moveSpeed] = profiles[id];
  const data = LS_HEROES[id];
  const optional = (key: string) => id + "." + key in LS_MOVES ? attack(id, key) : undefined;
  const basicCombo = Array.from({ length: data.maxCombo }, (_, i) =>
    attack(id, "atk_" + (i + 1), i + 1 < data.maxCombo ? id + "_atk_" + (i + 2) : undefined));
  const circle = "circleRadius" in data ? data.circleRadius : 3.75;
  const holdAttack = optional("release") ?? {
    ...basicCombo[0], id: id + "_gather", tracking: undefined, groundTarget: true, nextComboId: undefined,
    hitbox: { type: "sphere" as const, offset: { x: 0, y: 1, z: 0 }, size: { x: circle, y: circle, z: circle } },
  };
  const airChain: AttackMoveDef[] = [];
  for (let i = 2; id + ".atk_jump_" + i in LS_MOVES; i++) {
    const next = id + ".atk_jump_" + (i + 1) in LS_MOVES ? id + "_atk_jump_" + (i + 1) : undefined;
    airChain.push(attack(id, "atk_jump_" + i, next));
  }
  const jumpFollowUp = airChain[0];
  const dashAttack = optional("atk_dash") ?? holdAttack;
  const dashHoldAttack = optional("dash_hold") ?? dashAttack;
  if (!dashAttack.activeFrames && dashAttack !== dashHoldAttack) {
    const track = LS_MOVES[(id + ".atk_dash") as keyof typeof LS_MOVES];
    dashAttack.cancelWindow = ["reserve" in track ? ticks(track.reserve * track.rate) : 5, dashAttack.startupFrames];
  }
  const chargedFinishers: Record<number, AttackMoveDef> = {};
  for (let i = 1; i < data.maxCombo; i++) {
    const variant = optional("release_" + (i + 1));
    if (variant) chargedFinishers[i] = variant;
  }
  return {
    id, name, title, archetype, primaryColor, accentColor: "#f8fafc",
    maxHp: LS_COMMON.hp, maxGuard: archetype === "heavy" ? 115 : 100,
    moveSpeed, dashSpeed: moveSpeed * data.dash, jumpVelocity: data.jump, maxJumps: data.doubleJump ? 2 : 1,
    hurtbox: { radius: 0.52, height: 1.85 },
    basicCombo, holdAttack, chargedFinishers, dashAttack, dashHoldAttack,
    jumpAttack: attack(id, "atk_jump", jumpFollowUp?.id), jumpFollowUp, airChain,
    jumpLandAttack: optional("jump_land"), powerAttack: optional("release_max"),
    bombThrowAir: id === "captain_hook" ? optional("jump_hold") : undefined,
    jumpHoldAttack: id !== "captain_hook" && "jumpCharge" in data ? optional("jump_hold") : undefined,
    counterAttack: optional("counter") ?? basicCombo[0],
    defaultSkills: { weapon: id + "_weapon", armor: id + "_armor", helm: id + "_helm", trinket: id + "_trinket" },
  };
}

export const expandedHeroes = Object.fromEntries(EXPANSION_IDS.map(id => [id, buildHero(id)])) as Record<ExpansionId, HeroDef>;
