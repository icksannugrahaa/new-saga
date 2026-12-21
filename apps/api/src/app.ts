import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  DEFAULT_KEYBINDINGS,
  completeRoster,
  DEFAULT_ROSTER,
  GEAR_SLOTS,
  HERO_IDS,
  SKILLS,
  type CustomGearLoadouts,
  type GearSlot,
  type HeroId,
  type Keybindings,
  type LeaderboardEntry,
  type MatchHistoryItem,
  type MatchPlayerStat,
  type MatchResultPayload,
  type UserProfile,
} from "@san-saga/shared";
import { hashPassword, signToken, verifyPassword, verifyToken } from "./auth/crypto.js";

type UserRow = {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  roster_json: string;
  gear_loadouts_json: string;
  keybindings_json: string;
  wins: number;
  losses: number;
  draws: number;
  kills: number;
  deaths: number;
  ring_outs: number;
  rating: number;
};

type MatchRow = {
  id: number;
  room_code: string;
  mode: string;
  winner_team: string;
  duration_sec: number;
  players_json: string;
  created_at: string;
};

export type ApiOptions = {
  jwtSecret?: string;
  matchSecret?: string;
};

function sanitizeKeybindings(raw: unknown): Keybindings {
  const out: Keybindings = { ...DEFAULT_KEYBINDINGS };
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_KEYBINDINGS) as (keyof Keybindings)[]) {
    if (typeof src[key] === "string" && src[key].length > 0 && src[key].length <= 32) {
      out[key] = src[key];
    }
  }
  return out;
}

function sanitizeGearLoadouts(raw: unknown): CustomGearLoadouts {
  const out: CustomGearLoadouts = {};
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;
  for (const heroId of HERO_IDS) {
    const heroRaw = src[heroId];
    if (!heroRaw || typeof heroRaw !== "object") continue;
    const hObj = heroRaw as Record<string, unknown>;
    const cleaned: Partial<Record<GearSlot, string>> = {};
    for (const slot of GEAR_SLOTS) {
      const skillId = hObj[slot];
      if (typeof skillId === "string" && SKILLS[skillId]?.slot === slot) {
        cleaned[slot] = skillId;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      out[heroId] = cleaned;
    }
  }
  return out;
}

function toUserProfile(row: UserRow): UserProfile {
  let roster: HeroId[] = [...DEFAULT_ROSTER];
  let gearLoadouts: CustomGearLoadouts = {};
  let keybindings: Keybindings = { ...DEFAULT_KEYBINDINGS };
  try {
    roster = completeRoster(JSON.parse(row.roster_json));
  } catch {
    /* keep default */
  }
  try {
    gearLoadouts = sanitizeGearLoadouts(JSON.parse(row.gear_loadouts_json || "{}"));
  } catch {
    /* keep default */
  }
  try {
    keybindings = sanitizeKeybindings(JSON.parse(row.keybindings_json));
  } catch {
    /* keep default */
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    roster,
    gearLoadouts,
    keybindings,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    kills: row.kills,
    deaths: row.deaths,
    ringOuts: row.ring_outs,
    rating: row.rating,
  };
}

export function createApiApp(db: DatabaseSync, options: ApiOptions = {}): Hono {
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET ?? "san-saga-dev-jwt-secret";
  const matchSecret = options.matchSecret ?? process.env.MATCH_SECRET ?? "san-saga-dev-secret";

  const app = new Hono();
  app.use("*", cors());

  const getUserById = (id: number): UserRow | undefined =>
    db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;

  const getUserByUsername = (username: string): UserRow | undefined =>
    db
      .prepare("SELECT * FROM users WHERE lower(username) = lower(?)")
      .get(username) as UserRow | undefined;

  const requireAuth = (authHeader: string | undefined): UserRow | null => {
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token, jwtSecret);
    if (!payload) return null;
    return getUserById(payload.sub) ?? null;
  };

  app.get("/health", (c) => c.json({ ok: true, service: "san-saga-api" }));

  app.post("/auth/register", async (c) => {
    let body: { username?: string; password?: string; displayName?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const username = (body.username ?? "").trim();
    const password = body.password ?? "";
    const displayName = (body.displayName ?? username).trim().slice(0, 20) || username;

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return c.json(
        { error: "Username must be 3-20 chars (letters, numbers, underscore)" },
        400
      );
    }
    if (password.length < 4) {
      return c.json({ error: "Password must be at least 4 characters" }, 400);
    }
    if (getUserByUsername(username)) {
      return c.json({ error: "Username already exists" }, 409);
    }

    const hash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (username, display_name, password_hash, roster_json, keybindings_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        username,
        displayName,
        hash,
        JSON.stringify(DEFAULT_ROSTER),
        JSON.stringify(DEFAULT_KEYBINDINGS)
      );

    const userRow = getUserById(Number(result.lastInsertRowid))!;
    const token = signToken({ sub: userRow.id, username: userRow.username }, jwtSecret);
    return c.json({ token, user: toUserProfile(userRow) }, 201);
  });

  app.post("/auth/login", async (c) => {
    let body: { username?: string; password?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const username = (body.username ?? "").trim();
    const password = body.password ?? "";
    const userRow = getUserByUsername(username);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return c.json({ error: "Invalid username or password" }, 401);
    }

    const token = signToken({ sub: userRow.id, username: userRow.username }, jwtSecret);
    return c.json({ token, user: toUserProfile(userRow) }, 200);
  });

  app.get("/auth/me", (c) => {
    const userRow = requireAuth(c.req.header("authorization"));
    if (!userRow) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ user: toUserProfile(userRow) }, 200);
  });

  app.put("/profile/loadout", async (c) => {
    const userRow = requireAuth(c.req.header("authorization"));
    if (!userRow) return c.json({ error: "Unauthorized" }, 401);

    let body: { roster?: unknown; gearLoadouts?: unknown; displayName?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const roster = body.roster === undefined ? toUserProfile(userRow).roster : completeRoster(body.roster);
    const gearLoadouts =
      body.gearLoadouts !== undefined
        ? sanitizeGearLoadouts(body.gearLoadouts)
        : sanitizeGearLoadouts(JSON.parse(userRow.gear_loadouts_json || "{}"));
    const displayName =
      typeof body.displayName === "string" && body.displayName.trim().length > 0
        ? body.displayName.trim().slice(0, 20)
        : userRow.display_name;

    db.prepare(
      "UPDATE users SET roster_json = ?, gear_loadouts_json = ?, display_name = ? WHERE id = ?"
    ).run(
      JSON.stringify(roster),
      JSON.stringify(gearLoadouts),
      displayName,
      userRow.id
    );

    const updated = getUserById(userRow.id)!;
    return c.json({ user: toUserProfile(updated) }, 200);
  });

  app.put("/profile/keybindings", async (c) => {
    const userRow = requireAuth(c.req.header("authorization"));
    if (!userRow) return c.json({ error: "Unauthorized" }, 401);

    let body: { keybindings?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const keybindings = sanitizeKeybindings(body.keybindings);
    db.prepare("UPDATE users SET keybindings_json = ? WHERE id = ?").run(
      JSON.stringify(keybindings),
      userRow.id
    );

    const updated = getUserById(userRow.id)!;
    return c.json({ user: toUserProfile(updated) }, 200);
  });

  app.post("/matches/result", async (c) => {
    const secret = c.req.header("x-server-secret");
    if (!secret || secret !== matchSecret) {
      return c.json({ error: "Forbidden" }, 403);
    }

    let payload: MatchResultPayload;
    try {
      payload = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    if (!payload.roomCode || !Array.isArray(payload.players)) {
      return c.json({ error: "Invalid match result payload" }, 400);
    }

    const validModes = new Set(["1v1", "2v2", "prisoner", "fight"]);
    const mode = validModes.has(payload.mode) ? payload.mode : "1v1";
    const winnerTeam =
      payload.winnerTeam === 0 || payload.winnerTeam === 1
        ? String(payload.winnerTeam)
        : "draw";
    const durationSec = Math.max(0, Math.round(payload.durationSec ?? 0));

    const insertRes = db
      .prepare(
        `INSERT INTO matches (room_code, mode, winner_team, duration_sec, players_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        String(payload.roomCode).slice(0, 12),
        mode,
        winnerTeam,
        durationSec,
        JSON.stringify(payload.players)
      );

    // Update registered users matching username or display_name
    const findUser = db.prepare(
      "SELECT * FROM users WHERE lower(username) = lower(?) OR lower(display_name) = lower(?) LIMIT 1"
    );
    const updateStats = db.prepare(
      `UPDATE users
       SET wins = ?, losses = ?, draws = ?, kills = ?, deaths = ?, ring_outs = ?, rating = ?
       WHERE id = ?`
    );

    for (const p of payload.players) {
      const user = findUser.get(p.name, p.name) as UserRow | undefined;
      if (!user) continue;

      let wins = user.wins;
      let losses = user.losses;
      let draws = user.draws;
      let rating = user.rating;

      if (payload.winnerTeam === "draw") {
        draws += 1;
        rating += 5;
      } else if (payload.winnerTeam === p.team) {
        wins += 1;
        rating += 25;
      } else {
        losses += 1;
        rating = Math.max(0, rating - 15);
      }

      updateStats.run(
        wins,
        losses,
        draws,
        user.kills + Math.max(0, p.kills ?? 0),
        user.deaths + Math.max(0, p.deaths ?? 0),
        user.ring_outs + Math.max(0, p.ringOuts ?? 0),
        rating,
        user.id
      );
    }

    return c.json({ ok: true, matchId: Number(insertRes.lastInsertRowid) }, 201);
  });

  app.get("/leaderboard", (c) => {
    const rows = db
      .prepare(
        `SELECT username, display_name, rating, wins, losses, draws, kills, deaths, ring_outs
         FROM users
         ORDER BY rating DESC, wins DESC, kills DESC
         LIMIT 25`
      )
      .all() as Array<{
      username: string;
      display_name: string;
      rating: number;
      wins: number;
      losses: number;
      draws: number;
      kills: number;
      deaths: number;
      ring_outs: number;
    }>;

    const entries: LeaderboardEntry[] = rows.map((r, i) => ({
      rank: i + 1,
      username: r.username,
      displayName: r.display_name,
      rating: r.rating,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
      kills: r.kills,
      deaths: r.deaths,
      ringOuts: r.ring_outs,
    }));

    return c.json({ entries }, 200);
  });

  app.get("/matches/history", (c) => {
    const rows = db
      .prepare("SELECT * FROM matches ORDER BY id DESC LIMIT 20")
      .all() as MatchRow[];

    const matches: MatchHistoryItem[] = rows.map((r) => {
      let players: MatchPlayerStat[] = [];
      try {
        players = JSON.parse(r.players_json) as MatchPlayerStat[];
      } catch {
        /* ignore */
      }
      return {
        id: r.id,
        roomCode: r.room_code,
        mode:
          r.mode === "2v2" || r.mode === "prisoner" || r.mode === "fight"
            ? r.mode
            : "1v1",
        winnerTeam: r.winner_team === "0" ? 0 : r.winner_team === "1" ? 1 : "draw",
        durationSec: r.duration_sec,
        players,
        createdAt: r.created_at,
      };
    });

    return c.json({ matches }, 200);
  });

  return app;
}
