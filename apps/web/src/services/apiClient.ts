import type {
  CustomGearLoadouts,
  HeroId,
  Keybindings,
  LeaderboardEntry,
  MatchHistoryItem,
  UserProfile,
} from "@san-saga/shared";

async function requestJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (HTTP ${res.status})`);
  }
  return data;
}

export function registerAccount(
  apiUrl: string,
  payload: { username: string; password: string; displayName: string }
): Promise<{ token: string; user: UserProfile }> {
  return requestJson(apiUrl, "/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginAccount(
  apiUrl: string,
  payload: { username: string; password: string }
): Promise<{ token: string; user: UserProfile }> {
  return requestJson(apiUrl, "/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchMe(
  apiUrl: string,
  token: string
): Promise<{ user: UserProfile }> {
  return requestJson(apiUrl, "/auth/me", {
    headers: { authorization: `Bearer ${token}` },
  });
}

export function saveLoadout(
  apiUrl: string,
  token: string,
  payload: {
    roster: HeroId[];
    gearLoadouts?: CustomGearLoadouts;
    displayName?: string;
  }
): Promise<{ user: UserProfile }> {
  return requestJson(apiUrl, "/profile/loadout", {
    method: "PUT",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export function saveKeybindings(
  apiUrl: string,
  token: string,
  keybindings: Keybindings
): Promise<{ user: UserProfile }> {
  return requestJson(apiUrl, "/profile/keybindings", {
    method: "PUT",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ keybindings }),
  });
}

export function fetchLeaderboard(
  apiUrl: string
): Promise<{ entries: LeaderboardEntry[] }> {
  return requestJson(apiUrl, "/leaderboard");
}

export function fetchMatchHistory(
  apiUrl: string
): Promise<{ matches: MatchHistoryItem[] }> {
  return requestJson(apiUrl, "/matches/history");
}
