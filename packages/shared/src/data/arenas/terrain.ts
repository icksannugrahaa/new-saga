import { origin } from "../../sim/wasm/origin.js";
import type { ArenaDef } from "../../types/index.js";
import { terrainTriangles } from "./terrainData.js";

export { terrainTriangles };

// Spatial index shared by the authoritative simulation, prediction and rendering.
const cell = (n: number) => Math.floor(n / 4);
const key = (x: number, z: number) => x * 1024 + z;
const terrain = new Float64Array(origin.memory.buffer, origin.terrainBuffer(), 64 * 9);
const indices = new Map<string, Map<number, Float64Array>>();
for (const [id, data] of Object.entries(terrainTriangles)) {
  if (!data) continue;
  const bins = new Map<number, number[]>();

  for (let i = 0; i < data.length; i += 9) {
    const [ax,,az,bx,,bz,cx,,cz] = data.slice(i, i + 9);
    for (let x = cell(Math.min(ax,bx,cx)); x <= cell(Math.max(ax,bx,cx)); x++) {
      for (let z = cell(Math.min(az,bz,cz)); z <= cell(Math.max(az,bz,cz)); z++) {
        const k = key(x, z);
        const bin = bins.get(k) ?? [];
        for (let j = 0; j < 9; j++) bin.push(data[i+j]);
        bins.set(k, bin);
      }
    }
  }
  const packed = new Map<number, Float64Array>();
  for (const [key, rows] of bins) packed.set(key, new Float64Array(rows));
  indices.set(id, packed);
}

/** Highest walkable surface at or below ceiling. Null means open air. */
export function floorAt(arena: ArenaDef, x: number, z: number, ceiling = Infinity, margin = 0): number | null {
  const data = terrainTriangles[arena.id];
  let best: number | null = null;
  if (!data) {
    if (Math.abs(x) <= arena.halfWidth + margin && Math.abs(z) <= arena.halfDepth + margin &&
        arena.surfaceY <= ceiling) best = arena.surfaceY;
    for (const p of arena.platforms) {
      if (Math.abs(x - p.x) <= p.halfWidth + margin && Math.abs(z - p.z) <= p.halfDepth + margin &&
          p.topY <= ceiling && (best === null || p.topY > best)) best = p.topY;
    }
    return best;
  }
  const bin = indices.get(arena.id)?.get(key(cell(x), cell(z)));
  if (!bin) return null;
  // On Cube Agora only the top surface is playable, even when probing from below.
  const limit = arena.id === "cube_agora" ? Infinity : ceiling;
  let highest = -Infinity;
  for (let i = 0; i < bin.length; i += terrain.length) {
    const rows = bin.length <= terrain.length ? bin : bin.subarray(i, i + terrain.length);
    terrain.set(rows);
    highest = Math.max(highest, origin.floorHeight(x, z, limit, rows.length));
  }
  return highest !== -Infinity && highest <= ceiling ? highest : null;
}
