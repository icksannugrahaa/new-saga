import { useState } from "react";
import type { OnlineMatchMode } from "@san-saga/shared";
import { useGameStore } from "../store/gameStore";

type LobbyScreenProps = {
  onBack: () => void;
  onConnect: (url: string) => void;
  onRefreshRooms: () => void;
  onCreateRoom: (mode: OnlineMatchMode) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSetTeam: (team: 0 | 1) => void;
  onSetReady: (ready: boolean) => void;
};

export function LobbyScreen({
  onBack,
  onConnect,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSetTeam,
  onSetReady,
}: LobbyScreenProps) {
  const serverUrl = useGameStore((s) => s.serverUrl);
  const connected = useGameStore((s) => s.connected);
  const connectionError = useGameStore((s) => s.connectionError);
  const rooms = useGameStore((s) => s.rooms);
  const currentRoom = useGameStore((s) => s.currentRoom);
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [joinCode, setJoinCode] = useState("");

  const selfPlayer = currentRoom?.players.find((p) => p.id === currentRoom.playerId);

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl p-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2
              className="text-2xl font-bold tracking-wider uppercase text-white"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Online Arena Lobby
            </h2>
            <div className="flex items-center gap-2 mt-1 text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
              <span className="text-slate-300">
                {connected ? "Connected to game server" : "Disconnected"}
              </span>
              {connectionError && (
                <span className="text-rose-400">· {connectionError}</span>
              )}
            </div>
          </div>
          <button
            onClick={onBack}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase tracking-wider text-slate-200 cursor-pointer"
          >
            Back
          </button>
        </div>

        {/* Server URL bar */}
        {!currentRoom && (
          <div className="mt-4 flex gap-2">
            <input
              type="text"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400"
              placeholder="ws://localhost:2567"
            />
            <button
              onClick={() => onConnect(urlDraft)}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase tracking-wider text-white cursor-pointer"
            >
              Connect
            </button>
          </div>
        )}

        {/* Room browser vs Inside room */}
        {!currentRoom ? (
          <div className="mt-5 space-y-5">
            {/* Create / Join controls */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  disabled={!connected}
                  onClick={() => onCreateRoom("1v1")}
                  className="py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Create 1v1
                </button>
                <button
                  disabled={!connected}
                  onClick={() => onCreateRoom("2v2")}
                  className="py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white font-bold text-xs uppercase tracking-wider cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Create 2v2
                </button>
                <button
                  disabled={!connected}
                  onClick={() => onCreateRoom("prisoner")}
                  className="py-2 rounded-xl bg-cyan-500/85 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Prisoner
                </button>
                <button
                  disabled={!connected}
                  onClick={() => onCreateRoom("fight")}
                  className="py-2 rounded-xl bg-amber-500/90 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Fight Mode
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Room code"
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-mono uppercase text-white focus:outline-none focus:border-sky-400"
                />
                <button
                  disabled={!connected || joinCode.trim().length < 3}
                  onClick={() => onJoinRoom(joinCode)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sm font-bold uppercase tracking-wider text-white cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Join
                </button>
              </div>
            </div>

            {/* Active room list */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                  Open Rooms
                </span>
                <button
                  disabled={!connected}
                  onClick={onRefreshRooms}
                  className="text-xs text-sky-400 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                >
                  Refresh
                </button>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 divide-y divide-slate-800 max-h-52 overflow-y-auto">
                {rooms.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {connected
                      ? "No active rooms yet. Create one to start playing."
                      : "Start the game server (`pnpm dev:server`) and click Connect."}
                  </div>
                ) : (
                  rooms.map((r) => (
                    <div
                      key={r.code}
                      className="flex items-center justify-between px-4 py-3 text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-sky-300">
                          {r.code}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] uppercase text-slate-300">
                          {r.mode}
                        </span>
                        {r.arenaId && (
                          <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[10px] uppercase text-sky-300">
                            {r.arenaId}
                          </span>
                        )}
                        <span className="text-xs text-slate-400">
                          {r.playerCount}/{r.maxPlayers} · {r.phase}
                        </span>
                      </div>
                      <button
                        disabled={r.phase !== "waiting" || r.playerCount >= r.maxPlayers}
                        onClick={() => onJoinRoom(r.code)}
                        className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-xs font-semibold text-sky-300 disabled:opacity-35 cursor-pointer"
                      >
                        Join
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex items-center justify-between bg-slate-950/80 border border-slate-800 rounded-xl px-4 py-3">
              <div>
                <div className="text-[11px] uppercase tracking-widest text-slate-400">
                  Room Code ({currentRoom.mode}
                  {currentRoom.arenaId ? ` · ${currentRoom.arenaId}` : ""})
                </div>
                <div className="font-mono text-2xl font-bold text-sky-400 tracking-widest">
                  {currentRoom.code}
                </div>
              </div>
              <button
                onClick={onLeaveRoom}
                className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold uppercase tracking-wider text-slate-300 cursor-pointer"
              >
                Leave Room
              </button>
            </div>

            {/* Teams */}
            <div className="grid sm:grid-cols-2 gap-4">
              {([0, 1] as const).map((team) => {
                const members = currentRoom.players.filter((p) => p.team === team);
                const isBlue = team === 0;
                return (
                  <div
                    key={team}
                    className={`rounded-xl border p-4 ${
                      isBlue
                        ? "bg-sky-950/20 border-sky-500/30"
                        : "bg-rose-950/20 border-rose-500/30"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className={`text-xs font-bold uppercase tracking-widest ${
                          isBlue ? "text-sky-300" : "text-rose-300"
                        }`}
                      >
                        Team {isBlue ? "Blue" : "Red"}
                      </span>
                      {selfPlayer?.team !== team && (
                        <button
                          onClick={() => onSetTeam(team)}
                          className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                        >
                          Switch Here
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {members.length === 0 ? (
                        <div className="text-xs text-slate-500 py-3">Waiting for player…</div>
                      ) : (
                        members.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-sm"
                          >
                            <span className="font-medium text-white truncate">
                              {m.name}
                              {m.id === currentRoom.playerId ? " (You)" : ""}
                            </span>
                            <span
                              className={`text-[11px] font-bold uppercase ${
                                m.ready ? "text-emerald-400" : "text-slate-500"
                              }`}
                            >
                              {m.ready ? "READY" : "WAITING"}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-400">
                Match starts automatically when both teams have at least 1 player and everyone is Ready.
              </span>
              <button
                onClick={() => onSetReady(!selfPlayer?.ready)}
                className={`px-7 py-3 rounded-xl font-bold text-sm uppercase tracking-wider cursor-pointer transition ${
                  selfPlayer?.ready
                    ? "bg-slate-700 hover:bg-slate-600 text-white"
                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                }`}
                style={{ fontFamily: "var(--font-display)" }}
              >
                {selfPlayer?.ready ? "Cancel Ready" : "Ready"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
