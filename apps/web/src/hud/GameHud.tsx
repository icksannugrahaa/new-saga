import { CLASSIC_KEYS, CLASSIC_LABELS, MODERN_KEYS } from "../game/skillKeys";
import { pageSize, pages, turnPage, useRosterPage } from "../game/rosterPage";
import { useState, useEffect } from "react";
import {
  magazine,
  CHARGE_PROFILE,
  LS_HEROES,
  weaponHero,
  holdingBomb,
  BTN_PICKUP, BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SKILL_W,
  counterWindowFrames,
  isSkillReady,
  INPUT_BUFFER_FRAMES,
  KNOCKDOWN_FRAMES,
  TICK_RATE,
  findMoveDef,
  getHero,
  getSkill,
  HERO_IDS,
  type HeroId,
  type DummyBehavior,
  type GearSlot,
  type PlayerState,
} from "@san-saga/shared";
import { ARENA_OPTIONS, useGameStore, type ArenaVisualTheme } from "../store/gameStore";

import "./battle.css";
import { emptySlotIcon, portrait, skillIcon, sprite } from "./sprites";

const skillButtons = { trinket: BTN_SKILL_T, armor: BTN_SKILL_A, helm: BTN_SKILL_H, weapon: BTN_SKILL_W };
const DISPLAY_SKILL_ORDER: readonly GearSlot[] = [
  "trinket",
  "helm",
  "armor",
  "weapon",
] as const;

const BUFF_NAMES = {
  parrot: "Parrot", dragon: "Scroll", armor: "Armor", lightning: "Reflect", toxic: "Toxic", venom: "Venom",
  march: "March", float: "Float", flight: "Flight",
  selfHeal: "Recovery", allyHeal: "Healing", ward: "Protection", power: "Power", small: "Mini", cloak: "Hidden", coldResist: "Cold Resist",
  haste: "Haste", giant: "Giant", fireResist: "Fire Resist" };

function trainingCue(player: PlayerState, classic: boolean) {
  if (player.superBomb) return { key: classic ? "D" : "J", label: "Throw Super Bomb", remaining: 1 };
  if (player.bombTicks) return {
    key: classic ? "D" : "J", label: player.activeMoveId ? "Bomb armed" : "Throw bomb",
    remaining: player.bombTicks / (LS_HEROES.captain_hook.fuse * TICK_RATE / 1000),
  };
  if (player.warCryUntil) return null;
  const attack = classic ? "D" : "J";
  if (player.state === "GUARD" && player.blockCounterWindow > 0) {
    return { key: attack, label: "Counter", remaining: player.blockCounterWindow / counterWindowFrames(player) };
  }
  if (player.teleportWait !== undefined) {
    return player.teleportWait
      ? { key: attack + " / " + (classic ? CLASSIC_KEYS.helm : MODERN_KEYS.helm), label: "Confirm teleport", remaining: 1 }
      : { key: classic ? "Arrows" : "WASD", label: "Move marker", remaining: 1 };
  }
  if (player.state === "HOLD_CHARGE") {
    if (weaponHero(player) === "captain_hook") return { key: attack, label: "Arming bomb", remaining: player.chargePower };
    if (player.bowPitch !== undefined) return { key: attack, label: "Release · Air shot", remaining: player.chargePower };
    return {
      key: attack,
      label: player.spellTarget
        ? (player.equippedGear.weapon && !player.skillCooldowns.weapon
          ? "Hold to aim · R for " + getSkill(player.equippedGear.weapon).name : "Hold to refill · Release to cancel")
        : "Release · " + CHARGE_PROFILE[weaponHero(player)].label,
      remaining: player.spellTarget ? player.skillGauges.weapon / 100 : player.chargePower,
    };
  }
  if (player.state === "AIR_JUGGLE" && player.equippedGear.helm === "break_fall" &&
      player.vel.y < 0 && player.impactFloor === undefined) {
    return { key: classic ? "A / S" : "Space / C", label: "Hold · Break Fall", remaining: 1 };
  }
  if (player.state === "JUMP_ATTACK" && player.activeMoveId && !player.grounded) {
    const move = findMoveDef(weaponHero(player), player.activeMoveId);
    if (move?.nextComboId && move.cancelWindow && player.stateFrame >= move.cancelWindow[0]) {
      const [start, end] = move.cancelWindow;
      return { key: attack, label: "Air combo", remaining: (end - player.stateFrame) / (end - start) };
    }
  }
  if (player.state === "KNOCKDOWN") {
    if (player.burn) {
      const ready = player.stateFrame >= player.burn.minTime;
      return {
        key: ready ? (classic ? "← →" : "A D") : "Burn",
        label: ready ? "Alternate to get up" : "Alternate in " + ((player.burn.minTime - player.stateFrame) / TICK_RATE).toFixed(1) + "s",
        remaining: player.knockdownTimer / player.burn.maxTime,
      };
    }
    const rollWindow = Math.floor(KNOCKDOWN_FRAMES * 0.6);
    if (player.knockdownTimer <= rollWindow) {
      return { key: classic ? "←/→ + A" : "←/→ + Space", label: "Roll", remaining: player.knockdownTimer / rollWindow };
    }
  }
  if ((player.state === "ATTACK_COMBO" || player.state === "HOLD_ATTACK") && player.activeMoveId) {
    const move = findMoveDef(weaponHero(player), player.activeMoveId);
    if (move?.nextComboId && move.cancelWindow) {
      const [start, end] = move.cancelWindow;
      if (player.reservedAttack) return { key: attack, label: "Queued", remaining: 1 };
      const open = move.branchCount ? move.reserveFrame ?? start :
        Math.max(1, (move.reserveFrame ?? start) - INPUT_BUFFER_FRAMES + 1);
      if (player.stateFrame >= open && player.stateFrame < end) {
        const label = move.branchCount ? "Tap or hold · " + (player.comboIndex + 2) + "/" + move.branchCount : "Chain";
        return { key: attack, label, remaining: (end - player.stateFrame) / (end - open) };
      }
    }
  }
  return null;
}

type GameHudProps = {
  onExit: () => void;
  onResetTraining: () => void;
  onSelectArena: (theme: ArenaVisualTheme) => void;
  onAction: (button: number) => void;
  onSwap: (index: number) => void;
  onUnlimitedSkills: (enabled: boolean) => void;
  onHealTraining: () => void;
  onDropTrainingGear: () => void;
  onSetDummyHero: (hero: HeroId) => void;
  onSetDummyBehavior: (b: DummyBehavior) => void;
  onToggleDebug: () => void;
  onToggleMute: () => void;
  onSetLatency: (ms: number) => void;
  onRematch: () => void;
};

export function GameHud({
  onExit,
  onResetTraining,
  onSelectArena,
  onAction,
  onSwap,
  onUnlimitedSkills,
  onHealTraining,
  onDropTrainingGear,
  onSetDummyHero,
  onSetDummyBehavior,
  onToggleDebug,
  onToggleMute,
  onSetLatency,
  onRematch,
}: GameHudProps) {
  const hud = useGameStore((s) => s.hud);
  const popups = useGameStore((s) => s.popups);
  const announcer = useGameStore((s) => s.announcer);
  const debugOverlay = useGameStore((s) => s.debugOverlay);
  const muted = useGameStore((s) => s.muted);
  const arenaTheme = useGameStore(s => s.arenaTheme);
  const unlimitedSkills = useGameStore(s => s.unlimitedSkills);
  const bindings = useGameStore(s => s.keybindings);
  const dummyHero = useGameStore(s => s.dummyHero);
  const dummyBehavior = useGameStore((s) => s.dummyBehavior);
  const simulatedLatencyMs = useGameStore((s) => s.simulatedLatencyMs);
  const controlPreset = useGameStore((s) => s.controlPreset);
  const [panelOpen, setPanelOpen] = useState(() => window.innerHeight >= 580);
  const keyLabels =
    controlPreset === "lost_saga" ? CLASSIC_LABELS : MODERN_KEYS;

  const page = useRosterPage();
  const selected = hud?.players.find(p => p.id === hud.localPlayerId)?.activeHeroIndex;
  useEffect(() => {
    if (selected !== undefined) useRosterPage.setState(Math.floor(selected / pageSize));
  }, [selected]);
  const start = page * pageSize;
  if (!hud) return null;

  const localPlayer =
    hud.players.find((p) => p.id === hud.localPlayerId) ?? hud.players[0];
  const hero = localPlayer ? getHero(localPlayer.heroId) : null;

  const gun = localPlayer && magazine(localPlayer);
  const cue = localPlayer && (hud.mode === "training" || localPlayer.burn || localPlayer.teleportWait !== undefined)
    ? trainingCue(localPlayer, controlPreset === "lost_saga") : null;
  const team0 = hud.players.filter((p) => p.team === 0);
  const team1 = hud.players.filter((p) => p.team === 1);
  const team0Lives = team0.reduce((s, p) => s + p.lives, 0);
  const team1Lives = team1.reduce((s, p) => s + p.lives, 0);

  const secRemaining = Math.max(0, Math.ceil(hud.matchTimer / TICK_RATE));
  const mm = Math.floor(secRemaining / 60);
  const ss = String(secRemaining % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Overhead Fighter HP & Gear Slot Bars */}
      {hud.overheadBars.map((bar) => {
        if (!bar.visible) return null;
        const pct = Math.max(0, Math.min(100, (bar.hp / bar.maxHp) * 100));
        const isBlue = bar.team === 0;
        return (
          <div
            key={bar.id}
            className="absolute -translate-x-1/2 -translate-y-full pointer-events-none flex flex-col items-center"
            style={{ left: `${bar.x}px`, top: `${bar.y}px` }}
          >
            {bar.statusBadge && (
              <div className="mb-0.5 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9px] font-bold uppercase tracking-wider leading-none shadow">
                {bar.statusBadge}
              </div>
            )}
            <div className="text-[10px] font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] whitespace-nowrap leading-none mb-1">
              {bar.name}
            </div>
            <div className="ls-overhead" style={{backgroundImage: sprite((isBlue ? "Blue" : "Red") + "HPGaugeBack")}}>
              <div style={{width: pct + "%", backgroundImage: sprite((isBlue ? "Blue" : "Red") + "HPGauge")}} />
            </div>
            {/* 4 mini gear dots (filled = equipped, hollow = dropped!) */}
            <div className="mt-0.5 flex gap-1">
              {(["weapon", "armor", "helm", "trinket"] as const).map((slot) => (
                <span
                  key={slot}
                  className={`w-1.5 h-1.5 rounded-full border ${
                    bar.equipped[slot]
                      ? "bg-amber-300 border-amber-200"
                      : "bg-transparent border-slate-500/70"
                  }`}
                />
              ))}
            </div>
          </div>
        );
      })}

      {/* Floating Damage Numbers */}
      {popups.map((p) => (
        <div
          key={p.id}
          className={`dmg-popup absolute font-bold pointer-events-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] ${
            p.heavy ? "text-2xl" : "text-lg"
          }`}
          style={{
            left: `${p.x}px`,
            top: `${p.y}px`,
            color: p.color,
            fontFamily: "var(--font-display)",
          }}
        >
          {p.text}
        </div>
      ))}

      <nav className="ls-toolbar" data-ui-interactive>
        <button onClick={onExit}>Exit</button>
        <button onClick={onToggleMute}>{muted ? "SFX Off" : "SFX On"}</button>
        <button onClick={onToggleDebug} aria-pressed={debugOverlay}>Hitbox</button>
        <span>{hud.fps} FPS{hud.mode !== "training" && ` · ${hud.pingMs} ms`}{debugOverlay && ` · RB ${hud.rollbackCount}`}</span>
      </nav>
      <div className="ls-score">
        <div className="ls-score-line">
          {([0, 1] as const).map(side => {
            const score = hud.teamScores[side];
            return <div key={side} className={side ? "red" : "blue"}>
              {hud.mode === "training" ? "∞" : String(score).split("").map((n,i) =>
                <span key={i} style={{ backgroundImage: sprite("Score_Team_Number_" + (side ? "Red" : "Blue")),
                  backgroundPositionX: Number(n)*100/9 + "%" }}>{n}</span>)}
            </div>;
          })}
          <div className="ls-clock">
            <b>{hud.mode === "training" ? "Training" : mm + ":" + ss}</b>
            <small>{hud.mode === "training" ? "FREE" : hud.mode === "prisoner" ? "Round " + hud.roundNumber :
              hud.mode === "fight" ? "Fight · 50 pts" : hud.mode + " · KO"}</small>
            {hud.mode === "prisoner" && <small>Wins {hud.roundWins[0]} – {hud.roundWins[1]}</small>}
            {(hud.mode === "1v1" || hud.mode === "2v2") && <small>Lives {team0Lives} – {team1Lives}</small>}
          </div>
        </div>
      </div>
      <div className="ls-rivals">
        {(localPlayer?.team === 1 ? team0 : team1).map(p =>
          <div key={p.id} className="ls-fighter" data-team={p.team}>
            <div>
              <strong>{p.name}</strong>
              <div className="ls-health"><i style={{width: 100*p.hp/p.maxHp+"%"}} /></div>
              <small>{debugOverlay ? p.state : getHero(p.heroId).name} · {Math.ceil(p.hp)}/{p.maxHp}</small>
            </div>
            <img src={portrait(p.heroId)} alt="" />
          </div>
        )}
      </div>

      {/* Arcade Announcer Callout Banner */}
      {announcer && (
        <div
          key={announcer.id}
          className="announcer-banner fixed inset-x-0 top-24 flex flex-col items-center pointer-events-none z-20"
        >
          <div
            className="text-5xl md:text-6xl font-bold uppercase italic drop-shadow-[0_4px_18px_rgba(0,0,0,0.95)]"
            style={{ color: announcer.color, fontFamily: "var(--font-display)" }}
          >
            {announcer.text}
          </div>
          {announcer.subtext && (
            <div className="mt-0.5 px-3 py-0.5 rounded-full bg-slate-950/80 border border-slate-700 text-[11px] font-bold tracking-[0.28em] uppercase text-white">
              {announcer.subtext}
            </div>
          )}
        </div>
      )}

      {/* Countdown Overlay */}
      {hud.phase === "countdown" && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <div
            className="text-8xl font-bold text-sky-400 drop-shadow-[0_0_40px_rgba(56,189,248,0.65)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {Math.max(1, Math.ceil(hud.countdownTimer / TICK_RATE))}
          </div>
        </div>
      )}

      {/* Combo Counter */}
      {localPlayer && localPlayer.comboCounter >= 2 && (
        <div className="fixed right-8 top-1/5 text-right pointer-events-none">
          <div
            className="text-6xl font-bold text-amber-400 leading-none drop-shadow-[0_4px_20px_rgba(251,191,36,0.55)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {localPlayer.comboCounter}
          </div>
          <div className="text-xs font-bold tracking-[0.25em] uppercase text-amber-200">
            HIT COMBO
          </div>
        </div>
      )}

      {/* Training / Debug collapsible panel */}
      {(hud.mode === "training" || debugOverlay) && (
        <div
          data-ui-interactive
          className="ls-training fixed left-3 top-11 w-[254px] rounded-md border p-2 pointer-events-auto text-xs"
        >
          <button
            onClick={() => setPanelOpen((v) => !v)}
            className="w-full flex items-center justify-between font-semibold uppercase tracking-wider text-slate-300 cursor-pointer"
          >
            <span className="text-[10px]">{hud.mode === "training" ? `Training dummy · ${dummyBehavior}` : "Debug Info"}</span>
            <span className="text-slate-500">{panelOpen ? "−" : "+"}</span>
          </button>

          {panelOpen && (
            <div className="mt-1.5 space-y-1">
              {hud.mode === "training" && (
                <>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                    <img className="size-7" src={portrait(dummyHero)} alt="" />
                    Hero
                    <select
                      aria-label="Training dummy hero"
                      className="min-w-0 flex-1 cursor-pointer px-1 py-1"
                      value={dummyHero}
                      onChange={event => {
                        onSetDummyHero(event.target.value as HeroId);
                        event.target.blur();
                      }}
                    >
                      {HERO_IDS.map(id => <option key={id} value={id}>{getHero(id).name}</option>)}
                    </select>
                  </label>
                  <div className="grid grid-cols-4 gap-1">
                    {(["idle", "guard", "jump", "attack"] as DummyBehavior[]).map(
                      (b) => (
                        <button
                          key={b}
                          onClick={() => onSetDummyBehavior(b)}
                          className={`px-1 py-1 rounded text-[11px] uppercase font-semibold cursor-pointer border ${
                            dummyBehavior === b
                              ? "bg-sky-500/25 border-sky-400 text-sky-200"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                          }`}
                        >
                          {b}
                        </button>
                      )
                    )}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={onHealTraining}
                      className="flex-1 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold uppercase cursor-pointer hover:bg-emerald-500/30"
                    >
                      Heal
                    </button>
                    <button
                      onClick={onResetTraining}
                      className="flex-1 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold uppercase cursor-pointer hover:bg-slate-700"
                    >
                      Reset
                    </button>
                    <button
                      onClick={onDropTrainingGear}
                      className="flex-1 py-1 rounded bg-amber-500/20 border border-amber-400/45 text-amber-200 text-[11px] font-semibold uppercase cursor-pointer hover:bg-amber-500/30"
                    >
                      Drop gear
                    </button>
                  </div>
                  <button
                    role="switch"
                    aria-checked={unlimitedSkills}
                    onClick={() => onUnlimitedSkills(!unlimitedSkills)}
                    className="flex w-full cursor-pointer items-center justify-between rounded border border-slate-700 px-2 py-1 text-[11px] font-semibold uppercase text-slate-300 aria-checked:border-emerald-400/60 aria-checked:bg-emerald-500/15 aria-checked:text-emerald-200"
                  >
                    Unlimited skills
                    <span className="flex items-center gap-1.5">
                      {unlimitedSkills ? "On" : "Off"}
                      <span className={`flex w-6 rounded-full p-0.5 ${unlimitedSkills ? "bg-emerald-400 justify-end" : "bg-slate-600"}`}>
                        <span className="h-2.5 w-2.5 rounded-full bg-white" />
                      </span>
                    </span>
                  </button>
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <select
                      aria-label="Sandbox map"
                      title="Changing map resets training"
                      className="max-w-24 rounded border border-slate-700 bg-slate-900 py-1 text-white cursor-pointer"
                      value={arenaTheme}
                      onChange={event => {
                        onSelectArena(event.target.value as ArenaVisualTheme);
                        event.target.blur();
                      }}
                    >
                      {ARENA_OPTIONS.map(opt => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                    </select>
                    <span>{ARENA_OPTIONS.find(opt => opt.id === arenaTheme)?.hint}</span>
                  </div>
                </>
              )}

              {hud.mode !== "training" && (
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-slate-400 mb-1">
                    Sim Latency
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[0, 60, 120].map((ms) => (
                      <button
                        key={ms}
                        onClick={() => onSetLatency(ms)}
                        className={`py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          simulatedLatencyMs === ms
                            ? "bg-sky-500/25 border-sky-400 text-sky-200"
                            : "bg-slate-900 border-slate-800 text-slate-400"
                        }`}
                      >
                        {ms}ms
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {debugOverlay && localPlayer && (() => {
                const activeMove = localPlayer.activeMoveId
                  ? findMoveDef(weaponHero(localPlayer), localPlayer.activeMoveId)
                  : null;
                const total = activeMove
                  ? activeMove.startupFrames +
                    activeMove.activeFrames +
                    activeMove.recoveryFrames
                  : 1;
                return (
                  <div className="pt-2 border-t border-slate-800 font-mono text-[10px] text-amber-300 space-y-1">
                    <div>FSM: {localPlayer.state}</div>
                    <div>FRAME: {localPlayer.stateFrame}</div>
                    <div>
                      POS: {localPlayer.pos.x.toFixed(1)}, {localPlayer.pos.y.toFixed(1)},{" "}
                      {localPlayer.pos.z.toFixed(1)}
                    </div>
                    <div>
                      JUGGLE: {localPlayer.juggleCount} · WB:{" "}
                      {localPlayer.wallBouncedInCombo ? "1" : "0"} · INV:{" "}
                      {localPlayer.invulnTimer}
                    </div>
                    <div>MOVE: {localPlayer.activeMoveId ?? "-"}</div>
                    {activeMove && (
                      <div className="pt-1">
                        <div className="relative h-2.5 w-full rounded bg-slate-900 overflow-hidden flex border border-slate-700">
                          <div
                            className="h-full bg-amber-400/80"
                            style={{
                              width: `${(activeMove.startupFrames / total) * 100}%`,
                            }}
                          />
                          <div
                            className="h-full bg-rose-500/90"
                            style={{
                              width: `${(activeMove.activeFrames / total) * 100}%`,
                            }}
                          />
                          <div
                            className="h-full bg-slate-600/80"
                            style={{
                              width: `${(activeMove.recoveryFrames / total) * 100}%`,
                            }}
                          />
                          {activeMove.cancelWindow && (
                            <div
                              className="absolute top-0 bottom-0 bg-sky-400/35 border-x border-sky-300/70"
                              style={{
                                left: `${((activeMove.reserveFrame ?? activeMove.cancelWindow[0]) / total) * 100}%`,
                                width: `${((activeMove.cancelWindow[1] - (activeMove.reserveFrame ?? activeMove.cancelWindow[0])) / total) * 100}%`,
                              }}
                            />
                          )}
                          <div
                            className="absolute top-0 bottom-0 w-0.5 bg-white"
                            style={{
                              left: `${Math.min(100, (localPlayer.stateFrame / total) * 100)}%`,
                            }}
                          />
                        </div>
                        <div className="flex justify-between text-[9px] text-slate-400 mt-0.5">
                          <span>S:{activeMove.startupFrames}</span>
                          <span>A:{activeMove.activeFrames}</span>
                          <span>R:{activeMove.recoveryFrames}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {cue && (
        <div className="ls-cue fixed left-1/2 -translate-x-1/2 bg-slate-950/90 rounded-md overflow-hidden shadow-lg">
          <div className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white">
            <kbd className="text-amber-300">{cue.key}</kbd>{cue.label}
          </div>
          <div className="h-0.5 bg-amber-300 origin-left" style={{ transform: `scaleX(${cue.remaining})` }} />
        </div>
      )}

      {localPlayer && hero && <>
        <div className="ls-fighter ls-local" data-team={localPlayer.team}>
          <img src={portrait(hero.id)} alt="" />
          <div>
            <strong>{hero.name} <small>{Math.ceil(localPlayer.hp)} / {localPlayer.maxHp}</small></strong>
            <div className="ls-health"><i style={{width: 100 * localPlayer.hp / localPlayer.maxHp + "%"}} /></div>
            <div className="ls-guard" title="Guard"><i style={{width: 100 * localPlayer.guard / localPlayer.maxGuard + "%"}} /></div>
            <small className="ls-buffs">
              {gun && <span>{gun.cost > 1 ? "Energy " + Math.floor(gun.value * 100 / gun.max) + "%" :
                (gun.slot.reloadTicks ? "Reload " : "Ammo ") + gun.value + "/" + gun.max}
                {gun.value < gun.cost && gun.cost === 1 && !gun.slot.reloadTicks ? (controlPreset === "lost_saga" ? " · S" : " · C") : ""} </span>}
              {localPlayer.superBomb && <span>Super Bomb </span>}
              {localPlayer.bombTicks && <span>Bomb {Math.ceil(localPlayer.bombTicks / TICK_RATE)}s </span>}
              {Object.entries(BUFF_NAMES).map(([key,name]) => {
              const ticks = localPlayer.buffs[key as keyof typeof BUFF_NAMES];
              return ticks > 0 && <span key={key}>{name} {Math.ceil(ticks/TICK_RATE)}s </span>;
            })}</small>
          </div>
        </div>
        <section className="ls-controls" data-ui-interactive aria-label="Battle controls">
          {hud.pickupSkillId && <button className="ls-pick" onClick={() => onAction(BTN_PICKUP)}>
            <img src={skillIcon(hud.pickupSkillId)} alt="" />
            <span><b>{localPlayer.equippedGear[getSkill(hud.pickupSkillId).slot] ? "Exchange" : "Pick up"}</b>
            {getSkill(hud.pickupSkillId).name}</span><kbd>{controlPreset === "lost_saga" ? "A / Space" : "K / Space"}</kbd>
          </button>}
          <div className="ls-roster">
            <button className="ls-turn" aria-label="Previous heroes" title="Page Up" onClick={() => turnPage(-1)}>‹</button>
            {localPlayer.roster.slice(start, start + pageSize).map((slot,offset) => {
              const idx = start + offset;
              const active = idx === localPlayer.activeHeroIndex;
              const name = getHero(slot.heroId).name;
              const key = controlPreset === "modern"
                ? bindings[`swap${offset+1}` as keyof typeof bindings].replace(/^(Digit|Key)/,"") : offset+1;
              return <button key={slot.heroId} aria-label={"Swap to "+name} aria-pressed={active}
                disabled={active || !slot.alive || holdingBomb(localPlayer)} title={name+" · "+Math.ceil(slot.hp)+" / "+slot.maxHp}
                data-ko={!slot.alive} onClick={() => onSwap(idx)}>
                <img src={portrait(slot.heroId)} alt="" />
                <i style={{width: 100*slot.hp/slot.maxHp+"%"}} />
                <kbd>{!active && slot.alive && localPlayer.swapCooldown > 0 ?
                  (localPlayer.swapCooldown / TICK_RATE).toFixed(1) : key}</kbd>
              </button>;
            })}
            <button className="ls-turn" aria-label="Next heroes" title="Page Down" onClick={() => turnPage(1)}>›</button>
            <span className="ls-page" title="Page Up / Page Down">{page+1}/{pages}</span>
          </div>
          <div className="ls-skills">
            {DISPLAY_SKILL_ORDER.map(slot => {
              const id = localPlayer.equippedGear[slot];
              const skill = id && getSkill(id);
              const gauge = localPlayer.skillGauges[slot];
              const charged = skill && isSkillReady(skill,gauge);
              const wounded = ["HITSTUN","FAINT","KNEEL_FAINT","AIR_JUGGLE"].includes(localPlayer.state);
              const restriction = !charged ? null :
                holdingBomb(localPlayer) ? "Bomb armed" :
                localPlayer.warCryUntil ? "Stunned" :
                localPlayer.state === "KNOCKDOWN" && !skill.canUseWhileDown ? "Down" :
                wounded && !skill.canUseWhileHitstun ? "Stunned" :
                !localPlayer.grounded && !skill.canUseInAir ? "Ground only" : null;
              const ready = charged && !restriction;
              const name = skill ? skill.name : "No " + slot;
              const fill = skill && skill.costPct ? Math.min(1,gauge / skill.costPct) : 1;
              const key = skill && skill.passive ? "PASSIVE" : keyLabels[slot];
              const status = !skill ? "Dropped" : restriction || (skill.passive ? "Passive" : !charged ?
                Math.ceil(localPlayer.skillCooldowns[slot]/TICK_RATE)+"s" : id !== hero.defaultSkills[slot] ? "Mixed" : "Ready");
              const icon = id ? skillIcon(id) : emptySlotIcon(slot);
              return <button key={slot} disabled={!ready} onClick={() => onAction(skillButtons[slot])}
                aria-label={name+" · "+status} title={name+" · "+status+(skill ? "\n"+skill.description : "")}
                className={localPlayer.activeSkillSlot === slot ? "casting" : ""}>
                <div className="ls-icon">
                  <img src={icon} alt="" className="dim" />
                  {skill && !restriction && <img src={icon} alt="" style={{clipPath:"inset("+100*(1-fill)+"% 0 0)"}} />}
                  {(!skill || restriction || (!skill.passive && !ready)) && <b>{status}</b>}
                </div>
                <kbd>{key}</kbd>
                <span>{name}</span>
              </button>;
            })}
          </div>
        </section>
      </>}

      {/* Match Result Modal */}
      {hud.phase === "ended" && hud.mode !== "training" && (
        <div
          data-ui-interactive
          className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm pointer-events-auto"
        >
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 text-center shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-400">
              Match Finished
            </div>
            <h2
              className="mt-2 text-4xl font-bold uppercase text-white"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {hud.winnerTeam === "draw"
                ? "DRAW"
                : hud.winnerTeam === localPlayer?.team
                  ? "VICTORY"
                  : "DEFEAT"}
            </h2>
            <div className="mt-3 text-sm font-semibold text-slate-200">
              {hud.mode === "prisoner" && <div>Rounds won {hud.roundWins[0]} – {hud.roundWins[1]}</div>}
              <span className="text-sky-300">Blue {hud.teamScores[0]}</span>
              <span className="mx-2">{hud.mode === "fight" ? "PTS" : hud.mode === "prisoner" ? "CAPTURES" : "KO"}</span>
              <span className="text-rose-300">{hud.teamScores[1]} Red</span>
            </div>
            <div className="mt-6 flex gap-3">
              <button
                onClick={onRematch}
                className="flex-1 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold uppercase tracking-wider cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Rematch
              </button>
              <button
                onClick={onExit}
                className="flex-1 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold uppercase tracking-wider cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
