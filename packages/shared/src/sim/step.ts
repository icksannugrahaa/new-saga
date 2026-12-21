import { floorAt } from "../data/arenas/terrain.js";
import { getArena } from "../data/arenas/sky_platform.js";
import { LS_COMMON } from "../data/catalog/lsAttackCues.js";
import { LS_MODE_RULES } from "../data/catalog/index.js";
import {
  DEFAULT_ROSTER,
  fighterJumpCount,
  getHero,
  resolveHeroGearLoadout,
} from "../data/heroes/index.js";
import {
  GEAR_SLOTS,
  BTN_PICKUP,
  BTN_JUMP,
  type CustomGearLoadouts,
  type HeroId,
  type InputFrame,
  type MatchMode,
  type PlayerState,
  type RailingState,
  type WorldState,
} from "../types/index.js";
import {
  DEFAULT_LIVES_PER_PLAYER,
  MATCH_COUNTDOWN_FRAMES,
  MATCH_DURATION_FRAMES,
  TICK_RATE,
} from "./constants.js";
import {
  applyDropOut,
  applyFallDamage,
  equipPickup,
  nearestPickup,
  fighterHurtbox,
  finishDropOutRespawn,
  resolveDroppedGears,
  resolveMeleeHitsAndSpawns,
  resolveProjectiles,
  separateOverlappingPlayers,
} from "./combat.js";
import {
  captureInput,
  clearMoveState,
  generateDummyInput,
  resetFighter,
  restoreHeroSlot,
  syncSkillCooldownsFromGauges,
  tickPlayerTimers,
  updatePlayerFSM,
} from "./fsm.js";
import { emptyBuffs } from "./techniques.js";
import { integratePlayerPhysics } from "./physics.js";

const EMPTY_INPUT: InputFrame = { seq: 0, moveX: 0, moveZ: 0, buttons: 0 };

export type CreatePlayerConfig = {
  id: string;
  name: string;
  team: 0 | 1;
  roster?: HeroId[];
  gearLoadouts?: CustomGearLoadouts;
  isDummy?: boolean;
  lives?: number;
  spawnIndex?: number;
};

export function createPlayerState(
  config: CreatePlayerConfig,
  arenaId = "sky_platform"
): PlayerState {
  const arena = getArena(arenaId);
  const rosterIds =
    config.roster && config.roster.length > 0 ? config.roster : DEFAULT_ROSTER;
  const roster = rosterIds.map((heroId) => {
    const def = getHero(heroId);
    const defaultGear = resolveHeroGearLoadout(heroId, config.gearLoadouts?.[heroId]);
    return {
      heroId,
      hp: def.maxHp,
      maxHp: def.maxHp,
      guard: def.maxGuard,
      maxGuard: def.maxGuard,
      alive: true,
      defaultGear,
      equippedGear: { ...defaultGear },
      skillGauges: { weapon: 100, armor: 100, helm: 100, trinket: 100 },
    };
  });

  const first = roster[0];
  const spawns = arena.teamSpawns[config.team];
  const spawn = spawns[(config.spawnIndex ?? 0) % spawns.length] ?? {
    x: 0,
    y: 0,
    z: 0,
  };
  const maxLives = config.lives ?? DEFAULT_LIVES_PER_PLAYER;

  return {
    id: config.id,
    name: config.name,
    team: config.team,
    isDummy: config.isDummy ?? false,
    dummyBehavior: "idle",
    roster,
    activeHeroIndex: 0,
    heroId: first.heroId,
    pos: { ...spawn },
    vel: { x: 0, y: 0, z: 0 },
    facing: config.team === 0 ? Math.PI / 2 : -Math.PI / 2,
    grounded: true,
    hp: first.hp,
    maxHp: first.maxHp,
    guard: first.guard,
    maxGuard: first.maxGuard,
    lives: maxLives,
    maxLives,
    kills: 0,
    deaths: 0,
    ringOuts: 0,
    state: "IDLE",
    stateFrame: 0,
    activeMoveId: null,
    activeSkillSlot: null,
    comboIndex: 0,
    moveHitId: 0,
    hitTargets: [],
    projectileSpawned: false,
    hitstunTimer: 0,
    faintTimer: 0,
    hitstopTimer: 0,
    invulnTimer: 0,
    superArmorTimer: 0,
    knockdownTimer: 0,
    guardBreakTimer: 0,
    blockCounterWindow: 0,
    attackHoldTicks: 0,
    chargePower: 0,
    spellTarget: null,
    buffs: emptyBuffs(),
    dropOutTimer: 0,
    dashTimer: 0,
    dashCooldown: 0,
    swapCooldown: 0,
    pendingSwapIndex: null,
    guardRegenDelay: 0,
    juggleCount: 0,
    bouncedInJuggle: false,
    jumpsRemaining: fighterJumpCount(first),
    prisonerTimer: 0,
    wallBouncedInCombo: false,
    equippedGear: { ...first.equippedGear },
    skillGauges: { ...first.skillGauges },
    skillCooldowns: { weapon: 0, armor: 0, helm: 0, trinket: 0 },
    prevButtons: 0,
    bufferedButtons: 0,
    bufferTimer: 0,
    lastProcessedSeq: 0,
    comboCounter: 0,
    comboResetTimer: 0,
  };
}

export function createInitialWorld(options: {
  mode: MatchMode;
  players: CreatePlayerConfig[];
  arenaId?: string;
  skipCountdown?: boolean;
}): WorldState {
  const arenaId = options.arenaId ?? "sky_platform";
  const teamCounts: Record<0 | 1, number> = { 0: 0, 1: 0 };

  const defaultLives =
    options.mode === "prisoner"
      ? 1
      : options.mode === "fight"
        ? 99
        : DEFAULT_LIVES_PER_PLAYER;

  const players = options.players.map((cfg) => {
    const idx = cfg.spawnIndex ?? teamCounts[cfg.team]++;
    return createPlayerState(
      { ...cfg, lives: cfg.lives ?? defaultLives, spawnIndex: idx },
      arenaId
    );
  });

  const isTraining = options.mode === "training";
  const skipCountdown = options.skipCountdown ?? isTraining;
  const matchTimer = isTraining
    ? 999999
    : options.mode === "prisoner"
      ? Math.round((LS_MODE_RULES.prisoner.roundTimeMs / 1000) * TICK_RATE)
      : options.mode === "fight"
        ? Math.round((LS_MODE_RULES.fight.roundTimeMs / 1000) * TICK_RATE)
        : MATCH_DURATION_FRAMES;
  const arena = getArena(arenaId);
  const railings: Record<string, RailingState> = {};
  for (const r of arena.railings) {
    railings[r.id] = { id: r.id, hp: r.maxHp, maxHp: r.maxHp, broken: false };
  }

  return {
    tick: 0,
    mode: options.mode,
    phase: skipCountdown ? "playing" : "countdown",
    arenaId,
    countdownTimer: skipCountdown ? 0 : MATCH_COUNTDOWN_FRAMES,
    matchTimer,
    winnerTeam: null,
    teamScores: { 0: 0, 1: 0 },
    roundWins: { 0: 0, 1: 0 },
    roundNumber: 1,
    nextProjectileId: 1,
    nextGearId: 1,
    nextMoveHitId: 1,
    players,
    projectiles: [],
    droppedGears: [],
    railings,
    events: [],
  };
}

export function cloneWorld(world: WorldState): WorldState {
  return {
    tick: world.tick,
    mode: world.mode,
    unlimitedSkillsFor: world.unlimitedSkillsFor,
    phase: world.phase,
    arenaId: world.arenaId,
    countdownTimer: world.countdownTimer,
    matchTimer: world.matchTimer,
    winnerTeam: world.winnerTeam,
    teamScores: { ...world.teamScores },
    roundWins: { ...world.roundWins },
    roundNumber: world.roundNumber,
    nextProjectileId: world.nextProjectileId,
    nextGearId: world.nextGearId,
    nextMoveHitId: world.nextMoveHitId,
    players: world.players.map((p) => ({
      ...p,
      pos: { ...p.pos },
      vel: { ...p.vel },
      roster: p.roster.map((r) => ({
        ...r,
        defaultGear: { ...r.defaultGear },
        equippedGear: { ...r.equippedGear },
        skillGauges: { ...r.skillGauges },
      })),
      buffs: { ...p.buffs },
      burn: p.burn && { ...p.burn },
      reboundVelocity: p.reboundVelocity && { ...p.reboundVelocity },
      spellTarget: p.spellTarget && { ...p.spellTarget },
      hitTargets: [...p.hitTargets],
      nextContact: p.nextContact && { ...p.nextContact },
      equippedGear: { ...p.equippedGear },
      skillGauges: { ...p.skillGauges },
      skillCooldowns: { ...p.skillCooldowns },
    })),
    projectiles: world.projectiles.map((pr) => ({
      ...pr,
      pos: { ...pr.pos },
      vel: { ...pr.vel },
      hitTargets: [...pr.hitTargets],
    })),
    droppedGears: world.droppedGears.map((g) => ({
      ...g,
      pos: { ...g.pos },
      vel: { ...g.vel },
    })),
    railings: Object.fromEntries(
      Object.entries(world.railings).map(([k, v]) => [k, { ...v }])
    ),
    events: [],
  };
}

function resetPlayersForNextRound(world: WorldState): void {
  const arena = getArena(world.arenaId);
  const teamCounts: Record<0 | 1, number> = { 0: 0, 1: 0 };
  for (const p of world.players) {
    const idx = teamCounts[p.team]++;
    const spawns = arena.teamSpawns[p.team];
    const spawn = spawns[idx % spawns.length] ?? { x: 0, y: 0, z: 0 };
    for (const slot of p.roster) restoreHeroSlot(slot);
    resetFighter(p, 0);
    p.pos = { ...spawn };
    p.facing = p.team === 0 ? Math.PI / 2 : -Math.PI / 2;
    p.prevButtons = 0;
  }
  for (const rail of Object.values(world.railings)) {
    rail.hp = rail.maxHp;
    rail.broken = false;
  }
  world.projectiles = [];
  world.droppedGears = [];
}

function evaluateMatchEnd(world: WorldState): void {
  if (world.mode === "training" || world.phase !== "playing") return;

  if (world.mode === "prisoner") {
    const t0Free = world.players.filter(
      (p) => p.team === 0 && p.state !== "PRISONER" && p.state !== "KO"
    ).length;
    const t1Free = world.players.filter(
      (p) => p.team === 1 && p.state !== "PRISONER" && p.state !== "KO"
    ).length;

    if (t0Free === 0 || t1Free === 0 || world.matchTimer <= 0) {
      let roundWinner: 0 | 1 | "draw" = "draw";
      if (t0Free > t1Free) roundWinner = 0;
      else if (t1Free > t0Free) roundWinner = 1;
      else {
        const hp0 = world.players
          .filter((p) => p.team === 0 && p.state !== "PRISONER")
          .reduce((s, p) => s + p.hp, 0);
        const hp1 = world.players
          .filter((p) => p.team === 1 && p.state !== "PRISONER")
          .reduce((s, p) => s + p.hp, 0);
        roundWinner = hp0 > hp1 ? 0 : hp1 > hp0 ? 1 : "draw";
      }

      if (roundWinner === 0 || roundWinner === 1) {
        world.roundWins[roundWinner]++;
      }

      const need = LS_MODE_RULES.prisoner.winNeedRound;
      if (world.roundWins[0] >= need || world.roundWins[1] >= need) {
        world.phase = "ended";
        world.winnerTeam =
          world.roundWins[0] > world.roundWins[1] ? 0 : 1;
        world.events.push({
          type: "match_end",
          tick: world.tick,
          winnerTeam: world.winnerTeam,
        });
      } else {
        if (roundWinner === 0 || roundWinner === 1) {
          world.events.push({
            type: "round_win",
            tick: world.tick,
            winnerTeam: roundWinner,
            roundNumber: world.roundNumber,
          });
        }
        world.roundNumber++;
        world.matchTimer = Math.round(
          (LS_MODE_RULES.prisoner.roundTimeMs / 1000) * TICK_RATE
        );
        resetPlayersForNextRound(world);
        world.phase = "countdown";
        world.countdownTimer = 90;
      }
    }
    return;
  }

  if (world.mode === "fight") {
    if (
      world.teamScores[0] >= 50 ||
      world.teamScores[1] >= 50 ||
      world.matchTimer <= 0
    ) {
      world.phase = "ended";
      world.winnerTeam =
        world.teamScores[0] > world.teamScores[1]
          ? 0
          : world.teamScores[1] > world.teamScores[0]
            ? 1
            : "draw";
      world.events.push({
        type: "match_end",
        tick: world.tick,
        winnerTeam: world.winnerTeam,
      });
    }
    return;
  }

  const team0Alive = world.players.some((p) => p.team === 0 && p.state !== "KO");
  const team1Alive = world.players.some((p) => p.team === 1 && p.state !== "KO");

  if (!team0Alive || !team1Alive) {
    world.phase = "ended";
    world.winnerTeam = team0Alive && !team1Alive ? 0 : !team0Alive && team1Alive ? 1 : "draw";
    world.events.push({
      type: "match_end",
      tick: world.tick,
      winnerTeam: world.winnerTeam,
    });
    return;
  }

  if (world.matchTimer <= 0) {
    // Each KO counts before any HP tiebreaker. Roster size is not a life count.
    const remainingHp = (team: 0 | 1) => world.players
      .filter(p => p.team === team && p.state !== "KO")
      .reduce((total, p) => total + p.roster.reduce((hp, slot, i) =>
        hp + (i === p.activeHeroIndex ? p.hp : slot.hp), 0) / p.roster.length, 0);
    const lead = world.teamScores[0] - world.teamScores[1] || remainingHp(0) - remainingHp(1);
    world.phase = "ended";
    world.winnerTeam = lead > 0 ? 0 : lead < 0 ? 1 : "draw";
    world.events.push({
      type: "match_end",
      tick: world.tick,
      winnerTeam: world.winnerTeam,
    });
  }
}

export function setTrainingDummyHero(world: WorldState, heroId: HeroId): boolean {
  if (world.mode !== "training") return false;
  const index = world.players.findIndex(p => p.isDummy);
  const old = world.players[index];
  if (!old || old.heroId === heroId) return false;

  // A fresh dummy has the selected hero's own gear, jumps and guard. Keep
  // the test distance when possible, including on elevated platforms.
  const dummy = createPlayerState({
    id: old.id, name: old.name, team: old.team, isDummy: true, roster: [heroId],
  }, world.arenaId);
  const { x, y, z } = old.pos;
  const floor = floorAt(getArena(world.arenaId), x, z, y + 0.32);
  if (floor !== null) dummy.pos = { x, y: floor, z };
  dummy.facing = old.facing;
  dummy.dummyBehavior = old.dummyBehavior;
  world.players[index] = dummy;
  world.projectiles = world.projectiles.filter(shot => shot.ownerId !== old.id);
  world.droppedGears = world.droppedGears.filter(gear => gear.ownerId !== old.id);
  return true;
}

export function setTrainingUnlimited(world: WorldState, id: string, enabled: boolean): void {
  const player = world.players.find(p => p.id === id && !p.isDummy);
  if (world.mode !== "training" || !player) return;
  world.unlimitedSkillsFor = enabled ? id : undefined;
  if (!enabled) return;
  for (const hero of [player, ...player.roster]) {
    for (const slot of GEAR_SLOTS) if (hero.equippedGear[slot]) hero.skillGauges[slot] = 100;
  }
  syncSkillCooldownsFromGauges(player);
}

export function stepWorld(
  world: WorldState,
  inputs: Record<string, InputFrame | undefined>
): void {
  world.tick++;
  world.events = [];

  if (world.phase === "countdown") {
    world.countdownTimer--;
    if (world.countdownTimer <= 0) {
      world.phase = "playing";
    }
    return;
  }

  if (world.phase === "ended" || world.phase === "waiting") {
    return;
  }

  if (world.mode !== "training" && world.matchTimer > 0) {
    world.matchTimer--;
  }

  const arena = getArena(world.arenaId);

  // A team buff granted this tick must have the same duration for every recipient.
  for (const player of world.players) tickPlayerTimers(player, world.tick);

  for (const player of world.players) {
    if (player.hitstopTimer > 0) {
      // ProcessActionStopDelay advances pose and physics at half speed.
      // Drop whole fixed steps together, while still collecting key edges.
      const before = player.hitstopTimer--;
      if (Math.floor(before * LS_COMMON.stopSpeed) === Math.floor(player.hitstopTimer * LS_COMMON.stopSpeed)) {
        if (!player.isDummy) captureInput(player, inputs[player.id] ?? EMPTY_INPUT, true);
        continue;
      }
    }

    const input = player.isDummy
      ? generateDummyInput(world, player)
      : (inputs[player.id] ?? EMPTY_INPUT);

    const phys = integratePlayerPhysics(
      player,
      arena,
      fighterHurtbox(player).radius,
      world.railings
    );

    if (phys.droppedOut) {
      applyDropOut(world, player);
    }

    if (phys.landed && player.grounded && player.state === "AIR_JUGGLE" &&
        (phys.impactSpeed ?? 0) >= LS_COMMON.fallSpeed) {
      applyFallDamage(world, player);
      // Start the fall animation at frame zero, or leave the KO handler's state intact.
      continue;
    }

    if (phys.triggeredJumpPadId) {
      player.jumpsRemaining = fighterJumpCount(player) - 1;
      if (player.state === "IDLE" || player.state === "RUN" ||
          player.state === "DASH" || player.state === "SPRINT" || player.state === "AIR_DASH") {
        player.state = "JUMP";
        player.stateFrame = 0;
      }
      world.events.push({
        type: "jump_pad",
        tick: world.tick,
        playerId: player.id,
        padId: phys.triggeredJumpPadId,
        pos: { ...player.pos },
      });
    }

    if (phys.brokenRailing) {
      world.events.push({
        type: "railing_break",
        tick: world.tick,
        railingId: phys.brokenRailing.id,
        pos: phys.brokenRailing.pos,
      });
    }

    if (phys.wallBounced) {
      clearMoveState(player);
      player.state = "AIR_JUGGLE";
      player.stateFrame = 0;
      player.hitstunTimer = Math.max(player.hitstunTimer, 28);
      world.events.push({
        type: "wall_bounce",
        tick: world.tick,
        targetId: player.id,
        pos: { ...player.pos },
      });
    }

    // Stationary jump picks up the closest item. Direction + jump still
    // jumps. The dedicated classic Space key also works while running.
    const pressed = input.buttons & ~player.prevButtons;
    const wantsPickup = (pressed & BTN_PICKUP) ||
      (pressed === BTN_JUMP && !input.moveX && !input.moveZ);
    const pickup = wantsPickup && !player.isDummy ? nearestPickup(world, player) : undefined;
    if (pickup) {
      captureInput(player, input);
      equipPickup(world, player, pickup);
    } else {
      updatePlayerFSM(world, player, input, phys.landed);
    }
    finishDropOutRespawn(world, player);
  }

  separateOverlappingPlayers(world);
  resolveMeleeHitsAndSpawns(world);
  resolveProjectiles(world);
  resolveDroppedGears(world);
  evaluateMatchEnd(world);
}
