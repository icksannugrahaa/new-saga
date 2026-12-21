import { IoBinaryReader } from "./binaryReader.js";

export const COL_MESH_VERSION = 5000;

export type IoCollisionMeshData = {
  version: number;
  vertexCount: number;
  faceCount: number;
  vertices: Float32Array;
  indices: Uint16Array;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
};

/**
 * Parses a Lost Saga io3DEngine `.cms` collision mesh file.
 * Exact port of `ioOpcodeManagerImpl::LoadOpcodeShapeMesh`.
 */
export function parseCms(
  buffer: ArrayBufferLike,
  byteOffset = 0,
  byteLength?: number
): IoCollisionMeshData {
  const reader = new IoBinaryReader(buffer, byteOffset, byteLength);
  const token = reader.readToken4();
  if (token !== "CMS\0") {
    const printable = token.replace(/\0/g, "\\0");
    throw new Error(`Invalid CMS token: "${printable}"`);
  }

  const version = reader.readInt32();
  if (version !== COL_MESH_VERSION) {
    throw new Error(`Unsupported CMS version: ${version}`);
  }

  const vertexCount = reader.readInt32();
  if (vertexCount < 0 || vertexCount > 2_000_000) {
    throw new Error(`Invalid CMS vertex count: ${vertexCount}`);
  }

  const vertices = new Float32Array(vertexCount * 3);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const x = reader.readFloat32();
    const y = reader.readFloat32();
    const z = reader.readFloat32();
    const base = i * 3;
    vertices[base] = x;
    vertices[base + 1] = y;
    vertices[base + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const faceCount = reader.readInt32();
  if (faceCount < 0 || faceCount > 5_000_000) {
    throw new Error(`Invalid CMS face count: ${faceCount}`);
  }

  const indices = new Uint16Array(faceCount * 3);
  for (let i = 0; i < indices.length; i++) {
    indices[i] = reader.readUint16();
  }

  const bboxMin: [number, number, number] =
    vertexCount > 0 ? [minX, minY, minZ] : [0, 0, 0];
  const bboxMax: [number, number, number] =
    vertexCount > 0 ? [maxX, maxY, maxZ] : [0, 0, 0];

  return {
    version,
    vertexCount,
    faceCount,
    vertices,
    indices,
    bboxMin,
    bboxMax,
  };
}

/**
 * Samples the highest walkable upward-facing surface Y (in cm) at `(xCm, zCm)`
 * below or equal to `maxYCm` from a parsed `.cms` collision mesh.
 */
export function sampleCmsFloorHeight(
  cms: IoCollisionMeshData,
  xCm: number,
  zCm: number,
  maxYCm = Infinity
): number | null {
  const { vertices, indices, faceCount } = cms;
  let bestY = -Infinity;

  for (let i = 0; i < faceCount; i++) {
    const baseIdx = i * 3;
    const i0 = indices[baseIdx] * 3;
    const i1 = indices[baseIdx + 1] * 3;
    const i2 = indices[baseIdx + 2] * 3;

    const ax = vertices[i0];
    const ay = vertices[i0 + 1];
    const az = vertices[i0 + 2];
    const bx = vertices[i1];
    const by = vertices[i1 + 1];
    const bz = vertices[i1 + 2];
    const cx = vertices[i2];
    const cy = vertices[i2 + 1];
    const cz = vertices[i2 + 2];

    // Check upward-facing normal (|ny| >= 0.75)
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen < 1e-4 || Math.abs(ny / nLen) < 0.75) continue;

    // 2D barycentric test in XZ plane
    const v0x = cx - ax;
    const v0z = cz - az;
    const v1x = bx - ax;
    const v1z = bz - az;
    const v2x = xCm - ax;
    const v2z = zCm - az;

    const dot00 = v0x * v0x + v0z * v0z;
    const dot01 = v0x * v1x + v0z * v1z;
    const dot02 = v0x * v2x + v0z * v2z;
    const dot11 = v1x * v1x + v1z * v1z;
    const dot12 = v1x * v2x + v1z * v2z;

    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-6) continue;
    const invDenom = 1 / denom;
    const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
    const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

    if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) {
      const y = ay + u * (cy - ay) + v * (by - ay);
      if (y <= maxYCm && y > bestY) {
        bestY = y;
      }
    }
  }

  return bestY === -Infinity ? null : bestY;
}
