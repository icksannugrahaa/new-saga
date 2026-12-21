import { describe, expect, it } from "vitest";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SKILL_W,
  BTN_SWAP_2, CHARGE_PROFILE, GEAR_SLOTS, HERO_IDS, STARTER_HERO_IDS, LS_HEROES, LS_STARTER_SKILLS, SKILLS,
  applyAttackHit, cloneWorld, createInitialWorld, fighterHurtbox, getActiveHitboxWorld, getHero, getSkill, stepWorld,
  type HeroId, type SimEvent, type WorldState,
} from "../../index.js";

function duel(hero: HeroId, range = 1.85) {
  const world = createInitialWorld({
    mode: "training", arenaId: "colosseum01", skipCountdown: true,
    players: [
      { id: "a", name: "A", team: 0, roster: [hero, "shadow_ranger"] },
      { id: "b", name: "B", team: 1, roster: ["titan_heavy"] },
    ],
  });
  const [a, b] = world.players;
  a.pos = { x: 0, y: 0, z: 0 };
  b.pos = { x: range, y: 0, z: 0 };
  a.facing = Math.PI / 2;
  b.facing = -Math.PI / 2;
  return world;
}

function frames(world: WorldState, count: number, buttons = 0, moveX = 0, moveZ = 0) {
  const events: SimEvent[] = [];
  for (let i = 0; i < count; i++) {
    stepWorld(world, { a: { seq: world.tick + 1, moveX, moveZ, buttons } });
    events.push(...world.events);
  }
  return events;
}

describe("Base gear from the server catalog", () => {
  it("uses 112 unique item/skill pairs from the matching class and slot", () => {
    const classes = { iron_knight: 1, shadow_ranger: 7, fire_mage: 4, titan_heavy: 6, wild_boxer: 15, kage_ninja: 17, viking: 16, taekwon: 19,
      captain_hook: 2, western_gunman: 3, cyber_medic: 5, crazy_miner: 8, ice_mage: 9, infantryman: 10, space_trooper: 11, shadow_assassin: 12, justice_defender: 13, guan_yu: 14, musketeer: 18, dark_shaman: 20, smile_joker: 21, treasure_hunter: 22, grim_reaper: 23, lightning_mage: 24, grand_templar: 25, mafia_boss: 26, wild_tiger: 27, desert_blader: 28 };
    expect(Object.keys(LS_STARTER_SKILLS)).toHaveLength(112);
    const ids = new Set<number>();
    for (const hero of HERO_IDS) {
      GEAR_SLOTS.forEach((slot, i) => {
        const skill = getSkill(getHero(hero).defaultSkills[slot]);
        ids.add(skill.catalogId);
        expect(skill.itemCode).toBe(classes[hero] + 100000 * i);
        expect(skill.slot).toBe(slot);
        expect(skill.passive).toBe(["Reflex", "AirDumbling", "BackGuard", "BreakFall", "MineResist", "ExtraSight", "027s_JumpUp"].includes(skill.source));
      });
    }
    expect(ids.size).toBe(112);
  });

  it("ties Air Tumble and Reflex to the armor worn, including mixed gear", () => {
    const jump = duel("iron_knight");
    const archer = duel("shadow_ranger");
    const knight = jump.players[0], ranger = archer.players[0];
    [knight.equippedGear.armor, ranger.equippedGear.armor] = [ranger.equippedGear.armor, knight.equippedGear.armor];
    for (const world of [jump, archer]) {
      frames(world, 1, BTN_JUMP);
      frames(world, 1);
      expect(world.players[0].grounded).toBe(false);
    }
    expect(knight.jumpsRemaining).toBe(1);
    expect(ranger.jumpsRemaining).toBe(0);
    const struck = (armor: string | null) => {
      const world = duel("wild_boxer");
      const [a, b] = world.players;
      a.equippedGear.armor = armor;

      applyAttackHit(world, b, b.id, a, getHero("iron_knight").basicCombo[0], b.pos, b.facing);
      return a;
    };
    const normal = struck(null), reflex = struck(ranger.equippedGear.armor);
    expect(reflex.hp).toBeGreaterThan(normal.hp);
    expect(Math.abs(reflex.vel.x)).toBeLessThan(Math.abs(normal.vel.x));
  });

  it("requires 30/30 for Fire Resist in Shipping and applies the buff after windup", () => {
    const world = duel("fire_mage");
    const [a, b] = world.players;
    a.skillGauges.trinket = 90;
    frames(world, 1, BTN_SKILL_T);
    expect(a.buffs.fireResist).toBe(0);
    frames(world, 10);
    const threshold = cloneWorld(world);
    threshold.players[0].skillGauges.trinket = 100 * 28 / 30;
    frames(threshold, 1, BTN_SKILL_T);
    expect(threshold.players[0].state).toBe("IDLE");
    a.skillGauges.trinket = 100;
    frames(world, 1, BTN_SKILL_T);
    expect(a.skillGauges.trinket).toBe(0);
    expect(a.skillCooldowns.trinket).toBe(37.5 * 60);
    expect(a.buffs.fireResist).toBe(0);
    frames(world, 30);
    expect(a.buffs.fireResist).toBe(900);
    const fire = SKILLS.flame_barrier.move;
    applyAttackHit(world, b, b.id, a, fire, b.pos, b.facing);
    expect(a.hp).toBe(a.maxHp);
    applyAttackHit(world, b, b.id, a, { ...fire, fire: false }, b.pos, b.facing);
    expect(a.hp).toBe(a.maxHp - fire.damage);
  });

  it("grants Haste within range, expires on time, and clears on swap", () => {
    const world = duel("iron_knight");
    const [a, ally] = world.players;
    ally.team = 0;
    const far = cloneWorld(world);
    far.players[1].pos.x = 8;
    frames(far, 1, BTN_SKILL_T);
    frames(far, 19);
    expect(far.players[1].buffs.haste).toBe(0);
    frames(world, 1, BTN_SKILL_T);
    frames(world, 18);
    expect(ally.buffs.haste).toBe(1200);
    frames(world, 50);
    frames(world, 1, BTN_SWAP_2);
    frames(world, 24);
    expect(a.heroId).toBe("shadow_ranger");
    expect(a.buffs.haste).toBe(0);
    frames(world, 1124);
    expect(ally.buffs.haste).toBe(1);
    frames(world, 1);
    expect(ally.buffs.haste).toBe(0);
  });

  it("uses Giant for protection and Champion to stun and disarm nearby enemies", () => {
    const world = duel("titan_heavy");
    const [a, b] = world.players;
    frames(world, 1, BTN_SKILL_A);
    frames(world, 21);
    expect(a.buffs.giant).toBe(900);
    const swing = cloneWorld(world).players[0];
    const basic = getHero(swing.heroId).basicCombo[0];
    swing.activeMoveId = basic.id;
    swing.stateFrame = basic.startupFrames;
    expect(fighterHurtbox(swing).height).toBeGreaterThan(getHero(swing.heroId).hurtbox.height);
    expect(getActiveHitboxWorld(swing)?.move.hitbox.size.z).toBeGreaterThan(basic.hitbox.size.z);
    applyAttackHit(world, b, b.id, a, getHero("iron_knight").basicCombo[0], b.pos, b.facing);
    expect(a.hp).toBe(a.maxHp - 6);
    expect(a.state).toBe("SKILL_CAST");
    expect(world.events.some(e => e.type === "super_armor")).toBe(true);
    const boxer = duel("wild_boxer");
    frames(boxer, 1, BTN_SKILL_T);
    frames(boxer, 41);
    expect(boxer.players[1].equippedGear.helm).not.toBeNull();
    const events = frames(boxer, 1);
    expect(events.some(e => e.type === "gear_drop")).toBe(true);
    expect(boxer.players[1].equippedGear.helm).toBeNull();
    expect(boxer.players[1].faintTimer).toBe(60);
    expect(boxer.players[1].hp).toBe(196);
  });
});

describe("Hero attacks at 60 Hz", () => {
  it.each(["shadow_ranger"] as const)("%s charges without an extra basic attack and can cancel to guard", hero => {
    const world = duel(hero);
    const [a, b] = world.players;
    const events = frames(world, CHARGE_PROFILE[hero].full + 15, BTN_ATTACK);
    expect(events.filter(e => e.type === "swing")).toHaveLength(0);
    expect(b.hp).toBe(b.maxHp);
    expect(a.state).toBe("HOLD_CHARGE");
    expect(a.chargePower).toBe(1);
    const canceled = cloneWorld(world);
    frames(canceled, 1, BTN_GUARD);
    expect(canceled.players[0].state).toBe("GUARD");
    expect(canceled.players[0].spellTarget).toBeNull();
    frames(world, 1);
    expect(a.activeMoveId).toBe(getHero(hero).holdAttack.id);
    const hits = frames(world, 25).filter(e => e.type === "hit");
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(Math.round(getHero(hero).holdAttack.damage));
  });

  it.each(["iron_knight", "titan_heavy", "wild_boxer", "kage_ninja", "viking", "taekwon"] as const)(
    "%s commits once at charge time without waiting for release", hero => {
      const w = duel(hero);
      const a = w.players[0];
      const { start } = CHARGE_PROFILE[hero];
      frames(w, start - 1, BTN_ATTACK);
      expect(a.state).toBe("ATTACK_COMBO");
      const tap = cloneWorld(w);
      frames(tap, 1);
      expect(tap.players[0].activeMoveId).toBe(getHero(hero).basicCombo[0].id);
      frames(w, 1, BTN_ATTACK);
      expect(a.state).toBe("HOLD_ATTACK");
      expect(a.activeMoveId).toBe(getHero(hero).holdAttack.id);
      const events = frames(w, 120, BTN_ATTACK);
      expect(events.filter(e => e.type === "swing")).toHaveLength(1);
      expect(events.some(e => e.type === "hit" && e.moveId === getHero(hero).holdAttack.id)).toBe(true);
      expect(a.state).toBe("IDLE");
      frames(w, 1);
      expect(a.activeMoveId).toBeNull();
    }
  );

  it.each(["iron_knight", "titan_heavy", "wild_boxer", "kage_ninja", "viking", "taekwon"] as const)(
    "%s keeps sprinting with direction and can turn without a second dash", hero => {
      const w = duel(hero, 10);
      const a = w.players[0];
      const events = frames(w, 1, BTN_DASH, 1);
      frames(w, 35, 0, 1);
      frames(w, 1, BTN_DASH, 0, -1);
      expect(a.state).toBe("SPRINT");
      expect(a.vel.z).toBeCloseTo(-getHero(hero).moveSpeed * 1.32);
      expect(a.vel.x).toBe(0);
      expect(a.invulnTimer + a.superArmorTimer).toBe(0);
      expect(events.some(e=>e.type === "dash")).toBe(false);
      frames(w, 15);
      expect(a.state).toBe("IDLE");
    }
  );

  it("gathers without firing while held, cancels on release, and casts Meteor with guard", () => {
    const w = duel("fire_mage", 5);
    const events = frames(w, 115, BTN_ATTACK);
    expect(events.filter(e => e.type === "ground_impact")).toHaveLength(0);
    expect(events.filter(e => e.type === "hit")).toHaveLength(0);
    expect(w.players[0].skillGauges.weapon).toBe(100);
    const canceled = cloneWorld(w);
    expect(frames(canceled, 60).filter(e => e.type === "ground_impact")).toHaveLength(0);
    expect(canceled.players[0].spellTarget).toBeNull();
    frames(w, 1, BTN_ATTACK | BTN_GUARD);
    expect(w.players[0].activeMoveId).toBe("skill_meteor_strike");
  });

  it("lets the ranger release early for an uncharged shot", () => {
    const ranger = duel("shadow_ranger");
    frames(ranger, 8, BTN_ATTACK);
    frames(ranger, 1);
    expect(ranger.players[0].activeMoveId).toBe(getHero("shadow_ranger").holdAttack.id);
    const melee = duel("shadow_ranger");
    frames(melee, 1, BTN_ATTACK);
    expect(frames(melee, 36).some(e => e.type === "hit" && e.damage === 8)).toBe(true);
    expect(melee.nextProjectileId).toBe(1);
  });

  it("lets the mage steer a fixed impact point, then lets the enemy dodge", () => {
    const w = duel("fire_mage", 5);
    frames(w, 20, BTN_ATTACK);
    const [a, b] = w.players;
    frames(w, 8, BTN_ATTACK, 0, 1);
    expect(a.pos.z).toBe(0);
    expect(a.spellTarget?.z).toBeCloseTo(8 / 6);
    frames(w, 1, BTN_SKILL_W);
    const dodge = cloneWorld(w);
    dodge.players[1].pos.z = -4;
    const point = { ...a.spellTarget };
    const meteor = getSkill("meteor_strike").move;
    expect(meteor.descent).toEqual({ height: 10, frames: 40, circleFrames: 36 });
    expect(frames(w, 57).some(e => e.type === "ground_impact")).toBe(false);
    const impact = frames(w, 1).filter(e => e.type === "ground_impact");
    expect(impact).toHaveLength(1);
    expect(impact[0].pos).toEqual(point);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(frames(dodge, 70).some(e => e.type === "hit")).toBe(false);
  });

  it.each([
    ["fire_mage", BTN_SKILL_A, 6],
    ["shadow_ranger", BTN_SKILL_W, 7],
    ["shadow_ranger", BTN_SKILL_T, 9],
  ] as const)("%s fires a spread with only one hit per target", (hero, button, count) => {
    const w = duel(hero, count === 9 ? 8.7 : 3.5);
    const events = frames(w, 1, button);
    while (!w.projectiles.length && w.tick < 50) events.push(...frames(w, 1));
    expect(w.projectiles).toHaveLength(count);
    const angles = w.projectiles.map(p => Math.round(Math.atan2(p.vel.z, p.vel.x) * 180 / Math.PI));
    if (count === 9) expect(angles.map(Math.abs)).toEqual([10,10,0,20,20,0,10,10,0]);
    else expect(new Set(angles).size).toBe(count);
    const copy = cloneWorld(w);
    const rest = frames(w, 100);
    expect(frames(copy, 100)).toEqual(rest);
    expect([...events, ...rest].filter(e => e.type === "hit")).toHaveLength(1);
  });

  it.each([
    ["iron_knight", BTN_SKILL_W, 3, true],
    ["kage_ninja", BTN_SKILL_W, 3, true],
    ["wild_boxer", BTN_SKILL_A, 1, true],
    ["kage_ninja", BTN_SKILL_A, 1, false],
  ] as const)("%s chains separate hits through hitstop", (hero, button, count, launch) => {
    const w = duel(hero);
    frames(w, 1, button);
    const hits = frames(w, 90).filter(e => e.type === "hit");
    expect(hits).toHaveLength(count);
    expect(hits.slice(0, -1).every(e => !e.launched)).toBe(true);
    expect(hits.at(-1)?.launched).toBe(launch);
  });

  it("keeps the uneven strike windows from the sword clip, including gaps", () => {
    const world = duel("iron_knight", 8);
    frames(world, 1, BTN_SKILL_W);
    const events = frames(world, 63);
    expect(events.filter(e => e.type === "swing").map(e => e.tick - 1)).toEqual([19, 34, 55]);
    expect(events.filter(e => e.type === "hit")).toHaveLength(0);
  });

  it("lets a mage bot target a distant opponent before spending the weapon gauge", () => {
    const world = duel("fire_mage", 6);
    world.players[0].isDummy = true;
    world.players[0].dummyBehavior = "attack";
    const events = frames(world, 75);
    expect(events.some(e => e.type === "skill" && e.skillId === "meteor_strike")).toBe(true);
    expect(events.some(e => e.type === "hit" && e.targetId === "b")).toBe(true);
  });

  it("uses both fists in a boxer dash and two close staff strikes for the mage", () => {
    const boxer = duel("wild_boxer");
    frames(boxer, 1, BTN_DASH);
    frames(boxer, 1, BTN_ATTACK);
    expect(frames(boxer, 42).filter(e => e.type === "hit").map(e => e.launched)).toEqual([false, false]);
    const mage = duel("fire_mage");
    frames(mage, 1, BTN_ATTACK);
    const hits = frames(mage, 16);
    frames(mage, 1, BTN_ATTACK);
    hits.push(...frames(mage, 30));
    expect(hits.filter(e => e.type === "hit").map(e => e.launched)).toEqual([false, true]);
    expect(mage.nextProjectileId).toBe(1);
  });

  it("distinguishes directed blink, backstab, and the scarf pull", () => {
    const mage = duel("fire_mage");
    frames(mage, 1, BTN_SKILL_H, 0, -1);
    expect(mage.players[0].pos.z).toBe(0);
    frames(mage, 25);
    expect(mage.players[0].skillGauges.helm).toBe(100);
    expect(mage.players[0].pos.z).toBe(0);
    frames(mage, 1, BTN_SKILL_H);
    expect(mage.players[0].skillGauges.helm).toBe(0);
    frames(mage, 10);
    expect(mage.players[0].pos.z).toBeCloseTo(-2);
    const ninja = duel("kage_ninja", 5);
    frames(ninja, 1, BTN_SKILL_H);
    expect(ninja.players[0].pos.x).toBe(0);
    frames(ninja, 15);
    expect(ninja.players[0].pos.x).toBeCloseTo(2.5);
    expect(Math.sin(ninja.players[0].facing)).toBeCloseTo(-1);
    const pull = duel("kage_ninja", 3.7);
    frames(pull, 1, BTN_SKILL_T);
    frames(pull, 22);
    expect(pull.projectiles).toHaveLength(1);
    expect(pull.players[1].pos.x).toBe(3.7);
    frames(pull, 12);
    expect(pull.players[1].pos.x).toBeCloseTo(1.35);
    expect(pull.players[1].state).toBe("FAINT");
    frames(pull, 52);
    expect(pull.players[1].state).toBe("IDLE");
  });

  it.each(["shadow_ranger"] as const)("%s can strafe while charging", hero => {
    const w = duel(hero, 5);
    frames(w, 20, BTN_ATTACK);
    frames(w, 15, BTN_ATTACK, 0, 1);
    expect(w.players[0].pos.z).toBeGreaterThan(0.4);
    expect(Math.sin(w.players[0].facing)).toBeGreaterThan(0.9);
  });
});

describe("Shipping action variants", () => {
  it("aligns attack markers with the windup and damage of all three sword strikes", () => {
    const w = duel("iron_knight");
    frames(w, 1, BTN_SKILL_W);
    expect(w.players[0].invulnTimer).toBe(12);
    const hits = frames(w, 90).filter(e => e.type === "hit");
    expect(hits.map(h => h.damage)).toEqual([7, 11, 15]);
    expect(hits.map(h => h.launched)).toEqual([false, false, true]);
  });

  it("sends the second Shock Wave contact beyond the hammer", () => {
    const w = duel("titan_heavy", 5.4);
    frames(w, 1, BTN_SKILL_W);
    frames(w, 32);
    expect(w.players[1].hp).toBe(196);
    expect(w.projectiles).toHaveLength(1);
    expect(w.projectiles[0].vel.x).toBeCloseTo(6);
    const hits = frames(w, 45).filter(e => e.type === "hit");
    expect(hits.map(h => h.damage)).toEqual([18]);
  });

  it("allows five reserve inputs in the boxer charge chain including the opener", () => {
    const w = duel("wild_boxer", 10);
    frames(w, 6, BTN_ATTACK);
    frames(w, 1);
    const [a] = w.players;
    for (const move of getHero("wild_boxer").chargeCombo!) {
      expect(a.activeMoveId).toBe(move.id);
      if (!move.cancelWindow) break;
      frames(w, move.cancelWindow[0] - 1);
      frames(w, 1, BTN_ATTACK);
    }
    expect(a.activeMoveId).toBe("wb_charge_5");
    expect(a.comboIndex).toBe(4);
  });

  it("throws three ground blades together or five air blades on separate ticks", () => {
    const ground = duel("kage_ninja", 11);
    frames(ground, 1, BTN_SKILL_A);
    frames(ground, 24);
    expect(ground.projectiles).toHaveLength(3);
    expect(ground.projectiles.map(p => Math.round(Math.abs(p.vel.z) * 10))).toEqual([0,75,75]);
    const air = duel("kage_ninja", 11);
    frames(air, 1, BTN_JUMP);
    frames(air, 6);
    frames(air, 1, BTN_SKILL_A);
    expect(air.players[0].activeMoveId).toBe("skill_shuriken_fan_air");
    for (const [time, count] of [[12,1],[17,2],[21,3],[26,4],[30,5]]) {
      frames(air, time - air.players[0].stateFrame);
      expect(air.nextProjectileId - 1).toBe(count);
    }
  });

  it("selects the equipped skill's air variant even after changing the owner", () => {
    const w = duel("fire_mage", 11);
    const [a] = w.players;
    a.equippedGear.weapon = "tempest_slash";
    frames(w, 1, BTN_JUMP);
    frames(w, 6);
    frames(w, 1, BTN_SKILL_W);
    expect(a.activeMoveId).toBe("skill_tempest_slash_air");
    expect(a.invulnTimer).toBe(6);
    expect(frames(w, 48).filter(e => e.type === "swing")).toHaveLength(1);
  });

  it("gives Fire Mage a second jump without armor and accelerates staff recovery", () => {
    const w = duel("fire_mage");
    const [a] = w.players;
    a.equippedGear.armor = null;
    a.skillGauges.weapon = 0;
    frames(w, 15, BTN_ATTACK);
    expect(a.skillGauges.weapon).toBeCloseTo(0.3 / 34 * 100);
    frames(w, 1);
    frames(w, 1, BTN_JUMP);
    frames(w, 4);
    frames(w, 1, BTN_JUMP);
    expect(a.vel.y).toBe(10);
    expect(a.jumpsRemaining).toBe(0);
  });

  it("applies the down-skill flags and refuses an armor escape without enable_wound_skill", () => {
    const w = duel("fire_mage");
    const [a] = w.players;
    a.state = "HITSTUN";
    a.hitstunTimer = 20;
    frames(w, 1, BTN_SKILL_A);
    expect(a.state).toBe("HITSTUN");
    expect(a.skillGauges.armor).toBe(100);
    frames(w, 8);
    a.state = "KNOCKDOWN";
    a.knockdownTimer = 30;
    frames(w, 1, BTN_SKILL_T);
    expect(a.activeMoveId).toBe("skill_blaze_blink");
    expect(a.knockdownTimer).toBe(0);
  });

  it("restricts counter attacks to the client weapons with a counter", () => {
    for (const hero of HERO_IDS) {
      const w = duel(hero);
      const [a,b] = w.players;
      frames(w, 1, BTN_GUARD);
      applyAttackHit(w, b, b.id, a, getHero("iron_knight").basicCombo[0], b.pos, b.facing);
      expect(a.blockCounterWindow > 0).toBe(["iron_knight", "shadow_ranger", "wild_boxer", "kage_ninja", "taekwon", "captain_hook", "western_gunman", "shadow_assassin", "desert_blader"].includes(hero));
    }
  });
});

describe("Hero movement during attacks", () => {
  it("redirects the mage's Teleport until launch and lets Ninja turn into a dash attack", () => {
    const mage = duel("fire_mage");
    frames(mage, 1, BTN_SKILL_H, 1, 0);
    frames(mage, 8, 0, 0, -1);
    frames(mage, 12);
    expect(mage.players[0].spellTarget?.z).toBeCloseTo(-2);
    frames(mage, 1, BTN_ATTACK);
    frames(mage, 10);
    expect(mage.players[0].pos.z).toBeCloseTo(-2);
    const ninja = duel("kage_ninja", 5);
    frames(ninja, 1, BTN_DASH, 1, 0);
    frames(ninja, 1, BTN_ATTACK, 0, -1);
    expect(ninja.players[0].state).toBe("DASH_ATTACK");
    expect(Math.cos(ninja.players[0].facing)).toBeCloseTo(-1);
  });

  it.each([
    ["shadow_ranger", 8, BTN_DASH, "DASH"],
    ["wild_boxer", 5, BTN_DASH, "SPRINT"],
  ] as const)("%s can defend or reposition after the last contact", (hero, recovery, button, state) => {
    const w = duel(hero, 10);
    const attack = getHero(hero).holdAttack;
    frames(w, CHARGE_PROFILE[hero].start, BTN_ATTACK);
    frames(w, 1);
    frames(w, attack.startupFrames + attack.activeFrames + recovery - 1);
    expect(w.players[0].state).toBe("HOLD_ATTACK");
    frames(w, 2, button, 0, 1);
    expect(w.players[0].state).toBe(state);
  });

  it("allows a jump follow-up from a connected Knight thrust", () => {
    const w = duel("iron_knight", 2.4);
    frames(w, CHARGE_PROFILE.iron_knight.start, BTN_ATTACK);
    frames(w, 1);
    const move = getHero("iron_knight").holdAttack;
    const p = w.players[0];
    while (p.stateFrame < move.startupFrames + move.activeFrames + 5 && w.tick < 70) frames(w, 1);
    expect(p.hitTargets).toContain("b");
    frames(w, 2, BTN_JUMP);
    expect(p.state).toBe("JUMP");
  });
});

describe("Shipping follow-up animations", () => {
  it.each([
    ["iron_knight", 3, "ik_hold_4"],
    ["titan_heavy", 1, "th_hold_2"],
    ["titan_heavy", 2, "th_hold_3"],
  ] as const)("%s can hold at combo index %i", (hero, index, release) => {
    const w = duel(hero, 9);
    const p = w.players[0];
    const combo = getHero(hero).basicCombo;
    for (let i = 0; i < index; i++) {
      frames(w, 1, BTN_ATTACK);
      expect(p.activeMoveId).toBe(combo[i].id);
      frames(w, combo[i].cancelWindow![0] - 1);
    }
    frames(w, CHARGE_PROFILE[hero].start, BTN_ATTACK);
    expect(p.state).toBe("HOLD_ATTACK");
    expect(p.activeMoveId).toBe(release);
  });

  it("uses Boxer's running tier and carries Ninja forward through both quick D taps", () => {
    const w = duel("kage_ninja", 4);
    const [a] = w.players;
    frames(w, 2, BTN_DASH, 1);
    expect(getHero("kage_ninja").dashSpeed).toBe(getHero("wild_boxer").dashSpeed);
    expect(a.vel.x).toBeCloseTo(2 * 25 / 60);
    const start = a.pos.x;
    frames(w, 1, BTN_ATTACK, 1);
    frames(w, 5);
    frames(w, 1, BTN_ATTACK);
    const hits = [];
    for (let i = 0; i < 80; i++) {
      for (const e of frames(w, 1)) if (e.type === "hit") hits.push({ id: e.moveId, x: a.pos.x });
    }
    expect(hits.map(h => h.id)).toEqual(["kn_dash_atk", "kn_dash_hold_atk"]);
    expect(hits[0].x).toBeGreaterThan(start + 1);
    expect(hits[1].x).toBeGreaterThan(hits[0].x + 1);
  });

  it("Ninja needs a second press to extend a running attack", () => {
    const w = duel("kage_ninja", 4);
    frames(w, 1, BTN_DASH, 1);
    const events = frames(w, 80, BTN_ATTACK);
    expect(events.filter(e => e.type === "hit").map(e => e.moveId)).toEqual(["kn_dash_atk"]);
  });

  it.each(["iron_knight", "wild_boxer", "kage_ninja"] as const)(
    "%s accepts a second tap at the sprint attack reserve marker", hero => {
      const w = duel(hero, 10);
      const { dashAttack, dashHoldAttack } = getHero(hero);
      frames(w, 1, BTN_DASH, 1);
      frames(w, 1, BTN_ATTACK, 1);
      frames(w, dashAttack.cancelWindow![0] - 1);
      expect(w.players[0].activeMoveId).toBe(dashAttack.id);
      frames(w, 1, BTN_ATTACK);
      expect(w.players[0].activeMoveId).toBe(dashHoldAttack.id);
    }
  );

  it.each(["iron_knight", "titan_heavy"] as const)(
    "%s branches into the charged sprint attack at 100 ms", hero => {
      const w = duel(hero, 10);
      frames(w, 1, BTN_DASH, 1);
      frames(w, 5, BTN_ATTACK, 1);
      expect(w.players[0].activeMoveId).toBe(getHero(hero).dashAttack.id);
      frames(w, 1, BTN_ATTACK, 1);
      expect(w.players[0].activeMoveId).toBe(getHero(hero).dashHoldAttack.id);
    }
  );

  it("reserves a tap during the ranger roll and shoots after all 27 frames", () => {
    const w = duel("shadow_ranger", 9);
    const p = w.players[0];
    frames(w, 1, BTN_DASH, 1);
    expect(p.dashTimer).toBe(27);
    frames(w, 5);
    frames(w, 1, BTN_DASH);
    expect(p.state).toBe("DASH");
    frames(w, 6);
    frames(w, 1, BTN_ATTACK);
    frames(w, 13);
    expect(p.state).toBe("DASH");
    frames(w, 1);
    expect(p.activeMoveId).toBe(getHero("shadow_ranger").basicCombo[0].id);
  });

  it.each(["shadow_ranger", "kage_ninja", "fire_mage"] as const)(
    "%s uses the direction of the second jump only for that jump", hero => {
      const w = duel(hero, 9);
      const p = w.players[0];
      frames(w, 1, BTN_JUMP);
      frames(w, 5);
      frames(w, 1, BTN_JUMP, -1);
      expect(p.secondJump).toBe("back");
      frames(w, 100);
      frames(w, 1, BTN_JUMP);
      expect(p.secondJump).toBeUndefined();
    }
  );
});

describe("Ground jump preparation", () => {
  it.each(HERO_IDS)("%s uses the equipped weapon's lift and jump charge", id => {
    const data = LS_HEROES[id];
    const w = duel(id);
    const [p] = w.players;
    frames(w, 1, BTN_JUMP);
    if ("jumpExtra" in data) {
      const held = cloneWorld(w);
      const duration = Math.round(data.jumpCharge * 60 / 1000);
      frames(held, duration - 2, BTN_JUMP);
      expect(held.players[0].grounded).toBe(true);
      frames(held, 1, BTN_JUMP);
      expect(held.players[0].vel.y).toBeCloseTo(data.jump * data.jumpExtra);
      expect(held.players[0].highJumpReady).toBeUndefined();
      frames(w, 1);
    }
    expect(p.state).toBe("JUMP");
    expect(p.vel.y).toBeCloseTo(data.jump);
  });

  it("does not launch after guard or a skill interrupts a charge", () => {
    for (const button of [BTN_GUARD, BTN_SKILL_W]) {
      const w = duel("shadow_ranger");
      frames(w, 3, BTN_JUMP);
      frames(w, 1, button);
      expect(w.players[0].highJumpReady).toBeUndefined();
      expect(frames(w, 120).some(event => event.type === "jump")).toBe(false);
    }
  });
});

describe("Weapon controls and cast timing", () => {
  it("keeps an explicitly directed thrust from snapping back to a nearby enemy", () => {
    const w = duel("iron_knight");
    frames(w, CHARGE_PROFILE.iron_knight.start, BTN_ATTACK, -1);
    expect(w.players[0].state).toBe("HOLD_ATTACK");
    expect(Math.sin(w.players[0].facing)).toBeCloseTo(-1);
    const events = frames(w, 60);
    expect(events.some(e => e.type === "hit")).toBe(false);
  });

  it.each([
    ["shadow_ranger", "fire_mage", "DASH_ATTACK"],
    ["iron_knight", "shadow_ranger", "DASH"],
    ["fire_mage", "wild_boxer", "SPRINT"],
  ] as const)("%s uses the double-tap action of a borrowed %s weapon", (hero, weapon, expected) => {
    const w = duel(hero, 8);
    const p = w.players[0];
    p.equippedGear.weapon = getHero(weapon).defaultSkills.weapon;
    frames(w, 1, BTN_DASH, 1);
    expect(p.state).toBe(expected);
    if (expected === "DASH_ATTACK") expect(p.activeMoveId).toBe(getHero(weapon).dashAttack.id);
  });

  it.each(["fire_mage", "kage_ninja"] as const)(
    "%s cannot buffer a ground dash by double tapping just before landing", hero => {
      const w = duel(hero);
      const p = w.players[0];
      p.state = "FALL";
      p.grounded = false;
      p.pos.y = 0.15;
      p.vel.y = -5;
      frames(w, 1, BTN_DASH, 1);
      expect(p.state).toBe("FALL");
      frames(w, 3);
      expect(p.state).toBe("IDLE");
    }
  );

  it("drops the targeting circle after two seconds of airborne Teleport without spending gauge", () => {
    const w = duel("fire_mage");
    const p = w.players[0];
    frames(w, 1, BTN_JUMP);
    frames(w, 9);
    frames(w, 1, BTN_SKILL_H);
    const y = p.pos.y;
    frames(w, 135);
    expect(p.teleportWait).toBe(119);
    expect(p.pos.y).toBe(y);
    frames(w, 1);
    expect(p.state).toBe("FALL");
    expect(p.spellTarget).toBeNull();
    expect(p.teleportWait).toBeUndefined();
    expect(p.skillGauges.helm).toBe(100);
    frames(w, 1);
    expect(p.pos.y).toBeLessThan(y);
  });

  it("continues gathering when the staff has too little gauge for Meteor", () => {
    const w = duel("fire_mage");
    const p = w.players[0];
    p.skillGauges.weapon = 0;
    frames(w, 12, BTN_ATTACK);
    frames(w, 9, BTN_ATTACK | BTN_GUARD);
    expect(p.state).toBe("HOLD_CHARGE");
    expect(p.spellTarget).toBeTruthy();
    frames(w, 1);
    expect(p.state).toBe("IDLE");
  });

  it("executes the second slide before the last contact of Triple Bash", () => {
    const w = duel("iron_knight", 9);
    const p = w.players[0];
    frames(w, 1, BTN_SKILL_W, 1);
    frames(w, 51);
    expect(p.vel.x).toBeLessThan(0.1);
    frames(w, 1);
    expect(p.stateFrame).toBe(52);
    expect(p.vel.x).toBeCloseTo(25);
    frames(w, 1);
    expect(p.vel.x).toBeCloseTo(25 * (1 - 15/60));
  });
});

describe("Animation-driven contact and recovery", () => {
  it.each(HERO_IDS)("%s connects its full ground chain from one press per reserve", hero => {
    const w = duel(hero);
    const [p] = w.players;
    const combo = getHero(hero).basicCombo;
    const ids = [];
    for (let i = 0; i < 160; i++) {
      const press = !i || (p.state === "ATTACK_COMBO" && !p.reservedAttack &&
        p.stateFrame === combo[p.comboIndex].reserveFrame);
      const events = frames(w, 1, press ? BTN_ATTACK : 0);
      for (const e of events) if (e.type === "hit") ids.push(e.moveId);
    }
    expect(ids).toEqual(combo.map(move => move.id));
    expect(p.state).toBe("IDLE");
  });

  it("stores a second tap without truncating the sword swing or repeating on replay", () => {
    const w = duel("iron_knight", 8);
    const [p] = w.players;
    frames(w, 1, BTN_ATTACK);
    frames(w, 11);
    frames(w, 1, BTN_ATTACK);
    expect(p.reservedAttack).toBe(true);
    const copy = cloneWorld(w);
    frames(w, 7);
    expect(p.activeMoveId).toBe("ik_atk_1");
    frames(w, 1);
    expect(p.activeMoveId).toBe("ik_atk_2");
    expect(p.reservedAttack).toBeUndefined();
    frames(copy, 8);
    expect(copy.players[0]).toEqual(p);
  });

  it("uses the INI end delay only after the motion, never before contact", () => {
    const bow = getHero("shadow_ranger"), hammer = getHero("titan_heavy");
    expect(bow.basicCombo[0]).toMatchObject({ startupFrames: 13, preFrames: 0, cancelWindow: [18,39] });
    expect(hammer.basicCombo[0]).toMatchObject({ startupFrames: 12, preFrames: 0, cancelWindow: [24,39] });
    expect(bow.holdAttack.preFrames).toBe(2);
    expect(getHero("iron_knight").basicCombo[0].returnFrames).toBeGreaterThan(0);
  });

  it("moves the sword box through the swing and mirrors it with the attacker", () => {
    const [p] = duel("iron_knight").players;
    p.activeMoveId = "ik_atk_1";
    p.stateFrame = 12;
    const start = getActiveHitboxWorld(p)!;
    p.stateFrame = 14;
    const end = getActiveHitboxWorld(p)!;
    expect(end.boxes!.length).toBeGreaterThan(1);
    expect(end.center.z).not.toBeCloseTo(start.center.z);
    p.facing = -Math.PI/2;
    const reverse = getActiveHitboxWorld(p)!;
    expect(reverse.center.x).toBeCloseTo(-end.center.x);
    expect(reverse.center.z).toBeCloseTo(-end.center.z);
    p.stateFrame = 15;
    expect(getActiveHitboxWorld(p)).toBeNull();
  });

  it("places the impact on the sword as it connects", () => {
    const w = duel("iron_knight");
    frames(w, 1, BTN_ATTACK);
    const hit = frames(w, 12).find(e => e.type === "hit")!;
    const { boxes } = getActiveHitboxWorld(w.players[0])!;
    expect(boxes!.some(({ center, axes }) => axes.every(a => {
      const dot = (hit.pos.x - center.x) * a.x + (hit.pos.y - center.y) * a.y + (hit.pos.z - center.z) * a.z;
      return Math.abs(dot) <= a.x*a.x + a.y*a.y + a.z*a.z + 0.001;
    }))).toBe(true);
  });

  it("sweeps both daggers but damages a given enemy once per paired strike", () => {
    const w = duel("kage_ninja");
    const [p] = w.players;
    frames(w, 1, BTN_SKILL_W);
    const skill = getSkill(p.equippedGear.weapon!).move;
    frames(w, skill.startupFrames);
    const distinct = new Set(getActiveHitboxWorld(p)!.boxes!.map(box => box.center.z));
    expect(distinct.size).toBeGreaterThan(1);
    const events = [...w.events, ...frames(w, 70)];
    expect(events.filter(e => e.type === "hit").map(e => e.contactIndex)).toEqual([0,1,2]);
  });

  it("chooses a front or back wound and advances both fighters at half speed on impact", () => {
    for (const rear of [false,true]) {
      const w = duel("iron_knight");
      const [a,b] = w.players;
      b.facing = rear ? a.facing : a.facing + Math.PI;
      frames(w, 1, BTN_ATTACK);
      frames(w, 12);
      expect(b.woundClip).toBe("wound_knight_wounded_weak_" + (rear ? "bk" : "fr"));
      expect(a.hitstopTimer).toBe(6);
      frames(w, 6);
      expect(a.stateFrame).toBe(15);
      expect(b.stateFrame).toBe(3);
    }
  });

  it("keeps the bow owner's action clock running on a distant projectile impact", () => {
    const w = duel("shadow_ranger", 5);
    const [a,b] = w.players;
    frames(w, 20, BTN_ATTACK);
    for (let i = 0; i < 45 && b.hp === b.maxHp; i++) frames(w, 1);
    expect(b.hitstopTimer).toBe(6);
    expect(a.hitstopTimer).toBe(0);
  });
});

describe("Starter weapons, down-state flags and aerial attacks", () => {
  it.each(STARTER_HERO_IDS)("%s cannot loop D on a fallen fighter", heroId => {
    const w = duel(heroId);
    const [a,b] = w.players;
    b.state = "KNOCKDOWN";
    b.knockdownTimer = 45;
    const hero = getHero(heroId);
    const attacks = [...hero.basicCombo, hero.holdAttack, ...Object.values(hero.chargedFinishers ?? {}),
      ...(hero.chargeCombo ?? []), hero.dashAttack, hero.dashHoldAttack, hero.jumpHoldAttack, hero.jumpLandAttack];
    for (const move of attacks) {
      if (!move) continue;
      applyAttackHit(w, a, a.id, b, move, a.pos, a.facing);
      expect(b.hp, move.id).toBe(b.maxHp);
    }
    expect(hero.jumpAttack.canHitGrounded).toBe(heroId === "fire_mage");
  });

  it.each(HERO_IDS.filter(id => !["AIM_JUMP", "AUTO_SHOT_JUMP"].includes(LS_HEROES[id].jumpType)))("%s gets just one aerial D per jump, even with D held through landing", heroId => {
    const w = duel(heroId);
    const [a] = w.players;
    frames(w, 1, BTN_JUMP);
    frames(w, 7);
    const moves = new Set<string>();
    const hits: string[] = [];
    for (let i = 0; i < 110; i++) {
      for (const e of frames(w, 1, BTN_ATTACK)) if (e.type === "hit") hits.push(e.moveId);
      if (a.activeMoveId) moves.add(a.activeMoveId);
    }
    expect(a.grounded).toBe(true);
    expect(a.state).toBe("IDLE");
    const hero = getHero(heroId);
    const expected = [hero.jumpAttack.id];
    if (hero.jumpHoldAttack) expected.push(hero.jumpHoldAttack.id);
    if (hero.jumpLandAttack) expected.push(hero.jumpLandAttack.id);
    expect([...moves]).toEqual(expected);
    if (heroId === "fire_mage") {
      expect(w.nextProjectileId).toBe(2);
      expect(hits).toEqual([hero.jumpAttack.id]);
    }
    if (heroId === "dark_shaman") expect(hits).toEqual([hero.jumpLandAttack!.id]);
    else if (hero.jumpHoldAttack) expect(hits).toEqual([hero.jumpHoldAttack.id]);
  });

  it("aims Robin's bow until release, then fires once down a steep angle", () => {
    const w = duel("shadow_ranger", 1.85);
    const [a, b] = w.players;
    frames(w, 1, BTN_JUMP);
    frames(w, 8);
    frames(w, 22, BTN_ATTACK);
    expect(a).toMatchObject({ state: "HOLD_CHARGE", grounded: false });
    expect(a.bowPitch).toBeCloseTo(Math.atan2(-a.pos.y, b.pos.x - a.pos.x));
    expect(w.nextProjectileId).toBe(1);
    const held = cloneWorld(w);
    frames(held, 95, BTN_ATTACK);
    expect(held.players[0]).toMatchObject({ state: "IDLE", grounded: true });
    expect(held.nextProjectileId).toBe(1);
    frames(w, 1);
    expect(a.activeMoveId).toBe("sr_jump_atk");
    const vy = a.vel.y;
    frames(w, 3);
    expect(a.vel.y).toBeGreaterThan(vy);
    expect(a.vel.x).toBeLessThan(0);
    frames(w, 1);
    expect(w.projectiles[0].vel.y).toBeLessThan(-5);
    frames(w, 100);
    expect(w.nextProjectileId).toBe(2);
    expect(b.hp).toBe(b.maxHp - 13);
    expect(a.grounded).toBe(true);
  });

  it("can jump from a drawn bow and turn away without an aerial dash", () => {
    const w = duel("shadow_ranger", 3);
    const [a] = w.players;
    frames(w, 15, BTN_ATTACK);
    frames(w, 12, BTN_ATTACK | BTN_JUMP);
    expect(a.grounded).toBe(false);
    expect(a.vel.y).toBeCloseTo(getHero(a.heroId).jumpVelocity * 1.1);
    frames(w, 15, BTN_ATTACK | BTN_DASH, -1);
    expect(a.bowPitch).toBe(0);
    expect(a.facing).toBeCloseTo(-Math.PI / 2);
    frames(w, 5);
    expect(w.projectiles[0].vel.x).toBeLessThan(0);
  });

  it("cancels a late bow release just above the floor", () => {
    const w = duel("shadow_ranger");
    const [a] = w.players;
    frames(w, 1, BTN_JUMP);
    frames(w, 9, BTN_ATTACK);
    a.pos.y = 0.4;
    a.vel.y = -1;
    frames(w, 1);
    expect(a.state).toBe("FALL");
    frames(w, 20);
    expect(w.nextProjectileId).toBe(1);
  });

  it("does not let button mashing restart a bow shot before landing", () => {
    const w = duel("shadow_ranger", 5);
    frames(w, 1, BTN_JUMP);
    for (let i = 0; i < 56; i++) frames(w, 1, i % 3 === 0 ? BTN_ATTACK : 0);
    expect(w.nextProjectileId).toBe(2);
    expect(w.players[0].grounded).toBe(false);
  });

  it.each(["iron_knight", "titan_heavy", "kage_ninja", "wild_boxer"] as const)(
    "%s cannot trap an opponent with repeated ground charges", hero => {
      const w = duel(hero);
      const [,b] = w.players;
      const hits: string[] = [];
      for (let i = 0; i < 190 && b.state !== "KNOCKDOWN"; i++) {
        for (const e of frames(w, 1, i % 16 < 13 ? BTN_ATTACK : 0)) {
          if (e.type === "hit") hits.push(e.moveId);
        }
      }
      expect(hits[0]).toEqual(getHero(hero).holdAttack.id);
      expect(b.state).toBe("KNOCKDOWN");
      expect(hits.length).toBeLessThanOrEqual(hero === "wild_boxer" ? 5 : hero === "titan_heavy" ? 3 : 2);
      if (hero === "iron_knight") expect(hits).toEqual(["ik_hold_atk","ik_hold_atk"]);
      const hp = b.hp;
      frames(w, 15, BTN_ATTACK);
      expect(b.hp).toBe(hp);
    }
  );

  it("drops Robin's opponent after the last stagger, even without another attack", () => {
    const w = duel("shadow_ranger");
    const [a,b] = w.players;
    applyAttackHit(w, a, a.id, b, getHero(a.heroId).basicCombo[2], a.pos, a.facing);
    expect(b.state).toBe("FAINT");
    expect(b.faintTimer).toBe(120);
    frames(w, 125);
    expect(b.state).toBe("KNOCKDOWN");
    const hp = b.hp;
    frames(w, 1, BTN_ATTACK);
    frames(w, 18);
    expect(b.hp).toBe(hp);
  });

  it("throws nine arrows over nearby enemies and hits on the descent", () => {
    const w = duel("shadow_ranger", 8.7);
    frames(w, 1, BTN_SKILL_T);
    frames(w, getSkill("gale_barrage").move.startupFrames);
    expect(w.projectiles.map(p => p.move.launches)).toEqual([false,false,false,false,false,true,true,true,false]);
    expect(w.projectiles.map(p => Math.round(p.vel.y))).toEqual([11,11,12,12,12,13,13,13,14]);
    expect(frames(w, 35).some(e => e.type === "hit")).toBe(false);
    expect(w.projectiles[0].vel.y).toBeLessThan(0);
    expect(w.projectiles[0].pos.y).toBeGreaterThan(3);
    const hits = frames(w, 70).filter(e => e.type === "hit");
    expect(hits).toHaveLength(1);
    expect(w.projectiles).toHaveLength(0);
  });

  it("pushes the melee attacker away when the target wears Reflex", () => {
    const w = duel("iron_knight");
    const [a,b] = w.players;
    b.equippedGear.armor = a.equippedGear.armor;
    frames(w, 1, BTN_ATTACK);
    expect(frames(w, 12).some(e => e.type === "reflect")).toBe(true);
    const x = a.pos.x;
    frames(w, 9);
    expect(a.pos.x).toBeLessThan(x - 0.1);
  });

  it("uses the Savage bound attack once, then allows a fast getup", () => {
    const w = duel("titan_heavy");
    const [a,b] = w.players;
    const hero = getHero(a.heroId);
    expect(hero.basicCombo.map(m => m.damage)).toEqual([10,10,11]);
    expect(hero.holdAttack.superArmorFrames).toBeUndefined();
    const events = frames(w, 110, BTN_ATTACK);
    expect(events.filter(e => e.type === "ground_bounce")).toHaveLength(1);
    expect(b.state).toBe("KNOCKDOWN");
    expect(b.knockdownTimer).toBeLessThan(26);
    expect(getSkill("seismic_hammer").move.contacts?.map(m => m.canHitGrounded)).toEqual([false,true]);
  });

  it.each([BTN_SKILL_W, BTN_SKILL_A])("replaces two jump burns with skill burn from button %i", button => {
    const w = duel("fire_mage");
    const [a,b] = w.players;
    for (let attack = 1; attack <= 2; attack++) {
      frames(w, 1, BTN_JUMP);
      frames(w, 16);
      frames(w, 1, BTN_ATTACK);
      frames(w, 82);
      expect(b.hp).toBe(b.maxHp - 10 * attack);
      expect(b.burn?.maxTime).toBe(300);
      expect(b.state).toBe("KNOCKDOWN");
    }
    expect(a.state).toBe("IDLE");
    frames(w, 1, button);
    const hits = frames(w, 100).filter(e => e.type === "hit");
    expect(hits.map(e => e.damage)).toEqual([button === BTN_SKILL_W ? 25 : 15]);
    expect(b.burn).toEqual({ minTime: 81, maxTime: 360, hits: 3 });
  });

  it.each([BTN_SKILL_W, BTN_SKILL_A])("hits on each new fire cast even after two burns (%i first)", first => {
    const w = duel("fire_mage", 3);
    const [a,b] = w.players;
    w.unlimitedSkillsFor = a.id;
    const second = first === BTN_SKILL_W ? BTN_SKILL_A : BTN_SKILL_W;
    for (const [index, button] of [first, second, first, second].entries()) {
      const before = b.knockdownTimer;
      const hp = b.hp;
      const events = frames(w, 1, button);
      for (let i = 0; i < 180 && (a.state !== "IDLE" || b.state !== "KNOCKDOWN"); i++) {
        events.push(...frames(w, 1));
      }
      expect(events.filter(e => e.type === "hit")).toHaveLength(1);
      expect(b.hp).toBe(hp - (button === BTN_SKILL_W ? 25 : 15));
      expect(b.state).toBe("KNOCKDOWN");
      expect(b.burn).toEqual({ maxTime: 360, minTime: 81, hits: Math.min(3, index + 1) });
      if (index === 3) {
        expect(b.knockdownTimer).toBeLessThan(before);
        expect(events.filter(e => e.type === "hit")).toMatchObject([{ launched: false }]);
      } else {
        expect(b.knockdownTimer).toBeGreaterThan(300);
      }
    }
  });

  it("keeps jump damage after three burns, wakes quickly and starts a fresh count", () => {
    const w = duel("fire_mage");
    const [a,b] = w.players;
    const fire = getHero(a.heroId).jumpAttack;
    const shoot = () => applyAttackHit(w, a, a.id, b, fire, a.pos, a.facing);
    for (let n = 1; n <= 3; n++) {
      shoot();
      expect(b.state).toBe("AIR_JUGGLE");
      frames(w, 80);
      expect(b.state).toBe("KNOCKDOWN");
      expect(b.burn?.hits).toBe(n);
    }
    const hp = b.hp;
    shoot();
    expect(b.hp).toBe(hp - fire.damage);
    expect(b.knockdownTimer).toBe(6);
    expect(b.state).toBe("KNOCKDOWN");
    frames(w, 3);
    shoot();
    expect(b.hp).toBe(hp - 2 * fire.damage);
    expect(b.knockdownTimer).toBe(3);
    frames(w, 3);
    expect(b.state).toBe("GETUP_INVULN");
    expect(b.burn).toBeUndefined();
    frames(w, 60);
    shoot();
    expect(b.burn?.hits).toBe(1);
    expect(b.hp).toBe(hp - 3 * fire.damage);
  });

  it("keeps jump fire burning through a long fall and lets Fire Resist end it on the ground", () => {
    const w = duel("fire_mage");
    const [a,b] = w.players;
    a.grounded = false;
    a.pos.y = 15;
    applyAttackHit(w, b, b.id, a, getHero("fire_mage").jumpAttack, b.pos, b.facing);
    for (let i = 0; i < 180 && !a.grounded; i++) frames(w, 1);
    expect(w.tick).toBeGreaterThan(72);
    expect(a.knockdownTimer).toBe(300);
    expect(a.burn).toBeDefined();
    frames(w, 1, BTN_SKILL_T);
    expect(a.activeSkillSlot).toBe("trinket");
    expect(a.burn).toBeUndefined();
  });

  it("burns on fire contact, limits early wakeup, and respects fire resistance", () => {
    const w = duel("fire_mage");
    const [a,b] = w.players;
    const meteor = getSkill("meteor_strike").move;
    expect(getHero(a.heroId).basicCombo[0].burn).toBeUndefined();
    expect(getHero(a.heroId).jumpAttack.burn).toEqual({ minTime: 15, maxTime: 300 });
    expect(getHero(a.heroId).dashAttack.burn).toEqual({ minTime: 15, maxTime: 300 });
    expect(getSkill("flame_barrier").move.burn).toEqual({ minTime: 81, maxTime: 360 });
    const hit = () => applyAttackHit(w, a, a.id, b, meteor, a.pos, a.facing);
    hit();
    expect(b.burn).toEqual({ minTime: 81, maxTime: 360, hits: 1 });
    const hp = b.hp;
    for (let i = 0; i < 120 && !b.grounded; i++) frames(w, 1);
    expect(b.state).toBe("KNOCKDOWN");
    expect(b.knockdownTimer).toBe(360);
    const idle = cloneWorld(w);
    frames(idle, 359);
    expect(idle.players[1].state).toBe("KNOCKDOWN");
    frames(idle, 1);
    expect(idle.players[1].state).toBe("GETUP_INVULN");
    expect(idle.players[1].burn).toBeUndefined();
    const steer = (moveX: number) => stepWorld(w, { b: { seq: w.tick + 1, moveX, moveZ: 0, buttons: 0 } });
    steer(1);
    frames(w, 80);
    expect(b.knockdownTimer).toBe(279);
    steer(-1);
    expect(b.knockdownTimer).toBe(254);
    steer(-1);
    steer(1); // Within the 50 ms stick gap
    expect(b.knockdownTimer).toBe(252);
    frames(w, 3);
    steer(1);
    expect(b.knockdownTimer).toBe(224);
    for (let i = 0; i < 8; i++) {
      frames(w, 3);
      steer(i % 2 ? 1 : -1);
    }
    expect(b.state).toBe("GETUP_INVULN");
    expect(b.hp).toBe(hp);
    expect(b.burn).toBeUndefined();
    frames(w, 30);
    b.buffs.fireResist = 100;
    hit();
    expect(b.hp).toBe(hp);
    expect(b.burn).toBeUndefined();
  });
});

describe("Taekwon Master", () => {
  it("links four grounded attacks with separate taps", () => {
    const w = duel("taekwon");
    const [a] = w.players;
    const damage: number[] = [];
    for (let i = 0; i < 160; i++) {
      const tap = i === 0 || (a.state === "ATTACK_COMBO" && a.stateFrame === 13 && a.comboIndex < 3);
      for (const e of frames(w, 1, tap ? BTN_ATTACK : 0)) if (e.type === "hit") damage.push(e.damage);
    }
    expect(damage).toEqual([8, 8, 8, 10]);
    expect(a.state).toBe("IDLE");
  });

  it("accepts a second tap during the air combo and stops at two kicks", () => {
    const w = duel("taekwon", 1.35);
    frames(w, 1, BTN_JUMP);
    frames(w, 23);
    frames(w, 1, BTN_ATTACK);
    const hits = frames(w, 16);
    // Keep the second press down through landing. Only a new press can start a ground attack.
    hits.push(...frames(w, 72, BTN_ATTACK));
    expect(hits.filter(e => e.type === "hit").map(e => e.moveId)).toEqual(["tk_atk_jump", "tk_atk_jump_2"]);
    expect(w.players[0].grounded).toBe(true);
  });

  it.each([
    [BTN_SKILL_W, false, [15]],
    [BTN_SKILL_W, true, [10]],
    [BTN_SKILL_A, false, [12, 12]],
    [BTN_SKILL_A, true, [10, 10, 10]],
  ] as const)("uses distinct ground and air skill windows for %i (air %s)", (button, air, damage) => {
    const w = duel("taekwon", 1.85);
    if (air) {
      frames(w, 1, BTN_JUMP);
      frames(w, 14);
    }
    frames(w, 1, button);
    const events = frames(w, 120);
    expect(events.filter(e => e.type === "hit").map(e => e.damage)).toEqual(damage);
    expect(events.filter(e => e.type === "ground_bounce")).toHaveLength(air && button === BTN_SKILL_A ? 1 : 0);
  });

  it("chains the second sprint attack with a new press", () => {
    const w = duel("taekwon");
    frames(w, 1, BTN_DASH, 1);
    frames(w, 3);
    frames(w, 1, BTN_ATTACK);
    const events = [...frames(w, 35), ...frames(w, 1, BTN_ATTACK), ...frames(w, 72)];
    expect(events.filter(e => e.type === "hit").map(e => e.damage)).toEqual([8, 8, 10]);
  });

  it.each([BTN_GUARD, BTN_JUMP])("Break Fall recovers on descent with held button %i", button => {
    const w = duel("taekwon");
    const [a,b] = w.players;
    applyAttackHit(w, b, b.id, a, getHero("viking").dashAttack, b.pos, b.facing);
    const noHelm = cloneWorld(w);
    noHelm.players[0].equippedGear.helm = null;
    frames(w, 16, button);
    expect(a.state).toBe("AIR_JUGGLE");
    for (let i = 0; i < 100 && a.state === "AIR_JUGGLE"; i++) frames(w, 1, button);
    expect(a.state).toBe("BREAK_FALL");
    expect(a.pos.y).toBeGreaterThanOrEqual(0.25);
    expect(a.pos.y).toBeLessThan(1.25);
    frames(w, 8);
    expect(a).toMatchObject({ state: "LANDING", landingClip: "break_fall_land" });
    frames(w, 22);
    expect(a.state).toBe("IDLE");
    for (let i = 0; i < 120 && noHelm.players[0].state === "AIR_JUGGLE"; i++) frames(noHelm, 1, button);
    expect(noHelm.players[0].state).toBe("KNOCKDOWN");
  });

  it("Fighting locks onto the lowest eligible gauge and cannot refill itself", () => {
    const w = duel("taekwon");
    const [a] = w.players;
    a.skillGauges.weapon = 0;
    a.skillGauges.armor = 22;
    frames(w, 1, BTN_SKILL_T);
    frames(w, 12);
    expect(a.fighting?.slot).toBe("weapon");
    frames(w, 6);
    expect(a.skillGauges.weapon).toBeGreaterThan(75);
    expect(a.skillGauges.weapon).toBeLessThan(80);
    frames(w, 24);
    expect(a.skillGauges.weapon).toBe(100);
    expect(a.skillGauges.armor).toBeLessThan(25);
    expect(a.skillGauges.trinket).toBeLessThan(2);
    expect(a.fighting).toBeUndefined();
  });
});

describe("Viking", () => {
  it.each([1, -1])("throws the opponent behind the Viking facing %i with Cow Fork", side => {
    const w = duel("viking", side * 1.85);
    const [a,b] = w.players;
    a.facing *= side;
    b.facing *= side;
    frames(w, 1, BTN_SKILL_H);
    const hits = frames(w, 50).filter(e => e.type === "hit");
    expect(hits.map(h => h.damage)).toEqual([8, 8]);
    expect(b.state).toBe("AIR_JUGGLE");
    expect(b.vel.x * side).toBeLessThan(0);
    frames(w, 75);
    expect((b.pos.x - a.pos.x) * side).toBeLessThan(0);
  });

  it("requires a fresh hold for each of the three heavy swings", () => {
    const w = duel("viking");
    const [a] = w.players;
    const hits = [];
    let held = true;
    for (let i = 0; i < 200; i++) {
      if (a.state === "HOLD_ATTACK") held = a.stateFrame >= 25 && a.comboIndex < 2;
      for (const e of frames(w, 1, held ? BTN_ATTACK : 0)) {
        if (e.type === "hit") hits.push([e.moveId, e.damage]);
      }
    }
    expect(hits).toEqual([["vk_release", 15], ["vk_release_2", 15], ["vk_release_3", 15]]);
    expect(a.state).toBe("IDLE");
  });

  it("cancels the third axe swing into a jump at its ANI marker after contact", () => {
    const w = duel("viking");
    const [a] = w.players;
    const hits: number[] = [];
    for (let i = 0; i < 112 && a.grounded; ++i) {
      const button = !i || (a.comboIndex < 2 && a.stateFrame === 14) ? BTN_ATTACK :
        a.comboIndex === 2 && a.stateFrame === 14 ? BTN_JUMP : 0;
      for (const e of frames(w, 1, button)) if (e.type === "hit") hits.push(e.damage);
    }
    expect(hits).toEqual([13,13,16]);
    expect(a.state).toBe("JUMP");
    expect(a.vel.y).toBe(12);
  });

  it("adds a single weaker bound on the second airborne axe hit in the 1500 ms window", () => {
    const w = duel("viking");
    const [a,b] = w.players;
    const axe = getHero("viking").jumpAttack;
    const strike = () => applyAttackHit(w, a, a.id, b, axe, a.pos, a.facing);
    strike();
    expect(b.reboundSpeed).toBeUndefined();
    expect(b.state).toBe("AIR_JUGGLE");
    strike();
    expect(b.reboundSpeed).toBe(13);
    expect(b.reboundGravity).toBe(2.75);
    const expired = cloneWorld(w);
    strike();
    expect(b.reboundSpeed).toBe(11);
    expect(b.hp).toBe(b.maxHp - 39);
    expect(b.axeBounceUntil).toBeUndefined();
    frames(expired, 91);
    expect(expired.players[1].axeBounceUntil).toBeUndefined();
  });

  it("distinguishes a sprint launcher from the 125 ms heavy swing", () => {
    for (const held of [false, true]) {
      const w = duel("viking");
      frames(w, 1, BTN_DASH, 1);
      frames(w, 3);
      frames(w, held ? 8 : 1, BTN_ATTACK);
      const events = frames(w, 70);
      expect(events.filter(e => e.type === "hit").map(e => e.moveId)).toEqual([held ? "vk_dash_hold" : "vk_atk_dash"]);
    }
  });

  it("selects the grounded axe reaction when diving onto a standing target", () => {
    const w = duel("viking", 1.6);
    frames(w, 1, BTN_JUMP);
    frames(w, 14);
    frames(w, 1, BTN_SKILL_W);
    frames(w, 32);
    const b = w.players[1];
    expect(b).toMatchObject({ state: "KNEEL_FAINT", woundClip: "kneel_fr", woundType: 6 });
    frames(w, b.faintTimer);
    expect(b).toMatchObject({ state: "KNOCKDOWN", woundClip: "kneel_down_fr" });
  });

  it.each([
    [BTN_SKILL_W, false, [12, 18]],
    [BTN_SKILL_W, true, [15]],
    [BTN_SKILL_A, false, [15]],
    [BTN_SKILL_A, true, [15]],
    [BTN_SKILL_H, false, [8, 8]],
  ] as const)("applies each axe or horn contact for button %i (jump %s)", (button, jump, damage) => {
    const w = duel("viking", 1.6);
    if (jump) {
      frames(w, 1, BTN_JUMP);
      frames(w, 14);
    }
    frames(w, 1, button);
    const hits = frames(w, 90).filter(e => e.type === "hit");
    expect(hits.map(e => e.damage)).toEqual(damage);
  });

  it("uses aerial Axe Dance to bounce a downed opponent once without a second damage event", () => {
    const w = duel("viking", 1.6);
    const [, b] = w.players;
    b.state = "KNOCKDOWN";
    b.knockdownTimer = 120;
    frames(w, 1, BTN_JUMP);
    frames(w, 14);
    frames(w, 1, BTN_SKILL_W);
    const hit = frames(w, 32);
    expect(b).toMatchObject({ state: "AIR_JUGGLE", reboundGravity: 3, reboundSpeed: 15 });
    const events = [...hit, ...frames(w, 90)];
    expect(events.filter(e => e.type === "ground_bounce")).toHaveLength(1);
    expect(events.filter(e => e.type === "hit")).toHaveLength(1);
    expect(b.hp).toBe(b.maxHp - 15);
  });

  it("repels a melee attack with Back Guard only from behind", () => {
    for (const rear of [false, true]) {
      const w = duel("titan_heavy");
      const [a,b] = w.players;
      b.equippedGear.trinket = "back_guard";
      if (rear) b.facing = a.facing;
      frames(w, 1, BTN_ATTACK);
      const events = frames(w, 14);
      expect(b.maxHp - b.hp).toBe(rear ? 5 : 10);
      expect(events.some(e => e.type === "reflect" && e.backGuard)).toBe(rear);
      if (rear) {
        expect(a.state).toBe("HITSTUN");
        expect(a.vel.x).toBeLessThan(0);
      }
    }
  });
});

describe("Wounds, armor loss and landing", () => {
  it("gear loss leaves basic stagger, stun and launch reactions unchanged", () => {
    for (const move of [getHero("iron_knight").basicCombo[0], getHero("iron_knight").holdAttack,
      getHero("viking").dashAttack]) {
      const w = duel("iron_knight");
      const full = cloneWorld(w);
      w.players[1].hp = 1;
      for (const world of [full, w]) {
        const [a,b] = world.players;
        applyAttackHit(world, a, a.id, b, move, a.pos, a.facing);
      }
      const b = full.players[1];
      expect(w.players[1].equippedGear.helm).toBeNull();
      expect(w.players[1]).toMatchObject({ state: b.state, grounded: b.grounded, vel: b.vel,
        hitstunTimer: b.hitstunTimer, faintTimer: b.faintTimer });
      expect(w.events.filter(e => e.type === "hit")).toEqual(full.events.filter(e => e.type === "hit"));
    }
  });

  it("strips one piece per lethal contact, then KOs on the next hit", () => {
    const w = duel("iron_knight");
    const [a, b] = w.players;
    const move = getHero(a.heroId).basicCombo[0];
    const strike = () => applyAttackHit(w, a, a.id, b, move, a.pos, a.facing);
    b.hp = 3;
    for (const slot of ["helm", "trinket", "armor", "weapon"] as const) {
      strike();
      expect(b.equippedGear[slot]).toBeNull();
      expect(b.hp).toBe(1);
      expect(b.roster[0].hp).toBe(1);
      expect(w.events.some(e => e.type === "ko")).toBe(false);
    }
    strike();
    expect(w.events.filter(e => e.type === "gear_drop").map(e => e.slot))
      .toEqual(["helm", "trinket", "armor", "weapon"]);
    expect(w.events.filter(e => e.type === "ko")).toHaveLength(1);
  });

  it("does not drop two gears on one lethal disarm, or strip gear on a blocked hit", () => {
    const w = duel("wild_boxer");
    const [a, b] = w.players;
    b.hp = 1;
    b.state = "GUARD";
    b.guard = 1;
    applyAttackHit(w, a, a.id, b, getHero(a.heroId).basicCombo[0], a.pos, a.facing);
    expect(b.state).toBe("GUARD_BREAK");
    expect(w.droppedGears).toHaveLength(0);
    const disarm = { ...getSkill("champion_roar").move, damage: 1 };
    applyAttackHit(w, a, a.id, b, disarm, a.pos, a.facing);
    expect(w.droppedGears.map(g => g.slot)).toEqual(["helm"]);
    expect(b.hp).toBe(1);
  });

  it.each(["FALL", "AIR_JUGGLE"] as const)("catches a descending %s with AD and stays stunned on landing", state => {
    const w = duel("iron_knight", 1.4);
    const [a,b] = w.players;
    b.state = state;
    // Keep FALL airborne at AD contact with Savage's 32 m/s² room gravity.
    b.pos.y = state === "FALL" ? 4.4 : 3.6;
    b.vel.y = -1;
    b.grounded = false;
    b.reboundSpeed = 13;
    b.juggleCount = 1;
    frames(w, 1, BTN_SKILL_H);
    const events = frames(w, getSkill("sky_breaker").move.startupFrames);
    expect(events.some(e => e.type === "faint")).toBe(true);
    expect(b).toMatchObject({ state: "FAINT", grounded: false, faintTimer: 168, juggleCount: 0 });
    expect(b.vel.y).toBeLessThan(0);
    expect(frames(w, 30).some(e => e.type === "ground_bounce")).toBe(false);
    expect(b).toMatchObject({ state: "FAINT", grounded: true });
    b.state = "KNOCKDOWN";
    b.knockdownTimer = 40;
    const hp = b.hp;
    applyAttackHit(w, a, a.id, b, getSkill("sky_breaker").move, a.pos, a.facing);
    expect(b.hp).toBe(hp);
    expect(b.state).toBe("KNOCKDOWN");
  });

  it("refreshes Knight AD after a standing stun and on consecutive casts", () => {
    const w = duel("iron_knight", 1.4);
    const [a,b] = w.players;
    w.unlimitedSkillsFor = a.id;
    applyAttackHit(w, a, a.id, b, getHero(a.heroId).holdAttack, a.pos, a.facing);
    expect(b.state).toBe("FAINT");
    frames(w, 8);
    for (let i = 0; i < 3; i++) {
      frames(w, 1, BTN_SKILL_H);
      const events = frames(w, 55);
      expect(events.filter(e => e.type === "faint")).toHaveLength(1);
      expect(b.state).toBe("FAINT");
      expect(b.faintTimer).toBeGreaterThan(130);
    }
  });

  it("accepts held guard during the allowed part of a light wound", () => {
    const w = duel("kage_ninja");
    const [a, b] = w.players;
    const move = getHero("iron_knight").basicCombo[0];
    applyAttackHit(w, b, b.id, a, move, b.pos, b.facing);
    // The first six ticks of hitstop advance wound time at half speed.
    frames(w, 17, BTN_GUARD);
    expect(a.stateFrame).toBe(14);
    expect(a.state).toBe("HITSTUN");
    frames(w, 1, BTN_GUARD);
    expect(a.state).toBe("GUARD");
    const hp = a.hp;
    applyAttackHit(w, b, b.id, a, move, b.pos, b.facing);
    expect(a.hp).toBe(hp);
  });

  it("keeps guard locked during a true stun", () => {
    const w = duel("wild_boxer");
    const [a, b] = w.players;
    applyAttackHit(w, b, b.id, a, getSkill("sky_breaker").move, b.pos, b.facing);
    frames(w, 50, BTN_GUARD);
    expect(a.state).toBe("FAINT");
  });

  it("credits a lethal impact to the launcher only when no gear remains", () => {
    for (const armed of [true, false]) {
      const w = duel("wild_boxer", 1.5);
      const [a, b] = w.players;
      b.hp = 20;
      if (!armed) for (const slot of GEAR_SLOTS) b.equippedGear[slot] = null;
      frames(w, 1, BTN_SKILL_W);
      const events = frames(w, 225);
      expect(events.filter(e => e.type === "fall_damage")).toHaveLength(1);
      if (armed) {
        expect(b.hp).toBe(1);
        expect(w.droppedGears.map(g => g.slot)).toEqual(["helm"]);
        expect(a.kills).toBe(0);
      } else {
        expect(events.filter(e => e.type === "ko")).toMatchObject([{ killerId: a.id }]);
        expect(a.kills).toBe(1);
      }
    }
  });

  it.each([
    ["shadow_ranger", BTN_SKILL_H, 5],
    ["wild_boxer", BTN_SKILL_W, 10],
  ] as const)("applies one separate impact for %s on landing", (hero, button, damage) => {
    const w = duel(hero, 1.5);
    const b = w.players[1];
    frames(w, 1, button);
    expect(frames(w, 80).some(e => e.type === "fall_damage")).toBe(false);
    expect(b.state).toBe("AIR_JUGGLE");
    expect(b.hp).toBe(b.maxHp - damage);
    const impacts = frames(w, 180).filter(e => e.type === "fall_damage");
    expect(impacts).toHaveLength(1);
    expect(impacts[0]).toMatchObject({ targetId: b.id, damage: 30 });
    expect(b.hp).toBe(b.maxHp - damage - 30);
  });
});

describe("Starter weapon reactions and reserves", () => {
  it.each([
    ["shadow_ranger", BTN_SKILL_H],
    ["wild_boxer", BTN_SKILL_W],
  ] as const)("%s bounces a high fall only once before the knock_down marker", (hero, button) => {
    const w = duel(hero, 1.5);
    const b = w.players[1];
    frames(w, 1, button);
    for (let i = 0; i < 240 && b.impactFloor === undefined; i++) frames(w, 1);
    expect(w.events.map(e => e.type)).toEqual(expect.arrayContaining(["fall_damage", "ground_bounce"]));
    expect(b.impactFloor).toBe(0);
    const hp = b.hp;
    frames(w, 9);
    expect(b.grounded).toBe(false);
    expect(b.pos.y).toBeGreaterThan(1.5);
    const events = frames(w, 18);
    expect(b.grounded).toBe(true);
    expect(b.pos.y).toBe(0);
    expect(b.state).toBe("KNOCKDOWN");
    expect(events.some(e => e.type === "ground_bounce" || e.type === "fall_damage")).toBe(false);
    expect(b.hp).toBe(hp);
  });

  it.each(["KNOCKDOWN", "JUMP", "AIR_JUGGLE", "GETUP_INVULN", "GUARD"] as const)(
    "applies War Cry once to a nearby target in %s without dealing damage", state => {
      const w = duel("titan_heavy", 1.8);
      const b = w.players[1];
      const cry = getSkill("colossus_leap").move;
      frames(w, 1, BTN_SKILL_T);
      frames(w, cry.startupFrames - 1);
      b.state = state;
      b.stateFrame = 0;
      if (state === "KNOCKDOWN") {
        b.knockdownTimer = 12;
      }
      if (state === "GETUP_INVULN") b.invulnTimer = 25;
      if (state === "JUMP" || state === "AIR_JUGGLE") {
        b.grounded = false;
        b.pos.y = 7;
      }
      const events = frames(w, 1);
      expect(events.filter(e => e.type === "faint")).toHaveLength(1);
      expect(b.warCryUntil).toBe(w.tick + 180);
      if (!b.grounded) expect(b.pos.y).toBeGreaterThan(6);
      expect(frames(w, 179).some(e => e.type === "faint")).toBe(false);
      expect(b.hp).toBe(b.maxHp);
      expect(b.state).toBe(state === "GETUP_INVULN" || state === "GUARD" ? "FAINT" : "KNOCKDOWN");
      frames(w, 15);
      expect(b.state).toBe("IDLE");
    }
  );

  it("catches a late entry into War Cry during its 600 ms window only", () => {
    const w = duel("titan_heavy", 4);
    frames(w, 1, BTN_SKILL_T);
    frames(w, getSkill("colossus_leap").move.startupFrames + 34);
    const late = cloneWorld(w);
    w.players[1].pos.x = 2.4;
    expect(frames(w, 1).some(e => e.type === "faint")).toBe(true);
    frames(late, 1);
    late.players[1].pos.x = 2.4;
    expect(frames(late, 30).some(e => e.type === "faint")).toBe(false);
  });

  it("pushes standing Robin targets back and juggles airborne ones", () => {
    const w = duel("shadow_ranger", 4);
    const b = w.players[1];
    frames(w, 22, BTN_ATTACK);
    frames(w, 13);
    const air = cloneWorld(w);
    air.players[1].grounded = false;
    air.players[1].pos.y = 0.5;
    const hits = frames(w, 5).filter(e => e.type === "hit");
    expect(hits).toMatchObject([{ launched: false }]);
    expect(b.state).toBe("HITSTUN");
    expect(b.woundClip).toBe("wound_public_wound_04_action_fr");
    frames(w, 42);
    expect(b.pos.x).toBeGreaterThan(5.5);
    expect(b.state).toBe("IDLE");
    frames(air, 5);
    expect(air.players[1].state).toBe("AIR_JUGGLE");
  });

  it.each(["DDD", "DDH", "DHD", "DHH", "HDD", "HDH", "HHD", "HHH"])(
    "lands the three correct Savage swings against a close opponent in %s", sequence => {
      const w = duel("titan_heavy");
      const [a] = w.players;
      const moves: string[] = [];
      const hits: string[] = [];
      for (let i = 0; i < 185; i++) {
        const reserve = a.state === "HOLD_ATTACK" ? 24 : 12;
        const branching = a.state === "ATTACK_COMBO" && a.stateFrame === 0;
        const held = i === 0 || (branching ? sequence[a.comboIndex] === "H" :
          a.activeMoveId && a.comboIndex < 2 && (a.stateFrame === reserve ||
            (a.reservedAttack && sequence[a.comboIndex + 1] === "H")));
        for (const e of frames(w, 1, held ? BTN_ATTACK : 0)) {
          if (e.type === "swing") moves.push(a.activeMoveId!);
          if (e.type === "hit") hits.push(e.moveId);
        }
      }
      expect(moves).toEqual([...sequence].map((kind, i) => kind === "D" ? "th_atk_" + (i + 1) :
        ["th_hold_atk", "th_hold_2", "th_hold_3"][i]));
      expect(hits).toEqual(moves);
    }
  );

  it("tracks a moving opponent until Savage's tracking_e marker without turning behind", () => {
    const w = duel("titan_heavy", 2);
    const [a,b] = w.players;
    frames(w, CHARGE_PROFILE.titan_heavy.start, BTN_ATTACK);
    b.pos.z = 0.7;
    frames(w, 3);
    expect(a.facing).toBeLessThan(Math.PI / 2);
    const facing = a.facing;
    b.pos.x = -2;
    frames(w, 15);
    expect(a.facing).toBe(facing);
    b.pos.x = 2;
    b.pos.z = -0.4;
    frames(w, 3);
    expect(a.facing).toBe(facing);
  });

  it("finishes Savage's charged swing before accepting held guard", () => {
    const w = duel("titan_heavy", 9);
    frames(w, CHARGE_PROFILE.titan_heavy.start, BTN_ATTACK);
    frames(w, 44, BTN_GUARD);
    expect(w.players[0].activeMoveId).toBe("th_hold_atk");
    frames(w, 2, BTN_GUARD);
    expect(w.players[0].state).toBe("GUARD");
  });

  it("plays the entire third Savage swing when walking forward", () => {
    const w = duel("titan_heavy", 9);
    const a = w.players[0];
    for (let i = 0; i < 3; i++) {
      frames(w, 1, BTN_ATTACK);
      frames(w, 23, 0, 1);
    }
    expect(a.activeMoveId).toBe("th_atk_3");
    frames(w, 16, 0, 1);
    expect(a.activeMoveId).toBeNull();
  });

  it("carries part of a fall into a bound and applies the secondary push on impact", () => {
    const w = duel("titan_heavy");
    const [a,b] = w.players;
    b.grounded = false;
    b.pos.y = 1;
    b.vel.y = -8;
    applyAttackHit(w, a, a.id, b, getHero(a.heroId).holdAttack, a.pos, a.facing);
    expect(b.vel.y).toBeCloseTo(4.11 - 8 * 0.25);
    for (let i = 0; i < 60 && !b.bouncedInJuggle; i++) frames(w, 1);
    expect(b.vel.y).toBeCloseTo(13);
    expect(b.vel.x).toBeCloseTo(0.8);
    expect(frames(w, 65).some(e => e.type === "ground_bounce")).toBe(false);
    expect(b.woundClip).toBe("bound_down_fr");
  });

  it("keeps only the remaining Savage combo delay when stepping", () => {
    const w = duel("titan_heavy", 9);
    frames(w, 1, BTN_ATTACK);
    frames(w, 9);
    frames(w, 1, BTN_ATTACK); // early, before key_reserve
    frames(w, 14, 0, 1);
    expect(w.players[0].state).toBe("RUN");
    const expired = cloneWorld(w);
    frames(w, 12, 0, 1);
    frames(w, 1, BTN_ATTACK);
    expect(w.players[0].activeMoveId).toBe("th_atk_2");
    frames(expired, 15, 0, 1);
    frames(expired, 1, BTN_ATTACK);
    expect(expired.players[0].activeMoveId).toBe("th_atk_1");
  });

  it("lets Savage reserve three separate holds against the same victim", () => {
    const w = duel("titan_heavy", 1.5);
    const [a, b] = w.players;
    const hits: string[] = [];
    let hold = true;
    for (let i = 0; i < 190; i++) {
      if (a.state === "HOLD_ATTACK") hold = a.comboIndex < 2 && a.stateFrame >= 24;
      for (const event of frames(w, 1, hold ? BTN_ATTACK : 0)) {
        if (event.type === "hit") hits.push(event.moveId);
      }
    }
    expect(hits).toEqual(["th_hold_atk", "th_hold_2", "th_hold_3"]);
    expect(b.hp).toBe(b.maxHp - 33);
    expect(a.activeMoveId).toBeNull();
  });

  it("keeps neutral aerial Nuclear Punch in place and permits a directed slide", () => {
    const w = duel("wild_boxer", 1.5);
    const a = w.players[0];
    frames(w, 1, BTN_JUMP);
    frames(w, 10);
    const x = a.pos.x;
    frames(w, 1, BTN_SKILL_W);
    const directed = cloneWorld(w);
    expect(a.activeMoveId).toBe("skill_nuclear_punch_air");
    frames(w, 14);
    expect(a.vel.y).toBe(9);
    expect(frames(w, 80).some(e => e.type === "hit")).toBe(true);
    expect(a.pos.x).toBeCloseTo(x);
    frames(directed, 36, 0, 1);
    expect(directed.players[0].pos.x).toBeGreaterThan(x + 1);
  });
});

describe("Origin review: Robin, Savage and Fire Mage", () => {
  it.each([7, 22])("007-03 drops a standing KO on an arrow after holding D for %i ticks", duration => {
    const w = duel("shadow_ranger", 3);
    const [a,b] = w.players;
    applyAttackHit(w, a, a.id, b, getHero(a.heroId).basicCombo[2], a.pos, a.facing);
    expect(b.woundType).toBe(5);
    frames(w, 10);
    frames(w, duration, BTN_ATTACK);
    const x = b.pos.x;
    const hit = frames(w, 25).find(e => e.type === "hit");
    expect(hit).toMatchObject({ launched: true, moveId: getHero(a.heroId).holdAttack.id });
    expect(b.state).toBe("KNOCKDOWN");
    expect(b.pos.x).toBeCloseTo(x, 1);
  });

  it.each([-1, 1])("007-10 crosses the attacker and fires back, direction %i", side => {
    const w = duel("shadow_ranger");
    const [a,b] = w.players;
    b.pos.x *= side;
    a.facing *= side;
    frames(w, 1, BTN_GUARD);
    applyAttackHit(w, b, b.id, a, getHero(b.heroId).basicCombo[0], b.pos, b.facing);
    expect(a.blockCounterWindow).toBeGreaterThan(0);
    frames(w, 6, BTN_GUARD);
    frames(w, 1, BTN_GUARD | BTN_ATTACK);
    expect(a.state).toBe("GUARD_COUNTER");
    frames(w, 29);
    expect((a.pos.x - b.pos.x) * side).toBeGreaterThan(0);
    expect(b.hp).toBe(b.maxHp);
    const hits = frames(w, 15).filter(e => e.type === "hit");
    expect(hits).toMatchObject([{ moveId: "sr_counter_atk", launched: false }]);
    expect(b.vel.x * side).toBeLessThan(0);
  });

  it("006-02/03 uses the normal and charged slide distances from force and room friction", () => {
    for (const [duration, distance] of [[1, 0.5], [12, 0.6]]) {
      const w = duel("titan_heavy", 8);
      frames(w, duration, BTN_ATTACK);
      frames(w, 22);
      expect(w.players[0].pos.x).toBeCloseTo(distance);
    }
  });

  it("006-04 a tap and a hold at the apex produce different hits, only the hold bounces", () => {
    const w = duel("titan_heavy");
    frames(w, 1, BTN_JUMP);
    frames(w, 22);
    const held = cloneWorld(w);
    frames(w, 1, BTN_ATTACK);
    const taps = frames(w, 80);
    expect(taps.filter(e => e.type === "hit")).toMatchObject([{ moveId: "th_jump_atk" }]);
    expect(taps.some(e => e.type === "ground_bounce")).toBe(false);
    frames(held, 11, BTN_ATTACK);
    expect(held.players[0].vel.y).toBe(0);
    frames(held, 1);
    expect(held.players[0].vel.y).toBeCloseTo(-35 / 60);
    const swings = frames(held, 70);
    expect(swings.filter(e => e.type === "hit")).toMatchObject([{ moveId: "th_jump_hold_atk" }]);
    expect(swings.filter(e => e.type === "ground_bounce")).toHaveLength(1);
  });

  it("006-05 separates sword and wave at close range and stops the wave at a cliff", () => {
    const w = duel("titan_heavy");
    frames(w, 1, BTN_SKILL_W);
    const hits = frames(w, 35).filter(e => e.type === "hit");
    expect(hits.map(e => e.damage)).toEqual([12, 18]);
    expect(w.projectiles).toHaveLength(1);
    const shot = w.projectiles[0];
    shot.pos.x = 60;
    frames(w, 1);
    expect(w.projectiles).toHaveLength(0);
  });

  it("006-06 applies Giant to outgoing damage for 15 seconds, then restores normal size and damage", () => {
    const w = duel("titan_heavy");
    const [a,b] = w.players;
    const height = fighterHurtbox(a).height;
    frames(w, 1, BTN_SKILL_A);
    frames(w, 21);
    expect(fighterHurtbox(a).height).toBeCloseTo(height * 1.5);
    frames(w, 50);
    frames(w, 1, BTN_ATTACK);
    expect(frames(w, 40).filter(e => e.type === "hit")).toMatchObject([{ damage: 12 }]);
    frames(w, a.buffs.giant - 1);
    expect(a.buffs.giant).toBe(1);
    frames(w, 1);
    expect(fighterHurtbox(a).height).toBe(height);
    b.pos.x = a.pos.x + 1.85;
    frames(w, 1, BTN_ATTACK);
    expect(frames(w, 40).filter(e => e.type === "hit")).toMatchObject([{ damage: 10 }]);
  });

  it("006-09 normal swings block, charged ground swings break through S", () => {
    const w = duel("titan_heavy");
    const [a,b] = w.players;
    const hero = getHero(a.heroId);
    b.state = "GUARD";
    b.stateFrame = 15;
    applyAttackHit(w, a, a.id, b, hero.basicCombo[0], a.pos, a.facing);
    expect(b.hp).toBe(b.maxHp);
    expect(b.guard).toBeLessThan(b.maxGuard);
    applyAttackHit(w, a, a.id, b, hero.holdAttack, a.pos, a.facing);
    expect(b.hp).toBe(b.maxHp - 11);
    expect(b.state).toBe("AIR_JUGGLE");
  });

  it("006-10 a fresh block interrupts a melee swing, late guard only blocks", () => {
    const w = duel("titan_heavy");
    const [a,b] = w.players;
    frames(w, 1, BTN_GUARD);
    const strike = getHero(b.heroId).basicCombo[0];
    b.activeMoveId = strike.id;
    b.state = "ATTACK_COMBO";
    const late = cloneWorld(w);
    applyAttackHit(w, b, b.id, a, strike, b.pos, b.facing);
    expect(b.activeMoveId).toBeNull();
    expect(b.vel.x).toBeGreaterThan(0);
    expect(a.blockCounterWindow).toBe(0);
    const [c,d] = late.players;
    c.stateFrame = 5;
    applyAttackHit(late, d, d.id, c, strike, d.pos, d.facing);
    expect(d.activeMoveId).toBe(strike.id);
    expect(c.hp).toBe(c.maxHp);
  });

  it.each([1, 20])("004-04 uses the air jump marker and one descending fireball for %i D ticks", hold => {
    const w = duel("fire_mage", 3.1);
    const [a] = w.players;
    frames(w, 1, BTN_JUMP);
    frames(w, 16);
    frames(w, 1, BTN_ATTACK);
    const vy = a.vel.y;
    frames(w, 3, hold > 1 ? BTN_ATTACK : 0);
    expect(a.vel.y).toBeGreaterThan(vy);
    expect(a.vel.x).toBeLessThan(0);
    frames(w, 6, hold > 1 ? BTN_ATTACK : 0);
    expect(w.projectiles).toHaveLength(1);
    expect(w.projectiles[0].vel.y).toBeLessThan(0);
    frames(w, Math.max(0, hold - 10), BTN_ATTACK);
    frames(w, 60);
    expect(w.nextProjectileId).toBe(2);
    expect(w.players[1].burn?.hits).toBe(1);
  });

  it("004-09 lets the dummy get up after four consecutive aerial hits with full damage", () => {
    const w = duel("fire_mage");
    const [a,b] = w.players;
    for (let n = 1; n <= 4; n++) {
      a.pos.x = b.pos.x - 1.85;
      frames(w, 1, BTN_JUMP);
      frames(w, 16);
      frames(w, 1, BTN_ATTACK);
      frames(w, 80);
      expect(b.hp).toBe(b.maxHp - 10 * n);
      expect(b.state).toBe(n < 4 ? "KNOCKDOWN" : "IDLE");
    }
    expect(b.burn).toBeUndefined();
  });

  it.each(["fire_mage", "titan_heavy"] as const)("004-10 the staff blocks behind without a D counter on %s", id => {
    const w = duel(id);
    const [a,b] = w.players;
    a.equippedGear.weapon = getHero("fire_mage").defaultSkills.weapon;
    b.pos.x *= -1;
    frames(w, 1, BTN_GUARD);
    applyAttackHit(w, b, b.id, a, getHero(b.heroId).basicCombo[0], b.pos, b.facing);
    expect(a.hp).toBe(a.maxHp);
    expect(a.blockCounterWindow).toBe(0);
    frames(w, 5, BTN_GUARD | BTN_ATTACK);
    expect(a.state).toBe("GUARD");
  });
});
