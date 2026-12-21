import { describe, expect, it } from "vitest";
import {
  BTN_ATTACK,
  BTN_DASH,
  BTN_GUARD,
  BTN_JUMP,
  BTN_SKILL_A,
  BTN_SKILL_H,
  BTN_SKILL_T,
  BTN_SKILL_W,
  BTN_SWAP_2,
  DROP_OUT_PENALTY_DAMAGE,
  HERO_IDS,
  SKILLS,
  SKY_PLATFORM_ARENA,
  applyAttackHit,
  cloneWorld,
  createInitialWorld,
  getArena,
  getHero,
  selectShotTarget,
  stepWorld,
  type HeroId,
  type InputFrame,
  type WorldState,
} from "../../index.js";

function makeWorld(
  p1Hero: HeroId = "iron_knight",
  p2Hero: HeroId = "iron_knight",
  mode: "training" | "1v1" = "training"
): WorldState {
  const world = createInitialWorld({
    mode,
    skipCountdown: true,
    players: [
      {
        id: "p1",
        name: "Player 1",
        team: 0,
        roster: [p1Hero, "shadow_ranger", "titan_heavy"],
      },
      {
        id: "p2",
        name: "Player 2",
        team: 1,
        roster: [p2Hero, "iron_knight", "titan_heavy"],
        isDummy: false,
      },
    ],
  });
  // Place close together facing each other
  world.players[0].pos = { x: -0.9, y: 0, z: 0 };
  world.players[0].facing = Math.PI / 2;
  world.players[1].pos = { x: 0.9, y: 0, z: 0 };
  world.players[1].facing = -Math.PI / 2;
  return world;
}

function stepMany(
  world: WorldState,
  ticks: number,
  getInputs: (tick: number) => Record<string, InputFrame | undefined>
) {
  const allEvents = [];
  for (let i = 0; i < ticks; i++) {
    stepWorld(world, getInputs(i));
    allEvents.push(...world.events);
  }
  return allEvents;
}

describe("San Saga 60Hz combat simulation", () => {
  it("handles movement, jump, landing, and dash", () => {
    const world = makeWorld();
    const p1 = world.players[0];
    world.players[1].pos.x = 6; // Leave the running lane clear of body collision.
    const startX = p1.pos.x;

    // Move right
    stepMany(world, 20, (t) => ({
      p1: { seq: t, moveX: 1, moveZ: 0, buttons: 0 },
    }));
    // 19 displacements at 60 Hz. Twelve steps at 25 m/s² reach 5 m/s,
    // the thirteenth averages 5 and 5.4, then six at the cap.
    expect(p1.pos.x - startX).toBeCloseTo(0.5 + (5.2 + 6 * 5.4) / 60, 6);
    expect(p1.state).toBe("RUN");

    // Dash
    stepMany(world, 1, (t) => ({
      p1: { seq: 100 + t, moveX: 1, moveZ: 0, buttons: BTN_DASH },
    }));
    expect(p1.state).toBe("SPRINT");

    // Jump out of dash
    stepMany(world, 1, (t) => ({
      p1: { seq: 200 + t, moveX: 1, moveZ: 0, buttons: BTN_JUMP },
    }));
    expect(p1.state).toBe("JUMP");
    expect(p1.grounded).toBe(false);

    // Wait to land
    stepMany(world, 75, (t) => ({
      p1: { seq: 300 + t, moveX: 0, moveZ: 0, buttons: 0 },
    }));
    expect(p1.grounded).toBe(true);
    expect(p1.state).toBe("IDLE");
  });

  it("queues a tap entirely inside hitstop and chains exactly once", () => {
    const world = makeWorld();
    const [attacker] = world.players;
    const tap = { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_ATTACK };
    stepWorld(world, { p1: tap });
    stepMany(world, getHero(attacker.heroId).basicCombo[0].startupFrames, () => ({}));
    expect(attacker.hitstopTimer).toBeGreaterThan(1);
    stepWorld(world, { p1: { ...tap, seq: 8 } });
    expect(attacker.lastProcessedSeq).toBe(8);
    stepWorld(world, { p1: { ...tap, seq: 9, buttons: 0 } });
    expect(attacker.attackHoldTicks).toBe(0);
    const events = stepMany(world, 40, () => ({}));
    expect(events.filter(e => e.type === "swing")).toMatchObject([{ moveId: "ik_atk_2" }]);
  });

  it("basic Robin Hood keeps the second jump but cannot dash in midair", () => {
    const world = makeWorld("shadow_ranger");
    const [p] = world.players;
    const frame = { seq: 1, moveX: 0, moveZ: -1, buttons: BTN_JUMP };
    stepWorld(world, { p1: frame });
    stepMany(world, 12, () => ({}));
    stepWorld(world, { p1: { ...frame, seq: 14, buttons: BTN_DASH } });
    expect(p.state).toBe("JUMP");
    expect(p.jumpsRemaining).toBe(1);
    expect(p.bufferedButtons & BTN_DASH).toBe(0);
    const before = p.vel.y;
    stepWorld(world, { p1: frame });
    expect(p.vel.y).toBeGreaterThan(before);
    expect(p.jumpsRemaining).toBe(0);
    stepMany(world, 100, () => ({}));
    expect(p.grounded).toBe(true);
    expect(p.jumpsRemaining).toBe(2);
  });

  it("walking off an elevated platform spends the ground jump", () => {
    const world = makeWorld();
    const [p] = world.players;
    p.pos = { x: 3.5, y: 2, z: -7.8 };
    stepWorld(world, { p1: { seq: 1, moveX: 1, moveZ: 0, buttons: BTN_JUMP } });
    expect(p.state).toBe("FALL");
    expect(p.jumpsRemaining).toBe(0);
    expect(p.vel.y).toBeLessThanOrEqual(0);
  });

  it.each(["shadow_ranger", "fire_mage"] as const)(
    "%s shoots along the reticle direction across an elevation change", (hero) => {
      const world = makeWorld(hero);
      const [p, target] = world.players;
      p.pos = { x: -5, y: 0, z: -5.6 };
      target.pos = { x: 1, y: 2, z: -7.8 };
      stepWorld(world, { p1: { seq: 0, buttons: BTN_JUMP, moveX: 0, moveZ: 0 } });
      const move = getHero(hero).jumpAttack;
      expect(selectShotTarget(p, world.players, move)).toBe(target);
      const events = stepMany(world, 48, (t) => ({
        p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
      }));
      expect(events.some(e => e.type === "hit" && e.targetId === target.id)).toBe(true);
    }
  );

  it("rejects allies, prisoners and off-axis shots, and never steers after release", () => {
    const world = makeWorld("shadow_ranger");
    const [p, target] = world.players;
    const move = getHero(p.heroId).holdAttack;
    target.pos = { x: 6, y: 0, z: 0 };
    expect(selectShotTarget(p, [p, { ...target, team: p.team },
      { ...target, state: "PRISONER" }, { ...target, pos: { x: -2, y: 0, z: 0 } }], move)).toBeNull();
    stepMany(world, move.startupFrames + 9, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t < 8 ? BTN_ATTACK : 0 },
    }));
    expect(world.projectiles).toHaveLength(1);
    target.pos.z = 3;
    stepMany(world, 50, () => ({}));
    expect(target.hp).toBe(target.maxHp);
  });

  it("turns a ranged bot toward an opponent who has moved behind it", () => {
    const world = makeWorld("shadow_ranger");
    const [bot, target] = world.players;
    bot.isDummy = true;
    bot.dummyBehavior = "attack";
    target.pos.x = -5;
    const events = stepMany(world, 50, () => ({}));
    expect(events.some(e => e.type === "hit" && e.targetId === target.id)).toBe(true);
  });

  it("keeps jumping if a ground-only skill is on cooldown", () => {
    const world = makeWorld("fire_mage");
    const [p] = world.players;
    p.skillGauges.armor = 0;
    stepWorld(world, { p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_JUMP } });
    stepWorld(world, { p1: { seq: 2, moveX: 0, moveZ: 0, buttons: BTN_SKILL_A } });
    expect(p.state).toBe("JUMP");
    expect(p.grounded).toBe(false);
    expect(p.vel.y).toBeGreaterThan(0);
  });

  it("blocks point-blank projectiles facing the shooter", () => {
    const world = makeWorld("shadow_ranger");
    world.players[1].pos.x = 0.15;
    const events = stepMany(world, 16, t => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t < 8 ? BTN_ATTACK : 0 },
      p2: { seq: t, moveX: 0, moveZ: 0, buttons: BTN_GUARD },
    }));
    expect(world.nextProjectileId).toBe(2);
    expect(events.some(e => e.type === "block")).toBe(true);
  });

  it("chains Iron Knight 4-hit combo using cancel windows and input buffer", () => {
    const world = makeWorld("iron_knight", "titan_heavy");
    const p1 = world.players[0];
    const p2 = world.players[1];
    const initialHp = p2.hp;

    // Press attack in rhythm to chain through all 4 hits
    const events = stepMany(world, 130, (t) => {
      const pressAtk = t === 0 || t === 14 || t === 32 || t === 56;
      return {
        p1: { seq: t, moveX: 1, moveZ: 0, buttons: pressAtk ? BTN_ATTACK : 0 },
      };
    });

    const hitEvents = events.filter(
      (e) => e.type === "hit" && e.attackerId === "p1"
    );
    expect(hitEvents.length).toBeGreaterThanOrEqual(3);
    expect(p2.hp).toBeLessThan(initialHp);
    expect(hitEvents.some((e) => e.type === "hit" && e.launched)).toBe(true);
    expect(p1.comboCounter).toBeGreaterThanOrEqual(3);
  });

  it("blocks frontal attacks and triggers guard break when guard gauge empties", () => {
    const world = makeWorld("titan_heavy", "shadow_ranger");
    const p2 = world.players[1];
    // Lower guard so a heavy attack breaks it
    p2.guard = 15;

    const events = stepMany(world, 40, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
      p2: { seq: t, moveX: 0, moveZ: 0, buttons: BTN_GUARD },
    }));

    expect(events.some((e) => e.type === "guard_break")).toBe(true);
    expect(p2.state).toBe("GUARD_BREAK");
  });

  it("absorbs frontal damage with guard without losing HP", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];
    const initialHp = p2.hp;
    const initialGuard = p2.guard;

    const events = stepMany(world, 30, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
      p2: { seq: t, moveX: 0, moveZ: 0, buttons: BTN_GUARD },
    }));

    expect(events.some((e) => e.type === "block")).toBe(true);
    expect(p2.hp).toBe(initialHp);
    expect(p2.guard).toBeLessThan(initialGuard);
  });

  it("triggers air juggle, knockdown, and getup invulnerability", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];

    // The third strike of Triple Bash launches.
    const events = stepMany(world, 15, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SKILL_W : 0 },
    }));

    expect(events.some((e) => e.type === "skill")).toBe(true);

    // Run until hit, airborne, and landed
    let sawJuggle = false;
    let sawKnockdown = false;
    let sawGetup = false;
    for (let t = 15; t < 200; t++) {
      stepWorld(world, {});
      if (p2.state === "AIR_JUGGLE") sawJuggle = true;
      if (p2.state === "KNOCKDOWN") sawKnockdown = true;
      if (p2.state === "GETUP_INVULN") sawGetup = true;
    }

    expect(sawJuggle).toBe(true);
    expect(sawKnockdown).toBe(true);
    expect(sawGetup).toBe(true);
  });

  it("spawns Shadow Ranger projectiles that hit at range", () => {
    const world = makeWorld("shadow_ranger", "iron_knight");
    world.players[0].pos = { x: -4, y: 0, z: 0 };
    world.players[1].pos = { x: 2, y: 0, z: 0 };
    const initialHp = world.players[1].hp;

    let sawProjectile = false;
    for (let t = 0; t < 60; t++) {
      stepWorld(world, {
        p1: { seq: t, moveX: 0, moveZ: 0, buttons: t < 18 ? BTN_ATTACK : 0 },
      });
      if (world.projectiles.length > 0) sawProjectile = true;
    }

    expect(sawProjectile).toBe(true);
    expect(world.players[1].hp).toBeLessThan(initialHp);
  });

  it("handles drop-out penalty and respawn", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p1 = world.players[0];
    const initialHp = p1.hp;

    p1.pos = { x: SKY_PLATFORM_ARENA.halfWidth + 2, y: -1, z: 0 };
    p1.grounded = false;

    const events = stepMany(world, 120, () => ({}));
    expect(events.some((e) => e.type === "drop_out")).toBe(true);
    expect(p1.hp).toBe(initialHp - DROP_OUT_PENALTY_DAMAGE);
    expect(p1.ringOuts).toBe(1);
    expect(Math.abs(p1.pos.x)).toBeLessThan(SKY_PLATFORM_ARENA.halfWidth);
  });

  it("supports real-time hero swap and cooldown", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p1 = world.players[0];
    expect(p1.heroId).toBe("iron_knight");

    const events = stepMany(world, 30, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SWAP_2 : 0 },
    }));

    expect(events.some((e) => e.type === "swap")).toBe(true);
    expect(p1.heroId).toBe("shadow_ranger");
    expect(p1.activeHeroIndex).toBe(1);
    expect(p1.swapCooldown).toBeGreaterThan(0);
    expect(p1.maxHp).toBe(getHero("shadow_ranger").maxHp);
  });

  it("ends 1v1 on the last life even with healthy reserves", () => {
    const world = makeWorld("iron_knight", "iron_knight", "1v1");
    const p2 = world.players[1];
    p2.lives = 1;
    p2.hp = 5;
    p2.equippedGear = { weapon: null, armor: null, helm: null, trinket: null };
    p2.roster[0].hp = 5;
    p2.roster[0].equippedGear = { weapon: null, armor: null, helm: null, trinket: null };

    const events = stepMany(world, 25, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
    }));

    expect(events.some((e) => e.type === "ko" && e.fullKo)).toBe(true);
    expect(p2.lives).toBe(0);
    expect(world.teamScores[0]).toBe(1);
    expect(world.phase).toBe("ended");
    expect(world.winnerTeam).toBe(0);
  });

  it("performs Hold-D charge attack and inflicts FAINT state", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.pos = { x: -1.4, y: 0, z: 0 };
    p2.pos = { x: 1.4, y: 0, z: 0 };

    // Hold past the branch threshold to fire automatically
    const events = stepMany(world, 50, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t < 16 ? BTN_ATTACK : 0 },
    }));

    expect(events.some((e) => e.type === "charge_ready")).toBe(true);
    expect(events.some((e) => e.type === "faint")).toBe(true);
    expect(p2.state).toBe("FAINT");
  });

  it("triggers Guard Counter when attacking immediately after blocking", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];

    const events = stepMany(world, 30, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
      p2: {
        seq: t,
        moveX: 0,
        moveZ: 0,
        buttons: t <= 17 ? BTN_GUARD | (t === 15 ? BTN_ATTACK : 0) : 0,
      },
    }));

    expect(events.some((e) => e.type === "block")).toBe(true);
    expect(events.some((e) => e.type === "guard_counter")).toBe(true);
    expect(p2.state === "GUARD_COUNTER" || events.some((e) => e.type === "hit" && e.attackerId === "p2")).toBe(true);
  });

  it("lands a normal Triple Bash launch without a synthetic ground bounce", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];

    stepMany(world, 15, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SKILL_W : 0 },
    }));

    let sawBounce = false;
    let sawKnockdown = false;
    for (let t = 15; t < 240; t++) {
      stepWorld(world, {});
      if (world.events.some((e) => e.type === "ground_bounce")) sawBounce = true;
      if (p2.state === "KNOCKDOWN") sawKnockdown = true;
    }

    expect(sawBounce).toBe(false);
    expect(sawKnockdown).toBe(true);
  });

  it("drops gear instead of KO at 0 HP and allows pickup", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];
    p2.hp = 5;
    p2.roster[0].hp = 5;

    const events = stepMany(world, 25, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
    }));

    expect(events.some((e) => e.type === "gear_drop")).toBe(true);
    expect(p2.hp).toBe(1);
    expect(world.droppedGears.length).toBe(1);
    expect(p2.equippedGear.helm).toBeNull();

    // Move p2 onto dropped gear after lock expires to recover it
    const gear = world.droppedGears[0];
    gear.pickupLockTimer = 0;
    gear.vel = { x: 0, y: 0, z: 0 };
    gear.pos = { x: p2.pos.x, y: 0.35, z: p2.pos.z };
    p2.state = "IDLE";
    p2.invulnTimer = 0;
    p2.grounded = true;
    p2.pos.y = 0;
    p2.vel = { x: 0, y: 0, z: 0 };
    const pickEvents = stepMany(world, 5, (t) => ({
      p2: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_JUMP : 0 },
    }));
    expect(pickEvents.some((e) => e.type === "gear_pickup")).toBe(true);
    expect(p2.equippedGear.helm).not.toBeNull();
  });

  it("gives two half-rate pulses in 20 attacking ticks with no hit bonus", () => {
    const world = makeWorld("iron_knight", "titan_heavy");
    const p1 = world.players[0];
    p1.skillGauges.weapon = 0;

    stepMany(world, 20, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_ATTACK : 0 },
    }));

    expect(p1.skillGauges.weapon).toBeCloseTo(2 * 0.05 * 100 / 30);
  });

  it("triggers helm escape skill while in hitstun and starts cooldown", () => {
    const world = makeWorld("wild_boxer", "iron_knight");
    const p1 = world.players[0];
    p1.state = "HITSTUN";
    p1.hitstunTimer = 25;

    const events = stepMany(world, 15, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SKILL_H : 0 },
    }));

    expect(events.some((e) => e.type === "skill" && e.slot === "helm")).toBe(true);
    expect(p1.skillCooldowns.helm).toBeGreaterThan(0);
    expect(p1.state).toBe("SKILL_CAST");
  });

  it("switches heroes at melee range without a free attack", () => {
    const world = makeWorld("iron_knight", "titan_heavy");
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.pos = { x: -1.0, y: 0, z: 0 };
    p2.pos = { x: 1.0, y: 0, z: 0 };

    const hp = p2.hp;
    const events = stepMany(world, 30, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SWAP_2 : 0 },
    }));

    expect(events.some((e) => e.type === "swap")).toBe(true);
    expect(p2.hp).toBe(hp);
    expect(p1.heroId).toBe("shadow_ranger");
    expect(events.some((e) => e.type === "hit" && e.attackerId === "p1")).toBe(false);
  });

  it("executes Dash-Hold-D and Jump-Hold-D moves", () => {
    const wDash = makeWorld("iron_knight", "iron_knight");
    wDash.players[0].pos = { x: -3, y: 0, z: 0 };
    wDash.players[1].pos = { x: 4, y: 0, z: 0 };

    // Start dash, hold attack for >= 10 ticks
    stepMany(wDash, 13, (t) => ({
      p1: {
        seq: t,
        moveX: 1,
        moveZ: 0,
        buttons: t === 0 ? BTN_DASH : BTN_ATTACK,
      },
    }));
    expect(wDash.players[0].activeMoveId).toBe("ik_dash_hold_atk");

    const wJump = makeWorld("iron_knight", "iron_knight");
    wJump.players[0].pos = { x: -3, y: 0, z: 0 };
    wJump.players[1].pos = { x: 4, y: 0, z: 0 };

    // Jump, hold attack for >= 10 ticks
    stepMany(wJump, 13, (t) => ({
      p1: {
        seq: t,
        moveX: 0,
        moveZ: 0,
        buttons: t === 0 ? BTN_JUMP : BTN_ATTACK,
      },
    }));
    expect(wJump.players[0].activeMoveId).toBe("ik_jump_hold_atk");
  });

  it("triggers Wall-Bounce off corner pillars when knocked back fast", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];
    // Position p2 near corner pillar (+10.2, +10.2) flying diagonally into it
    p2.pos = { x: 8.6, y: 0.4, z: 8.6 };
    p2.vel = { x: 10, y: 2, z: 10 };
    p2.grounded = false;
    p2.state = "AIR_JUGGLE";
    p2.hitstunTimer = 30;
    p2.wallBouncedInCombo = false;

    const events = stepMany(world, 25, () => ({}));
    expect(events.some((e) => e.type === "wall_bounce")).toBe(true);
    expect(p2.wallBouncedInCombo).toBe(true);
    expect(p2.vel.x).toBeLessThan(0);
    expect(p2.vel.z).toBeLessThan(0);
  });

  it("Knight thrust stuns once, then knocks down without allowing a third stab", () => {
    const world = makeWorld("iron_knight", "titan_heavy");
    const [a,b] = world.players;
    const hit = () => applyAttackHit(world, a, a.id, b, getHero("iron_knight").holdAttack, a.pos, a.facing);
    hit();
    expect(b.state).toBe("FAINT");
    hit();
    expect(b.state).toBe("AIR_JUGGLE");
    stepMany(world, 40, () => ({}));
    expect(b.state).toBe("KNOCKDOWN");
    const hp = b.hp;
    hit();
    expect(b.hp).toBe(hp);
  });

  it("supports custom mixed gear loadouts across heroes", () => {
    const world = createInitialWorld({
      mode: "1v1",
      skipCountdown: true,
      players: [
        {
          id: "p1",
          name: "Mixer",
          team: 0,
          roster: ["iron_knight"],
          gearLoadouts: {
            iron_knight: {
              weapon: "seismic_hammer", // from titan_heavy
              trinket: "gale_barrage", // from shadow_ranger
            },
          },
        },
        { id: "p2", name: "Target", team: 1, roster: ["iron_knight"] },
      ],
    });
    const p1 = world.players[0];
    p1.pos = { x: -1.2, y: 0, z: 0 };
    world.players[1].pos = { x: 1.2, y: 0, z: 0 };

    expect(p1.equippedGear.weapon).toBe("seismic_hammer");
    expect(p1.equippedGear.trinket).toBe("gale_barrage");
    expect(p1.roster[0].defaultGear.weapon).toBe("seismic_hammer");

    // Cast mixed weapon skill (seismic_hammer)
    const events = stepMany(world, 40, (t) => ({
      p1: { seq: t, moveX: 0, moveZ: 0, buttons: t === 0 ? BTN_SKILL_W : 0 },
    }));
    expect(events.some((e) => e.type === "skill" && e.skillId === "seismic_hammer")).toBe(true);
    expect(events.some((e) => e.type === "hit" && e.attackerId === "p1")).toBe(true);
  });

  it("lands on elevated platforms cleanly", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p1 = world.players[0];
    p1.pos = { x: 0, y: 3.4, z: -7.8 };
    p1.vel = { x: 0, y: -2, z: 0 };
    p1.grounded = false;
    p1.state = "FALL";

    stepMany(world, 30, () => ({}));
    expect(p1.grounded).toBe(true);
    expect(p1.pos.y).toBe(2.0);
  });

  it("launches players upward from jump pads", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p1 = world.players[0];
    p1.pos = { x: -6.2, y: 0, z: 0 };
    p1.vel = { x: 0, y: 0, z: 0 };
    p1.grounded = true;

    const events = stepMany(world, 5, () => ({}));
    expect(events.some((e) => e.type === "jump_pad" && e.padId === "pad_west")).toBe(true);
    expect(p1.vel.y).toBeGreaterThan(10);
    expect(p1.grounded).toBe(false);
  });

  it("shatters breakable railings after repeated knockback impacts", () => {
    const world = makeWorld("iron_knight", "iron_knight");
    const p2 = world.players[1];

    // Impact 1 damages rail_east (45 -> 20 HP)
    p2.pos = { x: 9.6, y: 0.2, z: 0 };
    p2.vel = { x: 10, y: 0, z: 0 };
    p2.state = "AIR_JUGGLE";
    p2.hitstunTimer = 40;
    p2.wallBouncedInCombo = false;
    stepMany(world, 6, () => ({}));
    expect(world.railings.rail_east.broken).toBe(false);
    expect(world.railings.rail_east.hp).toBe(20);

    // Impact 2 shatters rail_east (20 -> 0 HP)
    p2.pos = { x: 9.6, y: 0.2, z: 0 };
    p2.vel = { x: 10, y: 0, z: 0 };
    p2.state = "AIR_JUGGLE";
    p2.hitstunTimer = 40;
    p2.wallBouncedInCombo = false;
    const events = stepMany(world, 8, () => ({}));
    expect(events.some((e) => e.type === "railing_break" && e.railingId === "rail_east")).toBe(true);
    expect(world.railings.rail_east.broken).toBe(true);
  });

  it("is strictly deterministic across identical input streams", () => {
    const w1 = makeWorld("iron_knight", "titan_heavy", "1v1");
    const w2 = cloneWorld(w1);

    for (let t = 0; t < 180; t++) {
      const inp = {
        p1: {
          seq: t,
          moveX: t < 30 ? 1 : -0.5,
          moveZ: t % 20 < 10 ? 0.4 : -0.4,
          buttons: t === 25 || t === 40 || t === 80 ? BTN_ATTACK : t === 55 ? BTN_JUMP : 0,
        },
        p2: {
          seq: t,
          moveX: -0.6,
          moveZ: 0,
          buttons: t > 60 && t < 90 ? BTN_GUARD : t === 110 ? BTN_ATTACK : 0,
        },
      };
      stepWorld(w1, inp);
      stepWorld(w2, inp);
    }

    expect(w1.players).toEqual(w2.players);
    expect(w1.projectiles).toEqual(w2.projectiles);
    expect(w1.matchTimer).toBe(w2.matchTimer);
  });

  it("supports CS_DEFENSE_CANCEL from normal combo startup/recovery into GUARD", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const p1 = world.players[0];

    // Start normal combo jab
    stepWorld(world, { p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_ATTACK } });
    expect(p1.state).toBe("ATTACK_COMBO");
    expect(p1.activeMoveId).not.toBeNull();

    // Press guard immediately during startup frame -> cancels cleanly into GUARD
    stepWorld(world, { p1: { seq: 2, moveX: 0, moveZ: 0, buttons: BTN_GUARD } });
    expect(p1.state).toBe("GUARD");
    expect(p1.activeMoveId).toBeNull();
  });

  it("only accepts attacks marked for downed targets, including new attacks after another landing", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const p1 = world.players[0];
    const p2 = world.players[1];
    const hero = getHero("iron_knight");

    p2.pos = { x: 1.5, y: 0, z: 0 };
    p2.grounded = true;
    p2.state = "KNOCKDOWN";
    p2.knockdownTimer = 30;
    const startHp = p2.hp;

    // Normal jab must whiff on downed target
    applyAttackHit(world, p1, p1.id, p2, hero.basicCombo[0], p1.pos, p1.facing);
    expect(p2.hp).toBe(startHp);
    expect(p2.state).toBe("KNOCKDOWN");

    // Knight thrust has no enable_down_attack. Mage jump fire does.
    applyAttackHit(world, p1, p1.id, p2, hero.holdAttack, p1.pos, p1.facing);
    expect(p2.hp).toBe(startHp);
    const downMove = getHero("fire_mage").jumpAttack;
    applyAttackHit(world, p1, p1.id, p2, downMove, p1.pos, p1.facing);
    expect(p2.hp).toBeLessThan(startHp);
    expect(p2.state).toBe("AIR_JUGGLE");

    // A distinct attack can connect again after the target lands.
    const afterOtgHp = p2.hp;
    p2.state = "KNOCKDOWN";
    p2.grounded = true;
    p2.knockdownTimer = 25;
    applyAttackHit(world, p1, p1.id, p2, downMove, p1.pos, p1.facing);
    expect(p2.hp).toBeLessThan(afterOtgHp);
    expect(p2.state).toBe("AIR_JUGGLE");
  });

  it("starts the mage assault on a double tap, without an extra D or an evade", () => {
    const world = makeWorld("fire_mage");
    const p = world.players[0];
    const attack = getHero("fire_mage").dashAttack;
    const origin = p.pos.x;
    stepWorld(world, { p1: { seq: 1, moveX: 1, moveZ: 0, buttons: BTN_DASH } });
    expect(p.state).toBe("DASH_ATTACK");
    expect(p.activeMoveId).toBe(attack.id);
    const events = stepMany(world, attack.startupFrames, t => ({
      p1: { seq: t+2, moveX: 1, moveZ: 0, buttons: t === 4 ? BTN_DASH : BTN_ATTACK },
    }));
    expect(events.some(e=>e.type === "hit" && e.moveId === attack.id)).toBe(true);
    expect(p.pos.x).toBeGreaterThan(origin);
    expect(p.invulnTimer).toBe(0);
  });

  it("supports early CS_DOWN_ROLLING tech getup from KNOCKDOWN", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const p1 = world.players[0];
    p1.state = "KNOCKDOWN";
    p1.grounded = true;
    p1.knockdownTimer = 15; // <= 60% of KNOCKDOWN_FRAMES

    stepWorld(world, { p1: { seq: 1, moveX: 1, moveZ: 0, buttons: BTN_JUMP } });
    expect(p1.state).toBe("GETUP_INVULN");
    expect(p1.invulnTimer).toBeGreaterThan(0);
    expect(p1.vel.x).toBeGreaterThan(0);
  });

  it("handles Prisoner capture, ally hit-to-rescue, and round win scoring", () => {
    const world = createInitialWorld({
      mode: "prisoner",
      skipCountdown: true,
      players: [
        { id: "a1", name: "Blue1", team: 0 },
        { id: "a2", name: "Blue2", team: 0 },
        { id: "b1", name: "Red1", team: 1 },
      ],
    });
    const [a1, a2, b1] = world.players;
    expect(world.matchTimer).toBe(10800); // 180s from catchmode.ini

    // Strip a1's gear & leave at 1 HP -> enemy hit captures a1 into PRISONER
    a1.equippedGear = { weapon: null, armor: null, helm: null, trinket: null };
    a1.hp = 1;
    a1.pos = { x: 0, y: 0, z: 0 };
    b1.pos = { x: 1.5, y: 0, z: 0 };
    applyAttackHit(world, b1, b1.id, a1, getHero("iron_knight").basicCombo[0], b1.pos, b1.facing);
    expect(a1.state).toBe("PRISONER");
    expect(a1.deaths).toBe(1);
    expect(b1.kills).toBe(1);
    expect(world.teamScores[1]).toBe(1);
    expect(world.roundWins[1]).toBe(0);
    expect(world.events.some((e) => e.type === "prisoner_captured")).toBe(true);

    // Unlock prisonerTimer and have ally a2 hit a1 to rescue
    a1.prisonerTimer = 0;
    a2.pos = { x: -1.1, y: 0, z: 0 };
    a2.facing = Math.PI / 2;
    stepWorld(world, { a2: { seq: 1, moveX: 1, moveZ: 0, buttons: BTN_ATTACK } });
    for (let t = 0; t < getHero(a2.heroId).basicCombo[0].startupFrames; t++) {
      stepWorld(world, {});
      if (a1.state === "GETUP_INVULN") break;
    }
    expect(a1.state).toBe("GETUP_INVULN");

    // Blue wins the round even though both teams made one capture.
    b1.equippedGear = { weapon: null, armor: null, helm: null, trinket: null };
    b1.hp = 1;
    b1.pos = { x: 4, y: 0, z: 0 };
    applyAttackHit(world, a2, a2.id, b1, getHero("iron_knight").basicCombo[0], a2.pos, a2.facing);
    expect(b1.state).toBe("PRISONER");
    stepWorld(world, {});
    expect(world.teamScores).toEqual({ 0: 1, 1: 1 });
    expect(world.roundWins).toEqual({ 0: 1, 1: 0 });
    expect(world.roundNumber).toBe(2);
  });

  it("requires three Prisoner round wins even when a team captures two players per round", () => {
    const world = createInitialWorld({
      mode: "prisoner", skipCountdown: true,
      players: [
        { id: "a", name: "Blue", team: 0 },
        { id: "b", name: "Red1", team: 1 },
        { id: "c", name: "Red2", team: 1 },
      ],
    });
    const [blue, ...red] = world.players;
    for (let round = 1; round <= 3; round++) {
      while (world.phase === "countdown") stepWorld(world, {});
      for (const target of red) {
        target.hp = 1;
        target.equippedGear = { weapon: null, armor: null, helm: null, trinket: null };
        applyAttackHit(world, blue, blue.id, target, getHero(blue.heroId).basicCombo[0], blue.pos, blue.facing);
        stepWorld(world, {});
      }
      expect(world.teamScores[0]).toBe(round * 2);
      expect(world.roundWins[0]).toBe(round);
      expect(world.phase).toBe(round === 3 ? "ended" : "countdown");
    }
    expect(world.winnerTeam).toBe(0);
    expect(blue.kills).toBe(6);
  });

  it("awards 10 per active hero KO in Fight and ends at 50", () => {
    const world = createInitialWorld({
      mode: "fight",
      skipCountdown: true,
      players: [
        { id: "p1", name: "Blue", team: 0 },
        { id: "p2", name: "Red", team: 1 },
      ],
    });
    expect(world.matchTimer).toBe(6000); // 100s from fightmode.ini
    const [p1, p2] = world.players;
    for (let ko = 1; ko <= 5; ko++) {
      p2.equippedGear = { weapon: null, armor: null, helm: null, trinket: null };
      p2.hp = 1;
      p2.invulnTimer = 0;
      applyAttackHit(world, p1, p1.id, p2, getHero("iron_knight").basicCombo[0], p1.pos, p1.facing);
      stepWorld(world, {});
      expect(world.teamScores[0]).toBe(ko * 10);
      expect(p2.heroId).toBe("iron_knight");
      expect(p2.roster.every(slot => slot.alive)).toBe(true);
      expect(world.phase).toBe(ko === 5 ? "ended" : "playing");
    }
    expect(world.winnerTeam).toBe(0);
  });

  it("allows double jump for kage_ninja (maxJumps=2) but not iron_knight", () => {
    const world = makeWorld("kage_ninja", "iron_knight", "training");
    const [ninja, knight] = world.players;

    // Ground jump -> 1 air jump remaining
    stepWorld(world, {
      p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_JUMP },
      p2: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_JUMP },
    });
    expect(ninja.jumpsRemaining).toBe(1);
    expect(knight.jumpsRemaining).toBe(0);

    // Wait until descending a bit then press JUMP again
    for (let t = 2; t <= 12; t++) {
      stepWorld(world, {});
    }
    const vyBeforeNinja = ninja.vel.y;
    const vyBeforeKnight = knight.vel.y;
    stepWorld(world, {
      p1: { seq: 13, moveX: 1, moveZ: 0, buttons: BTN_JUMP },
      p2: { seq: 13, moveX: 1, moveZ: 0, buttons: BTN_JUMP },
    });
    expect(ninja.vel.y).toBeGreaterThan(vyBeforeNinja);
    expect(ninja.vel.y).toBeGreaterThan(10);
    expect(ninja.jumpsRemaining).toBe(0);
    // Knight cannot double jump
    expect(knight.vel.y).toBeLessThanOrEqual(vyBeforeKnight);

    // Ninja cannot execute a 3rd jump in air
    for (let t = 14; t <= 18; t++) stepWorld(world, {});
    const vyBeforeThird = ninja.vel.y;
    stepWorld(world, {
      p1: { seq: 19, moveX: 0, moveZ: 0, buttons: BTN_JUMP },
    });
    expect(ninja.vel.y).toBeLessThanOrEqual(vyBeforeThird);
  });

  it("checks 105 active and 7 passive default gear skills across all 28 heroes", () => {
    expect(HERO_IDS).toHaveLength(28);
    expect(Object.keys(SKILLS)).toHaveLength(112);

    for (const heroId of HERO_IDS) {
      const world = makeWorld(heroId, "iron_knight", "training");
      const [p1, p2] = world.players;
      p1.pos = { x: 0, y: 0, z: 0 };
      p2.pos = { x: 1.8, y: 0, z: 0 };
      p1.facing = Math.PI / 2;

      // Try each of the 4 equipped skills
      for (const btn of [BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T]) {
        p1.state = "IDLE";
        p1.activeMoveId = null;
        p1.superBomb = undefined;
        p1.hitstopTimer = 0;
        p1.hitstunTimer = 0;
        p1.prevButtons = 0;
        p1.bufferedButtons = 0;
        p1.bufferTimer = 0;
        p1.grounded = true;
        p1.pos = { x: 0, y: 0, z: 0 };
        p1.vel = { x: 0, y: 0, z: 0 };
        p1.skillGauges = { weapon: 100, armor: 100, helm: 100, trinket: 100 };
        p2.pos = { x: 1.8, y: 0, z: 0 };
        p2.state = "IDLE";
        p2.hp = p2.maxHp;
        p2.hitstopTimer = 0;
        stepWorld(world, { p1: { seq: world.tick + 1, moveX: 0, moveZ: 0, buttons: btn } });
        const passive = (btn === BTN_SKILL_A && heroId === "crazy_miner") ||
          (btn === BTN_SKILL_H && heroId === "musketeer") || (btn === BTN_SKILL_T && heroId === "wild_tiger") ||
          (btn === BTN_SKILL_A && (heroId === "iron_knight" || heroId === "shadow_ranger")) ||
          (btn === BTN_SKILL_T && heroId === "viking") || (btn === BTN_SKILL_H && heroId === "taekwon");
        expect(p1.state).toBe(passive ? "IDLE" : "SKILL_CAST");
        expect(world.events.some(e => e.type === "skill")).toBe(!passive);
        for (let k = 0; k < 20; k++) {
          stepWorld(world, {});
        }
        expect(Number.isFinite(p1.pos.x)).toBe(true);
        expect(Number.isFinite(p1.pos.y)).toBe(true);
        expect(Number.isFinite(p1.pos.z)).toBe(true);
      }
    }

    // The scarf leaves its target standing and dizzy.
    const w2 = makeWorld("kage_ninja", "iron_knight", "training");
    const [nk, target] = w2.players;
    nk.pos = { x: 0, y: 0, z: 0 };
    target.pos = { x: 2.0, y: 0, z: 0 };
    applyAttackHit(w2, nk, nk.id, target, SKILLS.scarf_snare.move, nk.pos, Math.PI / 2);
    expect(target.state).toBe("FAINT");
  });

  it("applies .cms-grounded per-arena bounds, tiers, and breakable railings", () => {
    // 1. Colosseum: x=14m is solidly on floor (whereas Sky Platform drops out)
    const colo = createInitialWorld({
      mode: "training",
      arenaId: "colosseum01",
      skipCountdown: true,
      players: [{ id: "p1", name: "Blue", team: 0, roster: ["iron_knight"] }],
    });
    const sky = createInitialWorld({
      mode: "training",
      arenaId: "sky_platform",
      skipCountdown: true,
      players: [{ id: "p1", name: "Blue", team: 0, roster: ["iron_knight"] }],
    });
    colo.players[0].pos = { x: 14, y: 0, z: 0 };
    sky.players[0].pos = { x: 14, y: 0, z: 0 };
    for (let t = 0; t < 15; t++) {
      stepWorld(colo, {});
      stepWorld(sky, {});
    }
    expect(colo.players[0].grounded).toBe(true);
    expect(colo.players[0].pos.y).toBe(0);
    expect(sky.players[0].grounded).toBe(false);
    expect(sky.players[0].pos.y).toBeLessThan(0);

    // 2. Cube Agora: landing on upper terrace near the north pad
    const cube = createInitialWorld({
      mode: "training",
      arenaId: "cube_agora",
      skipCountdown: true,
      players: [{ id: "p1", name: "Blue", team: 0, roster: ["iron_knight"] }],
    });
    cube.players[0].pos = { x: 1, y: 2.9, z: -8 };
    cube.players[0].vel = { x: 0, y: -2.0, z: 0 };
    cube.players[0].grounded = false;
    for (let t = 0; t < 20; t++) stepWorld(cube, {});
    expect(cube.players[0].grounded).toBe(true);
    expect(cube.players[0].pos.y).toBeCloseTo(2.52, 2);

    // 3. Coal Mine: breakable railing at z=-7.7m shatters on heavy knockback
    const mine = createInitialWorld({
      mode: "training",
      arenaId: "coalmine01",
      skipCountdown: true,
      players: [{ id: "p1", name: "Blue", team: 0, roster: ["iron_knight"] }],
    });
    expect(getArena("coalmine01").railings.some((r) => r.id === "mine_rail_n")).toBe(true);
    const r = mine.railings["mine_rail_n"];
    r.hp = 20;
    const mp = mine.players[0];
    mp.pos = { x: 5, y: 0, z: -7.2 };
    mp.vel = { x: 0, y: 0, z: -12 };
    mp.state = "HITSTUN";
    mp.hitstunTimer = 20;
    stepWorld(mine, {});
    expect(mine.railings["mine_rail_n"].broken).toBe(true);
    expect(mine.events.some((e) => e.type === "railing_break")).toBe(true);
  });

  it("allows casting skills directly from GUARD (SD / R while holding S)", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const p1 = world.players[0];
    stepWorld(world, { p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_GUARD } });
    expect(p1.state).toBe("GUARD");
    stepWorld(world, {
      p1: { seq: 2, moveX: 0, moveZ: 0, buttons: BTN_GUARD | BTN_SKILL_W },
    });
    expect(p1.state).toBe("SKILL_CAST");
    expect(p1.activeSkillSlot).toBe("weapon");
  });

  it("allows finger-roll AS/AD/ASD chord grace window from early JUMP for ground-only skills", () => {
    const world = makeWorld("shadow_ranger", "iron_knight", "training");
    const p1 = world.players[0];
    // Press A (jump), then 2 frames later complete SD (Multi Shot is ground-only)
    stepWorld(world, { p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_JUMP } });
    expect(p1.highJumpReady).toBe(1);
    stepWorld(world, { p1: { seq: 2, moveX: 0, moveZ: 0, buttons: 0 } });
    expect(p1.state).toBe("JUMP");
    stepWorld(world, { p1: { seq: 3, moveX: 0, moveZ: 0, buttons: BTN_SKILL_W } });
    expect(p1.state).toBe("SKILL_CAST");
    expect(p1.activeSkillSlot).toBe("weapon");
    expect(p1.grounded).toBe(true);
  });

  it("cancels early ATTACK_COMBO startup into skill on finger-roll D -> S", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const p1 = world.players[0];
    stepWorld(world, { p1: { seq: 1, moveX: 0, moveZ: 0, buttons: BTN_ATTACK } });
    expect(p1.state).toBe("ATTACK_COMBO");
    stepWorld(world, { p1: { seq: 2, moveX: 0, moveZ: 0, buttons: BTN_SKILL_W } });
    expect(p1.state).toBe("SKILL_CAST");
    expect(p1.activeSkillSlot).toBe("weapon");
  });

  it("attack bot chains combo hits and casts ready skills deterministically", () => {
    const world = makeWorld("iron_knight", "iron_knight", "training");
    const [p1, bot] = world.players;
    bot.isDummy = true;
    bot.dummyBehavior = "attack";
    p1.pos = { x: 0, y: 0, z: 0 };
    bot.pos = { x: 1.5, y: 0, z: 0 };
    bot.facing = -Math.PI / 2;

    let sawSkill = false;
    let maxComboIdx = 0;
    for (let t = 1; t <= 160; t++) {
      p1.hp = p1.maxHp; // keep target alive
      stepWorld(world, {});
      if (bot.state === "SKILL_CAST") sawSkill = true;
      if (bot.state === "ATTACK_COMBO") maxComboIdx = Math.max(maxComboIdx, bot.comboIndex);
    }
    expect(sawSkill || maxComboIdx >= 1).toBe(true);
  });

  it("bounces dropped gear onto elevated platforms instead of falling through", () => {
    const world = createInitialWorld({
      mode: "training",
      arenaId: "sky_platform",
      skipCountdown: true,
      players: [{ id: "p1", name: "Blue", team: 0, roster: ["iron_knight"] }],
    });
    // sky_platform has plat_north at x=0, z=-7.8, topY=2.0
    world.droppedGears.push({
      id: 99,
      slot: "helm",
      skillId: "sky_breaker",
      color: "#818cf8",
      pos: { x: 0, y: 2.6, z: -7.8 },
      vel: { x: 0, y: -3.0, z: 0 },
      ownerId: "p1",
      pickupLockTimer: 60,
      despawnTimer: 600,
    });
    for (let t = 0; t < 45; t++) stepWorld(world, {});
    expect(world.droppedGears[0].pos.y).toBeGreaterThanOrEqual(2.34);
  });
});
