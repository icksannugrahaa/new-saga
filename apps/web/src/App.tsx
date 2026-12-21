import { useEffect, useRef, useState } from "react";
import { ArmoryModal } from "./components/ArmoryModal";
import { AuthModal } from "./components/AuthModal";
import { Io3dLabModal } from "./components/Io3dLabModal";
import { KeybindingsModal } from "./components/KeybindingsModal";
import { LeaderboardModal } from "./components/LeaderboardModal";
import { GameApp } from "./game/GameApp";
import { GameHud } from "./hud/GameHud";
import { LobbyScreen } from "./screens/LobbyScreen";
import { TitleScreen } from "./screens/TitleScreen";
import { fetchMe } from "./services/apiClient";
import { useGameStore } from "./store/gameStore";

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<GameApp | null>(null);
  const screen = useGameStore((s) => s.screen);
  const debugOverlay = useGameStore((s) => s.debugOverlay);
  const muted = useGameStore((s) => s.muted);
  const [modal, setModal] = useState<
    "armory" | "io3d" | "auth" | "leaderboard" | "keybindings" | null
  >(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const app = new GameApp(el);
    appRef.current = app;
    return () => {
      app.dispose();
      appRef.current = null;
    };
  }, []);

  useEffect(() => {
    const {
      apiUrl,
      authToken,
      setAuth,
      setPlayerName,
      setSelectedRoster,
      setGearLoadouts,
      setKeybindings,
    } = useGameStore.getState();
    if (!authToken) return;
    fetchMe(apiUrl, authToken)
      .then(({ user }) => {
        setAuth(authToken, user);
        setPlayerName(user.displayName);
        setSelectedRoster(user.roster);
        if (user.gearLoadouts) {
          setGearLoadouts(user.gearLoadouts);
        }
        setKeybindings(user.keybindings);
        appRef.current?.setKeybindings(user.keybindings);
        appRef.current?.syncTitlePreviewLoadout(user.roster[0]);
      })
      .catch(() => {
        // Keep token intact if API is simply offline; user can re-auth if expired
      });
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Three.js Canvas Host */}
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {screen === "title" && modal !== "armory" && (
        <TitleScreen
          onLeadChange={(id) => appRef.current?.syncTitlePreviewLoadout(id)}
          onStartTraining={() => appRef.current?.startTraining()}
          onStartBotMatch={(mode) => appRef.current?.startBotMatch(mode)}
          onOpenLobby={() => appRef.current?.openLobby()}
          onOpenArmory={() => {
            setModal("armory");
            appRef.current?.syncTitlePreviewLoadout(undefined, true);
          }}
          onOpenIo3dLab={() => setModal("io3d")}
          onOpenAuth={() => setModal("auth")}
          onOpenLeaderboard={() => setModal("leaderboard")}
          onOpenKeybindings={() => setModal("keybindings")}
          onSelectArena={(theme) => appRef.current?.setArenaTheme(theme)}
        />
      )}

      {screen === "lobby" && (
        <LobbyScreen
          onBack={() => appRef.current?.returnToTitle()}
          onConnect={(url) => appRef.current?.connectToServer(url)}
          onRefreshRooms={() => appRef.current?.refreshRooms()}
          onCreateRoom={(mode) => appRef.current?.createRoom(mode)}
          onJoinRoom={(code) => appRef.current?.joinRoom(code)}
          onLeaveRoom={() => appRef.current?.leaveRoom()}
          onSetTeam={(team) => appRef.current?.setTeam(team)}
          onSetReady={(ready) => appRef.current?.setReady(ready)}
        />
      )}

      {screen === "playing" && (
        <GameHud
          onExit={() => appRef.current?.returnToTitle()}
          onSelectArena={(theme) => appRef.current?.setArenaTheme(theme)}
          onResetTraining={() => appRef.current?.resetTraining()}
          onAction={button => appRef.current?.queueAction(button)}
          onSwap={(index) => appRef.current?.queueSwap(index)}
          onUnlimitedSkills={(enabled) => appRef.current?.setUnlimitedSkills(enabled)}
          onHealTraining={() => appRef.current?.healTraining()}
          onDropTrainingGear={() => appRef.current?.dropTrainingGear()}
          onSetDummyHero={(hero) => appRef.current?.setDummyHero(hero)}
          onSetDummyBehavior={(b) => appRef.current?.setDummyBehavior(b)}
          onToggleDebug={() => appRef.current?.setDebugOverlay(!debugOverlay)}
          onToggleMute={() => appRef.current?.setMuted(!muted)}
          onSetLatency={(ms) => appRef.current?.setSimulatedLatency(ms)}
          onRematch={() => appRef.current?.requestRematch()}
        />
      )}

      {modal === "armory" && (
        <ArmoryModal
          onClose={() => {
            setModal(null);
            appRef.current?.syncTitlePreviewLoadout();
          }}
          onPreviewUpdate={(heroId) => appRef.current?.syncTitlePreviewLoadout(heroId, true)}
        />
      )}
      {modal === "io3d" && <Io3dLabModal onClose={() => setModal(null)} />}
      {modal === "auth" && (
        <AuthModal
          onClose={() => setModal(null)}
          onApplyKeybindings={(kb) => appRef.current?.setKeybindings(kb)}
        />
      )}
      {modal === "leaderboard" && (
        <LeaderboardModal onClose={() => setModal(null)} />
      )}
      {modal === "keybindings" && (
        <KeybindingsModal
          onClose={() => setModal(null)}
          onApply={(kb) => appRef.current?.setKeybindings(kb)}
          onApplyPreset={(preset) => appRef.current?.setControlPreset(preset)}
        />
      )}
    </div>
  );
}
export default App;
