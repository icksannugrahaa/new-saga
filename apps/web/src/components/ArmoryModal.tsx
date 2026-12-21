import { CLASSIC_LABELS, MODERN_KEYS } from "../game/skillKeys";
import { portrait, skillIcon } from "../hud/sprites";
import { useState } from "react";
import {
  HERO_IDS,
  getHero,
  getSkillsBySlot,
  resolveHeroGearLoadout,
  type GearSlot,
  type HeroId,
} from "@san-saga/shared";
import { resolveHeroIdForSkill } from "../game/GearMeshFactory";
import { saveLoadout } from "../services/apiClient";
import { useGameStore } from "../store/gameStore";

const SLOT_META: Array<{ slot: GearSlot; label: string }> = [
  { slot: "trinket", label: "Trinket" },
  { slot: "helm", label: "Helm" },
  { slot: "armor", label: "Armor" },
  { slot: "weapon", label: "Weapon" },
];

type ArmoryModalProps = {
  onClose: () => void;
  onPreviewUpdate: (heroId: HeroId) => void;
};

export function ArmoryModal({ onClose, onPreviewUpdate }: ArmoryModalProps) {
  const apiUrl = useGameStore((s) => s.apiUrl);
  const authToken = useGameStore((s) => s.authToken);
  const playerName = useGameStore((s) => s.playerName);
  const selectedRoster = useGameStore((s) => s.selectedRoster);
  const gearLoadouts = useGameStore((s) => s.gearLoadouts);
  const keyLabels = useGameStore(s => s.controlPreset === "lost_saga" ? CLASSIC_LABELS : MODERN_KEYS);
  const setAuth = useGameStore((s) => s.setAuth);
  const setHeroSlotSkill = useGameStore((s) => s.setHeroSlotSkill);
  const resetHeroGear = useGameStore((s) => s.resetHeroGear);

  const [heroTab, setHeroTab] = useState<HeroId>(selectedRoster[0] ?? "iron_knight");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hero = getHero(heroTab);
  const activeLoadout = resolveHeroGearLoadout(heroTab, gearLoadouts[heroTab]);

  const [activeSlot, setActiveSlot] = useState<GearSlot>("weapon");
  const equippedId = activeLoadout[activeSlot];
  const options = getSkillsBySlot(activeSlot).sort((a,b) =>
    Number(b.id === equippedId) - Number(a.id === equippedId) || a.name.localeCompare(b.name));

  const handleSelectHero = (id: HeroId) => {
    setHeroTab(id);
    setStatus(null);
    onPreviewUpdate(id);
  };

  const handleEquip = (slot: GearSlot, skillId: string) => {
    setHeroSlotSkill(heroTab, slot, skillId);
    setStatus(null);
    onPreviewUpdate(heroTab);
  };

  const handleReset = () => {
    resetHeroGear(heroTab);
    setStatus(`${hero.name} reset to default gear.`);
    onPreviewUpdate(heroTab);
  };

  const handleSaveProfile = async () => {
    if (!authToken) {
      setStatus("Saved locally (sign in to sync to profile).");
      return;
    }
    setBusy(true);
    try {
      const latest = useGameStore.getState().gearLoadouts;
      const res = await saveLoadout(apiUrl, authToken, {
        roster: selectedRoster,
        gearLoadouts: latest,
        displayName: playerName,
      });
      setAuth(authToken, res.user);
      setStatus("Mixed gear loadout synced to profile!");
    } catch {
      setStatus("Saved locally (API offline).");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-ui-interactive
      className="fixed inset-y-4 right-4 z-30 w-full max-w-lg rounded-2xl bg-slate-950/92 border border-slate-700/80 shadow-2xl backdrop-blur-xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
        <div>
          <h2
            className="text-xl font-bold uppercase tracking-wider text-white"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Armory · Gear Mixer
          </h2>
          <p className="text-[11px] text-slate-400">
            Mix &amp; match gear across heroes — live 3D preview on the arena.
          </p>
        </div>
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-200 cursor-pointer"
        >
          Close
        </button>
      </div>

      <div className="flex items-center gap-3 px-5 py-3">
        <img src={portrait(heroTab)} alt="" className="size-9" />
        <select aria-label="Armory hero" className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold text-white"
          value={heroTab} onChange={event => handleSelectHero(event.target.value as HeroId)}>
          {HERO_IDS.map(id => <option key={id} value={id}>{getHero(id).name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-4 gap-1.5 px-5 pb-2">
        {SLOT_META.map(({slot, label}) => (
          <button key={slot} aria-pressed={slot === activeSlot} onClick={() => setActiveSlot(slot)}
            className="flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 py-1 text-xs font-bold text-slate-300 aria-pressed:border-amber-300 aria-pressed:text-amber-200">
            <img src={skillIcon(activeLoadout[slot])} alt="" className="size-7" />
            {label}
            <span className="text-[10px] font-mono text-slate-400">{keyLabels[slot]}</span>
          </button>
        ))}
      </div>
      <div key={heroTab + activeSlot} className="flex-1 overflow-y-auto px-5 py-2 space-y-1.5">
        {options.map((skill) => {
          const selected = equippedId === skill.id;
          const srcHero = getHero(resolveHeroIdForSkill(skill.id));
          const tags: string[] = [];
          if (skill.move.launches) tags.push("LAUNCH");
          if (skill.move.breaksGuard) tags.push("BREAK");
          if (skill.canUseWhileHitstun) tags.push("ESCAPE");
          if (skill.move.superArmorFrames) tags.push("ARMOR");
          if (skill.move.spawnProjectile) tags.push("RANGED");
          if (skill.move.causesFaint) tags.push("STUN");
          if (skill.move.burn) tags.push("BURN");
          if (skill.move.canHitGrounded || skill.move.contacts?.some(hit => hit.canHitGrounded)) tags.push("OTG");

          return (
            <button
              key={skill.id}
              aria-pressed={selected}
              onClick={() => handleEquip(activeSlot, skill.id)}
              className={`block w-full text-left rounded-xl p-2.5 border transition cursor-pointer ${
                selected
                  ? "bg-slate-800/95 border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.22)]"
                  : "bg-slate-900/75 border-slate-800 hover:border-slate-600"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img src={skillIcon(skill.id)} alt="" className="size-7 shrink-0" />
                  <span className="text-xs font-bold text-white truncate">
                    {skill.name}
                  </span>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    ({srcHero.name})
                  </span>
                </div>
                <span className="font-mono text-[10px] text-sky-300 shrink-0">
                  {skill.passive ? "Passive" : Math.round(skill.cooldownSec * skill.costPct / 100) + "s"}
                  {skill.move.damage > 0 && " · " + skill.move.damage + " dmg/hit"}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">{skill.description}</p>
              {tags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-700 text-[9px] font-bold uppercase tracking-wider text-slate-300"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/95 space-y-2">
        {status && <div className="text-xs text-emerald-400">{status}</div>}
        <div className="flex gap-2">
          <button
            onClick={handleReset}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold uppercase text-slate-200 cursor-pointer"
          >
            Reset Hero
          </button>
          <button
            disabled={busy}
            onClick={handleSaveProfile}
            className="flex-1 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {busy ? "Saving..." : authToken ? "Save to Profile" : "Done (Local Saved)"}
          </button>
        </div>
      </div>
    </div>
  );
}
