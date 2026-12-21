import { describe, expect, it } from "vitest";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T,
  EXPANSION_IDS, GEAR_SLOTS, LS_HEROES, createInitialWorld, fighterJumpCount, getHero, getSkill,
  magazine, cloneWorld, isMoveHitboxActive, resolveMeleeHitsAndSpawns, stepWorld, type HeroId, type WorldState,
} from "../../index.js";

function duel(id: HeroId, range = 1.8, opponent: HeroId = "iron_knight") {
  const world = createInitialWorld({
    mode: "training", arenaId: "colosseum01", skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0, roster: [id] },
      { id: "b", name: "B", team: 1, roster: [opponent] },
    ],
  });
  const [a, b] = world.players;
  a.pos = { x: 0, y: 0, z: 0 };
  b.pos = { x: range, y: 0, z: 0 };
  a.facing = Math.PI / 2;
  b.facing = -Math.PI / 2;
  return world;
}

function run(world: WorldState, ticks: number, buttons = 0) {
  let hits = 0;
  for (let i = 0; i < ticks; i++) {
    stepWorld(world, { a: { seq: world.tick + 1, moveX: 0, moveZ: 0, buttons } });
    hits += world.events.filter(e => e.type === "hit").length;
  }
  return hits;
}

describe("Additional client weapons and gear", () => {
  it.each(EXPANSION_IDS)("%s uses its own movement and tap combo", id => {
    const world = duel(id);
    const data = LS_HEROES[id];
    expect(getHero(id).basicCombo).toHaveLength(data.maxCombo);
    expect(getHero(id).basicCombo.every(move => !move.canHitGrounded)).toBe(true);
    run(world, 1, BTN_DASH);
    const state = data.dashType === "ROLLING_AIM" ? "DASH" :
      data.dashType.endsWith("ASSAULT_DASH") ? "DASH_ATTACK" : "SPRINT";
    expect(world.players[0].state).toBe(state);
    run(world, 100);
    expect(world.players[0].state).toBe("IDLE");
  });

  it.each(EXPANSION_IDS)("%s can land every offensive skill and charged attack", id => {
    const hero = getHero(id);
    const skills = GEAR_SLOTS.map(slot => getSkill(hero.defaultSkills[slot]));
    const buttons = [BTN_SKILL_W, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_ATTACK];
    for (const [index, button] of buttons.entries()) {
      const move = skills[index]?.move ?? hero.holdAttack;
      if (!move.activeFrames || (button === BTN_ATTACK && move.groundTarget)) continue;
      const connected = [1.3, 1.8, 3, 4.5].some(range => {
        const world = duel(id, range);
        let hits = run(world, button === BTN_ATTACK ? 25 : 1, button);
        if (id === "captain_hook" && (button === BTN_ATTACK || button === BTN_SKILL_A)) {
          run(world, 25);
          expect(world.nextProjectileId).toBe(1);
          if (button === BTN_SKILL_A) expect(world.players[0].superBomb).toBe(true);
          else expect(world.players[0].bombTicks).toBeGreaterThan(0);
          run(world, 1, BTN_ATTACK);
        }
        hits += run(world, 400);
        expect(world.players[0].state, move.id).toBe("IDLE");
        return hits > 0;
      });
      expect(connected, move.id).toBe(true);
    }
  });

  it.each(EXPANSION_IDS.filter(id => LS_HEROES[id].jumpType === "AIM_JUMP"))(
    "%s releases one aerial volley and lands even when aim is held", id => {
      const w = duel(id, 3);
      run(w, 1, BTN_JUMP);
      run(w, 5);
      run(w, 6, BTN_ATTACK);
      expect(w.players[0].state).toBe("HOLD_CHARGE");
      run(w, 90);
      expect(w.nextProjectileId - 1).toBe(id === "infantryman" ? 3 : 1);
      expect(w.players[0].grounded).toBe(true);
      const held = duel(id);
      run(held, 1, BTN_JUMP);
      run(held, 100, BTN_ATTACK);
      expect(held.players[0].grounded).toBe(true);
      expect(held.nextProjectileId).toBe(1);
    }
  );

  it("heals nearby allies without hitting enemies", () => {
    const w = duel("cyber_medic");
    const [medic, ally] = w.players;
    ally.team = medic.team;
    medic.hp = ally.hp = 80;
    expect(run(w, 1, BTN_SKILL_W) + run(w, 70)).toBe(0);
    expect(medic.hp).toBeGreaterThan(80);
    expect(ally.hp).toBeGreaterThan(80);
    run(w, 900);
    expect(medic.hp).toBe(89);
    expect(ally.hp).toBe(125);
  });

  it("alternates pistols for one magazine and stops until the next press", () => {
    const w = duel("mafia_boss", 10);
    run(w, 200, BTN_ATTACK);
    expect(w.nextProjectileId - 1).toBe(8);
    expect(w.players[0].state).toBe("IDLE");
  });

  it("checks mine immunity and knockdown recovery on the actual gear", () => {
    const w = duel("crazy_miner", 1.8, "crazy_miner");
    run(w, 1, BTN_SKILL_W);
    expect(run(w, 90)).toBe(0);
    const tigerWorld = duel("wild_tiger");
    const tiger = tigerWorld.players[0];
    expect(fighterJumpCount(tiger)).toBe(2);
    tiger.state = "KNOCKDOWN";
    tiger.knockdownTimer = 60;
    run(tigerWorld, 1, BTN_JUMP);
    expect(tiger.state).toBe("JUMP");
    expect(tiger.vel.y).toBeGreaterThan(0);
    tiger.equippedGear.trinket = null;
    expect(fighterJumpCount(tiger)).toBe(2);
  });
});

describe("Individual mercenary actions from the client tracks", () => {
  it("arms Hook once and consumes the armed bomb on an aerial D or timeout", () => {
    const w = duel("captain_hook", 5);
    run(w, 45, BTN_ATTACK);
    const p = w.players[0];
    const expired = cloneWorld(w);
    expired.players[0].bombTicks = 1;
    run(expired, 1);
    expect(expired.players[0].hp).toBeLessThan(p.hp);
    run(w, 1, BTN_JUMP);
    run(w, 5);
    run(w, 12, BTN_ATTACK);
    expect(p.activeMoveId).toBe("captain_hook_jump_hold");
    expect(p.bombTicks).toBeUndefined();
    expect(w.nextProjectileId).toBe(2);
  });

  it.each(["western_gunman", "infantryman", "musketeer", "treasure_hunter"] as const)(
    "%s spends ammo on the shot marker, then reloads during guard", id => {
      const w = duel(id, 6);
      const p = w.players[0], data = LS_HEROES[id];
      run(w, 30, BTN_ATTACK);
      expect(magazine(p)?.value).toBe(data.magazine);
      run(w, 60);
      expect(magazine(p)?.value).toBe(data.magazine - (id === "infantryman" ? 3 : 1));
      run(w, Math.ceil(data.reloadMs * 0.06) + 2, BTN_GUARD);
      expect(magazine(p)?.value).toBe(data.magazine);
    });

  it("Mafia Boss chains aerial shots, lands, then refills with Fast Reload", () => {
    const w = duel("mafia_boss", 6);
    const p = w.players[0];
    run(w, 1, BTN_JUMP);
    run(w, 7);
    run(w, 105, BTN_ATTACK);
    expect(p.state).toBe("IDLE");
    const shots = w.nextProjectileId - 1;
    expect(shots).toBeGreaterThan(1);
    expect(magazine(p)?.value).toBe(8 - shots);
    run(w, 1, BTN_SKILL_W);
    run(w, 40);
    expect(magazine(p)?.value).toBe(8);
  });

  it("Space Trooper spends laser charge and recovers it without guarding", () => {
    const w = duel("space_trooper", 5);
    run(w, 20, BTN_ATTACK);
    run(w, 1);
    run(w, getHero("space_trooper").holdAttack.startupFrames);
    expect(magazine(w.players[0])?.value).toBe(1000);
    run(w, 92);
    expect(magazine(w.players[0])?.value).toBe(2500);
  });

  it("Cleansing drains enemy gauges without draining an ally", () => {
    const w = duel("cyber_medic", 1.5);
    const enemy = w.players[1];
    run(w, 1, BTN_SKILL_H);
    run(w, 60);
    expect(enemy.state).toBe("FAINT");
    expect(Object.values(enemy.skillGauges)).toEqual([50, 50, 50, 50]);
    expect(w.players[0].skillGauges.weapon).toBe(100);
  });

  it("Crazy Miner replaces the oldest of six armed mines", () => {
    const w = duel("crazy_miner", 9);
    for (let i = 0; i < 7; i++) {
      run(w, 20, BTN_ATTACK);
      run(w, 60);
    }
    expect(w.projectiles.map(p => p.id)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it("Blizzard sends shards from above and freezes on contact", () => {
    const w = duel("ice_mage", 4);
    run(w, 1, BTN_SKILL_W);
    run(w, 22);
    expect(w.projectiles[0].vel.y).toBe(-25);
    expect(w.players[1].hp).toBe(w.players[1].maxHp);
    run(w, 18);
    expect(w.players[1].state).toBe("FAINT");
    run(w, 260);
    expect(w.nextProjectileId - 1).toBe(40);
  });

  it("Infantryman deploys a stationary barrier instead of a defense buff", () => {
    const w = duel("infantryman", 5, "western_gunman");
    run(w, 1, BTN_SKILL_T);
    run(w, 70);
    expect(w.projectiles[0]).toMatchObject({ structure: "Barricade", durability: 200 });
    for (let i = 0; i < 85; i++)
      stepWorld(w, { b: { seq: w.tick + 1, moveX: 0, moveZ: 0, buttons: i < 18 ? BTN_ATTACK : 0 } });
    expect(w.projectiles[0].durability).toBeLessThan(200);
    expect(w.players[0].hp).toBe(w.players[0].maxHp);
  });

  it("Musketeer's cannon fires at 1.5 s intervals and expires", () => {
    const w = duel("musketeer", 6);
    run(w, 1, BTN_SKILL_A);
    run(w, 3);
    expect(w.projectiles[0].structure).toBe("Canon");
    for (const id of [2, 3, 4]) {
      run(w, 90);
      expect(w.nextProjectileId).toBe(id + 1);
    }
    run(w, 92);
    expect(w.projectiles.some(p => p.structure)).toBe(false);
  });

  it.each(["shadow_assassin", "justice_defender"] as const)("%s has distinct partial and full releases", id => {
    const partial = duel(id);
    run(partial, 12, BTN_ATTACK);
    run(partial, 1);
    expect(partial.players[0].activeMoveId).toBe(id + "_release");
    const full = duel(id);
    run(full, 25, BTN_ATTACK);
    expect(full.players[0].activeMoveId).toBe(id + "_release_max");
    run(full, 35);
    if (id === "shadow_assassin") expect(full.players[1].buffs.venom).toBeGreaterThan(0);
    else expect(full.projectiles[0].vel.x).toBeLessThan(0);
  });

  it("Guan Yu branches into a different jump attack after 150 ms", () => {
    const w = duel("guan_yu");
    run(w, 1, BTN_JUMP);
    run(w, 7);
    run(w, 8, BTN_ATTACK);
    expect(w.players[0].activeMoveId).toBe("guan_yu_atk_jump");
    run(w, 1, BTN_ATTACK);
    expect(w.players[0].activeMoveId).toBe("guan_yu_jump_hold");
  });

  it("Dark Shaman exchanges 20 HP for gauge and the doll stuns again", () => {
    const w = duel("dark_shaman", 1.4);
    const p = w.players[0];
    p.skillGauges.weapon = 0;
    run(w, 1, BTN_SKILL_H);
    run(w, 55);
    expect(p.hp).toBe(p.maxHp - 20);
    expect(p.skillGauges.weapon).toBeGreaterThan(10);
    run(w, 1, BTN_SKILL_T);
    run(w, 130);
    expect(w.players[1].state).toBe("IDLE");
    run(w, 225);
    expect(w.players[1].state).toBe("FAINT");
  });

  it("Smile Joker can jump four times while minimized", () => {
    const w = duel("smile_joker", 6);
    run(w, 1, BTN_SKILL_A);
    run(w, 110);
    for (let i = 0; i < 4; i++) {
      run(w, 1, BTN_JUMP);
      expect(w.players[0].jumpsRemaining).toBe(3 - i);
      run(w, 6);
    }
  });

  it("Treasure Hunter throws an incendiary projectile", () => {
    const w = duel("treasure_hunter", 4);
    run(w, 1, BTN_SKILL_A);
    run(w, 15);
    expect(w.projectiles[0].vel.x).toBe(9);
    run(w, 22);
    expect(w.players[1].burn).toMatchObject({ minTime: 81, maxTime: 360 });
  });

  it.each(["grim_reaper", "desert_blader"] as const)("%s follows only the recorded aerial combo", id => {
    const w = duel(id, 8);
    run(w, 1, BTN_JUMP);
    run(w, 7);
    const moves = new Set<string>();
    for (let i = 0; i < 80 && !w.players[0].grounded; i++) {
      run(w, 1, i % 3 === 0 ? BTN_ATTACK : 0);
      const key = w.players[0].activeMoveId;
      if (key) moves.add(key);
    }
    const base = id + "_atk_jump";
    expect([...moves]).toEqual(id === "grim_reaper" ? [base, base + "_2", base + "_3", base + "_4"] : [base, base + "_2"]);
  });

  it("Lightning Mage sends a moving storm and can reflect a melee strike", () => {
    const w = duel("lightning_mage", 6);
    run(w, 1, BTN_SKILL_W);
    run(w, 36);
    expect(w.projectiles[0].vel.x).toBe(5.5);
    expect(w.players[1].state).toBe("IDLE");
    run(w, 60);
    expect(w.players[1].state).toBe("FAINT");
    const shield = duel("lightning_mage", 1.5);
    run(shield, 1, BTN_SKILL_H);
    run(shield, 90);
    stepWorld(shield, { b: { seq: 92, moveX: 0, moveZ: 0, buttons: BTN_ATTACK } });
    run(shield, 30);
    expect(shield.players[1].hp).toBe(shield.players[1].maxHp - 12);
  });

  it("Grand Templar lands before the leap connects and scales the charged hammer", () => {
    const w = duel("grand_templar", 4);
    run(w, 1, BTN_SKILL_A);
    run(w, 16);
    expect(w.players[0].pos.y).toBeGreaterThan(1);
    expect(w.players[1].hp).toBe(w.players[1].maxHp);
    expect(run(w, 40)).toBe(1);
    expect(w.players[0].grounded).toBe(true);
    const damage = (frames: number) => {
      const duelWorld = duel("grand_templar");
      run(duelWorld, frames, BTN_ATTACK);
      run(duelWorld, 70);
      return duelWorld.players[1].maxHp - duelWorld.players[1].hp;
    };
    expect(damage(120)).toBeGreaterThan(damage(18));
  });
});

describe("Control and movement after a hit", () => {
  it.each([
    ["infantryman", BTN_SKILL_H, 42, 90],
    ["dark_shaman", BTN_SKILL_W, 54, 60],
  ] as const)("%s uses separate delay and march clips", (id, button, start, delay) => {
    const w = duel(id, 1.6);
    const target = w.players[1];
    run(w, 1, button);
    run(w, start + 5);
    expect(target.woundClip).toMatch(/^effect_/);
    const before = target.pos.x;
    run(w, delay + 15);
    expect(target.woundClip).toMatch(/^march_/);
    expect(target.pos.x).toBeLessThan(before);
  });

  it("Wild Tiger Roar drives the target away before the stun", () => {
    const w = duel("wild_tiger", 1.5);
    const target = w.players[1];
    run(w, 1, BTN_SKILL_H);
    run(w, 40);
    expect(target.woundClip).toBe("march_wild_tiger.skill_helm");
    expect(target.pos.x).toBeGreaterThan(1.5);
    run(w, 38);
    expect(target.woundClip).toBe("effect_wild_tiger.skill_helm");
    expect(target.state).toBe("FAINT");
  });

  it("Grim Reaper tracks the target's back rather than a fixed forward distance", () => {
    const w = duel("grim_reaper", 4);
    run(w, 1, BTN_SKILL_H);
    run(w, 18);
    expect(w.players[0].pos.x).toBeGreaterThan(w.players[1].pos.x);
    expect(w.players[0].facing).toBeCloseTo(w.players[1].facing);
  });
});

describe("Client aiming and skill phases", () => {
  it.each(EXPANSION_IDS)("%s tracks basic attacks only inside its weapon cone", id => {
    const move = getHero(id).basicCombo[0];
    expect(move.tracking).toMatchObject(LS_HEROES[id].tracking);
    expect(move.tracking?.end).toBeGreaterThan(0);
    for (const x of [-1.8, 1.8]) {
      const w = duel(id, x);
      w.players[1].pos.z = 0.4;
      run(w, 1, BTN_ATTACK);
      run(w, 3);
      expect(w.players[0].trackedOpponent?.id).toBe(x < 0 ? undefined : "b");
      if (x < 0) expect(w.players[0].facing).toBeCloseTo(Math.PI / 2);
    }
  });

  it("uses jump and dash overrides and keeps staff circles manually controlled", () => {
    const medic = getHero("cyber_medic");
    expect(medic.dashAttack.tracking).toMatchObject({ range: 4, near: 90, far: 0 });
    expect(medic.jumpAttack.tracking).toMatchObject({ range: 4.5, near: 100, far: 0 });
    expect(getHero("ice_mage").jumpAttack.tracking?.range).toBe(6);
    expect(getHero("ice_mage").holdAttack.tracking).toBeUndefined();
    expect(getSkill("wild_tiger_weapon").move.tracking?.down).toBe(true);
  });

  it.each([
    ["western_gunman", [27, 42, 57]],
    ["infantryman", [30, 33, 36, 39, 42, 45]],
  ] as const)("%s emits each round on its own fire_s without re-aiming after tracking_e", (id, expected) => {
    const w = duel(id, 4);
    const [a,b] = w.players;
    const frames: number[] = [];
    run(w, 1, BTN_SKILL_W);
    for (let i = 0; i < 100; i++) {
      const before = w.nextProjectileId;
      run(w, 1);
      if (before === w.nextProjectileId) continue;
      expect(w.nextProjectileId - before).toBe(1);
      frames.push(a.stateFrame);
      expect(a.facing).toBeCloseTo(Math.PI / 2);
      b.pos.z = 1;
    }
    expect(frames).toEqual(expected);
  });

  it("reserves a second Grenade with D and chains Big Hammer automatically", () => {
    const w = duel("infantryman", 5);
    run(w, 1, BTN_SKILL_A);
    run(w, 29);
    const single = cloneWorld(w);
    run(w, 1, BTN_ATTACK);
    expect(w.players[0].activeMoveId).toBe("infantryman_follow_skill_armor");
    run(single, 1);
    expect(w.players[0].skillGauges.armor).toBe(single.players[0].skillGauges.armor);
    run(single, 80);
    run(w, 80);
    expect(single.nextProjectileId).toBe(2);
    expect(w.nextProjectileId).toBe(3);

    const joker = duel("smile_joker", 6);
    run(joker, 1, BTN_SKILL_W);
    run(joker, 69);
    expect(joker.players[0].activeMoveId).toBe("smile_joker_follow_skill_weapon");
    expect(joker.players[0].skillGauges.weapon).toBeGreaterThan(0);
  });

  it("Creeping rolls on direction, stands on a button or timeout", () => {
    const w = duel("treasure_hunter");
    run(w, 1, BTN_SKILL_H);
    run(w, 25);
    const roll = cloneWorld(w);
    stepWorld(roll, { a: { seq: 27, buttons: 0, moveX: 1, moveZ: 0 } });
    expect(roll.players[0].activeMoveId).toBe("treasure_hunter_attack_skill_helm");
    for (const key of [BTN_ATTACK, BTN_GUARD, BTN_JUMP]) {
      const stand = cloneWorld(w);
      run(stand, 1, key);
      expect(stand.players[0].activeMoveId).toBe("treasure_hunter_stand_skill_helm");
    }
    run(w, 293);
    expect(w.players[0].activeMoveId).toBe("treasure_hunter_stand_skill_helm");
  });
});

describe("Moving contact skills", () => {
  it.each([
    ["grand_templar", BTN_SKILL_W, 51, 54, 216, 12],
    ["wild_tiger", BTN_SKILL_A, 27, 36, 201, 27],
  ] as const)("%s checks every pose during fire_s to fire_e and moves only on input",
    (id, key, delay, first, last, interval) => {
      const skill = getSkill(getHero(id).defaultSkills[key === BTN_SKILL_W ? "weapon" : "armor"]);
      const move = skill.move;
      expect(move.moveAttack?.refreshTicks).toBe(interval);
      expect(isMoveHitboxActive(move, first - 1)).toBe(false);
      for (let frame = first; frame <= last; frame++) expect(isMoveHitboxActive(move, frame)).toBe(true);
      expect(isMoveHitboxActive(move, last + 1)).toBe(false);
      const w = duel(id, 8);
      const [p] = w.players;
      run(w, 1, key);
      run(w, delay + 15);
      expect(p.pos.x).toBeCloseTo(0);
      const steer = cloneWorld(w);
      for (let i = 0; i < 12; i++) {
        stepWorld(steer, { a: { seq: steer.tick + 1, buttons: 0, moveX: 0, moveZ: 1 } });
      }
      expect(steer.players[0].pos.z).toBeGreaterThan(0.25);
      expect(steer.players[0].facing).toBeCloseTo(id === "wild_tiger" ? 0 : Math.PI / 2);
      run(w, 164);
      expect(p.state).toBe("SKILL_CAST");
      run(w, 1);
      expect(p.state).toBe("IDLE");
    });

  it("Rolling keeps separate collision timers for opponents entering on different ticks", () => {
    const w = duel("wild_tiger", 1.05);
    const [a,b] = w.players;
    run(w, 1, BTN_SKILL_A);
    run(w, 35);
    const c = cloneWorld(w).players[1];
    c.id = "c";
    c.pos.x = 8;
    w.players.push(c);
    for (let i = 0; i < 60 && !a.nextContact?.b; i++) run(w, 1);
    expect(a.nextContact?.b).toBe(w.tick + 27);
    const saved = cloneWorld(w);
    w.tick += 7;
    c.pos = { ...b.pos };
    resolveMeleeHitsAndSpawns(w);
    expect(a.nextContact?.c).toBe(w.tick + 27);
    expect(saved.players[0].nextContact?.c).toBeUndefined();
    w.tick += 20;
    resolveMeleeHitsAndSpawns(w);
    expect(a.nextContact?.b).toBe(w.tick + 27);
    expect(a.nextContact?.c).toBe(w.tick + 7);
  });
});

describe("Booster flight", () => {
  it.each([
    ["cyber_medic", 7.5, 5],
    ["space_trooper", 10, 3],
    ["justice_defender", 12.5, 3],
  ] as const)("%s uses its own thrust, glide and 600 ms boost animation", (id, speed, power) => {
    const w = duel(id, 7);
    const [p] = w.players;
    run(w, 1, BTN_SKILL_T);
    run(w, 45);
    expect(p.vel.y).toBe(7.5);
    expect(p.flightBoostTicks).toBe(0);
    run(w, 18);
    stepWorld(w, { a: { seq: w.tick + 1, moveX: 0, moveZ: 1, buttons: BTN_JUMP } });
    expect(p.vel.z).toBe(speed);
    expect(p.vel.y).toBe(power);
    const cancel = cloneWorld(w);
    run(cancel, 1, BTN_SKILL_T);
    expect(cancel.players[0].buffs.flight).toBe(0);
    expect(cancel.players[0].flightSource).toBeUndefined();

    run(w, 1);
    expect(p.vel.y).toBeCloseTo(power - 7.5 / 60);
    expect(p.flightBoostTicks).toBe(35);
    run(w, 35);
    expect(p.flightBoostTicks).toBe(0);
    expect(p.grounded).toBe(false);
    run(w, 170);
    expect(p.buffs.flight).toBe(0);
    expect(p.flightSource).toBeUndefined();
  });
});
