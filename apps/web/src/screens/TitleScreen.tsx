import { CLASSIC_LABELS } from "../game/skillKeys";
import { portrait } from "../hud/sprites";
import { useState } from "react";
import { HERO_IDS, getHero, jumpCount, resolveHeroGearLoadout, type HeroId } from "@san-saga/shared";
import { ARENA_OPTIONS, useGameStore, type ArenaVisualTheme } from "../store/gameStore";

type TitleScreenProps = {
  onLeadChange: (id: HeroId) => void;
  onStartTraining: () => void;
  onStartBotMatch: (mode: "prisoner" | "fight") => void;
  onOpenLobby: () => void;
  onOpenArmory: () => void;
  onOpenIo3dLab: () => void;
  onOpenAuth: () => void;
  onOpenLeaderboard: () => void;
  onOpenKeybindings: () => void;
  onSelectArena: (theme: ArenaVisualTheme) => void;
};

export function TitleScreen({
  onLeadChange,
  onStartTraining,
  onStartBotMatch,
  onOpenLobby,
  onOpenArmory,
  onOpenIo3dLab,
  onOpenAuth,
  onOpenLeaderboard,
  onOpenKeybindings,
  onSelectArena,
}: TitleScreenProps) {
  const playerName = useGameStore((s) => s.playerName);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const gearLoadouts = useGameStore((s) => s.gearLoadouts);
  const selectedRoster = useGameStore((s) => s.selectedRoster);
  const setSelectedRoster = useGameStore((s) => s.setSelectedRoster);
  const arenaTheme = useGameStore((s) => s.arenaTheme);
  const user = useGameStore((s) => s.user);
  const controlPreset = useGameStore((s) => s.controlPreset);
  const [showControls, setShowControls] = useState(false);

  const [search, setSearch] = useState("");
  const visibleHeroes = HERO_IDS.filter(id => {
    const hero = getHero(id);
    return (hero.name + " " + hero.archetype).toLowerCase().includes(search.trim().toLowerCase());
  });
  const cycleLeadHero = (heroId: HeroId) => {
    const rest = selectedRoster.filter((id) => id !== heroId);
    setSelectedRoster([heroId, ...rest]);
    onLeadChange(heroId);
  };

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none"
    >
      {/* Top gradient scrim for legibility over 3D arena */}
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/25 to-slate-950/85 -z-10" />

      {/* Header */}
      <div className="flex items-start justify-between pointer-events-auto">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-300 text-xs font-semibold tracking-widest uppercase">
            MVP v0.1 · Web 3D Arena Brawler
          </div>
          <h1
            className="mt-3 text-5xl md:text-7xl font-bold tracking-wider uppercase text-white drop-shadow-[0_4px_24px_rgba(56,189,248,0.35)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            SAN <span className="text-sky-400">SAGA</span>
          </h1>
          <p className="mt-2 max-w-md text-sm md:text-base text-slate-300">
            60Hz deterministic arena combat with combos, air juggles, 4 gear skills,
            real-time hero swapping, and ring-out strategy.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={onOpenArmory}
            className="px-3.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-semibold tracking-wider uppercase text-amber-200 transition cursor-pointer backdrop-blur-md"
          >
            Armory
          </button>
          <button
            onClick={onOpenIo3dLab}
            className="px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-xs font-semibold tracking-wider uppercase text-emerald-200 transition cursor-pointer backdrop-blur-md"
          >
            io3d Lab
          </button>
          <button
            onClick={onOpenLeaderboard}
            className="px-3.5 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold tracking-wider uppercase text-slate-200 transition cursor-pointer backdrop-blur-md"
          >
            Rankings
          </button>
          <button
            onClick={onOpenKeybindings}
            className="px-3.5 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold tracking-wider uppercase text-slate-200 transition cursor-pointer backdrop-blur-md"
          >
            Keybinds
          </button>
          <button
            onClick={() => setShowControls((v) => !v)}
            className="px-3.5 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold tracking-wider uppercase text-slate-200 transition cursor-pointer backdrop-blur-md"
          >
            {showControls ? "Hide Controls" : "Controls"}
          </button>
          <button
            onClick={onOpenAuth}
            className="px-3.5 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-xs font-semibold tracking-wider uppercase text-sky-200 transition cursor-pointer backdrop-blur-md"
          >
            {user ? `${user.displayName} (${user.rating})` : "Sign In"}
          </button>
        </div>
      </div>

      {/* Controls popover */}
      {showControls && (
        <div className="pointer-events-auto self-end mt-2 w-full max-w-sm rounded-xl bg-slate-950/90 border border-slate-700/80 p-4 text-xs text-slate-200 backdrop-blur-xl shadow-2xl">
          <h3 className="font-semibold uppercase tracking-widest text-sky-300 mb-3">
            Controls ({controlPreset === "lost_saga" ? "Lost Saga Classic" : "Modern"})
          </h3>
          <p className="mb-2 text-amber-200">Double-tap a direction to sprint with melee weapons, roll with the bow or strike with the staff. Hold attack for a heavy strike, bow aim or staff gathering.</p>
          {controlPreset === "lost_saga" ? (
            <div className="grid grid-cols-2 gap-y-2 gap-x-4">
              <span className="text-slate-400">Move / Double-tap</span>
              <span className="font-mono text-white">Arrow Keys</span>
              <span className="text-slate-400">Jump</span>
              <span className="font-mono text-white">A</span>
              <span className="text-slate-400">Guard / Counter</span>
              <span className="font-mono text-white">Hold S → D on block</span>
              <span className="text-slate-400">Combo / Hold-D</span>
              <span className="font-mono text-white">D / Hold D</span>
              <span className="text-slate-400">Pick up / Exchange</span>
              <span className="font-mono text-white">A (still) / Space</span>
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
          ) : (
            <div className="grid grid-cols-2 gap-y-2 gap-x-4">
              <span className="text-slate-400">Move / Double-tap</span>
              <span className="font-mono text-white">WASD / Arrows</span>
              <span className="text-slate-400">Attack / Hold-D</span>
              <span className="font-mono text-white">J / LMB</span>
              <span className="text-slate-400">Jump</span>
              <span className="font-mono text-white">K / Space</span>
              <span className="text-slate-400">Weapon movement</span>
              <span className="font-mono text-white">Shift / L / 2× Dir</span>
              <span className="text-slate-400">Guard / Counter</span>
              <span className="font-mono text-white">C / U / RMB</span>
              <span className="text-slate-400">Pick up / Exchange</span>
              <span className="font-mono text-white">K / Space (still)</span>
              <span className="text-slate-400">Skills (T/A/H/W)</span>
              <span className="font-mono text-amber-300">Q · F · E · R</span>
              <span className="text-slate-400">Swap Hero</span>
              <span className="font-mono text-white">1–8 · PgUp/PgDn · Tab</span>
              <span className="text-slate-400">Hitbox Debug</span>
              <span className="font-mono text-white">F3 / `</span>
            </div>
          )}
        </div>
      )}

      {/* Bottom Action Dock */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-end justify-between gap-6 pointer-events-auto">
        {/* Hero Lead Selection */}
        <div className="rounded-2xl bg-slate-950/80 border border-slate-700/70 p-4 backdrop-blur-xl shadow-2xl max-w-xl">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              Lead Hero · All {HERO_IDS.length} available
            </span>
            <input type="search" aria-label="Search heroes" placeholder="Hero or class"
              value={search} onChange={event => setSearch(event.target.value)}
              className="w-40 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white" />
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                {ARENA_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    title={opt.hint}
                    onClick={() => onSelectArena(opt.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider transition cursor-pointer ${
                      arenaTheme === opt.id
                        ? "bg-sky-500 text-slate-950"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={20}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Fighter Name"
                className="w-32 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[min(31vh,248px)] overflow-y-auto pr-1">
            {!visibleHeroes.length && <p className="col-span-full text-xs text-slate-300">No matching heroes</p>}
            {visibleHeroes.map((heroId) => {
              const hero = getHero(heroId);
              const gear = resolveHeroGearLoadout(heroId, gearLoadouts[heroId]);
              const jumps = jumpCount(heroId, gear.armor, gear.trinket);
              const rosterIdx = selectedRoster.indexOf(heroId);
              const isLead = rosterIdx === 0;
              const inRoster = rosterIdx >= 0;
              return (
                <button
                  key={heroId}
                  aria-pressed={isLead}
                  onClick={() => cycleLeadHero(heroId)}
                  className={`text-left rounded-xl px-2 py-2.5 border transition cursor-pointer ${
                    isLead
                      ? "bg-slate-800/95 border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.22)]"
                      : inRoster
                        ? "bg-slate-900/85 border-sky-500/40 hover:border-sky-400/70"
                        : "bg-slate-900/75 border-slate-700/70 hover:border-slate-500"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <img className="size-7 shrink-0" src={portrait(heroId)} alt="" />
                      <span
                        className="font-semibold text-xs leading-[14px] tracking-tight text-white"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {hero.name}
                      </span>
                    </div>
                    {inRoster && (
                      <span
                        className={`px-1 rounded text-[9px] font-bold shrink-0 ${
                          isLead
                            ? "bg-sky-400 text-slate-950"
                            : "bg-slate-700 text-sky-200"
                        }`}
                      >
                        #{rosterIdx + 1}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400 truncate">
                    {hero.archetype} · {hero.maxHp} HP
                    {jumps >= 2 ? " · " + jumps + "×J" : ""}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Play Buttons */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              onClick={onStartTraining}
              className="px-7 py-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-base tracking-wider uppercase transition cursor-pointer shadow-[0_0_30px_rgba(56,189,248,0.38)]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Training Sandbox
            </button>
            <button
              onClick={onOpenLobby}
              className="px-7 py-3.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-white font-bold text-base tracking-wider uppercase transition cursor-pointer backdrop-blur-md"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Online Arena
            </button>
          </div>
          <div className="flex gap-2.5">
            <button
              onClick={() => onStartBotMatch("prisoner")}
              className="flex-1 px-4 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-cyan-200 font-bold text-xs tracking-wider uppercase transition cursor-pointer backdrop-blur-md"
            >
              Prisoner 2v2 (Bots)
            </button>
            <button
              onClick={() => onStartBotMatch("fight")}
              className="flex-1 px-4 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-amber-200 font-bold text-xs tracking-wider uppercase transition cursor-pointer backdrop-blur-md"
            >
              Fight Brawl (Bots)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
