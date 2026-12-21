export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type GearSlot = "weapon" | "armor" | "helm" | "trinket";

export const GEAR_SLOTS: readonly GearSlot[] = [
  "weapon",
  "armor",
  "helm",
  "trinket",
] as const;

export const STARTER_HERO_IDS = [
  "iron_knight",
  "shadow_ranger",
  "titan_heavy",
  "fire_mage",
  "kage_ninja",
  "wild_boxer",
  "viking",
  "taekwon",
] as const;

export const EXPANSION_IDS = [
  "captain_hook",
  "western_gunman",
  "cyber_medic",
  "crazy_miner",
  "ice_mage",
  "infantryman",
  "space_trooper",
  "shadow_assassin",
  "justice_defender",
  "guan_yu",
  "musketeer",
  "dark_shaman",
  "smile_joker",
  "treasure_hunter",
  "grim_reaper",
  "lightning_mage",
  "grand_templar",
  "mafia_boss",
  "wild_tiger",
  "desert_blader",
] as const;
export type ExpansionId = typeof EXPANSION_IDS[number];
export type HeroId = typeof STARTER_HERO_IDS[number] | ExpansionId;
export const HERO_IDS: readonly HeroId[] = [...STARTER_HERO_IDS, ...EXPANSION_IDS];

export type HeroArchetype =
  | "melee"
  | "ranged"
  | "heavy"
  | "mage"
  | "assassin"
  | "brawler";

export type ArenaId =
  | "colosseum01"
  | "cube_agora"
  | "coalmine01"
  | "sky_platform";

export const ARENA_IDS: readonly ArenaId[] = [
  "colosseum01",
  "cube_agora",
  "coalmine01",
  "sky_platform",
] as const;

export type CharacterState =
  | "IDLE"
  | "RUN"
  | "DASH"
  | "AIR_DASH"
  | "SPRINT"
  | "JUMP"
  | "FALL"
  | "ATTACK_COMBO"
  | "HOLD_CHARGE"
  | "HOLD_ATTACK"
  | "DASH_ATTACK"
  | "BREAK_FALL"
  | "LANDING"
  | "JUMP_ATTACK"
  | "GUARD"
  | "GUARD_COUNTER"
  | "GUARD_BREAK"
  | "SKILL_CAST"
  | "PICK_ITEM"
  | "SWAP_HERO"
  | "HITSTUN"
  | "FAINT"
  | "KNEEL_FAINT"
  | "AIR_JUGGLE"
  | "KNOCKDOWN"
  | "GETUP_INVULN"
  | "DROP_OUT"
  | "PRISONER"
  | "KO";

export type ControlPreset = "modern" | "lost_saga";

export type DroppedGear = {
  id: number;
  slot: GearSlot;
  skillId: string;
  color: string;
  pos: Vec3;
  vel: Vec3;
  ownerId: string;
  gauge?: number;
  pickupLockTimer: number;
  despawnTimer: number;
};

export type DummyBehavior = "idle" | "guard" | "jump" | "attack";

export type OnlineMatchMode = "1v1" | "2v2" | "prisoner" | "fight";

export type MatchMode = "training" | OnlineMatchMode;

export type MatchPhase = "waiting" | "countdown" | "playing" | "ended";

// Input button bitmasks
export const BTN_ATTACK = 1 << 0;
export const BTN_JUMP = 1 << 1;
export const BTN_DASH = 1 << 2;
export const BTN_GUARD = 1 << 3;
export const BTN_SKILL_W = 1 << 4;
export const BTN_SKILL_A = 1 << 5;
export const BTN_SKILL_H = 1 << 6;
export const BTN_SKILL_T = 1 << 7;
export const BTN_PICKUP = 1 << 15;
export const BTN_SWAP_NEXT = 1 << 8;
export const BTN_SWAP_1 = 1 << 9;
export const BTN_SWAP_2 = 1 << 10;
export const BTN_SWAP_3 = 1 << 11;
export const BTN_SWAP_4 = 1 << 12;
export const BTN_SWAP_5 = 1 << 13;
export const BTN_SWAP_6 = 1 << 14;
export const BTN_SWAP_7 = 1 << 16;
export const BTN_SWAP_8 = 1 << 17;
// Keep the original eight bindings on the wire. Higher slots use a single
// one-based index, so the roster does not need a bit per hero.
export const SWAP_INDEX_MASK = 31 << 18;
export function swapButton(index: number): number {
  return Number.isInteger(index) && index >= 0 && index < HERO_IDS.length
    ? SWAP_BUTTONS[index] ?? ((index + 1) << 18) : 0;
}

export const SWAP_BUTTONS = [BTN_SWAP_1, BTN_SWAP_2, BTN_SWAP_3, BTN_SWAP_4, BTN_SWAP_5, BTN_SWAP_6, BTN_SWAP_7, BTN_SWAP_8] as const;

export type InputFrame = {
  seq: number;
  moveX: number; // -1..1
  moveZ: number; // -1..1 (+z toward camera, -z away from camera)
  buttons: number;
};

export type HitboxShape = {
  type: "box" | "sphere";
  /** Local offset relative to attacker position & facing (+z = forward) */
  offset: Vec3;
  /** For box: full size (w, h, d). For sphere: radius = x */
  size: Vec3;
};

export type ProjectileSpawnDef = {
  terrainGap?: number;
  shape?: "arrow" | "blade";
  bombTrigger?: "timer" | "landing";
  count?: number;
  angleStep?: number;
  angles?: number[];
  speeds?: number[];
  lifts?: number[];
  pitches?: number[];
  collisionDelay?: number;
  explosive?: boolean;
  speed: number;
  lifetimeFrames: number;
  radius: number;
  piercing: boolean;
  spawnOffset: Vec3;
  color: string;
};

export type AttackMoveDef = {
  id: string;
  animClip: string;
  contactIndex?: number;
  contactTrack?: string;
  reactionClip?: string;
  returnFrames?: number;
  branchCount?: number;
  liftFrames?: number[];
  jumpCancels?: number[];
  thirdImpulse?: AttackMoveDef["secondImpulse"];
  tracking?: { range: number; near: number; far: number; down?: boolean; end: number };
  reserveFrame?: number;
  preFrames?: number;
  preClip?: string;
  motionFrames?: number;
  /** Full playback length when a later phase interrupts the action clip. */
  clipFrames?: number;
  loopFrames?: number;
  finishFrames?: number;
  contacts?: Pick<AttackMoveDef, "damage" | "knockbackGround" | "knockbackAir" | "reversePush" | "breaksGuard" | "canHitGrounded" | "downPush" | "downBlow" | "woundType" | "burn" | "guardRate">[];
  guardRate?: number;
  refreshStun?: boolean;
  warCry?: boolean;
  airSkillGravity?: number;
  airPunch?: { liftFrame: number; lift: number; gravity: number };
  stunFrames?: number;
  disarm?: boolean;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  cancelWindow?: [startFrame: number, endFrame: number];
  nextComboId?: string;
  damage: number;
  guardDamage: number;
  hitstunFrames: number;
  blockstunFrames: number;
  hitstopFrames: number;
  reversePush?: boolean;
  sprintSlide?: boolean;
  passThrough?: boolean;
  knockbackGround: { forward: number; up: number };
  knockbackAir: { forward: number; up: number };
  /** Forward velocity impulse applied to attacker on startup */
  secondImpulse?: { forward: number; up: number; frame: number; friction?: number };
  selfImpulse?: { forward: number; up: number; frame?: number; friction?: number };
  launches: boolean;
  breaksGuard?: boolean;
  causesFaint?: boolean;
  groundBounce?: boolean;
  /** Client enable_down_attack for this contact. */
  canHitGrounded?: boolean;
  downPush?: number;
  downBlow?: number;
  woundType?: number;
  burn?: { minTime: number; maxTime: number };
  reboundSpeed?: number;
  reboundPush?: number;
  reboundGravity?: number;
  fastGetup?: boolean;
  superArmorFrames?: [startFrame: number, endFrame: number];
  /** Inclusive active frame pairs for irregular or alternating strikes. */
  hitWindows?: [number, number][];
  groundTarget?: boolean;
  descent?: { height: number; frames: number; circleFrames: number };
  fire?: boolean;
  pull?: boolean;
  rushSpeed?: number;
  moveAttack?: { speedRate: number; turn: boolean; refreshTicks: number; skip?: [number, number] };
  hitbox: HitboxShape;
  spawnProjectile?: ProjectileSpawnDef;
  followUp?: ProjectileSpawnDef;
};

export type SkillBuff = "parrot" | "dragon" | "armor" | "lightning" | "toxic" | "venom" | "march" | "float" | "flight" | "selfHeal" | "allyHeal" | "ward" | "power" | "small" | "cloak" | "coldResist" | "haste" | "giant" | "fireResist";

export type SkillDef = {
  source: string;
  itemCode: number;
  catalogId: number;
  costPct: number;
  passive: boolean;
  description: string;
  buff?: { kind: SkillBuff; duration: number; radius: number };
  teleport?: "forward" | "reverse";
  id: string;
  name: string;
  slot: GearSlot;
  cooldownSec: number;
  canUseInAir: boolean;
  canUseWhileDown?: boolean;
  protectWindup?: boolean;
  airMove?: AttackMoveDef;
  downMove?: AttackMoveDef;
  followMove?: AttackMoveDef;
  autoFollow?: boolean;
  standMove?: AttackMoveDef;
  rollMove?: AttackMoveDef;
  canUseWhileHitstun?: boolean;
  invulnFrames?: [startFrame: number, endFrame: number];
  /** Optional short-lived buff or special effect */
  healAmount?: number;
  guardRestore?: number;
  color: string;
  move: AttackMoveDef;
};

export type HeroDef = {
  id: HeroId;
  name: string;
  title: string;
  archetype: HeroArchetype;
  primaryColor: string;
  accentColor: string;
  maxHp: number;
  maxGuard: number;
  moveSpeed: number;
  dashSpeed: number;
  jumpVelocity: number;
  maxJumps?: number;
  hurtbox: { radius: number; height: number };
  basicCombo: AttackMoveDef[];
  holdAttack: AttackMoveDef;
  chargeCombo?: AttackMoveDef[];
  /** Hold instead of tapping the corresponding zero-based combo step. */
  chargedFinishers?: Record<number, AttackMoveDef>;
  dashHoldAttack: AttackMoveDef;
  jumpHoldAttack?: AttackMoveDef;
  jumpLandAttack?: AttackMoveDef;
  counterAttack: AttackMoveDef;
  dashAttack: AttackMoveDef;
  jumpAttack: AttackMoveDef;
  jumpFollowUp?: AttackMoveDef;
  airChain?: AttackMoveDef[];
  powerAttack?: AttackMoveDef;
  bombThrowAir?: AttackMoveDef;
  defaultSkills: Record<GearSlot, string>;
};

export type ArenaPillar = {
  x: number;
  z: number;
  halfSize: number;
  height: number;
};

export type ArenaPlatform = {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  topY: number;
};

export type ArenaJumpPad = {
  id: string;
  x: number;
  z: number;
  radius: number;
  launchVy: number;
};

export type ArenaRailingDef = {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
  maxHp: number;
};

export type RailingState = {
  id: string;
  hp: number;
  maxHp: number;
  broken: boolean;
};

export type ArenaDef = {
  id: string;
  name: string;
  halfWidth: number;
  halfDepth: number;
  surfaceY: number;
  dropZoneY: number;
  pillars: ArenaPillar[];
  platforms: ArenaPlatform[];
  jumpPads: ArenaJumpPad[];
  railings: ArenaRailingDef[];
  teamSpawns: Record<0 | 1, Vec3[]>;
};

export type HeroGearLoadout = Record<GearSlot, string>;

export type CustomGearLoadouts = Partial<Record<HeroId, Partial<HeroGearLoadout>>>;

export type HeroSlotState = {
  ammoWeapon?: HeroId;
  ammo?: number;
  reloadTicks?: number;
  heroId: HeroId;
  hp: number;
  maxHp: number;
  guard: number;
  maxGuard: number;
  alive: boolean;
  defaultGear: HeroGearLoadout;
  equippedGear: Record<GearSlot, string | null>;
  skillGauges: Record<GearSlot, number>;
};

export type PlayerState = {
  id: string;
  name: string;
  team: 0 | 1;
  isDummy: boolean;
  dummyBehavior: DummyBehavior;
  /** Active hero roster (one slot per hero) */
  roster: HeroSlotState[];
  activeHeroIndex: number;
  heroId: HeroId;
  /** Transform */
  pos: Vec3;
  vel: Vec3;
  /** Initial speed for the next ground displacement, only while speed changes. */
  groundSpeedBefore?: number;
  facing: number; // yaw angle in radians (0 = +z, PI/2 = +x)
  grounded: boolean;
  /** Vitals (mirrored from active roster slot) */
  hp: number;
  maxHp: number;
  guard: number;
  maxGuard: number;
  lives: number;
  maxLives: number;
  kills: number;
  deaths: number;
  ringOuts: number;
  /** FSM */
  state: CharacterState;
  stateFrame: number;
  /** Active move / combo */
  activeMoveId: string | null;
  activeSkillSlot: GearSlot | null;
  comboIndex: number;
  trackedOpponent?: { id: string; basis: number };
  reservedAttack?: boolean;
  woundClip?: string;
  impactSide?: "fr" | "bk";
  impactFloor?: number;
  warCryUntil?: number;
  nextBasic?: { index: number; until: number };
  moveHitId: number;
  hitTargets: string[];
  /** Next world tick at which a continuous attack may touch each target again. */
  nextContact?: Record<string, number>;
  projectileSpawned: boolean;
  /** Status timers (ticks) */
  hitstunTimer: number;
  guardFromFrame?: number;
  launchOwnerId?: string;
  burn?: NonNullable<AttackMoveDef["burn"]> & { hits: number };
  burnLastSide?: number;
  burnLastFrame?: number;
  faintTimer: number;
  woundType?: number;
  airAttackUsed?: boolean;
  /** Direction held during Hook's equip animation, independent of ground inertia. */
  bombEquipMoving?: boolean;
  /** Remaining in-hand fuse after equip finishes and until fire_s. */
  bombTicks?: number;
  /** ASD equips a separate item. Its fuse starts only when thrown. */
  superBomb?: boolean;
  highJumpReady?: number;
  airGuard?: boolean;
  curseTicks?: number;
  flightBoostTicks?: number;
  flightLowTicks?: number;
  flightSource?: "Flight" | "Flight2" | "Flight3";
  forcedYaw?: number;
  floatGravity?: number;
  airLift?: number;
  jumpReserved?: boolean;
  landingClip?: "break_fall_land" | "jump_recover";
  useRoomGravity?: boolean;
  axeBounceUntil?: number;
  fighting?: { slot: GearSlot; skillId: string; start: number };
  bowJumpReady?: number;
  bowLift?: number;
  reboundVelocity?: { x: number; z: number };
  /** Signed vertical aim angle in radians, held through the release clip. */
  bowPitch?: number;
  reboundSpeed?: number;
  reboundGravity?: number;
  fastGetup?: boolean;
  hitstopTimer: number;
  invulnTimer: number;
  superArmorTimer: number;
  knockdownTimer: number;
  guardBreakTimer: number;
  blockCounterWindow: number;
  attackHoldTicks: number;
  chargePower: number;
  spellTarget: Vec3 | null;
  teleportWait?: number;
  buffs: Record<SkillBuff, number>;
  dropOutTimer: number;
  lastJumpPad?: string;
  dashTimer: number;
  dashCooldown: number;
  swapCooldown: number;
  pendingSwapIndex: number | null;
  guardRegenDelay: number;
  /** Air juggle tracking */
  juggleCount: number;
  bouncedInJuggle: boolean;
  jumpsRemaining: number;
  secondJump?: "front" | "back" | "left" | "right";
  prisonerTimer: number;
  wallBouncedInCombo: boolean;
  /** Gear & skills (null = dropped on arena floor) */
  equippedGear: Record<GearSlot, string | null>;
  /** Normalized gauge 0..100, cost depends on the equipped skill. */
  skillGauges: Record<GearSlot, number>;
  /** Gear skill cooldowns in ticks (synced with remaining gauge time) */
  skillCooldowns: Record<GearSlot, number>;
  /** Input tracking & buffer */
  prevButtons: number;
  bufferedButtons: number;
  bufferTimer: number;
  lastProcessedSeq: number;
  /** Combo counter for attacker HUD */
  comboCounter: number;
  comboResetTimer: number;
};

export type ProjectileState = {
  structure?: "Barricade" | "Canon";
  facing?: number;
  durability?: number;
  volleyId?: number;
  gravity?: number;
  collisionDelay?: number;
  id: number;
  ownerId: string;
  team: 0 | 1;
  moveId: string;
  pos: Vec3;
  vel: Vec3;
  radius: number;
  lifetime: number;
  piercing: boolean;
  color: string;
  hitTargets: string[];
  move: AttackMoveDef;
};

export type SimEvent =
  | { type: "fall_damage"; tick: number; targetId: string; damage: number; pos: Vec3 }
  | { type: "reflect"; tick: number; pos: Vec3; backGuard?: boolean }
  | { type: "ground_impact"; moveId?: string; tick: number; playerId: string; pos: Vec3; radius: number }
  | {
      type: "hit";
      contactIndex?: number;
      tick: number;
      attackerId: string;
      targetId: string;
      damage: number;
      pos: Vec3;
      moveId: string;
      launched: boolean;
      heavy: boolean;
      combo: number;
    }
  | {
      type: "block";
      contactIndex?: number;
      tick: number;
      attackerId: string;
      targetId: string;
      guardDamage: number;
      pos: Vec3;
      moveId: string;
    }
  | {
      type: "guard_break";
      tick: number;
      attackerId: string;
      targetId: string;
      pos: Vec3;
    }
  | {
      type: "skill";
      tick: number;
      playerId: string;
      slot: GearSlot;
      skillId: string;
      pos: Vec3;
      color: string;
    }
  | {
      type: "swap";
      tick: number;
      playerId: string;
      fromHero: HeroId;
      toHero: HeroId;
      pos: Vec3;
    }
  | {
      type: "jump";
      tick: number;
      playerId: string;
      pos: Vec3;
    }
  | {
      type: "dash";
      tick: number;
      playerId: string;
      pos: Vec3;
    }
  | {
      type: "swing";
      tick: number;
      playerId: string;
      moveId: string;
      pos: Vec3;
      facing: number;
    }
  | {
      type: "drop_out";
      tick: number;
      playerId: string;
      pos: Vec3;
      damage: number;
    }
  | {
      type: "ko";
      tick: number;
      playerId: string;
      heroId: HeroId;
      killerId: string | null;
      fullKo: boolean;
      pos: Vec3;
    }
  | {
      type: "super_armor";
      tick: number;
      targetId: string;
      damage: number;
      pos: Vec3;
    }
  | {
      type: "gear_drop";
      tick: number;
      playerId: string;
      slot: GearSlot;
      skillId: string;
      color: string;
      pos: Vec3;
    }
  | {
      type: "gear_pickup";
      tick: number;
      playerId: string;
      slot: GearSlot;
      skillId: string;
      stolen: boolean;
      pos: Vec3;
    }
  | {
      type: "faint";
      tick: number;
      targetId: string;
      pos: Vec3;
    }
  | {
      type: "ground_bounce";
      tick: number;
      targetId: string;
      pos: Vec3;
    }
  | {
      type: "guard_counter";
      tick: number;
      playerId: string;
      pos: Vec3;
    }
  | {
      type: "charge_ready";
      tick: number;
      playerId: string;
      pos: Vec3;
    }
  | {
      type: "wall_bounce";
      tick: number;
      targetId: string;
      pos: Vec3;
    }
  | {
      type: "kneel_faint";
      tick: number;
      targetId: string;
      pos: Vec3;
    }
  | {
      type: "jump_pad";
      tick: number;
      playerId: string;
      padId: string;
      pos: Vec3;
    }
  | {
      type: "railing_break";
      tick: number;
      railingId: string;
      pos: Vec3;
    }
  | {
      type: "prisoner_captured";
      tick: number;
      playerId: string;
      captorId: string | null;
      pos: Vec3;
    }
  | {
      type: "prisoner_rescued";
      tick: number;
      playerId: string;
      rescuerId: string;
      pos: Vec3;
    }
  | {
      type: "round_win";
      tick: number;
      winnerTeam: 0 | 1;
      roundNumber: number;
    }
  | {
      type: "match_end";
      tick: number;
      winnerTeam: 0 | 1 | "draw";
    };

export type WorldState = {
  unlimitedSkillsFor?: string;
  tick: number;
  mode: MatchMode;
  phase: MatchPhase;
  arenaId: string;
  countdownTimer: number;
  matchTimer: number; // remaining ticks
  winnerTeam: 0 | 1 | "draw" | null;
  teamScores: Record<0 | 1, number>;
  roundWins: Record<0 | 1, number>;
  roundNumber: number;
  nextProjectileId: number;
  nextGearId: number;
  nextMoveHitId: number;
  players: PlayerState[];
  projectiles: ProjectileState[];
  droppedGears: DroppedGear[];
  railings: Record<string, RailingState>;
  events: SimEvent[];
};

export type RoomPlayerSummary = {
  id: string;
  name: string;
  team: 0 | 1;
  ready: boolean;
  roster: HeroId[];
};

export type RoomSummary = {
  code: string;
  mode: OnlineMatchMode;
  arenaId?: string;
  playerCount: number;
  maxPlayers: number;
  phase: MatchPhase;
};

export type Keybindings = {
  attack: string;
  jump: string;
  dash: string;
  guard: string;
  skillWeapon: string;
  skillArmor: string;
  skillHelm: string;
  skillTrinket: string;
  swapNext: string;
  swap1: string;
  swap2: string;
  swap3: string;
  swap4: string;
  swap5: string;
  swap6: string;
  swap7: string;
  swap8: string;
};

export const DEFAULT_KEYBINDINGS: Keybindings = {
  attack: "KeyD",
  jump: "KeyA",
  dash: "ShiftLeft",
  guard: "KeyS",
  skillWeapon: "KeyR",
  skillArmor: "KeyF",
  skillHelm: "KeyE",
  skillTrinket: "KeyQ",
  swapNext: "Tab",
  swap1: "Digit1",
  swap2: "Digit2",
  swap3: "Digit3",
  swap4: "Digit4",
  swap5: "Digit5",
  swap6: "Digit6",
  swap7: "Digit7",
  swap8: "Digit8",
};

export type UserProfile = {
  id: number;
  username: string;
  displayName: string;
  roster: HeroId[];
  gearLoadouts?: CustomGearLoadouts;
  keybindings: Keybindings;
  wins: number;
  losses: number;
  draws: number;
  kills: number;
  deaths: number;
  ringOuts: number;
  rating: number;
};

export type MatchPlayerStat = {
  id: string;
  name: string;
  team: 0 | 1;
  kills: number;
  deaths: number;
  ringOuts: number;
  roster: HeroId[];
};

export type MatchResultPayload = {
  roomCode: string;
  mode: OnlineMatchMode;
  winnerTeam: 0 | 1 | "draw";
  durationSec: number;
  players: MatchPlayerStat[];
};

export type MatchHistoryItem = {
  id: number;
  roomCode: string;
  mode: OnlineMatchMode;
  winnerTeam: 0 | 1 | "draw";
  durationSec: number;
  players: MatchPlayerStat[];
  createdAt: string;
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  displayName: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  kills: number;
  deaths: number;
  ringOuts: number;
};
