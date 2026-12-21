import { LS_COMMON } from "../data/catalog/lsAttackCues.js";
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

// Physics
export const GRAVITY = LS_COMMON.gravity;
export const MAX_FALL_SPEED = 24;
export const GROUND_FRICTION = 16;
export const AIR_DRAG = 3.5;
export const MOVE_ACCEL_GROUND = LS_COMMON.accel;
export const MOVE_ACCEL_AIR = 10;
export const HURTBOX_DEFAULT_RADIUS = 0.52;
export const HURTBOX_DEFAULT_HEIGHT = 1.8;

// Timers (in 60Hz ticks)
export const INPUT_BUFFER_FRAMES = 7; // ~117ms
export const DASH_DURATION_FRAMES = Math.round(LS_COMMON.dash * TICK_RATE / 1000);
export const AIR_DASH_FRAMES = 10;
export const AIR_DASH_EXIT_SPEED_SCALE = 0.85;
export const DASH_COOLDOWN_FRAMES = Math.round(LS_COMMON.dashCooldown * TICK_RATE / 1000);
export const GUARD_BREAK_FRAMES = 72; // 1.2s stagger
export const GUARD_REGEN_DELAY_FRAMES = 45;
export const GUARD_REGEN_PER_SEC = 28;
export const GUARD_BLOCK_ANGLE_COS = 0.15; // ~81 deg half-cone

export const KNOCKDOWN_FRAMES = 50;
export const GETUP_INVULN_FRAMES = 30; // 500ms (blow_state_protection_time in sp2_char.ini)
export const DROP_OUT_FRAMES = 54;
export const DROP_OUT_PENALTY_DAMAGE = 35;

export const SWAP_ANIM_FRAMES = 16;
export const SWAP_INVULN_FRAMES = 20;
export const SWAP_COOLDOWN_FRAMES = Math.round(LS_COMMON.swap * TICK_RATE / 1000);

export const JUGGLE_GRAVITY_SCALE_BASE = 1.0;
export const JUGGLE_GRAVITY_SCALE_STEP = 0.18;
export const JUGGLE_MAX_GRAVITY_SCALE = 2.2;
export const JUGGLE_UP_DECAY_PER_HIT = 0.12;
export const JUGGLE_MIN_UP_SCALE = 0.42;

export const COMBO_DISPLAY_RESET_FRAMES = 90;

export const MATCH_COUNTDOWN_FRAMES = TICK_RATE * 3;
export const MATCH_DURATION_FRAMES = TICK_RATE * 180; // 3 minutes
export const DEFAULT_LIVES_PER_PLAYER = 2;

export const SNAPSHOT_INTERP_DELAY_MS = 90;
export const SERVER_TICK_RATE = 60;
export const SERVER_SNAPSHOT_INTERVAL_TICKS = 2; // 30Hz snapshots

// Lost Saga Signature Mechanics
export const FAINT_DURATION_FRAMES = 68;
export const GUARD_COUNTER_WINDOW_FRAMES = 14;
export const WAKEUP_ROLL_SPEED = 9.5;
// sp2_item.ini defines range from the fighter's collision volume.
export const GEAR_PICKUP_RADIUS = 0.6;
export const PICKUP_FRAMES = Math.round((660 - 100) * TICK_RATE / 1000);
export const GEAR_DESPAWN_FRAMES = 900;
export const GEAR_LOCK_FRAMES = 30;
export const TARGET_ASSIST_RANGE = 3.5;
export const SHOT_ASSIST_RANGE = 14;
export const SHOT_ASSIST_MIN_DOT = Math.cos(Math.PI / 6);
export const SHOT_ASSIST_MAX_SLOPE = 0.6;
export const GEAR_DROP_ORDER = ["helm", "trinket", "armor", "weapon"] as const;

// Phase 6 — Authentic Lost Saga Combat Feel
export const WALL_BOUNCE_MIN_SPEED = 5.5;
export const WALL_BOUNCE_VEL_Y = 7.4;
export const GROUND_STOP_FRICTION = 42;
