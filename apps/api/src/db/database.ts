import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function createDatabase(dbPath?: string): DatabaseSync {
  const target =
    dbPath ?? resolve(process.cwd(), "data", "san-saga.db");

  if (target !== ":memory:") {
    mkdirSync(dirname(target), { recursive: true });
  }

  const db = new DatabaseSync(target);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      roster_json TEXT NOT NULL,
      gear_loadouts_json TEXT NOT NULL DEFAULT '{}',
      keybindings_json TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      kills INTEGER NOT NULL DEFAULT 0,
      deaths INTEGER NOT NULL DEFAULT 0,
      ring_outs INTEGER NOT NULL DEFAULT 0,
      rating INTEGER NOT NULL DEFAULT 1000,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT NOT NULL,
      mode TEXT NOT NULL,
      winner_team TEXT NOT NULL,
      duration_sec INTEGER NOT NULL,
      players_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Ensure older local SQLite databases gain gear_loadouts_json cleanly
  const cols = db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "gear_loadouts_json")) {
    db.exec("ALTER TABLE users ADD COLUMN gear_loadouts_json TEXT NOT NULL DEFAULT '{}'");
  }

  return db;
}
