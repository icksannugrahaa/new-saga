import { describe, expect, it } from "vitest";
import {
  ARENAS, LS_COMMON, TICK_RATE, locomotionRate, BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SKILL_W, BTN_SWAP_NEXT, HERO_IDS, EXPANSION_IDS, STARTER_HERO_IDS, swapButton, SWAP_BUTTONS,
  applyAttackHit, applyDropOut, cloneWorld, completeRoster, createInitialWorld, floorAt, getArena, getHero,
  getSkill, setTrainingDummyHero, setTrainingUnlimited, stepWorld, type WorldState,
} from "../../index.js";

function duel(arenaId = "colosseum01", mode: "training" | "fight" = "training") {
  return createInitialWorld({
    arenaId, mode, skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0 },
      { id: "b", name: "B", team: 1, isDummy: true },
    ],
  });
}

function advance(world: WorldState, ticks: number, buttons = 0, moveX = 0, moveZ = 0) {
  for (let i = 0; i < ticks; i++) {
    stepWorld(world, { a: { seq: world.tick + 1, moveX, moveZ, buttons } });
  }
}

describe("Hero roster", () => {
  it("fills old profiles without duplicates or changing the lead", () => {
    expect(completeRoster(["wild_boxer", "fire_mage", "wild_boxer", "invalid"])).toEqual([
      "wild_boxer", "fire_mage", "iron_knight", "shadow_ranger", "titan_heavy", "kage_ninja", "viking", "taekwon", ...EXPANSION_IDS,
    ]);
  });

  it("switches through all slots, preserves HP and allows returning to a KO hero via Tab", () => {
    const world = duel();
    const p = world.players[0];
    p.hp = 65;
    for (const index of [...HERO_IDS.keys()].slice(1).concat(0)) {
      advance(world, 1, swapButton(index));
      advance(world, 45);
      expect(p.heroId).toBe(HERO_IDS[index]);
      expect(p.hp).toBe(index === 0 ? 65 : p.maxHp);
    }
    advance(world, 1, BTN_SWAP_NEXT);
    advance(world, 45);
    const lives = p.lives;
    for (let i = 0; i < 3; i++) {
      p.hp = 1;
      applyDropOut(world, p);
      advance(world, 60);
      expect(p.activeHeroIndex).toBe(1);
      expect(p.hp).toBe(p.maxHp);
    }
    expect(p.lives).toBe(lives);
    expect(world.teamScores).toEqual({ 0: 0, 1: 0 });
    advance(world, 1, SWAP_BUTTONS[0]);
    advance(world, 45);
    expect(p.hp).toBe(65);
    advance(world, 1, BTN_SWAP_NEXT);
    advance(world, 20);
    expect(p.activeHeroIndex).toBe(1);
  });

  it.each(HERO_IDS)("%s accelerates along the input direction with the client movement curve", id => {
    const world = createInitialWorld({
      mode: "training", arenaId: "colosseum01", skipCountdown: true,
      players: [{ id: "a", name: "A", team: 0, roster: [id] }],
    });
    const p = world.players[0], hero = getHero(id);
    p.pos = { x: 0, y: 0, z: 0 };
    const rate = hero.moveSpeed / (LS_COMMON.speed * (1 + LS_COMMON.moveSpeedWidth / 2));
    const step = LS_COMMON.accel / TICK_RATE;
    advance(world, 1, 0, 1, 1);
    expect(locomotionRate(p)).toBeCloseTo(rate);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeCloseTo(step);
    advance(world, 5, 0, 1, 1);
    expect(Math.hypot(p.pos.x, p.pos.z)).toBeCloseTo(0.5 * LS_COMMON.accel * (5 / TICK_RATE) ** 2, 6);
    advance(world, 1, 0, -1);
    expect(p.vel.x).toBeCloseTo(-7 * step);
    expect(p.vel.z).toBe(0);
    advance(world, 15, 0, -1);
    expect(p.vel.x).toBeCloseTo(-hero.moveSpeed);
    expect(locomotionRate(p)).toBeCloseTo(rate);
    const coast = cloneWorld(world);
    const fighter = coast.players[0];
    advance(coast, 1);
    const releaseX = fighter.pos.x;
    expect(fighter.state).toBe("IDLE");
    expect(fighter.vel.x).toBeCloseTo(-hero.moveSpeed + LS_COMMON.mapFriction / TICK_RATE);
    advance(coast, 6);
    const dt = 6 / TICK_RATE;
    expect(releaseX - fighter.pos.x).toBeCloseTo(hero.moveSpeed * dt - 0.5 * LS_COMMON.mapFriction * dt ** 2, 6);
    advance(coast, 24);
    expect(fighter.vel.x).toBeCloseTo(0);
    advance(world, 1, BTN_DASH, -1);
    if (p.state === "SPRINT") {
      expect(p.vel.x).toBeCloseTo(-hero.moveSpeed - step);
      expect(locomotionRate(p)).toBeCloseTo(rate * hero.dashSpeed / hero.moveSpeed);
      advance(world, 10, 0, -1);
      expect(p.vel.x).toBeCloseTo(-hero.dashSpeed);
    }
  });

  it.each(STARTER_HERO_IDS.filter(id => id !== "fire_mage"))("%s can reverse, run or roll into guard and start a tap within 300ms", id => {
    const world = createInitialWorld({
      mode: "training", arenaId: "colosseum01",
      players: [{ id: "a", name: "A", team: 0, roster: [id] }],
    });
    const p = world.players[0], hero = getHero(id);
    advance(world, 15, 0, 1);
    expect(p.vel.x).toBeCloseTo(hero.moveSpeed);
    advance(world, 4, 0, -1);
    expect(p.vel.x).toBeLessThan(0);
    advance(world, 1, BTN_DASH, 1);
    advance(world, 3, 0, 1);
    if (id === "shadow_ranger") {
      expect(p.vel.x).toBeCloseTo(20 * (1 - 4 / 60) ** 3);
      advance(world, 23, BTN_GUARD);
      expect(p.state).toBe("DASH");
    } else {
      advance(world, 1, 0, 1);
      expect(p.vel.x).toBeCloseTo(hero.dashSpeed);
    }
    advance(world, 1, BTN_GUARD);
    expect(p.state).toBe("GUARD");
    advance(world, 5);
    advance(world, 1, BTN_ATTACK);
    expect(p.activeMoveId).toBe(hero.basicCombo[0].id);
    expect(hero.basicCombo[0].startupFrames).toBeLessThanOrEqual(18);
  });
});

describe("Battle respawns", () => {
  it("only scores after gear is gone and restores the defeated hero for manual swaps", () => {
    const world = createInitialWorld({
      mode: "1v1", skipCountdown: true,
      players: [{ id: "a", name: "A", team: 0 }, { id: "b", name: "B", team: 1 }],
    });
    const [p, attacker] = world.players;
    p.hp = 54;
    advance(world, 1, SWAP_BUTTONS[3]);
    advance(world, 45);
    p.hp = 1;
    p.skillGauges.weapon = 0;
    const hit = () => applyAttackHit(world, attacker, attacker.id, p,
      getHero(attacker.heroId).basicCombo[0], attacker.pos, attacker.facing);
    for (let i = 0; i < 4; i++) {
      hit();
      expect(world.teamScores[1]).toBe(0);
    }
    expect(world.droppedGears).toHaveLength(4);
    const lives = p.lives;
    hit();
    hit(); // An overlapping hit during spawn protection cannot score twice.
    expect(world.teamScores[1]).toBe(1);
    expect(p.lives).toBe(lives - 1);
    expect(p.deaths).toBe(1);
    expect(attacker.kills).toBe(1);
    expect(p.heroId).toBe("fire_mage");
    expect(p.hp).toBe(p.maxHp);
    expect(p.equippedGear).toEqual(p.roster[3].defaultGear);
    expect(p.skillGauges.weapon).toBe(100);
    expect(p.hitstopTimer).toBe(0);
    advance(world, 90);
    advance(world, 1, SWAP_BUTTONS[0]);
    advance(world, 45);
    expect(p.hp).toBe(54);
    advance(world, 1, SWAP_BUTTONS[3]);
    advance(world, 45);
    expect(p.heroId).toBe("fire_mage");
    expect(p.hp).toBe(p.maxHp);
  });

  it("counts a 2v2 ring-out once, respawns at the correct spot and prioritizes KO score at timeout", () => {
    const world = createInitialWorld({
      mode: "2v2", skipCountdown: true,
      players: [
        { id: "a", name: "A", team: 0 }, { id: "b", name: "B", team: 0 },
        { id: "c", name: "C", team: 1 }, { id: "d", name: "D", team: 1 },
      ],
    });
    const [a, b, c, d] = world.players;
    const spawn = { ...b.pos };
    b.pos.x = 60;
    b.hp = c.hp = d.hp = 1;
    applyDropOut(world, b);
    expect(b.pos).toEqual(spawn);
    expect(b.lives).toBe(a.lives - 1);
    expect(c.kills + d.kills).toBe(0);
    world.matchTimer = 1;
    stepWorld(world, {});
    expect(world.teamScores).toEqual({ 0: 0, 1: 1 });
    expect(world.winnerTeam).toBe(1);
  });
});

describe("Training dummy selection", () => {
  it("replaces only the dummy and keeps the setup for each hero", () => {
    const world = duel();
    const [player, dummy] = world.players;
    dummy.dummyBehavior = "guard";
    dummy.pos.x = 1;
    player.hp = 63;
    setTrainingUnlimited(world, player.id, true);
    const before = structuredClone(player);
    for (const heroId of [...HERO_IDS.slice(1), HERO_IDS[0]]) {
      expect(setTrainingDummyHero(world, heroId)).toBe(true);
      const next = world.players[1];
      expect(next).toMatchObject({
        id: dummy.id, isDummy: true, heroId, dummyBehavior: "guard",
        pos: dummy.pos, facing: dummy.facing, hp: getHero(heroId).maxHp,
      });
      expect(next.equippedGear).toEqual(next.roster[0].defaultGear);
      expect(next.roster).toHaveLength(1);
      expect(setTrainingDummyHero(world, heroId)).toBe(false);
      expect(world.players[0]).toEqual(before);
      expect(world.unlimitedSkillsFor).toBe(player.id);
    }
  });

  it("does not replace a battle bot", () => {
    const world = duel("colosseum01", "fight");
    const bot = world.players[1];
    expect(setTrainingDummyHero(world, "viking")).toBe(false);
    expect(world.players[1]).toBe(bot);
  });
});

describe("Sandbox skill gauge", () => {
  it("refills the entire roster, preserves cast time and restores normal cost on toggle off", () => {
    const world = duel();
    const [p, bot] = world.players;
    p.skillGauges.weapon = bot.skillGauges.weapon = 0;
    for (const slot of p.roster) slot.skillGauges.weapon = 0;
    setTrainingUnlimited(world, "a", true);
    expect(cloneWorld(world).unlimitedSkillsFor).toBe("a");
    expect(bot.skillGauges.weapon).toBe(0);
    expect(p.roster.every(slot => slot.skillGauges.weapon === 100)).toBe(true);
    for (let i = 0; i < 2; i++) {
      advance(world, 1, BTN_SKILL_W);
      expect(p.state).toBe("SKILL_CAST");
      expect(p.skillGauges.weapon).toBe(100);
      expect(p.skillCooldowns.weapon).toBe(0);
      advance(world, 120);
    }
    setTrainingUnlimited(world, "a", false);
    advance(world, 1, BTN_SKILL_W);
    expect(p.skillGauges.weapon).toBeLessThan(100);
  });

  it.each(HERO_IDS)("%s keeps all active skills ready without activating passive gear", id => {
    const buttons = { weapon: BTN_SKILL_W, armor: BTN_SKILL_A, helm: BTN_SKILL_H, trinket: BTN_SKILL_T };
    for (const slot of Object.keys(buttons) as Array<keyof typeof buttons>) {
      const w = createInitialWorld({
        mode: "training", arenaId: "colosseum01",
        players: [{ id: "a", name: "A", team: 0, roster: [id] }],
      });
      const p = w.players[0];
      const skill = getSkill(getHero(id).defaultSkills[slot]);
      setTrainingUnlimited(w, p.id, true);
      for (let i = 0; i < 2; i++) {
        p.pos = { x: 0, y: 0, z: 0 };
        p.facing = Math.PI / 2;
        advance(w, 1, buttons[slot]);
        expect(p.state, skill.source).toBe(skill.passive ? "IDLE" : "SKILL_CAST");
        expect(p.skillGauges[slot]).toBe(100);
        if (skill.teleport === "forward") {
          advance(w, (skill.move.preFrames ?? 0) + 1);
          advance(w, 1, BTN_ATTACK);
        }
        if (skill.source === "SUPERBOMB") {
          advance(w, 30);
          expect(p.superBomb).toBe(true);
          advance(w, 1, BTN_ATTACK);
        }
        // Allow upward boosts to land before testing a second grounded cast.
        advance(w, 120 + skill.move.startupFrames + skill.move.activeFrames + skill.move.recoveryFrames);
        expect(p.state, skill.source).toBe("IDLE");
      }
    }
  });

  it("excludes bots and competitive matches", () => {
    const world = duel("colosseum01", "fight");
    setTrainingUnlimited(world, "a", true);
    expect(world.unlimitedSkillsFor).toBeUndefined();
    advance(world, 1, BTN_SKILL_W);
    expect(world.players[0].skillGauges.weapon).toBeLessThan(100);
    const training = duel();
    setTrainingUnlimited(training, "b", true);
    expect(training.unlimitedSkillsFor).toBeUndefined();
  });
});

describe("Playable terrain", () => {
  it.each(Object.values(ARENAS))("$name has support under each spawn and prop", arena => {
    for (const pos of [...arena.teamSpawns[0], ...arena.teamSpawns[1]]) {
      expect(floorAt(arena, pos.x, pos.z)).toBe(pos.y);
    }
    for (const pos of [...arena.jumpPads, ...arena.railings]) {
      expect(floorAt(arena, pos.x, pos.z)).not.toBeNull();
    }
  });

  it.each([["cube_agora", 5, 4], ["coalmine01", 14, 0], ["colosseum01", 14, -14]] as const)(
    "%s drops a fighter through a gap inside the bounds and respawns safely", (id, x, z) => {
      const world = duel(id);
      const p = world.players[0];
      expect(floorAt(getArena(id), x, z)).toBeNull();
      p.pos = { x, y: 0, z };
      advance(world, 60);
      expect(p.state).toBe("DROP_OUT");
      advance(world, 160);
      expect(p.grounded).toBe(true);
      expect(p.pos.y).toBe(floorAt(getArena(id), p.pos.x, p.pos.z));
    }
  );

  it("runs up the Gold Mine slope without airborne frames", () => {
    const w = duel("coalmine01"), p = w.players[0];
    p.pos = { x: 0, y: floorAt(getArena(w.arenaId), 0, 0)!, z: 0 };
    expect(p.pos.y).toBeLessThan(-0.8);
    for (let i = 0; i < 48; i++) {
      advance(w, 1, 0, 0, 1);
      expect(p.grounded).toBe(true);
    }
    expect(p.pos.y).toBe(0);
  });

  it("blocks walking into an upper cube and lets a bot jump a short gap", () => {
    const w = duel("cube_agora"), [p, bot] = w.players;
    p.pos = { x: 0, y: -1.26, z: 5 };
    advance(w, 30, 0, 0, -1);
    expect(p.pos.z).toBeGreaterThan(3.5);
    expect(p.grounded).toBe(true);
    p.pos = { x: 3, y: -1.26, z: 9 };
    bot.pos = { x: 3, y: 0, z: 4.4 };
    bot.dummyBehavior = "attack";
    advance(w, 1);
    expect(bot.state).toBe("JUMP");
  });

  it("launches from a lower pad once and allows walking off after landing", () => {
    const w = duel("cube_agora"), p = w.players[0];
    p.pos = { x: -9.5, y: -1.26, z: 4.5 };
    advance(w, 1);
    expect(p.vel.y).toBeGreaterThan(10);
    advance(w, 125);
    expect(p.grounded).toBe(true);
    expect(p.pos.y).toBeCloseTo(-1.26, 2);
  });
});
