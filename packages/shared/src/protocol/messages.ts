import type {
  CustomGearLoadouts,
  DroppedGear,
  HeroId,
  InputFrame,
  MatchPhase,
  OnlineMatchMode,
  PlayerState,
  ProjectileState,
  RailingState,
  RoomPlayerSummary,
  RoomSummary,
  SimEvent,
} from "../types/index.js";

export type SnapshotPayload = {
  tick: number;
  arenaId?: string;
  phase: MatchPhase;
  countdownTimer: number;
  matchTimer: number;
  winnerTeam: 0 | 1 | "draw" | null;
  teamScores: Record<0 | 1, number>;
  roundWins: Record<0 | 1, number>;
  roundNumber: number;
  players: PlayerState[];
  projectiles: ProjectileState[];
  droppedGears: DroppedGear[];
  railings: Record<string, RailingState>;
  events: SimEvent[];
};

export type ClientMessage =
  | { type: "list_rooms" }
  | {
      type: "create_room";
      name: string;
      mode: OnlineMatchMode;
      arenaId?: string;
      roster?: HeroId[];
      gearLoadouts?: CustomGearLoadouts;
    }
  | {
      type: "join_room";
      code: string;
      name: string;
      roster?: HeroId[];
      gearLoadouts?: CustomGearLoadouts;
    }
  | { type: "leave_room" }
  | { type: "set_team"; team: 0 | 1 }
  | { type: "set_ready"; ready: boolean }
  | { type: "set_roster"; roster: HeroId[] }
  | { type: "input"; frame: InputFrame }
  | { type: "rematch" }
  | { type: "ping"; clientTime: number };

export type ServerMessage =
  | { type: "room_list"; rooms: RoomSummary[] }
  | {
      type: "room_joined";
      code: string;
      mode: OnlineMatchMode;
      arenaId?: string;
      playerId: string;
      players: RoomPlayerSummary[];
      phase: MatchPhase;
    }
  | {
      type: "room_updated";
      code: string;
      mode: OnlineMatchMode;
      arenaId?: string;
      players: RoomPlayerSummary[];
      phase: MatchPhase;
    }
  | {
      type: "match_start";
      code: string;
      mode: OnlineMatchMode;
      arenaId?: string;
      snapshot: SnapshotPayload;
    }
  | {
      type: "snapshot";
      snapshot: SnapshotPayload;
    }
  | { type: "pong"; clientTime: number; serverTime: number }
  | { type: "error"; message: string };
