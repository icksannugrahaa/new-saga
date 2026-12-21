import { OriginEffects, contactKey } from "./OriginEffects";
import * as THREE from "three";
import {
  CHARGE_PROFILE,
  nearestPickup,
  weaponHero,
  LS_HEROES,
  completeRoster,
  setTrainingUnlimited,
  setTrainingDummyHero,
  restoreHeroSlot,
  DEFAULT_ROSTER,
  emptyBuffs,
  fighterScale,
  findMoveDef,
  getSkill,
  DT,
  SNAPSHOT_INTERP_DELAY_MS,
  cloneWorld,
  createInitialWorld,
  dropOneGear,
  floorAt,
  getArena,
  getHero,
  stepWorld,
  themeToArenaId,
  type ArenaId,
  type ControlPreset,
  type DummyBehavior,
  type HeroId,
  type InputFrame,
  type Keybindings,
  type OnlineMatchMode,
  type PlayerState,
  type ServerMessage,
  type SimEvent,
  type SnapshotPayload,
  type WorldState,
} from "@san-saga/shared";
import { useGameStore, type ArenaVisualTheme } from "../store/gameStore";
import { DebugOverlay } from "./DebugOverlay";
import { EntityView } from "./EntityView";
import { InputBuffer } from "./InputBuffer";
import { NetClient } from "./NetClient";
import { ArenaRenderer } from "./Renderer";
import { SfxManager } from "./SfxManager";
import { VfxManager } from "./VfxManager";

type RemoteSnapSample = {
  timeMs: number;
  players: Map<string, { pos: THREE.Vector3; yaw: number }>;
};

export class GameApp {
  private renderer: ArenaRenderer;
  private vfx = new VfxManager();
  private sfx = new SfxManager();
  private debugOverlay = new DebugOverlay();
  private inputBuffer: InputBuffer;
  private net: NetClient;

  private entityViews = new Map<string, EntityView>();
  private world: WorldState | null = null;
  private mode: "title" | "training" | "online" = "title";
  private localPlayerId = "local";

  // Fixed-timestep loop state
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private accumulator = 0;
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private hudPushTimer = 0;

  // Networking prediction & interpolation
  private pendingInputs: InputFrame[] = [];
  private remoteHistory: RemoteSnapSample[] = [];
  private pingMs = 0;
  private rollbackCount = 0;
  private popupSeq = 1;
  private announcerSeq = 1;
  private announcerTimer: number | null = null;
  private lastPhase: WorldState["phase"] = "waiting";
  private lastEventsSeenTick = -1;

  constructor(container: HTMLElement) {
    this.renderer = new ArenaRenderer(container);
    this.renderer.setArenaTheme(useGameStore.getState().arenaTheme);
    this.renderer.scene.add(this.vfx.group);
    this.renderer.scene.add(this.debugOverlay.group);

    this.inputBuffer = new InputBuffer(() => {
      const next = !this.debugOverlay.isVisible();
      this.debugOverlay.setVisible(next);
      useGameStore.getState().setDebugOverlay(next);
    });
    this.inputBuffer.setKeybindings(useGameStore.getState().keybindings);
    this.inputBuffer.setPreset(useGameStore.getState().controlPreset);

    this.net = new NetClient({
      onOpen: () => {
        useGameStore.getState().setConnected(true, null);
        this.net.send({ type: "list_rooms" });
      },
      onClose: () => {
        useGameStore.getState().setConnected(false);
      },
      onError: (err) => {
        useGameStore.getState().setConnected(false, err);
      },
      onPing: (rtt) => {
        this.pingMs = rtt;
      },
      onMessage: (msg) => this.handleServerMessage(msg),
    });

    // Show ambient idle preview on title screen
    this.startTitlePreview();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private getSelectedArenaId(): ArenaId {
    return themeToArenaId(useGameStore.getState().arenaTheme);
  }

  private arenaIdToTheme(arenaId: string): ArenaVisualTheme {
    if (
      arenaId === "colosseum01" ||
      arenaId === "cube_agora" ||
      arenaId === "coalmine01"
    ) {
      return arenaId;
    }
    return "procedural";
  }

  setArenaTheme(theme: ArenaVisualTheme): void {
    useGameStore.getState().setArenaTheme(theme);
    this.renderer.setArenaTheme(theme);
    if (this.mode === "title") {
      this.startTitlePreview();
    } else if (this.mode === "training" && this.world) {
      const wm = this.world.mode;
      if (wm === "prisoner" || wm === "fight") {
        this.startBotMatch(wm);
      } else {
        this.startTraining(useGameStore.getState().selectedRoster);
      }
    }
  }

  private duelSpawn(x: number, offset = 0) {
    const arena = getArena(this.getSelectedArenaId());
    const z = (arena.id === "coalmine01" ? -4 : arena.id === "cube_agora" ? -2.5 : 0) + offset;
    return { x, y: floorAt(arena, x, z) ?? arena.surfaceY, z };
  }

  private armoryPreview = false;

  private startTitlePreview(previewHeroId?: HeroId, armory = false): void {
    this.armoryPreview = armory;
    this.mode = "title";
    this.inputBuffer.setActive(false);
    const store = useGameStore.getState();
    const leadHero: HeroId = previewHeroId ?? store.selectedRoster[0] ?? "iron_knight";
    this.world = createInitialWorld({
      mode: "training",
      arenaId: this.getSelectedArenaId(),
      skipCountdown: true,
      players: [
        {
          id: "preview_0",
          name: "Lead",
          team: 0,
          roster: [leadHero],
          gearLoadouts: store.gearLoadouts,
          isDummy: true,
        },
        {
          id: "preview_1",
          name: "Rival",
          team: 1,
          roster: [leadHero === "shadow_ranger" ? "iron_knight" : "shadow_ranger"],
          isDummy: true,
        },
      ],
    });
    this.world.players[0].pos = this.duelSpawn(-2, 0.4);
    this.world.players[0].facing = 0.35;
    this.world.players[1].pos = this.duelSpawn(2.5, -0.6);
    this.rebuildEntityViews();
  }

  syncTitlePreviewLoadout(heroId?: HeroId, armory = false): void {
    if (this.mode !== "title") return;
    this.startTitlePreview(heroId, armory);
  }

  startTraining(roster?: HeroId[]): void {
    this.sfx.unlock();
    this.net.disconnect();
    this.clearPopups();
    this.mode = "training";
    this.localPlayerId = "p_local";
    this.rollbackCount = 0;
    this.pendingInputs = [];
    this.remoteHistory = [];
    this.inputBuffer.resetSeq();
    this.inputBuffer.setActive(true);

    const store = useGameStore.getState();
    const activeRoster = roster && roster.length > 0 ? roster : store.selectedRoster;
    this.world = createInitialWorld({
      mode: "training",
      arenaId: this.getSelectedArenaId(),
      skipCountdown: true,
      players: [
        {
          id: this.localPlayerId,
          name: store.playerName || "Player",
          team: 0,
          roster: completeRoster(activeRoster),
          gearLoadouts: store.gearLoadouts,
        },
        {
          id: "dummy_1",
          name: "Training Dummy",
          team: 1,
          roster: [store.dummyHero],
          isDummy: true,
        },
      ],
    });
    this.world.players[0].pos = this.duelSpawn(-2.8);
    this.world.players[1].pos = this.duelSpawn(2.8);
    this.world.players[1].dummyBehavior = store.dummyBehavior;
    setTrainingUnlimited(this.world, this.localPlayerId, store.unlimitedSkills);

    this.rebuildEntityViews();
    store.setScreen("playing");
    this.pushHudSnapshot();
  }

  resetTraining(): void {
    if (this.mode !== "training") return;
    const wm = this.world?.mode;
    if (wm === "prisoner" || wm === "fight") {
      this.startBotMatch(wm);
      return;
    }
    this.startTraining(useGameStore.getState().selectedRoster);
  }

  startBotMatch(mode: "prisoner" | "fight"): void {
    this.sfx.unlock();
    this.clearPopups();
    this.mode = "training"; // runs locally at 60Hz
    this.localPlayerId = "local";
    this.inputBuffer.resetSeq();
    this.inputBuffer.setActive(true);

    const store = useGameStore.getState();
    const activeRoster =
      store.selectedRoster.length > 0 ? store.selectedRoster : DEFAULT_ROSTER;
    this.world = createInitialWorld({
      mode,
      arenaId: this.getSelectedArenaId(),
      skipCountdown: false,
      players: [
        {
          id: this.localPlayerId,
          name: store.playerName || "Player",
          team: 0,
          roster: completeRoster(activeRoster),
          gearLoadouts: store.gearLoadouts,
        },
        {
          id: "bot_ally",
          name: "Ally Bot",
          team: 0,
          roster: completeRoster(["iron_knight", "shadow_ranger", "titan_heavy"]),
          isDummy: true,
        },
        {
          id: "bot_r1",
          name: "Rival Alpha",
          team: 1,
          roster: completeRoster(["titan_heavy", "iron_knight", "shadow_ranger"]),
          isDummy: true,
        },
        {
          id: "bot_r2",
          name: "Rival Beta",
          team: 1,
          roster: completeRoster(["shadow_ranger", "titan_heavy", "iron_knight"]),
          isDummy: true,
        },
      ],
    });
    for (const p of this.world.players) {
      if (p.isDummy) p.dummyBehavior = "attack";
    }
    this.lastPhase = this.world.phase;
    this.rebuildEntityViews();
    store.setScreen("playing");
    this.pushHudSnapshot();
  }

  queueAction(button: number): void {
    this.inputBuffer.queueAction(button);
  }

  queueSwap(index: number): void {
    this.inputBuffer.queueSwap(index);
  }

  setUnlimitedSkills(enabled: boolean): void {
    if (this.mode !== "training" || this.world?.mode !== "training") return;
    setTrainingUnlimited(this.world, this.localPlayerId, enabled);
    useGameStore.setState({ unlimitedSkills: enabled });
    this.pushHudSnapshot();
  }

  healTraining(): void {
    if (this.mode !== "training" || this.world?.mode !== "training") return;
    for (const p of this.world.players) {
      for (const slot of p.roster) restoreHeroSlot(slot);
      const activeSlot = p.roster[p.activeHeroIndex];
      p.hp = p.maxHp;
      p.guard = p.maxGuard;
      p.equippedGear = activeSlot ? { ...activeSlot.defaultGear } : p.equippedGear;
      p.skillGauges = { weapon: 100, armor: 100, helm: 100, trinket: 100 };
      p.skillCooldowns = { weapon: 0, armor: 0, helm: 0, trinket: 0 };
      p.buffs = emptyBuffs();
      p.swapCooldown = 0;
    }
    this.world.droppedGears = [];
    this.pushHudSnapshot();
  }

  dropTrainingGear(): void {
    if (this.mode !== "training" || this.world?.mode !== "training") return;
    const prevCount = this.world.events.length;
    for (const p of this.world.players) {
      dropOneGear(this.world, p);
    }
    const newEvents = this.world.events.slice(prevCount);
    this.handleSimEvents(newEvents);
  }

  setDummyHero(heroId: HeroId): void {
    if (this.mode !== "training" || !this.world || !setTrainingDummyHero(this.world, heroId)) return;
    useGameStore.setState({ dummyHero: heroId });
    this.pushHudSnapshot();
  }

  setDummyBehavior(behavior: DummyBehavior): void {
    if (this.mode !== "training" || this.world?.mode !== "training") return;
    useGameStore.getState().setDummyBehavior(behavior);
    for (const p of this.world.players) {
      if (p.isDummy) p.dummyBehavior = behavior;
    }
  }

  setDebugOverlay(visible: boolean): void {
    this.debugOverlay.setVisible(visible);
    useGameStore.getState().setDebugOverlay(visible);
  }

  setMuted(muted: boolean): void {
    this.sfx.setMuted(muted);
    useGameStore.getState().setMuted(muted);
  }

  setSimulatedLatency(ms: number): void {
    this.net.setSimulatedLatency(ms);
    useGameStore.getState().setSimulatedLatencyMs(ms);
  }

  setKeybindings(bindings: Keybindings): void {
    this.inputBuffer.setKeybindings(bindings);
  }

  setControlPreset(preset: ControlPreset): void {
    this.inputBuffer.setPreset(preset);
    useGameStore.getState().setControlPreset(preset);
  }

  // ── Online Lobby & Room Controls ────────────────────────────────────────

  openLobby(): void {
    this.sfx.unlock();
    this.clearPopups();
    this.inputBuffer.setActive(false);
    const store = useGameStore.getState();
    store.setScreen("lobby");
    store.setCurrentRoom(null);
    store.setHud(null);
    this.net.connect(store.serverUrl);
  }

  connectToServer(url: string): void {
    useGameStore.getState().setServerUrl(url);
    this.net.connect(url);
  }

  refreshRooms(): void {
    this.net.send({ type: "list_rooms" });
  }

  createRoom(mode: OnlineMatchMode): void {
    const store = useGameStore.getState();
    this.net.send({
      type: "create_room",
      name: store.playerName || "SanFighter",
      mode,
      arenaId: this.getSelectedArenaId(),
      roster: store.selectedRoster,
      gearLoadouts: store.gearLoadouts,
    });
  }

  joinRoom(code: string): void {
    const store = useGameStore.getState();
    this.net.send({
      type: "join_room",
      code: code.trim().toUpperCase(),
      name: store.playerName || "SanFighter",
      roster: store.selectedRoster,
      gearLoadouts: store.gearLoadouts,
    });
  }

  leaveRoom(): void {
    this.net.send({ type: "leave_room" });
    useGameStore.getState().setCurrentRoom(null);
    this.net.send({ type: "list_rooms" });
  }

  setTeam(team: 0 | 1): void {
    this.net.send({ type: "set_team", team });
  }

  setReady(ready: boolean): void {
    this.net.send({ type: "set_ready", ready });
  }

  requestRematch(): void {
    if (this.mode === "training") {
      this.resetTraining();
      return;
    }
    this.net.send({ type: "rematch" });
  }

  returnToTitle(): void {
    this.net.send({ type: "leave_room" });
    this.net.disconnect();
    this.clearPopups();
    useGameStore.getState().setCurrentRoom(null);
    useGameStore.getState().setHud(null);
    if (this.mode === "online") this.renderer.setArenaTheme(useGameStore.getState().arenaTheme);
    useGameStore.getState().setScreen("title");
    this.startTitlePreview();
  }

  private handleServerMessage(msg: ServerMessage): void {
    const store = useGameStore.getState();
    switch (msg.type) {
      case "room_list":
        store.setRooms(msg.rooms);
        break;

      case "room_joined":
        this.localPlayerId = msg.playerId;
        store.setCurrentRoom({
          code: msg.code,
          mode: msg.mode,
          arenaId: msg.arenaId,
          playerId: msg.playerId,
          players: msg.players,
          phase: msg.phase,
        });
        break;

      case "room_updated": {
        const cur = store.currentRoom;
        if (cur && cur.code === msg.code) {
          store.setCurrentRoom({
            ...cur,
            arenaId: msg.arenaId ?? cur.arenaId,
            players: msg.players,
            phase: msg.phase,
          });
        }
        break;
      }

      case "match_start": {
        this.mode = "online";
        this.clearPopups();
        this.pendingInputs = [];
        this.remoteHistory = [];
        this.rollbackCount = 0;
        this.lastEventsSeenTick = -1;
        this.inputBuffer.resetSeq();
        this.inputBuffer.setActive(true);
        const roomArenaId = msg.arenaId ?? msg.snapshot.arenaId ?? "sky_platform";
        this.renderer.setArenaTheme(this.arenaIdToTheme(roomArenaId));
        this.world = this.worldFromSnapshot(msg.snapshot, msg.mode, roomArenaId);
        this.rebuildEntityViews();
        store.setScreen("playing");
        this.pushHudSnapshot();
        break;
      }

      case "snapshot": {
        if (this.mode !== "online" || !this.world) return;
        this.reconcileSnapshot(msg.snapshot);
        break;
      }

      case "error":
        store.setConnected(this.net.isConnected(), msg.message);
        break;
    }
  }

  private worldFromSnapshot(
    snap: SnapshotPayload,
    mode: OnlineMatchMode,
    arenaIdOverride?: string
  ): WorldState {
    return {
      tick: snap.tick,
      mode,
      phase: snap.phase,
      arenaId: arenaIdOverride ?? snap.arenaId ?? this.world?.arenaId ?? "sky_platform",
      countdownTimer: snap.countdownTimer,
      matchTimer: snap.matchTimer,
      winnerTeam: snap.winnerTeam,
      teamScores: snap.teamScores ? { ...snap.teamScores } : { 0: 0, 1: 0 },
      roundWins: snap.roundWins ? { ...snap.roundWins } : { 0: 0, 1: 0 },
      roundNumber: snap.roundNumber ?? 1,
      nextProjectileId: 1,
      nextMoveHitId: 1,
      players: snap.players.map((p) => ({
        ...p,
        pos: { ...p.pos },
        vel: { ...p.vel },
        roster: p.roster.map((r) => ({
          ...r,
          equippedGear: { ...r.equippedGear },
          skillGauges: { ...r.skillGauges },
        })),
        hitTargets: [...p.hitTargets],
        nextContact: p.nextContact && { ...p.nextContact },
        equippedGear: { ...p.equippedGear },
        skillGauges: { ...p.skillGauges },
        skillCooldowns: { ...p.skillCooldowns },
        buffs: { ...p.buffs },
        spellTarget: p.spellTarget && { ...p.spellTarget },
      })),
      projectiles: snap.projectiles.map((pr) => ({
        ...pr,
        pos: { ...pr.pos },
        vel: { ...pr.vel },
        hitTargets: [...pr.hitTargets],
      })),
      droppedGears: (snap.droppedGears ?? []).map((g) => ({
        ...g,
        pos: { ...g.pos },
        vel: { ...g.vel },
      })),
      railings: Object.fromEntries(
        Object.entries(snap.railings ?? {}).map(([k, v]) => [k, { ...v }])
      ),
      nextGearId: 1,
      events: [],
    };
  }

  private reconcileSnapshot(snap: SnapshotPayload): void {
    if (!this.world) return;

    // Store sample for remote entity interpolation
    const samplePlayers = new Map<string, { pos: THREE.Vector3; yaw: number }>();
    for (const p of snap.players) {
      samplePlayers.set(p.id, {
        pos: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z),
        yaw: p.facing,
      });
    }
    this.remoteHistory.push({
      timeMs: performance.now(),
      players: samplePlayers,
    });
    if (this.remoteHistory.length > 30) {
      this.remoteHistory.shift();
    }

    // Play authoritative combat events once
    if (snap.tick > this.lastEventsSeenTick) {
      this.lastEventsSeenTick = snap.tick;
      this.handleSimEvents(snap.events);
    }

    // Measure local prediction drift before reconciling
    const prevLocal = this.world.players.find((p) => p.id === this.localPlayerId);
    const serverLocal = snap.players.find((p) => p.id === this.localPlayerId);

    // Replace authoritative state
    const mode: OnlineMatchMode =
      this.world.mode === "training" ? "1v1" : this.world.mode;
    const reconciled = this.worldFromSnapshot(snap, mode);

    // Re-apply unconfirmed local inputs on top of server state
    if (serverLocal && reconciled.phase === "playing") {
      const ackSeq = serverLocal.lastProcessedSeq;
      this.pendingInputs = this.pendingInputs.filter((inp) => inp.seq > ackSeq);

      // Replay only if still alive and playing
      if (this.pendingInputs.length > 0 && serverLocal.state !== "KO") {
        const tmpWorld = cloneWorld(reconciled);
        for (const inp of this.pendingInputs) {
          stepWorld(tmpWorld, { [this.localPlayerId]: inp });
        }
        const replayedLocal = tmpWorld.players.find(
          (p) => p.id === this.localPlayerId
        );
        if (replayedLocal) {
          const idx = reconciled.players.findIndex(
            (p) => p.id === this.localPlayerId
          );
          if (idx >= 0) {
            reconciled.players[idx] = replayedLocal;
          }
        }
      }

      if (prevLocal) {
        const afterLocal = reconciled.players.find(
          (p) => p.id === this.localPlayerId
        );
        if (afterLocal) {
          const drift = Math.hypot(
            afterLocal.pos.x - prevLocal.pos.x,
            afterLocal.pos.z - prevLocal.pos.z
          );
          if (drift > 0.35) {
            this.rollbackCount++;
          }
        }
      }
    } else {
      this.pendingInputs = [];
    }

    this.world = reconciled;
  }

  private sampleRemoteTransform(
    playerId: string,
    fallback: PlayerState
  ): { pos: THREE.Vector3; yaw: number } | null {
    if (this.remoteHistory.length < 2) return null;
    const renderTime = performance.now() - SNAPSHOT_INTERP_DELAY_MS;

    let a: RemoteSnapSample = this.remoteHistory[0];
    let b: RemoteSnapSample = this.remoteHistory[this.remoteHistory.length - 1];

    for (let i = 0; i < this.remoteHistory.length - 1; i++) {
      if (
        this.remoteHistory[i].timeMs <= renderTime &&
        this.remoteHistory[i + 1].timeMs >= renderTime
      ) {
        a = this.remoteHistory[i];
        b = this.remoteHistory[i + 1];
        break;
      }
    }

    const pa = a.players.get(playerId);
    const pb = b.players.get(playerId);
    if (!pa || !pb) return null;

    const span = Math.max(1, b.timeMs - a.timeMs);
    const t = Math.max(0, Math.min(1, (renderTime - a.timeMs) / span));
    const pos = pa.pos.clone().lerp(pb.pos, t);

    // Shortest-arc yaw lerp
    let diff = pb.yaw - pa.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const yaw = pa.yaw + diff * t;

    void fallback;
    return { pos, yaw };
  }

  private rebuildEntityViews(): void {
    this.renderer.resetCamera();
    for (const view of this.entityViews.values()) {
      this.renderer.scene.remove(view.group);
      view.dispose();
    }
    this.entityViews.clear();

    if (!this.world) return;
    for (const p of this.world.players) {
      const view = new EntityView(p.heroId, p.team);
      this.entityViews.set(p.id, view);
      this.renderer.scene.add(view.group);
    }
  }

  private ensureEntityView(p: PlayerState): EntityView {
    let view = this.entityViews.get(p.id);
    if (!view) {
      view = new EntityView(p.heroId, p.team);
      this.entityViews.set(p.id, view);
      this.renderer.scene.add(view.group);
    }
    return view;
  }

  private clearPopups(): void {
    this.sfx.resetActions();
    useGameStore.getState().clearPopups();
    if (this.announcerTimer !== null) {
      window.clearTimeout(this.announcerTimer);
      this.announcerTimer = null;
    }
    useGameStore.getState().setAnnouncer(null);
  }

  private triggerAnnouncer(text: string, color: string, subtext?: string): void {
    if (this.mode === "title") return;
    if (this.announcerTimer !== null) {
      window.clearTimeout(this.announcerTimer);
    }
    const id = this.announcerSeq++;
    useGameStore.getState().setAnnouncer({ id, text, subtext, color });
    this.announcerTimer = window.setTimeout(() => {
      if (useGameStore.getState().announcer?.id === id) {
        useGameStore.getState().setAnnouncer(null);
      }
      this.announcerTimer = null;
    }, 1150);
  }

  private spawnPopup(pos: { x: number; y: number; z: number }, text: string, color: string, heavy = false): void {
    const projected = this.renderer.projectToScreen({
      x: pos.x + (Math.random() - 0.5) * 0.4,
      y: pos.y + 0.9,
      z: pos.z,
    });
    if (!projected.visible) return;
    const id = this.popupSeq++;
    useGameStore.getState().pushPopup({
      id,
      text,
      x: projected.x,
      y: projected.y,
      color,
      heavy,
    });
    window.setTimeout(() => {
      useGameStore.getState().removePopup(id);
    }, 860);
  }

  private handleSimEvents(events: SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case "swing": {
          const player = this.world?.players.find(p => p.id === ev.playerId);
          const move = player && findMoveDef(weaponHero(player), ev.moveId);
          if (move?.spawnProjectile) {
            if (this.mode !== "title" && !this.sfx.hasAction(ev.moveId)) this.sfx.playShot();
            break;
          }
          if (this.mode !== "title" && !this.sfx.hasAction(ev.moveId)) this.sfx.playSwing();
          if (!OriginEffects.supports(ev.moveId)) this.vfx.spawnSwingTrail(ev.pos, ev.facing);
          break;
        }
        case "reflect":
          this.vfx.impact(ev.backGuard ? "back_guard" : "reflect", ev.pos);
          break;
        case "ground_impact": {
          const pos = { ...ev.pos, y: ev.pos.y + 0.14 };
          if (ev.moveId) {
            if (!this.vfx.impact(ev.moveId, pos)) this.vfx.spawnHitSparks(pos, false, "#a3ffd9");
            break;
          }
          if (!this.vfx.impact("skill_meteor_strike", pos)) {
            this.vfx.spawnRing(pos, "#ff6716", 0.4, ev.radius * 1.8);
            this.vfx.spawnHitSparks(pos, true, "#ffab28");
          }
          if (this.mode !== "title") this.sfx.playHit(true);
          break;
        }
        case "hit": {
          const key = contactKey(ev.moveId, ev.contactIndex);
          if (ev.moveId !== "skill_meteor_strike" && !this.vfx.impact(key, ev.pos)) {
            this.vfx.spawnHitSparks(ev.pos, ev.heavy, ev.heavy ? "#fb923c" : "#fde047");
          }
          if (this.mode !== "title") {
            if (!this.sfx.playContact("hits", key)) this.sfx.playHit(ev.heavy);
            this.renderer.addShake(ev.heavy ? 0.42 : 0.16, ev.heavy ? 0.18 : 0.09);
            this.spawnPopup(
              ev.pos,
              `${ev.damage}${ev.launched ? "!" : ""}`,
              ev.heavy ? "#fb923c" : "#fde047",
              ev.heavy
            );
          }
          break;
        }
        case "super_armor": {
          this.vfx.spawnRing(ev.pos, "#f59e0b", 0.22, 2.5);
          if (this.mode !== "title") {
            this.sfx.playBlock();
            this.spawnPopup(ev.pos, `ARMOR -${ev.damage}`, "#f59e0b", false);
          }
          break;
        }
        case "block": {
          this.vfx.spawnGuardFlash(ev.pos, false);
          if (this.mode !== "title") {
            if (!this.sfx.playContact("blocks", contactKey(ev.moveId, ev.contactIndex))) this.sfx.playBlock();
            this.spawnPopup(ev.pos, "GUARD", "#38bdf8", false);
          }
          break;
        }
        case "guard_break": {
          this.vfx.spawnGuardFlash(ev.pos, true);
          if (this.mode !== "title") {
            this.sfx.playGuardBreak();
            this.renderer.addShake(0.55, 0.22);
            this.renderer.addHitZoom(4.5, 0.2);
            this.spawnPopup(ev.pos, "BREAK!", "#ef4444", true);
            this.triggerAnnouncer("GUARD BREAK!", "#ef4444");
          }
          break;
        }
        case "skill": {
          if (!OriginEffects.supports(getSkill(ev.skillId).move.id)) {
            this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 0.15, z: ev.pos.z }, ev.color, 0.36, 4.2);
          }
          if (this.mode !== "title") {
            if (!this.sfx.hasAction(getSkill(ev.skillId).move.id)) this.sfx.playSkill();
            this.spawnPopup(ev.pos, getSkill(ev.skillId).name, ev.color, false);
          }
          break;
        }
        case "swap": {
          const hero = getHero(ev.toHero);
          this.vfx.spawnSwapPillar(ev.pos, hero.primaryColor);
          if (this.mode !== "title") this.sfx.playSwap();
          break;
        }
        case "jump": {
          this.vfx.spawnDustPuff(ev.pos, 4);
          if (this.mode !== "title") this.sfx.playJump();
          break;
        }
        case "dash": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 0.1, z: ev.pos.z }, "#e2e8f0", 0.2, 2.2);
          this.vfx.spawnDustPuff(ev.pos, 6);
          if (this.mode !== "title") this.sfx.playDash();
          break;
        }
        case "drop_out": {
          this.vfx.spawnDropSplash(ev.pos);
          if (this.mode !== "title") {
            this.sfx.playDropOut();
            this.renderer.addShake(0.6, 0.28);
            this.renderer.addHitZoom(5.0, 0.26);
            this.spawnPopup({ x: ev.pos.x, y: 0.5, z: ev.pos.z }, "RING OUT!", "#38bdf8", true);
            this.triggerAnnouncer("RING OUT!", "#38bdf8");
          }
          break;
        }
        case "ko": {
          this.vfx.spawnHitSparks(ev.pos, true, "#f43f5e");
          this.vfx.spawnRing(ev.pos, "#f43f5e", 0.55, 5.8);
          if (this.mode !== "title") {
            this.sfx.playKo();
            this.renderer.addShake(0.7, 0.32);
            this.renderer.addHitZoom(7.0, 0.34);
            this.spawnPopup(ev.pos, "K.O.!", "#f43f5e", true);
            this.triggerAnnouncer("K.O.!", "#f43f5e");
          }
          break;
        }
        case "gear_drop": {
          this.vfx.spawnHitSparks(ev.pos, true, ev.color);
          this.vfx.spawnRing(ev.pos, ev.color, 0.42, 4.4);
          if (this.mode !== "title") {
            this.sfx.playGearDrop();
            this.renderer.addShake(0.45, 0.2);
            this.renderer.addHitZoom(4.0, 0.22);
            this.spawnPopup(ev.pos, `${ev.slot.toUpperCase()} DROP!`, ev.color, true);
            this.triggerAnnouncer("GEAR DROP!", ev.color, ev.slot.toUpperCase());
          }
          break;
        }
        case "gear_pickup": {
          this.vfx.spawnSwapPillar(ev.pos, "#fde047");
          if (this.mode !== "title") {
            this.sfx.playGearPickup();
            this.spawnPopup(
              ev.pos,
              ev.stolen ? `STOLE ${ev.slot.toUpperCase()}!` : `+${ev.slot.toUpperCase()}`,
              ev.stolen ? "#f59e0b" : "#34d399",
              ev.stolen
            );
          }
          break;
        }
        case "faint": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 1.0, z: ev.pos.z }, "#facc15", 0.35, 3.0);
          if (this.mode !== "title") {
            this.sfx.playFaint();
            this.spawnPopup(ev.pos, "FAINT!", "#facc15", true);
          }
          break;
        }
        case "fall_damage": {
          this.vfx.spawnHitSparks({ ...ev.pos, y: ev.pos.y + 0.15 }, true, "#ffc06a");
          if (this.mode !== "title") {
            // The accompanying ground_bounce event handles the sound and shake.
            this.spawnPopup({ ...ev.pos, y: ev.pos.y + 0.8 }, String(ev.damage), "#fb923c", true);
          }
          break;
        }
        case "ground_bounce": {
          this.vfx.spawnDustPuff(ev.pos, 8);
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 0.08, z: ev.pos.z }, "#fb923c", 0.28, 3.6);
          if (this.mode !== "title") {
            this.sfx.playGroundBounce();
            this.renderer.addShake(0.32, 0.14);
            this.spawnPopup(ev.pos, "BOUNCE!", "#fb923c", false);
          }
          break;
        }
        case "guard_counter": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 0.9, z: ev.pos.z }, "#38bdf8", 0.3, 4.2);
          if (this.mode !== "title") {
            this.sfx.playGuardCounter();
            this.renderer.addHitZoom(3.5, 0.18);
            this.spawnPopup(ev.pos, "COUNTER!", "#38bdf8", true);
            this.triggerAnnouncer("COUNTER!", "#38bdf8");
          }
          break;
        }
        case "charge_ready": {
          if (this.mode !== "title") {
            this.sfx.playChargeReady();
          }
          break;
        }
        case "wall_bounce": {
          this.vfx.spawnHitSparks(ev.pos, true, "#f97316");
          this.vfx.spawnRing(ev.pos, "#f97316", 0.34, 4.2);
          if (this.mode !== "title") {
            this.sfx.playGroundBounce();
            this.renderer.addShake(0.46, 0.18);
            this.renderer.addHitZoom(3.8, 0.18);
            this.spawnPopup(ev.pos, "WALL BOUNCE!", "#f97316", true);
            this.triggerAnnouncer("WALL BOUNCE!", "#f97316");
          }
          break;
        }
        case "jump_pad": {
          this.vfx.spawnJumpPadRing(ev.pos);
          if (this.mode !== "title") {
            this.sfx.playJumpPad();
          }
          break;
        }
        case "railing_break": {
          this.vfx.spawnRailingShatter(ev.pos);
          if (this.mode !== "title") {
            this.sfx.playRailingBreak();
            this.renderer.addShake(0.55, 0.24);
            this.renderer.addHitZoom(4.2, 0.2);
            this.triggerAnnouncer("RAILING BROKEN!", "#fb923c", "EDGE OPEN");
          }
          break;
        }
        case "kneel_faint": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 0.9, z: ev.pos.z }, "#facc15", 0.44, 4.0);
          if (this.mode !== "title") {
            this.sfx.playFaint();
            this.renderer.addShake(0.38, 0.16);
            this.spawnPopup(ev.pos, "KNEEL!", "#facc15", true);
          }
          break;
        }
        case "prisoner_captured": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 1.0, z: ev.pos.z }, "#38bdf8", 0.45, 4.5);
          if (this.mode !== "title") {
            this.sfx.playGuardBreak();
            this.renderer.addShake(0.45, 0.22);
            this.triggerAnnouncer("CAPTURED!", "#38bdf8", "HIT ALLY TO RESCUE");
          }
          break;
        }
        case "prisoner_rescued": {
          this.vfx.spawnRing({ x: ev.pos.x, y: ev.pos.y + 1.0, z: ev.pos.z }, "#34d399", 0.45, 4.2);
          if (this.mode !== "title") {
            this.sfx.playGearPickup();
            this.triggerAnnouncer("RESCUED!", "#34d399", "BACK IN FIGHT");
          }
          break;
        }
        case "round_win": {
          if (this.mode !== "title") {
            this.triggerAnnouncer(
              ev.winnerTeam === 0 ? "BLUE ROUND WIN!" : "RED ROUND WIN!",
              "#fde047",
              `ROUND ${ev.roundNumber}`
            );
          }
          break;
        }
        case "match_end":
          break;
      }
    }
  }

  private pushHudSnapshot(): void {
    if (!this.world || this.mode === "title") return;
    const overheadBars = this.world.players
      .filter((p) => p.state !== "KO" && p.state !== "DROP_OUT")
      .map((p) => {
        const pos = this.entityViews.get(p.id)?.group.position ?? p.pos;
        const proj = this.renderer.projectToScreen({
          x: pos.x,
          y: pos.y + 2.3 * fighterScale(p),
          z: pos.z,
        });
        const statusBadge = p.warCryUntil ? "WAR CRY" :
          p.burn && (p.state === "AIR_JUGGLE" || p.state === "KNOCKDOWN") ? "BURN" :
          p.state === "PRISONER"
            ? "PRISONER"
            : p.state === "KNEEL_FAINT"
              ? "KNEEL!"
              : p.state === "FAINT"
                ? "FAINT"
                : p.state === "GUARD_BREAK"
                  ? "BREAK"
                  : p.state === "GUARD_COUNTER"
                    ? "COUNTER!"
                      : p.state === "HOLD_CHARGE"
                        ? p.spellTarget
                          ? (p.skillCooldowns.weapon ? "GATHER" : "METEOR READY")
                          : CHARGE_PROFILE[weaponHero(p)].label.toUpperCase() + " " + Math.round(p.chargePower * 100) + "%"
                        : p.superArmorTimer > 0 || p.buffs.giant > 0
                          ? "ARMOR"
                          : null;
        return {
          id: p.id,
          name: p.name,
          team: p.team,
          hp: p.hp,
          maxHp: p.maxHp,
          x: proj.x,
          y: proj.y,
          visible: proj.visible,
          statusBadge,
          equipped: {
            weapon: p.equippedGear.weapon !== null,
            armor: p.equippedGear.armor !== null,
            helm: p.equippedGear.helm !== null,
            trinket: p.equippedGear.trinket !== null,
          },
        };
      });

    const owner = this.world.players.find(p => p.id === this.localPlayerId);
    useGameStore.getState().setHud({
      pickupSkillId: owner && nearestPickup(this.world, owner)?.skillId,
      mode: this.world.mode,
      phase: this.world.phase,
      tick: this.world.tick,
      countdownTimer: this.world.countdownTimer,
      matchTimer: this.world.matchTimer,
      winnerTeam: this.world.winnerTeam,
      teamScores: { ...this.world.teamScores },
      roundWins: { ...this.world.roundWins },
      roundNumber: this.world.roundNumber,
      localPlayerId: this.localPlayerId,
      players: this.world.players.map((p) => ({
        ...p,
        pos: { ...p.pos },
        vel: { ...p.vel },
        roster: p.roster.map((r) => ({
          ...r,
          equippedGear: { ...r.equippedGear },
          skillGauges: { ...r.skillGauges },
        })),
        equippedGear: { ...p.equippedGear },
        skillGauges: { ...p.skillGauges },
        skillCooldowns: { ...p.skillCooldowns },
        buffs: { ...p.buffs },
        spellTarget: p.spellTarget && { ...p.spellTarget },
      })),
      overheadBars,
      droppedGearCount: this.world.droppedGears.length,
      fps: this.currentFps,
      pingMs: this.pingMs,
      rollbackCount: this.rollbackCount,
    });
  }

  private readonly loop = (nowMs: number) => {
    this.rafId = requestAnimationFrame(this.loop);

    const frameDt = Math.min(0.08, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;
    this.elapsed += frameDt;

    // FPS measurement
    this.fpsAccum += frameDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Fixed-timestep simulation ticks (60Hz)
    this.accumulator += frameDt;
    while (this.accumulator >= DT) {
      this.accumulator -= DT;
      if (this.world) {
        if (this.mode === "training") {
          const inp = this.inputBuffer.sample();
          stepWorld(this.world, { [this.localPlayerId]: inp });
          this.handleSimEvents(this.world.events);
        } else if (this.mode === "online") {
          if (this.world.phase === "playing") {
            const inp = this.inputBuffer.sample();
            this.pendingInputs.push(inp);
            if (this.pendingInputs.length > 90) this.pendingInputs.shift();
            this.net.send({ type: "input", frame: inp });
            // Client-side prediction for local player only
            const localPred = cloneWorld(this.world);
            stepWorld(localPred, { [this.localPlayerId]: inp });
            const predLocal = localPred.players.find(
              (p) => p.id === this.localPlayerId
            );
            if (predLocal) {
              const idx = this.world.players.findIndex(
                (p) => p.id === this.localPlayerId
              );
              if (idx >= 0) this.world.players[idx] = predLocal;
            }
          }
        }
      }
    }

    // Update 3D visuals
    if (this.world) {
      const aliveIds = new Set<string>();
      const fighters: THREE.Vector3[] = [];

      for (const p of this.world.players) {
        aliveIds.add(p.id);
        if (this.mode !== "title") this.sfx.syncAction(p);
        const view = this.ensureEntityView(p);
        const isLocal = p.id === this.localPlayerId;

        if (this.mode === "online" && !isLocal) {
          const interp = this.sampleRemoteTransform(p.id, p);
          view.updateFromState(
            p,
            frameDt,
            false,
            interp?.pos,
            interp?.yaw,
            this.world.arenaId
          );
        } else {
          view.updateFromState(
            p,
            frameDt,
            isLocal,
            undefined,
            undefined,
            this.world.arenaId
          );
        }
        if (view.group.visible && view.group.position.y >= -0.25) {
          fighters.push(view.group.position);
        }
      }

      for (const [id, view] of this.entityViews) {
        if (!aliveIds.has(id)) {
          this.renderer.scene.remove(view.group);
          view.dispose();
          this.entityViews.delete(id);
        }
      }

      this.vfx.syncProjectiles(this.world.projectiles);
      this.vfx.syncSpellTargets(this.world.players);
      this.vfx.syncDroppedGears(this.world.droppedGears, this.elapsed);
      this.renderer.syncRailings(this.world.railings);

      if (this.lastPhase === "countdown" && this.world.phase === "playing") {
        this.triggerAnnouncer("FIGHT!", "#fde047");
      }
      this.lastPhase = this.world.phase;
      if (this.mode !== "title") {
        const localP = this.world.players.find((p) => p.id === this.localPlayerId);
        const opps = this.world.players.filter(
          (p) => localP && p.team !== localP.team
        );
        this.vfx.syncAimReticle(localP, opps, this.elapsed);
      } else {
        this.vfx.syncAimReticle(undefined, [], this.elapsed);
      }
      this.debugOverlay.update(this.world.players, this.world.projectiles);

      if (this.mode === "title" && this.armoryPreview) {
        const lead = this.world.players[0];
        const camera = this.renderer.camera;
        // Place the hero in the free space to the left of the gear panel.
        const width = window.innerWidth;
        const panel = Math.min(512, width) + 16;
        const distance = 5.5;
        const offset = distance * Math.tan(camera.fov * Math.PI / 360) * camera.aspect * panel / Math.max(1, width);
        camera.position.set(lead.pos.x + offset, lead.pos.y + 1.55, lead.pos.z + distance);
        camera.lookAt(lead.pos.x + offset, lead.pos.y + 0.95, lead.pos.z);
      } else if (this.mode === "title") {
        // Gentle orbital hero showcase camera on Title screen
        const angle = this.elapsed * 0.25;
        this.renderer.camera.position.set(
          Math.sin(angle) * 14,
          7.5,
          Math.cos(angle) * 14
        );
        this.renderer.camera.lookAt(0, 1.0, 0);
      } else {
        const local = this.world.players.find(p => p.id === this.localPlayerId);
        const zoom = local?.state === "HOLD_CHARGE" ? LS_HEROES[weaponHero(local)].chargeZoom : 1;
        this.renderer.updateCamera(fighters, frameDt, this.elapsed, zoom);
      }
    }

    this.vfx.update(frameDt);
    this.renderer.render();

    // Throttled HUD updates (~20Hz)
    this.hudPushTimer += frameDt;
    if (this.hudPushTimer >= 0.05) {
      this.hudPushTimer = 0;
      this.pushHudSnapshot();
    }
  };

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.announcerTimer !== null) {
      window.clearTimeout(this.announcerTimer);
      this.announcerTimer = null;
    }
    this.net.disconnect();
    this.inputBuffer.dispose();
    this.vfx.dispose();
    this.debugOverlay.dispose();
    this.sfx.dispose();
    for (const view of this.entityViews.values()) {
      view.dispose();
    }
    this.entityViews.clear();
    this.renderer.dispose();
  }
}
