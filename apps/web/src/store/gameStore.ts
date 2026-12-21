import { create } from "zustand";
import {
  DEFAULT_KEYBINDINGS,
  completeRoster,
  DEFAULT_ROSTER,
  type ControlPreset,
  type CustomGearLoadouts,
  type DummyBehavior,
  type GearSlot,
  type HeroId,
  type Keybindings,
  type MatchPhase,
  type PlayerState,
  type RoomPlayerSummary,
  type RoomSummary,
  type UserProfile,
} from "@san-saga/shared";

const STORAGE_KEY_KB = "san-saga.keybindings";
const STORAGE_KEY_TOKEN = "san-saga.authToken";
const STORAGE_KEY_PRESET = "san-saga.controlPreset";
const STORAGE_KEY_GEAR = "san-saga.gearLoadouts";
const STORAGE_KEY_ARENA = "san-saga.arenaTheme";

export type ArenaVisualTheme =
  | "colosseum01"
  | "cube_agora"
  | "coalmine01"
  | "procedural";

export const ARENA_OPTIONS: Array<{ id: ArenaVisualTheme; label: string; hint: string }> = [
  { id: "colosseum01", label: "Colosseum", hint: "Open floor · curved edges" },
  { id: "cube_agora", label: "Cube Agora", hint: "Jump pads · split terraces" },
  { id: "coalmine01", label: "Gold Mine", hint: "Narrow bridges · breakable rails" },
  { id: "procedural", label: "Sky Citadel", hint: "Jump pads · wall bounce" },
];

function loadStoredArenaTheme(): ArenaVisualTheme {
  if (typeof window === "undefined") return "colosseum01";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_ARENA);
    if (
      raw === "cube_agora" ||
      raw === "coalmine01" ||
      raw === "procedural" ||
      raw === "colosseum01"
    ) {
      return raw;
    }
    return "colosseum01";
  } catch {
    return "colosseum01";
  }
}

function loadStoredGearLoadouts(): CustomGearLoadouts {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_GEAR);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as CustomGearLoadouts) : {};
  } catch {
    return {};
  }
}

function loadStoredPreset(): ControlPreset {
  if (typeof window === "undefined") return "lost_saga";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PRESET);
    return raw === "modern" ? "modern" : "lost_saga";
  } catch {
    return "lost_saga";
  }
}

function loadStoredKeybindings(): Keybindings {
  if (typeof window === "undefined") return { ...DEFAULT_KEYBINDINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_KB);
    if (!raw) return { ...DEFAULT_KEYBINDINGS };
    return { ...DEFAULT_KEYBINDINGS, ...(JSON.parse(raw) as Partial<Keybindings>) };
  } catch {
    return { ...DEFAULT_KEYBINDINGS };
  }
}

function loadStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY_TOKEN);
  } catch {
    return null;
  }
}

export type ScreenMode = "title" | "lobby" | "playing";

export type DamagePopup = {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  heavy: boolean;
};

export type AnnouncerCallout = {
  id: number;
  text: string;
  subtext?: string;
  color: string;
};

export type OverheadBar = {
  id: string;
  name: string;
  team: 0 | 1;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  visible: boolean;
  statusBadge: string | null;
  equipped: { weapon: boolean; armor: boolean; helm: boolean; trinket: boolean };
};

export type HudSnapshot = {
  mode: "training" | "1v1" | "2v2" | "prisoner" | "fight";
  phase: MatchPhase;
  tick: number;
  countdownTimer: number;
  matchTimer: number;
  winnerTeam: 0 | 1 | "draw" | null;
  teamScores: Record<0 | 1, number>;
  roundWins: Record<0 | 1, number>;
  roundNumber: number;
  localPlayerId: string;
  players: PlayerState[];
  overheadBars: OverheadBar[];
  droppedGearCount: number;
  pickupSkillId?: string;
  fps: number;
  pingMs: number;
  rollbackCount: number;
};

type GameStoreState = {
  screen: ScreenMode;
  playerName: string;
  selectedRoster: HeroId[];
  gearLoadouts: CustomGearLoadouts;
  arenaTheme: ArenaVisualTheme;
  serverUrl: string;
  apiUrl: string;
  authToken: string | null;
  user: UserProfile | null;
  keybindings: Keybindings;
  controlPreset: ControlPreset;
  connected: boolean;
  connectionError: string | null;
  rooms: RoomSummary[];
  currentRoom: {
    code: string;
    mode: "1v1" | "2v2" | "prisoner" | "fight";
    arenaId?: string;
    playerId: string;
    players: RoomPlayerSummary[];
    phase: MatchPhase;
  } | null;
  hud: HudSnapshot | null;
  popups: DamagePopup[];
  announcer: AnnouncerCallout | null;
  debugOverlay: boolean;
  muted: boolean;
  dummyHero: HeroId;
  dummyBehavior: DummyBehavior;
  unlimitedSkills: boolean;
  simulatedLatencyMs: number;

  setScreen: (screen: ScreenMode) => void;
  setPlayerName: (name: string) => void;
  setSelectedRoster: (roster: HeroId[]) => void;
  setGearLoadouts: (loadouts: CustomGearLoadouts) => void;
  setHeroSlotSkill: (heroId: HeroId, slot: GearSlot, skillId: string) => void;
  resetHeroGear: (heroId: HeroId) => void;
  setArenaTheme: (theme: ArenaVisualTheme) => void;
  setServerUrl: (url: string) => void;
  setAuth: (token: string | null, user: UserProfile | null) => void;
  setKeybindings: (bindings: Keybindings) => void;
  setControlPreset: (preset: ControlPreset) => void;
  setConnected: (connected: boolean, err?: string | null) => void;
  setRooms: (rooms: RoomSummary[]) => void;
  setCurrentRoom: (room: GameStoreState["currentRoom"]) => void;
  setHud: (hud: HudSnapshot | null) => void;
  pushPopup: (popup: DamagePopup) => void;
  removePopup: (id: number) => void;
  clearPopups: () => void;
  setAnnouncer: (callout: AnnouncerCallout | null) => void;
  setDebugOverlay: (on: boolean) => void;
  setMuted: (muted: boolean) => void;
  setDummyBehavior: (behavior: DummyBehavior) => void;
  setSimulatedLatencyMs: (ms: number) => void;
};

const defaultWsUrl =
  typeof window !== "undefined"
    ? `ws://${window.location.hostname || "localhost"}:2567`
    : "ws://localhost:2567";

const defaultApiUrl =
  typeof window !== "undefined"
    ? `http://${window.location.hostname || "localhost"}:3001`
    : "http://localhost:3001";

export const useGameStore = create<GameStoreState>((set) => ({
  screen: "title",
  playerName: "SanFighter",
  selectedRoster: [...DEFAULT_ROSTER],
  gearLoadouts: loadStoredGearLoadouts(),
  arenaTheme: loadStoredArenaTheme(),
  serverUrl: defaultWsUrl,
  apiUrl: defaultApiUrl,
  authToken: loadStoredToken(),
  user: null,
  keybindings: loadStoredKeybindings(),
  controlPreset: loadStoredPreset(),
  connected: false,
  connectionError: null,
  rooms: [],
  currentRoom: null,
  hud: null,
  popups: [],
  announcer: null,
  debugOverlay: false,
  muted: false,
  dummyHero: "titan_heavy",
  dummyBehavior: "idle",
  unlimitedSkills: false,
  simulatedLatencyMs: 0,

  setScreen: (screen) => set({ screen }),
  setPlayerName: (playerName) => set({ playerName }),
  setSelectedRoster: (selectedRoster) => set({ selectedRoster: completeRoster(selectedRoster) }),
  setGearLoadouts: (gearLoadouts) => {
    try {
      window.localStorage.setItem(STORAGE_KEY_GEAR, JSON.stringify(gearLoadouts));
    } catch {
      /* ignore */
    }
    set({ gearLoadouts });
  },
  setHeroSlotSkill: (heroId, slot, skillId) =>
    set((s) => {
      const next: CustomGearLoadouts = {
        ...s.gearLoadouts,
        [heroId]: {
          ...(s.gearLoadouts[heroId] ?? {}),
          [slot]: skillId,
        },
      };
      try {
        window.localStorage.setItem(STORAGE_KEY_GEAR, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return { gearLoadouts: next };
    }),
  resetHeroGear: (heroId) =>
    set((s) => {
      const next: CustomGearLoadouts = { ...s.gearLoadouts };
      delete next[heroId];
      try {
        window.localStorage.setItem(STORAGE_KEY_GEAR, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return { gearLoadouts: next };
    }),
  setArenaTheme: (arenaTheme) => {
    try {
      window.localStorage.setItem(STORAGE_KEY_ARENA, arenaTheme);
    } catch {
      /* ignore */
    }
    set({ arenaTheme });
  },
  setServerUrl: (serverUrl) => set({ serverUrl }),
  setAuth: (authToken, user) => {
    try {
      if (authToken) window.localStorage.setItem(STORAGE_KEY_TOKEN, authToken);
      else window.localStorage.removeItem(STORAGE_KEY_TOKEN);
    } catch {
      /* ignore */
    }
    set({ authToken, user });
  },
  setKeybindings: (keybindings) => {
    try {
      window.localStorage.setItem(STORAGE_KEY_KB, JSON.stringify(keybindings));
    } catch {
      /* ignore */
    }
    set({ keybindings });
  },
  setControlPreset: (controlPreset) => {
    try {
      window.localStorage.setItem(STORAGE_KEY_PRESET, controlPreset);
    } catch {
      /* ignore */
    }
    set({ controlPreset });
  },
  setConnected: (connected, err = null) =>
    set({ connected, connectionError: err }),
  setRooms: (rooms) => set({ rooms }),
  setCurrentRoom: (currentRoom) => set({ currentRoom }),
  setHud: (hud) => set({ hud }),
  pushPopup: (popup) =>
    set((s) => ({ popups: [...s.popups.slice(-18), popup] })),
  removePopup: (id) =>
    set((s) => ({ popups: s.popups.filter((p) => p.id !== id) })),
  clearPopups: () => set({ popups: [] }),
  setAnnouncer: (announcer) => set({ announcer }),
  setDebugOverlay: (debugOverlay) => set({ debugOverlay }),
  setMuted: (muted) => set({ muted }),
  setDummyBehavior: (dummyBehavior) => set({ dummyBehavior }),
  setSimulatedLatencyMs: (simulatedLatencyMs) => set({ simulatedLatencyMs }),
}));
