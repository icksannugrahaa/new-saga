// Read the same Shipping configuration as the animations. Keep the original
// item codes as the join key against the server catalog.
import { expansion } from "./expansion.mjs";
const roster = {
  ...expansion,
  iron_knight: "001", fire_mage: "004", titan_heavy: "006",
  shadow_ranger: "007", wild_boxer: "015", kage_ninja: "017", viking: "016", taekwon: "019",
};

export function ini(rs, file) {
  const entry = rs.byLowerPath.get("config/" + file + ".ini");
  if (!entry) throw Error("Missing client config " + file);
  const data = {};
  let section;
  for (const line of new TextDecoder("euc-kr").decode(rs.read(entry)).split(/\r?\n/)) {
    const text = line.split(/;|\/\//)[0].trim();
    if (text.startsWith("[")) section = data[text.slice(1, -1).toLowerCase()] = {};
    const i = text.indexOf("=");
    if (!section || i <= 0) continue;
    const value = text.slice(i+1).trim();
    section[text.slice(0,i).trim().toLowerCase()] = /^-?\d+(\.\d*)?f?$/i.test(value) ? parseFloat(value) : value;
  }
  return data;
}

// Some Shipping files spell max_angle as autotatget_max_angle.
function targeting(source, prefix = "") {
  const range = source[prefix + "autotarget_range"];
  if (!range) return;
  return {
    range: range / 100,
    near: source[prefix + "autotarget_max_angle"] ?? source[prefix + "autotatget_max_angle"] ?? 150,
    far: source[prefix + "autotarget_min_angle"] ?? 60,
    down: source[prefix + "autotarget_down_state"] === 1 || undefined,
  };
}

export function clientConfig(rs, clips, castEffects, shared) {
  const { common, recovery_gauge: gauge, character1: human, animation } = ini(rs, "sp2_char");
  // ioWeapon::InitStaticValue indexes the constants by BlowTargetType.
  const power = ini(rs, "sp2_attack_attribute").static_value;
  const blowTypes = ["weak", "blow", "flatten", "mid_stiff", "str_stiff",
    "stand_ko", "stand_ko2", "blow2", "blow3", "boundblow", "mid_blow",
    "getup", "getup_stand_ko", "blow_extend"];
  // ioAniCollisionBoxGrp::InitBoxList reads CMS 5500, unlike terrain CMS 5000.
  function boxes(file, scale, offset = 0) {
    if (!file) return {};
    const buf = rs.read(rs.byLowerPath.get("resource/mesh/" + file.toLowerCase()));
    if (buf.toString("ascii", 0, 3) !== "CMS" || buf.readInt32LE(4) !== 5500) throw Error("Invalid contact mesh " + file);
    const result = {};
    let cursor = 12;
    for (let i = 0; i < buf.readInt32LE(8); i++) {
      const id = buf.readInt32LE(cursor);
      const data = Array.from({length: 15}, (_, j) => buf.readFloatLE(cursor + 4 + 4*j));
      const len = buf.readInt32LE(cursor + 64);
      cursor += 68;
      const bone = buf.toString("ascii", cursor, cursor + len);
      cursor += len;
      result[["l_hand","r_hand","l_foot","r_foot","l_weapon","r_weapon"][id]] = { bone, data, scale, offset };
    }
    return result;
  }
  const bindings = { human: boxes(human.default_collision_mesh, common.attack_collision_box_rate) };
  function wound(name) {
    if (!name) return;
    const key = "wound_" + name.toLowerCase().replace(/\.ani$/, "");
    for (const side of ["fr", "bk"]) {
      shared[key + "_" + side] = [key.slice(6) + "_" + side + ".ani", name.toLowerCase()];
    }
    return key;
  }
  for (const [side, suffix] of [["fr", ""], ["bk", "_back"]]) {
    shared["bound_" + side] = [animation["ani_bound_blow" + suffix + "_action"]];
    shared["rebound_" + side] = [animation["ani_bound_blow2" + suffix + "_action"]];
    shared["bound_down_" + side] = [animation["ani_bound_down" + suffix + "_action"]];
  }
  shared.impact_fr = [animation.ani_fall_down_action];
  shared.impact_bk = [animation.ani_fall_back_down_action];
  shared.kneel_fr = [animation.ani_stand_ko2_action];
  shared.kneel_bk = [animation.ani_back_stand_ko2_action];
  shared.kneel_down_fr = [animation.ani_stand_ko2_down];
  shared.kneel_down_bk = [animation.ani_back_stand_ko2_down];
  shared.stand_fr = [animation.ani_stand_ko_action];
  shared.stand_bk = [animation.ani_back_stand_ko_action];
  shared.stand_down_fr = [animation.ani_stand_ko_down];
  shared.stand_down_bk = [animation.ani_back_stand_ko_down];
  const heroes = {}, skills = {}, attacks = {}, buffs = {};
  function actionsFor(weapon, attributes, moves, clip) {
    const attack = index => {
      const a = attributes["attribute" + index];
      if (!index) return;
      if (!a) throw Error("Unknown attribute " + index);
      // Base damage and unmodified power, converted from cm/s. The web
      // simulation applies temporary gear effects and juggle decay at contact.
      const velocity = axis => {
        const name = axis + "_power";
        const baseline = power[blowTypes[a.blow_target]+"_"+name+"_const"];
        const value = ((a.damage_rate ?? 0) * power[name+"_control"] + baseline) * a[name] / 100;
        if (a[name] == null || a.blow_target == null) return 0;
        if (!Number.isFinite(value)) throw Error("Invalid " + axis + " for " + index);
        return +value.toFixed(5);
      };
      attacks[index] = {
        sound: a.wounded_sound, blockSound: a.defensed_sound, damage: a.damage_rate ?? 0, push: velocity("push"), blow: velocity("blow"),
        airPush: velocity("air_push"), airBlow: velocity("air_blow"),
        reversePush: a.attack_direction_type === 1 && a.push_angle === 180 || undefined,
        startHeight: a.start_height / 100 || undefined,
        speed: (a.move_speed ?? a.start_speed) / 100 || undefined, pitch: a.change_angle_v1 || undefined, range: a.move_range / 100 || undefined,
        angle: a.change_angle_h1, radius: a.explosion_range / 100 || undefined,
        terrainGap: a.enable_move_gap_height / 100 || undefined,
        guardRate: a.wounded_defense_enable_rate, guardBreak: a.defense_break_type, target: a.blow_target ?? 0,
        down: a.enable_down_attack === 1 || undefined,
        downPush: a.enable_down_attack ? a.down_state_push_power_rate : undefined,
        downBlow: a.enable_down_attack ? a.down_state_blow_power_rate : undefined,
        mineDelay: a.mine_trace_delay, refresh: a.collision_list_refresh_time,
        blastMs: a.throw_explosion_duration, jumpAngle: a.jump_floating_angle, returnMs: a.return_duration,
        lift: a.float_power / 100 || undefined, collisionMs: a.collision_delay,
        // ioWeapon::GetBoundBlowPower applies the air blow constant to the bound damage.
        rebound: a.bound_blow_jump_power && a.bound_blow_jump_power *
          (power.boundblow_air_blow_power_const + power.air_blow_power_control * (a.bound_blow_damage_rate ?? 0)) / 100,
        reboundPush: a.bound_blow_force_power && a.bound_blow_force_power *
          (power.boundblow_air_push_power_const + power.air_push_power_control * (a.bound_blow_damage_rate ?? 0)) / 100,
        reboundGravity: a.bound_blow_gravity_rate,
        fastGetup: a.target_buff1 === "000_Fast_Getup" || undefined,
        burn: /^004(MB_Dash_Effect|_Fire_BurnState_)/.test(a.target_buff1) ? a.target_buff1 : undefined,
      };
      return index;
    };
    function itemMove(key, name) {
      if (!weapon[name]) return;
      clip(key, weapon[name]);
      const field = suffix => weapon[name + "_" + suffix];
      if (field("end_animation")) clip("return_" + key, field("end_animation"));
      moves[key] = {
        reaction: wound(field("type1_wounded")), returnRate: field("end_time_rate"),
        rate: field("time_rate") ?? 1, pre: field("pre_delay") ?? 0, delay: field("delay") ?? 0,
        hits: Array.from({length: field("type_count") ?? 1}, (_, i) => attack(field("type" + (i+1)))).filter(Boolean),
        wound: field("type1_wounded_time"), force: field("force_move1"), friction: field("force_friction1"),
        force2: field("force_move2"), friction2: field("force_friction2"),
      };
    }
    return { attack, itemMove };
  }

  // Without a weapon the client falls back to character1 and attack group 000.
  const hand = { moves: {}, jump: human.jump_power / 100, dash: human.dash_run_max_speed_rate };
  const sharedClip = (key, name) => { shared[key] = [name.toLowerCase()]; };
  sharedClip("hand_idle", animation.ani_hand_delay);
  sharedClip("hand_run", "public_normal_run.ani");
  sharedClip("hand_dash", human.dash_animation);
  sharedClip("hand_guard", human.ani_defense);
  const group = ini(rs, "mercenary/000/000_attack");
  const handActions = actionsFor(human, group, hand.moves, sharedClip);
  for (let i = 1; i <= human.max_combo; i++) handActions.itemMove("hand_" + i, "normal_attack0" + i);
  handActions.itemMove("hand_dash_attack", "dash_attack");
  handActions.itemMove("hand_jump_attack", "jump_attack");
  heroes.human = hand;

  // Target reactions are shared because any fighter can be hit by these pieces of gear.
  const reactions = {
    "002_Terror_Stun": "captain_hook.skill_helm", "005_Cleansing_Stun": "cyber_medic.skill_helm",
    "010_Order_Move": "infantryman.skill_helm", "011_ElectricShock_3sec": "space_trooper.skill_armor",
    "020_MindContral_State": "dark_shaman.skill_weapon", "020_CurseDoll_Stun": "dark_shaman.skill_trinket",
    "021_SmileBox_Stun": "smile_joker.skill_helm", "022_Photo_Stun": "treasure_hunter.skill_trinket",
    "024MB_SD_Stun": "lightning_mage.skill_weapon", "024MB_ASD_Stun": "lightning_mage.skill_armor",
    "024MB_AS_Stun": "lightning_mage.skill_trinket", "027b_Roar_Stun": "wild_tiger.skill_helm",
    "028b_AD_Stun": "desert_blader.skill_helm",
  };
  const areas = Object.values(ini(rs, "area_weapon/area_weapon_char_01"));
  const buildings = ini(rs, "sp2_push_struct");
  for (const [hero, id] of Object.entries(roster)) {
    const read = type => ini(rs, `mercenary/${id}/${id}_${type}`);
    const items = read("item"), weapon = items.item1;
    bindings[hero] = boxes(weapon.collision_mesh, weapon.collision_mesh_scale ?? 1, weapon.collision_mesh_offset);
    // ANI fire_s may select a skill-specific CMS instead of the weapon.
    const special = { lightning_mage: ["lightning_staff_dash"], musketeer: ["musket_rapier"], smile_joker: ["joker_as"],
      desert_blader: ["arabian_asd"], wild_tiger: ["tiger_claw2","tiger_claw3","tiger_claw4"] };
    for (const name of special[hero] ?? []) {
      const file = (hero === "lightning_mage" ? "" : "collision_") + name + ".cms";
      bindings[hero]["special " + file] = Object.values(boxes(file, 1))[0];
    }
    castEffects[hero] = {};
    const attributes = read("attack"), actions = read("skill");
    if (hero in expansion) {
      // Assault Dash uses attack_typeN and dash_force_N instead of dash_attack_typeN.
      if (weapon.dash_type === "ASSAULT_DASH") {
        weapon.dash_attack = weapon.dash_action_animation;
        for (const [k,v] of Object.entries(weapon)) {
          if (k.startsWith("attack_type")) weapon["dash_" + k] = v;
          if (k.startsWith("dash_force")) weapon["dash_attack_" + k.slice(5)] = v;
        }
      }
      weapon.dash_run_max_speed_rate ??= 1.25;
      weapon.charge_time ??= 150;
    }
    const moves = {};
    heroes[hero] = {
      maxCombo: weapon.max_combo, extendCount: weapon.extend_attack_cnt,
      tracking: targeting(weapon),
      weaponType: weapon.sub_type, dashType: weapon.dash_type,
      charge: weapon.charge_time, magazine: hero in expansion && weapon.max_bullet || undefined,
      reloadRate: hero in expansion && weapon.reload_time_rate || undefined,
      coolMax: weapon.max_cool_time, coolUse: weapon.use_cool_time,
      mineCount: weapon.mine_max_cnt, fuse: weapon.explosion_duration,
      gatherMs: weapon.gathering_max_time, gatherDamage: weapon.gathering_max_damage_rate,
      gatherForce: weapon.gathering_max_force_rate, gatherSpeed: weapon.attack_max_speed_rate,
      airSpeed: weapon.jump_speed_rate, airBackSpeed: weapon.jump_back_speed_rate,
      dashChargeSpeed: weapon.dash_charge_speed_rate, equipRate: weapon.equip_time_rate,
      runAttackMs: weapon.extend_run_duration, runAttackSpeed: weapon.extend_run_speed / 100 || undefined,
      guardSpeed: weapon.defense_max_speed_rate, chargeCombo: weapon.charge_combo_max_cnt, aim: weapon.aim_time,
      aimRange: weapon.aim_range / 100 || undefined, aimAngle: weapon.aim_angle,
      aimSpeed: weapon.attack_max_speed_rate, guardBack: !!weapon.defense_backside,
      guardPushMs: weapon.defense_weak_attack_push && weapon.defense_blow_attack_push && weapon.weak_attack_push_rate
        ? weapon.defense_duration * weapon.weak_attack_push_rate : undefined,
      jumpAttackGravity: hero === "titan_heavy" ? weapon.new_jump_attack_gravity / 100 : undefined,
      dashCharge: weapon.dash_charge_time, jumpCharge: weapon.charging_time ?? weapon.jump_charge_time ?? weapon.jump_charging_time,
      jumpExtra: weapon.jump_extra_power_rate,
      jumpLift: weapon.jump_air_power / 100 || undefined, jumpRecoil: weapon.jump_air_force_power / 100 || undefined,
      jumpLandingRate: hero === "viking" || hero in expansion ? weapon.extend_landing_rate : undefined,
      jumpType: weapon.jump_type, divePower: weapon.jump_charge_jump_power / 100 || undefined,
      diveGravity: weapon.jump_charge_gravity_rate,
      chargeZoom: weapon.charging_cam_distance / weapon.item_cam_distance,
      dash: weapon.dash_run_max_speed_rate ?? human.dash_run_max_speed_rate,
      jump: human.jump_power * (weapon.jump_power_rate ?? 1) / 100, doubleJump: weapon.double_jump_power / 100 || 0,
      gauge: weapon.skill_gauge_rate, circleRadius: weapon.magic_circle_radius / 100 || undefined, circleRange: weapon.magic_circle_range / 100 || undefined,
      circleOffset: weapon.magic_circle_offset / 100 || undefined, circleSpeed: weapon.magic_circle_move_speed / 100 || undefined,
      moves,
    };
    const clip = (key, file) => {
      if (file) clips[hero][key] = [file.toLowerCase()];
    };
    clip("guard", weapon.defense_animation);
    clip("idle", weapon.delay_animation);
    clip("run", weapon.run_animation);
    for (let i = 1; i <= weapon.max_combo; i++) clip("ready_atk_"+i, weapon["attack_ready_animation"+i]);
    clip("dash", weapon.dash_action || weapon.dash_animation || weapon.run_animation);
    clip("jump_ready", weapon.jump_ready_animation);
    clip("jump", weapon.jumpping_animation);
    if (hero in expansion) {
      clip("reload", weapon.reload_animation);
      clip("reload_move", weapon.reload_move_animation);
      clip("branch", weapon.branch_delay_animation);
      clip("equip_bomb", weapon.equip_animation);
      clip("charge_move", weapon.attack_move_ani);
      clip("jump_guard", weapon.jump_defense_animation);
      clip("jump_recover", weapon.extend_jump_end_animation);
      clip("jump_land_normal", weapon.jump_end_animation);
      for (const dir of ["front", "back", "left", "right"]) {
        clip("guard_" + dir, weapon["ani_defense_" + dir + "_move"]);
      }
      clip("jump_extra", weapon.extend_jumpping_animation);
    }
    clip("charge", weapon.gathering_animation || weapon.aim_center_animation || weapon.gather_animation || weapon.attack_ready_animation1);
    clip("charge_start", weapon.pre_gather_animation);
    if (weapon.jump_type === "AIM_JUMP") {
      clip("jump_aim_ready", weapon.aim_jump_ready_animation);
      for (const axis of ["up", "center", "down"]) {
        clip("jump_aim_" + axis, weapon["jump_aim_" + axis + "_animation"]);
        clip("jump_fire_" + axis, weapon["jump_fire_" + axis + "_animation"]);
      }
    }
    clip("jump_branch", weapon.charging_jump_ani1);
    clip("dash_branch", weapon.charging_dash_ani1 || weapon.charging_dash_animation);
    castEffects[hero].bomb = weapon.bomb_equip_effect;
    castEffects[hero].bombPart = weapon.bomb_equip_mesh;
    castEffects[hero].gather = weapon.gather_effect;
    castEffects[hero].draw = weapon.aim_effect;
    castEffects[hero].aim = [weapon.ready_circle, weapon.enable_circle];
    castEffects[hero].hits = {};
    const tumble = Object.values(read("buff")).find(b => b.jump_animation_front);
    for (const direction of ["front", "back", "left", "right"]) {
      clip("aim_" + direction, weapon["aim_move_" + direction]);
      clip("double_jump_" + direction, weapon["double_jump_animation_" + direction]);
      clip("tumble_" + direction, tumble?.["jump_animation_" + direction]);
    }
    const { attack, itemMove } = actionsFor(weapon, attributes, moves, clip);
    for (let i=1; i<=weapon.max_combo; i++) itemMove("atk_"+i, "normal_attack0"+i);
    itemMove("atk_jump", weapon.jump_attack1 ? "jump_attack1" : "jump_attack");
    if (weapon.land_jump_attack) itemMove("jump_land", "land_jump_attack");
    if (weapon.gathering_max_attack) itemMove("release_max", "gathering_max_attack");
    if (weapon.jump_type === "COMBO_JUMP" || weapon.jump_type === "AUTO_SHOT_JUMP") {
      for (let n = 2; n <= (weapon.jump_max_combo ?? weapon.jump_attack_cnt); n++) itemMove("atk_jump_" + n, "jump_attack" + n);
    }
    if (hero === "viking") clip("jump_recover", weapon.extend_jump_end_animation);
    itemMove("atk_dash", weapon.dash_attack ? "dash_attack" : "dash_action_attack");
    itemMove("dash_hold", weapon.extend_dash_attack1 ? "extend_dash_attack1" : weapon.extend_dash_attack ? "extend_dash_attack" : "extra_dash_attack1");
    if (weapon.extend_run_attack && hero in expansion) {
      itemMove("dash_hold", "extend_run_attack");
      clip("return_dash_hold", weapon.extend_run_attack_end);
      moves.dash_hold.returnRate = weapon.extend_run_attack_end_time_rate;
    }
    if (weapon.enable_extra_dash_attack && moves.atk_dash) moves.atk_dash.extraTap = true;
    itemMove("jump_hold", weapon.extend_jump_attack1 ? "extend_jump_attack1" : "extend_jump_attack");
    itemMove("jump_land", "jump_charge_land");
    itemMove("counter","counter_attack");
    itemMove("release","extend_attack01");
    for (let n = 2; n <= weapon.max_combo; n++) {
      const name = "extend_attack0" + n;
      if (weapon[name] !== weapon.extend_attack01) itemMove("release_" + n, name);
    }
    if (weapon.dash_type === "ROLLING_AIM") {
      moves.dash = { rate: weapon.dash_action_time_rate, delay: weapon.dash_action_delay,
        force: weapon.dash_force_move1, friction: weapon.dash_force_friction1, hits: [] };
    }
    for (let i=1; i<=weapon.charge_combo_max_cnt; i++) itemMove(i===1 ? "release" : "release_"+i, "charge_combo_attack"+i);
    for (const [i,slot] of ["weapon","armor","helm","trinket"].entries()) {
      const item = items["item"+(i+1)];
      const s = Object.values(actions).find(a => a.name === item.skill0);
      if (!s) throw Error("Unknown skill " + item.skill0);
      const area = areas.find(a => a.area_weapon_name && a.area_weapon_name === s.area_weapon_name);
      const building = buildings["push_struct" + s.bild_struct_num];
      skills[s.name] = {
        automatic: s.auto_combo_action === 1 || undefined,
        structure: building && {
          hp: building.max_hp, count: s.max_struct_cnt, duration: building.hp_decrease ? building.hp_decrease_tick : 0,
          shots: Array.from({ length: building.weapon_fire_cnt }, (_, n) => building["weapon_fire_time" + (n+1)]),
        },
        area: area && { radius: area.area_weapon_range / 100, duration: area.area_weapon_live_time,
          speed: s.area_weapon_move_speed / 100 || 0, range: s.area_weapon_move_range / 100 || 0 },
        backMove: s.back_move_range / 100 || undefined,
        moveAttack: s.sub_type === 12 && s.use_fire_end && s.run_duration ? {
          turn: !!s.direction, skipCollision: !!s.enable_char_collision_skip,
        } : undefined,
        runRate: s.skill_move_speed_rate, landPower: s.skill_jump_power / 100 || undefined,
        leapGravity: s.skill_gravity_rate, spawnHeight: s.generate_start_height / 100 || undefined,
        creepMs: s.creep_duration, scatter: s.scatter_angle,
        minInterval: s.min_generate_time, maxInterval: s.max_generate_time, circleSize: s.circle_radius / 100 || undefined,
        hero, slot, code: item.code, gauge: item.max_skill_gauge, cost: s.need_gauge ?? 0,
        wound: !!s.enable_wound_skill, down: !!s.enable_down_skill, air: !!s.enable_jumping_skill,
        protect: !!s.pre_delay_protect, radius: s.apply_range / 100 || undefined,
        offset: s.magic_circle_offset / 100 || undefined, reverse: s.teleport_reverse,
        airWait: s.jump_teleport_duration, targetRadius: s.magic_circle_radius / 100 || undefined,
        rangeMs: s.range_duration, loop: s.loop_duration, run: s.run_duration, circle: s.circle_duration,
        runSpeed: s.run_speed / 100 || undefined, endRate: s.end_ani_rate ?? s.end_motion_rate ?? s.throw_end_ani_rate,
        range: s.magic_circle_range / 100 || undefined, speed: s.magic_circle_move_speed / 100 || undefined,
      };
      if (s.type === 4) continue;
      clip("loop_"+slot, s.loop_animation || s.throw_loop_animation);
      clip("finish_"+slot, s.end_animation || s.skill_end_motion || s.throw_end_animation);
      const prefixes = s.enable_jumping_skill ? ["","jump_"] : [""];
      if (hero in expansion) {
        const hand = s.hand_mesh || s.handset_mesh || s.start_hand_mesh;
        if (hand && hand !== "none_phy") {
          castEffects[hero].props ??= {};
          castEffects[hero].props[slot] = [hand, s.loop_hand_mesh || hand, s.end_hand_mesh || hand];
        }
        if (s.enable_down_skill && (s.down_skill_motion || s.down_pre_delay_animation)) prefixes.push("down_");
      }
      for (const prefix of prefixes) {
        const key = prefix+"skill_"+slot;
        const field = name => s[prefix+name] ?? s[name];
        clip(key, field("skill_motion"));
        castEffects[hero][key] = {
          ready: [field("pre_delay_effect"), field("pre_delay_all_effect")].filter(Boolean),
          action: field("skill_effect"), area: s.range_effect,
          out: s.teleport_start_effect, into: s.teleport_end_effect, circle: s.ready_circle,
        };
        clip(prefix+"ready_"+slot, field("pre_delay_animation"));
        const hits = Array.from({length: field("attack_type_count")}, (_, i) => attack(field("attack_type"+(i+1)))).filter(Boolean);
        const triggered = { SUPERBOMB: 208, Canon: building?.weapon_attribte_index, TorchLight: 2208,
          ThunderStorm: 2405, Lightning: 2406, ChainLightning: 2408, LeapAttack: s.land_attack_type1 }[s.name];
        if (!hits.length && triggered) hits.push(attack(triggered));
        moves[key] = {
          trackingCone: (hero in expansion ? s.use_auto_target_value : hero === "viking" || hero === "taekwon")
            ? targeting(s) : undefined,
          reaction: wound(field("attack_type1_wounded")),
          jumpGravity: prefix === "jump_" && s.init_jump_power ? s.skill_gravity_jump_rate : undefined,
          rate: field("animation_time_rate") ?? 1, pre: field("pre_delay_time") ?? 0,
          delay: field("animation_end_delay") ?? 0, hits,
          force: field("attack_force_angle1") === 180 ? -field("attack_force_move1") : field("attack_force_move1"), friction: field("attack_force_friction1"),
          force3: field("attack_force_move3"), friction3: field("attack_force_friction3"),
          force2: field("attack_force_move2"), friction2: field("attack_force_friction2"),
          wound: field("attack_type1_wounded_time"),
          angles: s.bullet_angle1 != null || s.flame_angle1 != null ?
            hits.map((_,i)=>field("bullet_angle"+(i+1)) ?? field("flame_angle"+(i+1))) : undefined,
        };
      }
      if (hero in expansion && s.linear_combo_cnt > 1) {
        const key = "follow_skill_" + slot;
        clip(key, s.linear_combo2);
        moves[key] = {
          trackingCone: moves["skill_" + slot].trackingCone,
          rate: s.linear_combo2_time_rate, delay: s.linear_combo2_delay, pre: 0,
          hits: Array.from({ length: s.linear_combo2_type_count }, (_, n) => attack(s["linear_combo2_type" + (n+1)])),
          force: s.linear_combo2_force_move1, friction: s.linear_combo2_force_friction1,
        };
      }
      if (s.creep_duration) {
        for (const end of ["stand","attack"]) {
          const key = end + "_skill_" + slot;
          clip(key, s["creep_end_" + end + "_ani"]);
          moves[key] = end === "attack"
            ? { ...moves["skill_"+slot], rate: s.creep_end_attack_rate, pre: 0 }
            : { rate: s.creep_end_stand_ani_rate, hits: [], pre: 0, delay: 0 };
        }
      }
    }
    for (const [move, detail] of Object.entries(moves)) {
      if (hero in expansion && !move.includes("skill_")) {
        if (move.includes("jump")) detail.trackingCone = targeting(weapon, "jump_");
        if (move.includes("dash")) detail.trackingCone = targeting(weapon, "dash_");
      }
      castEffects[hero].hits[move] = detail.hits.map(id => {
        const attr = attributes["attribute" + id];
        return { hit: attr.explosion_effect, extra: attr.extra_explosion_effect, weapon: attr.weapon_effect };
      });
    }
    for (const buff of Object.values(read("buff"))) {
      const track = reactions[buff.name];
      if (track) {
        const clip = buff.stun_animation || buff.eletric_animation || buff.pre_delay_animation;
        if (clip) sharedClip("effect_" + track, clip);
        if (buff.move_animation) sharedClip("march_" + track, buff.move_animation);
      }
      if (buff.name === "006_Warcry_Stun") {
        shared.warcry = [buff.eletric_animation];
        shared.warcry_down = [buff.eletric_animation_down];
      }
      if (buff.name === "004MB_Dash_Effect") castEffects[hero].burn = buff.buff_effect;
      if (buff.name === "019_BreakFall_Passive") {
        sharedClip("break_fall", buff.break_fall_attack);
        sharedClip("break_fall_land", buff.break_fall_land_ani);
      }
      if (buff.name === "016_BackGuard_Reflex") sharedClip("reflect_cancel", buff.reflect_ani_name);
      if (buff.name === "001_Reflex_Passive" || buff.name === "016_BackGuard_Reflex") castEffects[hero].reflect = buff.reflect_effect;
      if (!/^(002_Terror_Stun|002_Haste_300\+|003_Catch_8sec|005_NonGravity_Stun|005_Cleansing_Stun|005MB_AD_Weapon_Clear|005_Flight_750\+|008MB_ASD_Def|008_Protect_10sec|009_Ice_FrozenState|009MB_Jump_Frozen|009_ManaShield_Support|009_Ice_Resist_Own|009MB_AS_OwnDef|010_Order_Move|011_Flight_1000\+|011_WarpTerror_Return|011_ElectricShock_3sec|011_SonicShot_Electric|012_Toxic_10sec|012_Toxic_Slow|012_Hiding_10sec|012MB_Poison_State|012_Toxic_Jump|012MB_Poison_Slow|027b_Roar_Stun|013_Flight_1250\+|013_ProtectSkin_10sec|014_Recovery_100mps|014MB_AS_Speed|018MB_AD_Power|020_MindContral_State|020_LifeConvert_State|020_CurseDoll_Stun|020_CurseDoll_State|020MB_AS_Stun|021_Minimize_State|021_Minimize_Speed|021MB_ASD_State|021_SmileBox_Stun|021_FlyBalloon_State|022_Torch_BurnState|022_Photo_Stun|023_DeathWave_Catch|023_Summon_Spirits|024MB_SD_Stun|024MB_ASD_Stun|024MB_AS_Stun|024MB_AD_State|025_DivineProtect_State|025_Concentration_State|025_Concentration_Scale|027b_Roar_Move|028b_AD_Stun|028b_AD_Push|028b_AS_State)$/.test(buff.name) &&
          !/^(004_Charge_Cnt|004_Fast_Getup|004MB_Dash_Effect|004_Fire_BurnState_Meteo|004_Fire_BurnState_FlameWave|001_Reflex_Passive|016_BackGuard_Reflex|016MB_Jump_Att_01|016MB_Jump_Cnt|016MB_Jump_Balance|016MB_SD_Att_01|019_BreakFall_Passive|019_Recovery_100mps|001MB_ASD_Push|001_Stun_3sec|001_Haste_100\+_Own|004_Fire_Resist_Own|004MB_AS_Power_Own|006MB_ASD_Protect|006_Gaint_.*|006_Warcry_Stun|007_AirDumbling_Passive|015_Champion_Stun|017_PullingScarf_Stun|027b_JumpUp_State|005_TargetHeal_3hps|005MB_SD_Owner)$/.test(buff.name)) continue;
      if (buff.fly_boost_animation) {
        sharedClip("fly_delay", buff.fly_delay_animation);
        sharedClip("fly_boost", buff.fly_boost_animation);
        castEffects[hero].fly = [buff.fly_delay_effect, buff.fly_boost_effect];
      }
      buffs[buff.name] = {
        duration: buff.duration, minTime: buff.min_time, maxTime: buff.max_time, scale: buff.scale_rate, attack: buff.attack_rate, incoming: buff.wounded_rate,
        marchDelay: buff.delay_time, marchSpeed: buff.decrease_move_speed, jumpMul: buff.jump_power_rate,
        speed: buff.speed_add_value, dash: buff.speed_dash_rate, damage: buff.damage_rate,
        cancelRate: buff.reflect_ani_rate, clear: buff.active_gauge_clear_percent,
        gaugeTick: buff.gauge_per_tick, tickMs: buff.tick_time,
        boost: buff.fly_boost_animation ? {
          power: buff.fly_jump_power / 100, gravity: buff.fly_gravity_amt / 100,
          friction: buff.fly_friction_amt / 100, duration: buff.fly_boost_duration,
          offHeight: buff.fly_off_height / 100, offTime: buff.fly_off_time,
        } : undefined,
        flight: buff.fly_move_speed / 100 || undefined, lift: buff.fly_start_jump_power / 100 || undefined,
        float: buff.float_jump_power / 100 || undefined, floatGravity: buff.float_gravity_amt,
        warp: buff.extra_height / 100 || undefined, jumps: buff.jump_max_cnt,
        hp: buff.convert_hp, convert: buff.convert_rate, after: buff.call_buff1_time,
        poison: buff.poison_per_tick, poisonMs: buff.poison_tick_time,
        force: buff.push_power1 / 100 || undefined,
        reflectHit: buff.return_attack_attribute && attack(buff.return_attack_attribute),
        heightMin: buff.enable_height_min / 100 || undefined, heightMax: buff.enable_height_max / 100 || undefined,
        landRate: buff.break_fall_ani_land_rate, tick: buff.gauge_recovery_tick ?? buff.hp_recovery_tick, recovery: buff.gauge_recovery_value ?? buff.hp_recovery_value,
        count: buff.immune_cnt, jumpRate: buff.jumpping_power_rate, checkMs: buff.enable_check_time,
        min: buff.reflect_min_power, max: buff.reflect_max_power, reflect: buff.reflect_rate,
        push: buff.push_rate, blow: buff.blow_rate, jump: buff.jump_power, delay: buff.call_attribute1_time,
        hit: buff.call_attribute1_index && attack(buff.call_attribute1_index),
      };
    }
  }
  const room = ini(rs, "mode/fightmode/sp2_fight_mode1_map1").map;
  const moveStat = rs.byLowerPath.has("config/sp2_stat_attribute.ini")
    ? Object.values(ini(rs, "sp2_stat_attribute")).find(entry => entry.attribute_id === "MOVE_SPEED_UP")
    : undefined;
  return { common: {
    moveSpeedWidth: moveStat?.change_width,
    fallSpeed: common.fall_damage_gravity_amount / 100,
    fallDamage: ini(rs, "mode/fightmode/sp2_fight_mode").fall.fall_damage,
    // ioPlayStage::GetRoomGravity uses the map setting for weapon rebounds.
    mapGravity: room.map_gravity / 100, mapFriction: room.map_friction / 100,
    kneelRate: common.stand_ko2_rate,
    forceCarry: common.force_power_add_rate ?? 0.5, floatingDecay: common.floating_blow_down_rate,
    stickGapMs: common.stick_input_gap_time, minShotHeight: common.min_jump_attack_enable_height / 100,
    stiffRate: common.str_stiff_rate, fastGetupMs: common.fast_getup_value, standRate: common.stand_ko_rate,
    stopMs: common.ani_stop_default_delay, stopRate: common.ani_stop_delay_rate,
    stopSpeed: common.ani_stop_loose_rate,
    hp: common.default_hp, speed: common.default_speed / 100, gravity: common.fall_gravity_amount / 100,
    accel: human.move_accel_speed / 100, swap: common.change_char_input_gap, doubleTap: common.dash_key_check_duration,
    dash: common.dash_upkeep_duration, dashCooldown: common.dash_cool_time,
    recovery: gauge.default_recovery_gauge * 1000 / gauge.default_recovery_gauge_tic,
    camera: { fov: human.default_camera_fov, height: human.default_camera_height / 100, distance: human.default_camera_distance / 100 },
    idleRate: gauge.delayrun_recovery_gauge_rate, otherRate: gauge.etc_recovery_gauge_rate,
    recoveryMs: gauge.default_recovery_gauge_tic,
  }, heroes, skills, attacks, buffs, bindings };
}
