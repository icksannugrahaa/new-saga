import type { MatchResultPayload } from "@san-saga/shared";

const API_URL = process.env.API_URL ?? "http://localhost:3001";
const MATCH_SECRET = process.env.MATCH_SECRET ?? "san-saga-dev-secret";

export async function reportMatchResult(
  payload: MatchResultPayload
): Promise<void> {
  try {
    const res = await fetch(`${API_URL}/matches/result`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-server-secret": MATCH_SECRET,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.warn(
        `[san-saga/game-server] failed to report match ${payload.roomCode}: HTTP ${res.status}`
      );
    }
  } catch {
    // Gracefully ignore when apps/api is offline in standalone dev mode
  }
}
