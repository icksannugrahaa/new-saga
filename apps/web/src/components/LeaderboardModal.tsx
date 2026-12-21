import { useEffect, useState } from "react";
import type { LeaderboardEntry, MatchHistoryItem } from "@san-saga/shared";
import { fetchLeaderboard, fetchMatchHistory } from "../services/apiClient";
import { useGameStore } from "../store/gameStore";

type LeaderboardModalProps = {
  onClose: () => void;
};

export function LeaderboardModal({ onClose }: LeaderboardModalProps) {
  const apiUrl = useGameStore((s) => s.apiUrl);
  const [tab, setTab] = useState<"leaderboard" | "history">("leaderboard");
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [matches, setMatches] = useState<MatchHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    Promise.all([fetchLeaderboard(apiUrl), fetchMatchHistory(apiUrl)])
      .then(([lb, hist]) => {
        if (!alive) return;
        setEntries(lb.entries);
        setMatches(hist.matches);
      })
      .catch(() => {
        if (!alive) return;
        setError("Meta API offline. Start it with `pnpm dev:api`.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [apiUrl]);

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h2
            className="text-xl font-bold uppercase tracking-wider text-white"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Rankings & Match History
          </h2>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-300 cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            onClick={() => setTab("leaderboard")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold uppercase cursor-pointer ${
              tab === "leaderboard"
                ? "bg-sky-500 text-slate-950"
                : "bg-slate-800 text-slate-300 hover:text-white"
            }`}
          >
            Leaderboard
          </button>
          <button
            onClick={() => setTab("history")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold uppercase cursor-pointer ${
              tab === "history"
                ? "bg-sky-500 text-slate-950"
                : "bg-slate-800 text-slate-300 hover:text-white"
            }`}
          >
            Recent Matches
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-slate-950/75 border border-slate-800 max-h-80 overflow-y-auto">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading...</div>
          ) : error ? (
            <div className="p-8 text-center text-xs text-amber-300">{error}</div>
          ) : tab === "leaderboard" ? (
            entries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No registered fighters yet.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Fighter</th>
                    <th className="py-2.5 px-3 text-right">Rating</th>
                    <th className="py-2.5 px-3 text-right">W / L / D</th>
                    <th className="py-2.5 px-3 text-right">KO / RO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {entries.map((e) => (
                    <tr key={e.username} className="hover:bg-slate-900/50">
                      <td className="py-2.5 px-3 font-mono text-slate-400">{e.rank}</td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-white">{e.displayName}</span>
                        <span className="ml-2 text-slate-500 font-mono">@{e.username}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400">
                        {e.rating}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                        {e.wins}/{e.losses}/{e.draws}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-300">
                        {e.kills}/{e.ringOuts}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : matches.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No completed online matches recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {matches.map((m) => (
                <div key={m.id} className="p-3.5 text-xs flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sky-300">{m.roomCode}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">
                        {m.mode}
                      </span>
                      <span className="text-slate-400">{m.durationSec}s</span>
                    </div>
                    <div className="mt-1 text-slate-300">
                      {m.players.map((p) => `${p.name} (${p.kills}K)`).join(" vs ")}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-bold uppercase ${
                        m.winnerTeam === 0
                          ? "text-sky-400"
                          : m.winnerTeam === 1
                            ? "text-rose-400"
                            : "text-amber-300"
                      }`}
                    >
                      {m.winnerTeam === "draw"
                        ? "Draw"
                        : m.winnerTeam === 0
                          ? "Blue Win"
                          : "Red Win"}
                    </div>
                    <div className="text-[10px] text-slate-500">{m.createdAt}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
