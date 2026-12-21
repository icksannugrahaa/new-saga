import type { PlayerState } from "@san-saga/shared";

export type RemoteSnapSample = {
  timeMs: number;
  players: Map<string, PlayerState>;
};

// Position, equipment and pose must describe the same point on the server
// timeline. Never advance the old action through a new hit or hero swap.
export function sampleRemotePose(history: readonly RemoteSnapSample[], id: string, time: number) {
  const next = history.findIndex(sample => sample.timeMs > time);
  if (next < 0) return history.at(-1)?.players.get(id);
  if (next === 0) return history[0].players.get(id);

  const a = history[next - 1], b = history[next];
  const from = a.players.get(id), to = b.players.get(id);
  if (!from || !to || from.heroId !== to.heroId ||
      from.state === "KO" || from.state === "DROP_OUT" ||
      (from.teleportWait !== undefined && to.teleportWait === undefined)) return from;

  const t = (time - a.timeMs) / (b.timeMs - a.timeMs);
  const lerp = (x: number, y: number) => x + (y - x) * t;
  const angle = to.facing - from.facing;
  const sameAction = from.state === to.state && from.moveHitId === to.moveHitId &&
    from.activeMoveId === to.activeMoveId && from.stateFrame <= to.stateFrame;
  return {
    ...from,
    pos: {
      x: lerp(from.pos.x, to.pos.x),
      y: lerp(from.pos.y, to.pos.y),
      z: lerp(from.pos.z, to.pos.z),
    },
    facing: from.facing + Math.atan2(Math.sin(angle), Math.cos(angle)) * t,
    stateFrame: sameAction ? Math.round(lerp(from.stateFrame, to.stateFrame)) : from.stateFrame,
  };
}
