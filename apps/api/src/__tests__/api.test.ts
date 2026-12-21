import { EXPANSION_IDS } from "@san-saga/shared";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../app.js";
import { createDatabase } from "../db/database.js";

function setup() {
  const db = createDatabase(":memory:");
  const app = createApiApp(db, {
    jwtSecret: "test-jwt-secret",
    matchSecret: "test-match-secret",
  });
  return { db, app };
}

describe("San Saga Meta API", () => {
  it("registers, rejects duplicates, logs in, and returns /auth/me", async () => {
    const { app } = setup();

    const reg = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "kaito_san",
        password: "secret",
        displayName: "Kaito",
      }),
    });
    expect(reg.status).toBe(201);
    const regData = (await reg.json()) as { token: string; user: { username: string; rating: number } };
    expect(regData.token).toBeTruthy();
    expect(regData.user.username).toBe("kaito_san");
    expect(regData.user.rating).toBe(1000);

    const dup = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "kaito_san", password: "secret" }),
    });
    expect(dup.status).toBe(409);

    const login = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "kaito_san", password: "secret" }),
    });
    expect(login.status).toBe(200);

    const me = await app.request("/auth/me", {
      headers: { authorization: `Bearer ${regData.token}` },
    });
    expect(me.status).toBe(200);
    const meData = (await me.json()) as { user: { displayName: string } };
    expect(meData.user.displayName).toBe("Kaito");
  });

  it("updates profile loadout and keybindings with valid JWT", async () => {
    const { app } = setup();

    const reg = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "ren_dev", password: "password123" }),
    });
    const { token } = (await reg.json()) as { token: string };

    const loadoutRes = await app.request("/profile/loadout", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        roster: ["titan_heavy", "iron_knight", "shadow_ranger"],
        gearLoadouts: {
          iron_knight: {
            weapon: "seismic_hammer",
            helm: "trap_nova",
          },
        },
        displayName: "RenTitan",
      }),
    });
    expect(loadoutRes.status).toBe(200);
    const loadoutData = (await loadoutRes.json()) as {
      user: {
        roster: string[];
        gearLoadouts: Record<string, Record<string, string>>;
        displayName: string;
      };
    };
    expect(loadoutData.user.roster).toEqual([
      "titan_heavy",
      "iron_knight",
      "shadow_ranger",
      "fire_mage",
      "kage_ninja",
      "wild_boxer",
      "viking",
      "taekwon",
      ...EXPANSION_IDS,
    ]);
    expect(loadoutData.user.gearLoadouts.iron_knight).toEqual({
      weapon: "seismic_hammer",
      helm: "trap_nova",
    });
    expect(loadoutData.user.displayName).toBe("RenTitan");

    const kbRes = await app.request("/profile/keybindings", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        keybindings: { attack: "KeyZ", jump: "KeyX" },
      }),
    });
    expect(kbRes.status).toBe(200);
    const kbData = (await kbRes.json()) as {
      user: { keybindings: { attack: string; jump: string; dash: string } };
    };
    expect(kbData.user.keybindings.attack).toBe("KeyZ");
    expect(kbData.user.keybindings.jump).toBe("KeyX");
    expect(kbData.user.keybindings.dash).toBe("ShiftLeft");
  });

  it("enforces match secret and updates stats, leaderboard, and history", async () => {
    const { app } = setup();

    const regA = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "pass1234", displayName: "Alice" }),
    });
    expect(regA.status).toBe(201);
    const regB = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "bob", password: "pass1234", displayName: "Bob" }),
    });
    expect(regB.status).toBe(201);

    const forbidden = await app.request("/matches/result", {
      method: "POST",
      headers: { "content-type": "application/json", "x-server-secret": "wrong" },
      body: JSON.stringify({ roomCode: "AB12C", mode: "1v1", winnerTeam: 0, durationSec: 42, players: [] }),
    });
    expect(forbidden.status).toBe(403);

    const ok = await app.request("/matches/result", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-server-secret": "test-match-secret",
      },
      body: JSON.stringify({
        roomCode: "AB12C",
        mode: "1v1",
        winnerTeam: 0,
        durationSec: 65,
        players: [
          {
            id: "p1",
            name: "Alice",
            team: 0,
            kills: 2,
            deaths: 0,
            ringOuts: 1,
            roster: ["iron_knight"],
          },
          {
            id: "p2",
            name: "Bob",
            team: 1,
            kills: 0,
            deaths: 2,
            ringOuts: 0,
            roster: ["titan_heavy"],
          },
        ],
      }),
    });
    expect(ok.status).toBe(201);

    const lbRes = await app.request("/leaderboard");
    const lb = (await lbRes.json()) as {
      entries: Array<{ username: string; rating: number; wins: number; losses: number }>;
    };
    expect(lb.entries[0].username).toBe("alice");
    expect(lb.entries[0].rating).toBe(1025);
    expect(lb.entries[0].wins).toBe(1);
    expect(lb.entries[1].username).toBe("bob");
    expect(lb.entries[1].rating).toBe(985);
    expect(lb.entries[1].losses).toBe(1);

    const histRes = await app.request("/matches/history");
    const hist = (await histRes.json()) as {
      matches: Array<{ roomCode: string; winnerTeam: number; durationSec: number }>;
    };
    expect(hist.matches.length).toBe(1);
    expect(hist.matches[0].roomCode).toBe("AB12C");
    expect(hist.matches[0].winnerTeam).toBe(0);
    expect(hist.matches[0].durationSec).toBe(65);
  });
});
