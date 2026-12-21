import { useState } from "react";
import type { Keybindings } from "@san-saga/shared";
import { loginAccount, registerAccount, saveLoadout } from "../services/apiClient";
import { useGameStore } from "../store/gameStore";

type AuthModalProps = {
  onClose: () => void;
  onApplyKeybindings: (kb: Keybindings) => void;
};

export function AuthModal({ onClose, onApplyKeybindings }: AuthModalProps) {
  const apiUrl = useGameStore((s) => s.apiUrl);
  const authToken = useGameStore((s) => s.authToken);
  const user = useGameStore((s) => s.user);
  const selectedRoster = useGameStore((s) => s.selectedRoster);
  const gearLoadouts = useGameStore((s) => s.gearLoadouts);
  const playerName = useGameStore((s) => s.playerName);
  const setAuth = useGameStore((s) => s.setAuth);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const setSelectedRoster = useGameStore((s) => s.setSelectedRoster);
  const setGearLoadouts = useGameStore((s) => s.setGearLoadouts);
  const setKeybindings = useGameStore((s) => s.setKeybindings);

  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState(playerName);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const applyUser = (token: string, nextUser: NonNullable<typeof user>) => {
    setAuth(token, nextUser);
    setPlayerName(nextUser.displayName);
    setSelectedRoster(nextUser.roster);
    if (nextUser.gearLoadouts) {
      setGearLoadouts(nextUser.gearLoadouts);
    }
    setKeybindings(nextUser.keybindings);
    onApplyKeybindings(nextUser.keybindings);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const res =
        mode === "login"
          ? await loginAccount(apiUrl, { username, password })
          : await registerAccount(apiUrl, { username, password, displayName });
      applyUser(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSyncLoadout = async () => {
    if (!authToken) return;
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const res = await saveLoadout(apiUrl, authToken, {
        roster: selectedRoster,
        gearLoadouts,
        displayName: playerName,
      });
      setAuth(authToken, res.user);
      setStatus("Loadout saved to profile.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save loadout");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h2
            className="text-xl font-bold uppercase tracking-wider text-white"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {user ? "Fighter Profile" : mode === "login" ? "Sign In" : "Create Account"}
          </h2>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-300 cursor-pointer"
          >
            Close
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4">
              <div className="text-lg font-bold text-white">{user.displayName}</div>
              <div className="text-xs font-mono text-slate-400">@{user.username}</div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-slate-900 p-2">
                  <div className="text-[10px] uppercase text-slate-400">Rating</div>
                  <div className="font-mono text-base font-bold text-sky-400">
                    {user.rating}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 p-2">
                  <div className="text-[10px] uppercase text-slate-400">W / L / D</div>
                  <div className="font-mono text-sm font-bold text-white">
                    {user.wins}/{user.losses}/{user.draws}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 p-2">
                  <div className="text-[10px] uppercase text-slate-400">KO / RO</div>
                  <div className="font-mono text-sm font-bold text-amber-300">
                    {user.kills}/{user.ringOuts}
                  </div>
                </div>
              </div>
            </div>

            {status && <div className="text-xs text-emerald-400">{status}</div>}
            {error && <div className="text-xs text-rose-400">{error}</div>}

            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={handleSyncLoadout}
                className="flex-1 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Save Current Loadout
              </button>
              <button
                onClick={() => {
                  setAuth(null, null);
                  onClose();
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-xs font-bold uppercase tracking-wider text-slate-300 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold uppercase cursor-pointer ${
                  mode === "login"
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold uppercase cursor-pointer ${
                  mode === "register"
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Register
              </button>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                Username
              </label>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="kaito_san"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            {mode === "register" && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                  Display Name
                </label>
                <input
                  required
                  maxLength={20}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                Password
              </label>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            {error && <div className="text-xs text-rose-400">{error}</div>}

            <button
              disabled={busy}
              type="submit"
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-sm uppercase tracking-wider cursor-pointer"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {busy ? "Please wait..." : mode === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
