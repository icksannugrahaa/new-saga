import type { WebSocket } from "ws";
import {
  completeRoster,
  SERVER_SNAPSHOT_INTERVAL_TICKS,
  SERVER_TICK_RATE,
  cloneWorld,
  createInitialWorld,
  stepWorld,
  type CustomGearLoadouts,
  type HeroId,
  type InputFrame,
  type MatchPhase,
  type OnlineMatchMode,
  type RoomPlayerSummary,
  type RoomSummary,
  type ServerMessage,
  type SimEvent,
  type SnapshotPayload,
  type WorldState,
} from "@san-saga/shared";
import { reportMatchResult } from "../services/MatchResult.js";

export type RoomMember = {
  id: string;
  name: string;
  ws: WebSocket;
  team: 0 | 1;
  ready: boolean;
  roster: HeroId[];
  gearLoadouts?: CustomGearLoadouts;
  inputQueue: InputFrame[];
  lastInput: InputFrame;
};

const EMPTY_INPUT: InputFrame = { seq: 0, moveX: 0, moveZ: 0, buttons: 0 };

export class ArenaRoom {
  readonly code: string;
  readonly mode: OnlineMatchMode;
  readonly arenaId: string;
  readonly maxPlayers: number;
  members = new Map<string, RoomMember>();
  world: WorldState | null = null;
  phase: MatchPhase = "waiting";

  private intervalId: NodeJS.Timeout | null = null;
  private accumulator = 0;
  private lastHrTime = 0;
  private pendingEvents: SimEvent[] = [];
  private ticksSinceSnapshot = 0;

  constructor(code: string, mode: OnlineMatchMode, arenaId = "sky_platform") {
    this.code = code;
    this.mode = mode;
    this.arenaId = arenaId;
    this.maxPlayers = mode === "1v1" ? 2 : 4;
  }

  getSummary(): RoomSummary {
    return {
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      playerCount: this.members.size,
      maxPlayers: this.maxPlayers,
      phase: this.phase,
    };
  }

  getPlayerSummaries(): RoomPlayerSummary[] {
    return Array.from(this.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      team: m.team,
      ready: m.ready,
      roster: [...m.roster],
    }));
  }

  addMember(
    id: string,
    name: string,
    ws: WebSocket,
    roster?: HeroId[],
    gearLoadouts?: CustomGearLoadouts
  ): RoomMember | null {
    if (this.members.size >= this.maxPlayers) return null;
    if (this.phase !== "waiting") return null;

    const team0Count = Array.from(this.members.values()).filter((m) => m.team === 0).length;
    const team1Count = Array.from(this.members.values()).filter((m) => m.team === 1).length;
    const team: 0 | 1 = team0Count <= team1Count ? 0 : 1;

    const member: RoomMember = {
      id,
      name: name.trim().slice(0, 20) || "Fighter",
      ws,
      team,
      ready: false,
      roster: completeRoster(roster),
      gearLoadouts,
      inputQueue: [],
      lastInput: { ...EMPTY_INPUT },
    };

    this.members.set(id, member);
    this.send(ws, {
      type: "room_joined",
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      playerId: id,
      players: this.getPlayerSummaries(),
      phase: this.phase,
    });
    this.broadcastRoomUpdate();
    return member;
  }

  removeMember(id: string): void {
    this.members.delete(id);
    if (this.members.size === 0) {
      this.stopLoop();
      return;
    }

    if (this.phase === "playing" || this.phase === "countdown") {
      // If a player disconnects during match, end and return to lobby state
      this.stopLoop();
      this.world = null;
      this.phase = "waiting";
      for (const m of this.members.values()) {
        m.ready = false;
        m.inputQueue = [];
        m.lastInput = { ...EMPTY_INPUT };
      }
    }

    this.broadcastRoomUpdate();
  }

  setTeam(id: string, team: 0 | 1): void {
    if (this.phase !== "waiting") return;
    const member = this.members.get(id);
    if (!member) return;
    const maxPerTeam = this.maxPlayers / 2;
    const countOnTeam = Array.from(this.members.values()).filter(
      (m) => m.id !== id && m.team === team
    ).length;
    if (countOnTeam >= maxPerTeam) return;
    member.team = team;
    member.ready = false;
    this.broadcastRoomUpdate();
  }

  setRoster(id: string, roster: HeroId[]): void {
    if (this.phase !== "waiting") return;
    const member = this.members.get(id);
    if (!member || !Array.isArray(roster)) return;
    member.roster = completeRoster(roster);
    this.broadcastRoomUpdate();
  }

  setReady(id: string, ready: boolean): void {
    if (this.phase !== "waiting") return;
    const member = this.members.get(id);
    if (!member) return;
    member.ready = ready;
    this.broadcastRoomUpdate();
    this.maybeStartMatch();
  }

  enqueueInput(id: string, frame: InputFrame): void {
    const member = this.members.get(id);
    if (!member) return;
    if (member.inputQueue.length > 16) {
      member.inputQueue.shift();
    }
    member.inputQueue.push(frame);
  }

  requestRematch(id: string): void {
    if (this.phase !== "ended") return;
    const member = this.members.get(id);
    if (!member) return;
    member.ready = true;
    this.broadcastRoomUpdate();
    this.maybeStartMatch();
  }

  private maybeStartMatch(): void {
    const list = Array.from(this.members.values());
    if (list.length < 2) return;
    const hasTeam0 = list.some((m) => m.team === 0);
    const hasTeam1 = list.some((m) => m.team === 1);
    if (!hasTeam0 || !hasTeam1) return;
    if (!list.every((m) => m.ready)) return;
    if (this.mode === "2v2" && list.length < 2) return;

    this.startMatch();
  }

  private startMatch(): void {
    this.stopLoop();
    const list = Array.from(this.members.values());
    for (const m of list) {
      m.inputQueue = [];
      m.lastInput = { ...EMPTY_INPUT };
      m.ready = false;
    }

    this.world = createInitialWorld({
      mode: this.mode,
      arenaId: this.arenaId,
      players: list.map((m) => ({
        id: m.id,
        name: m.name,
        team: m.team,
        roster: m.roster,
        gearLoadouts: m.gearLoadouts,
      })),
      skipCountdown: false,
    });
    this.phase = this.world.phase;
    this.pendingEvents = [];
    this.ticksSinceSnapshot = 0;

    const initialSnapshot = this.buildSnapshot([]);
    this.broadcast({
      type: "match_start",
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      snapshot: initialSnapshot,
    });

    const stepMs = 1000 / SERVER_TICK_RATE;
    this.accumulator = 0;
    this.lastHrTime = performance.now();

    this.intervalId = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(100, now - this.lastHrTime);
      this.lastHrTime = now;
      this.accumulator += dt;

      while (this.accumulator >= stepMs) {
        this.accumulator -= stepMs;
        this.tickServer();
      }
    }, 8);
  }

  private tickServer(): void {
    if (!this.world) return;

    const inputs: Record<string, InputFrame> = {};
    for (const [id, member] of this.members) {
      const next = member.inputQueue.shift();
      if (next) {
        member.lastInput = next;
      }
      inputs[id] = member.lastInput;
    }

    stepWorld(this.world, inputs);
    this.phase = this.world.phase;

    if (this.world.events.length > 0) {
      this.pendingEvents.push(...this.world.events);
    }

    this.ticksSinceSnapshot++;
    const forceSend = this.world.phase === "ended";
    if (forceSend || this.ticksSinceSnapshot >= SERVER_SNAPSHOT_INTERVAL_TICKS) {
      const events = this.pendingEvents;
      this.pendingEvents = [];
      this.ticksSinceSnapshot = 0;
      const snapshot = this.buildSnapshot(events);
      this.broadcast({ type: "snapshot", snapshot });
    }

    if (this.world.phase === "ended") {
      const endedWorld = this.world;
      this.stopLoop();
      void reportMatchResult({
        roomCode: this.code,
        mode: this.mode,
        winnerTeam: endedWorld.winnerTeam ?? "draw",
        durationSec: Math.round(endedWorld.tick / SERVER_TICK_RATE),
        players: endedWorld.players.map((p) => ({
          id: p.id,
          name: p.name,
          team: p.team,
          kills: p.kills,
          deaths: p.deaths,
          ringOuts: p.ringOuts,
          roster: p.roster.map((r) => r.heroId),
        })),
      });
      this.broadcastRoomUpdate();
    }
  }

  private buildSnapshot(events: SimEvent[]): SnapshotPayload {
    const snap = cloneWorld(this.world!);
    return {
      tick: snap.tick,
      arenaId: snap.arenaId,
      phase: snap.phase,
      countdownTimer: snap.countdownTimer,
      matchTimer: snap.matchTimer,
      winnerTeam: snap.winnerTeam,
      teamScores: { ...snap.teamScores },
      roundWins: { ...snap.roundWins },
      roundNumber: snap.roundNumber,
      players: snap.players,
      projectiles: snap.projectiles,
      droppedGears: snap.droppedGears,
      railings: snap.railings,
      events,
    };
  }

  stopLoop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private broadcastRoomUpdate(): void {
    this.broadcast({
      type: "room_updated",
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      players: this.getPlayerSummaries(),
      phase: this.phase,
    });
  }

  private broadcast(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const m of this.members.values()) {
      if (m.ws.readyState === 1 /* OPEN */) {
        m.ws.send(payload);
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(JSON.stringify(msg));
    }
  }
}
