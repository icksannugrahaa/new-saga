import type { AttackMoveDef, PlayerState } from "../../types/index.js";
import { originBytes, type OriginExports } from "./origin.generated.js";
import { LS_COMMON } from "../../data/catalog/lsAttackCues.js";
import { DT } from "../constants.js";

export const Reaction = { Unchanged: 0, Stagger: 1, Fall: 2 } as const;

// Keep the shared package independent of DOM types. The module is embedded so that
// both Node and the browser can run the first simulation tick synchronously.
declare const WebAssembly: {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: OriginExports };
};
const instance = new WebAssembly.Instance(new WebAssembly.Module(originBytes));
export const origin = instance.exports;

// The freestanding module has fixed memory and does not allocate during a tick.
// Pointers returned by C++ are byte offsets. Read scratch results before
// another call to the same export, and never store a view in a snapshot.
export const doubles = new Float64Array(origin.memory.buffer);
export function readVec(pointer: number) {
  const i = pointer / 8;
  return { x: doubles[i], y: doubles[i + 1], z: doubles[i + 2] };
}
const floats = new Float32Array(origin.memory.buffer);
export function groundSlide(speed: number, frictionRate: number) {
  const index = origin.groundSlide(speed, LS_COMMON.mapFriction, frictionRate, DT) / 4;
  return { distance: floats[index], speed: floats[index + 1] };
}

const hitStates = ["HITSTUN", "AIR_JUGGLE", "FAINT", "KNEEL_FAINT"] as const;
export function resolveWound(previous: number | undefined, move: AttackMoveDef, target: PlayerState,
  burning: boolean, lift: number) {
  const i = origin.woundResult(previous ?? -1, move.woundType ?? -1, Number(target.grounded),
    Number(target.state === "AIR_JUGGLE"), Number(!!move.refreshStun), Number(!!move.launches),
    Number(burning), Number(!!move.causesFaint), Number(move.spawnProjectile?.shape === "arrow" && !lift)) / 8;
  return {
    state: hitStates[doubles[i]],
    type: doubles[i + 1] < 0 ? undefined : doubles[i + 1],
    collapse: !!doubles[i + 2],
    airStun: !!doubles[i + 3],
  };
}
