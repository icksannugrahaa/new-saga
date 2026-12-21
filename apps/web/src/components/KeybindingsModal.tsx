import { CLASSIC_LABELS } from "../game/skillKeys";
import { useEffect, useState } from "react";
import { DEFAULT_KEYBINDINGS, type ControlPreset, type Keybindings } from "@san-saga/shared";
import { saveKeybindings } from "../services/apiClient";
import { useGameStore } from "../store/gameStore";

const ACTION_LABELS: Array<{ key: keyof Keybindings; label: string }> = [
  { key: "attack", label: "Attack / Combo" },
  { key: "jump", label: "Jump" },
  { key: "dash", label: "Sprint / Roll / Staff strike" },
  { key: "guard", label: "Guard" },
  { key: "skillTrinket", label: "Trinket Skill" },
  { key: "skillArmor", label: "Armor Skill" },
  { key: "skillHelm", label: "Helm Skill" },
  { key: "skillWeapon", label: "Weapon Skill" },
  { key: "swapNext", label: "Swap Next Hero" },
  { key: "swap1", label: "Swap Slot 1" },
  { key: "swap2", label: "Swap Slot 2" },
  { key: "swap3", label: "Swap Slot 3" },
  { key: "swap4", label: "Swap Slot 4" },
  { key: "swap5", label: "Swap Slot 5" },
  { key: "swap6", label: "Swap Slot 6" },
  { key: "swap7", label: "Swap Slot 7" },
  { key: "swap8", label: "Swap Slot 8" },
];

type KeybindingsModalProps = {
  onClose: () => void;
  onApply: (kb: Keybindings) => void;
  onApplyPreset: (preset: ControlPreset) => void;
};

export function KeybindingsModal({ onClose, onApply, onApplyPreset }: KeybindingsModalProps) {
  const apiUrl = useGameStore((s) => s.apiUrl);
  const authToken = useGameStore((s) => s.authToken);
  const current = useGameStore((s) => s.keybindings);
  const controlPreset = useGameStore((s) => s.controlPreset);
  const setKeybindings = useGameStore((s) => s.setKeybindings);

  const [draft, setDraft] = useState<Keybindings>({ ...current });
  const [capturing, setCapturing] = useState<keyof Keybindings | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!capturing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setCapturing(null);
        return;
      }
      setDraft((prev) => ({ ...prev, [capturing]: e.code }));
      setCapturing(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capturing]);

  const handleSave = async () => {
    setKeybindings(draft);
    onApply(draft);
    if (authToken) {
      try {
        await saveKeybindings(apiUrl, authToken, draft);
        setSavedMsg("Saved locally & synced to profile.");
      } catch {
        setSavedMsg("Saved locally (API offline).");
      }
    } else {
      setSavedMsg("Saved locally.");
    }
  };

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
    >
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h2
            className="text-xl font-bold uppercase tracking-wider text-white"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Keybindings
          </h2>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-300 cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
          <button
            onClick={() => onApplyPreset("modern")}
            className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer ${
              controlPreset === "modern"
                ? "bg-sky-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Custom / Rebindable
          </button>
          <button
            onClick={() => onApplyPreset("lost_saga")}
            className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer ${
              controlPreset === "lost_saga"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Lost Saga (Arrows + ASD / QWER)
          </button>
        </div>

        {controlPreset === "lost_saga" ? (
          <div className="mt-4 rounded-xl bg-slate-950/80 border border-amber-400/30 p-4 text-xs text-slate-200 space-y-2">
            <div className="font-bold uppercase tracking-wider text-amber-300">
              Classic Lost Saga Layout
            </div>
            <div className="grid grid-cols-2 gap-y-1.5 gap-x-4">
              <span className="text-slate-400">Move / Double-tap</span>
              <span className="font-mono text-white">Arrow Keys</span>
              <span className="text-slate-400">Jump</span>
              <span className="font-mono text-white">A</span>
              <span className="text-slate-400">Guard / Block</span>
              <span className="font-mono text-white">S</span>
              <span className="text-slate-400">Attack / Hold-D</span>
              <span className="font-mono text-white">D</span>
              <span className="text-slate-400">Guard Counter</span>
              <span className="font-mono text-white">S (block) → D</span>
              <span className="text-slate-400">Trinket Skill</span>
              <span className="font-mono text-amber-300">{CLASSIC_LABELS.trinket}</span>
              <span className="text-slate-400">Helm Skill</span>
              <span className="font-mono text-amber-300">{CLASSIC_LABELS.helm}</span>
              <span className="text-slate-400">Armor Skill</span>
              <span className="font-mono text-amber-300">{CLASSIC_LABELS.armor}</span>
              <span className="text-slate-400">Weapon Skill</span>
              <span className="font-mono text-amber-300">{CLASSIC_LABELS.weapon}</span>
              <span className="text-slate-400">Swap Hero</span>
              <span className="font-mono text-white">1–8 · PgUp/PgDn · Tab</span>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-3 text-xs text-slate-400">
              Click a binding button, then press any key (Esc to cancel). Hold Attack to charge Hold-D! Double-tap direction to dash.
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
          {ACTION_LABELS.map(({ key, label }) => {
            const active = capturing === key;
            return (
              <div
                key={key}
                className="flex items-center justify-between rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2"
              >
                <span className="text-xs text-slate-200">{label}</span>
                <button
                  onClick={() => setCapturing(key)}
                  className={`px-2.5 py-1 rounded font-mono text-[11px] font-bold border cursor-pointer ${
                    active
                      ? "bg-amber-500/25 border-amber-400 text-amber-200"
                      : "bg-slate-800 border-slate-700 text-sky-300 hover:border-sky-400"
                  }`}
                >
                  {active ? "Press key..." : draft[key]}
                </button>
              </div>
            );
          })}
            </div>
          </>
        )}

        {savedMsg && <div className="mt-3 text-xs text-emerald-400">{savedMsg}</div>}

        <div className="mt-5 flex justify-between gap-3">
          <button
            onClick={() => setDraft({ ...DEFAULT_KEYBINDINGS })}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-300 cursor-pointer"
          >
            Reset Defaults
          </button>
          <button
            onClick={handleSave}
            className="px-6 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Save Bindings
          </button>
        </div>
      </div>
    </div>
  );
}
