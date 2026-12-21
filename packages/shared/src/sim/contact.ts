import { LS_CONTACT_BOXES } from "../data/catalog/lsContactBoxes.js";
import type { AttackMoveDef, PlayerState, Vec3 } from "../types/index.js";
import { origin, readVec } from "./wasm/origin.js";

export type ContactBox = { center: Vec3; axes: Vec3[] };

// One synchronous scratch box shared with geometry.hpp. Each baked sample is
// a center followed by three half axes, including collision_mesh_scale.
const pointer = origin.boxBuffer();
const sample = new Float64Array(origin.memory.buffer, pointer, 12);
function writeBox({ center, axes }: ContactBox) {
  sample[0] = center.x;
  sample[1] = center.y;
  sample[2] = center.z;
  for (let i = 0; i < 3; i++) {
    sample[3 + i * 3] = axes[i].x;
    sample[4 + i * 3] = axes[i].y;
    sample[5 + i * 3] = axes[i].z;
  }
}

export function contactBoxes(player: PlayerState, move: AttackMoveDef, scale: number): ContactBox[] | undefined {
  if (!move.contactTrack || move.spawnProjectile || move.groundTarget) return;
  const samples = LS_CONTACT_BOXES[move.contactTrack]?.[player.stateFrame];
  if (!samples) return;
  const sin = Math.sin(player.facing) * scale, cos = Math.cos(player.facing) * scale;
  return samples.map(row => {
    if (row.length !== sample.length) throw Error("Invalid contact sample for " + move.contactTrack);
    sample.set(row);
    origin.transformBox(player.pos.x, player.pos.y, player.pos.z, sin, cos, scale);
    return { center: readVec(pointer), axes: [readVec(pointer + 24), readVec(pointer + 48), readVec(pointer + 72)] };
  });
}

export function impactPoint(box: ContactBox, pos: Vec3, height: number): Vec3 {
  writeBox(box);
  return readVec(origin.impactPoint(pos.x, pos.y, pos.z, height));
}

export function touchesFighter(box: ContactBox, pos: Vec3, radius: number, height: number) {
  writeBox(box);
  return !!origin.touchesFighter(pos.x, pos.y, pos.z, radius, height);
}
