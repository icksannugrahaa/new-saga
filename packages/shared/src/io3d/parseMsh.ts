import { IoBinaryReader } from "./binaryReader.js";

export const MESH_VERSION = 2000;
export const VERTEX_COLOR_MESH_VERSION = 2001;
export const MESH_CONTROL_POINT_VERSION = 2002;

export const IOFVF = {
  POSITION: 1 << 0,
  POSITION2: 1 << 1,
  POSITIONW: 1 << 2,
  WEIGHTS: 1 << 3,
  INDICES: 1 << 4,
  NORMAL: 1 << 5,
  COLOR0: 1 << 6,
  COLOR1: 1 << 7,
  UV0: 1 << 8,
  UV1: 1 << 9,
  UV2: 1 << 10,
  UV3: 1 << 11,
  TANGENT: 1 << 12,
  BINORMAL: 1 << 13,
} as const;

export type IoSubMeshData = {
  minIndex: number;
  vertexCount: number;
  indexStart: number;
  faceCount: number;
};

export type IoMeshControlPoint = {
  typeIndex: string;
  linkedBipedName: string;
  extraInfo: string;
  point: [number, number, number];
};

export type IoMeshData = {
  version: number;
  meshType: number;
  vertexMask: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  boundRadius: number;
  subMeshes: IoSubMeshData[];
  vertexCount: number;
  positions: Float32Array | null;
  normals: Float32Array | null;
  tangents: Float32Array | null;
  binormals: Float32Array | null;
  colors: Uint32Array | null;
  uv0: Float32Array | null;
  uv1: Float32Array | null;
  bipedNames: string[];
  skinWeights: Float32Array | null;
  skinIndices: Uint16Array | null;
  billboardCenters: Float32Array | null;
  faceCount: number;
  indices: Uint16Array;
  controlPoints: IoMeshControlPoint[];
};

function readFloat32Block(reader: IoBinaryReader, count: number): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = reader.readFloat32();
  }
  return out;
}

/**
 * Parses a Lost Saga io3DEngine `.msh` mesh file.
 * Matches `ioMeshManager::LoadFileInternal` layout.
 */
export function parseMsh(
  buffer: ArrayBufferLike,
  byteOffset = 0,
  byteLength?: number
): IoMeshData {
  const reader = new IoBinaryReader(buffer, byteOffset, byteLength);
  const token = reader.readToken4();
  if (token !== "MSH\0") {
    const printable = token.replace(/\0/g, "\\0");
    throw new Error(`Invalid MSH token: "${printable}"`);
  }

  const version = reader.readInt32();
  const meshType = reader.readInt32();
  const vertexMask = reader.readUint32();
  const bboxMin = reader.readVec3();
  const bboxMax = reader.readVec3();
  const boundRadius = reader.readFloat32();

  const subMeshCount = reader.readInt32();
  if (subMeshCount < 0 || subMeshCount > 10000) {
    throw new Error(`Invalid MSH submesh count: ${subMeshCount}`);
  }
  const subMeshes: IoSubMeshData[] = [];
  for (let i = 0; i < subMeshCount; i++) {
    subMeshes.push({
      minIndex: reader.readInt32(),
      vertexCount: reader.readInt32(),
      indexStart: reader.readInt32(),
      faceCount: reader.readInt32(),
    });
  }

  const vertexCount = reader.readInt32();
  if (vertexCount < 0 || vertexCount > 2_000_000) {
    throw new Error(`Invalid MSH vertex count: ${vertexCount}`);
  }

  const positions =
    vertexMask & IOFVF.POSITION
      ? readFloat32Block(reader, vertexCount * 3)
      : null;
  const normals =
    vertexMask & IOFVF.NORMAL
      ? readFloat32Block(reader, vertexCount * 3)
      : null;
  const tangents =
    vertexMask & IOFVF.TANGENT
      ? readFloat32Block(reader, vertexCount * 3)
      : null;
  const binormals =
    vertexMask & IOFVF.BINORMAL
      ? readFloat32Block(reader, vertexCount * 3)
      : null;

  let colors: Uint32Array | null = null;
  if (vertexMask & IOFVF.COLOR0) {
    colors = new Uint32Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) {
      colors[i] = reader.readUint32();
    }
  }

  const uv0 =
    vertexMask & IOFVF.UV0 ? readFloat32Block(reader, vertexCount * 2) : null;
  const uv1 =
    vertexMask & IOFVF.UV1 ? readFloat32Block(reader, vertexCount * 2) : null;

  const bipedNames: string[] = [];
  let skinWeights: Float32Array | null = null;
  let skinIndices: Uint16Array | null = null;
  if (vertexMask & IOFVF.WEIGHTS) {
    const bipedNameCount = reader.readInt32();
    if (bipedNameCount < 0 || bipedNameCount > 10000) {
      throw new Error(`Invalid MSH biped name count: ${bipedNameCount}`);
    }
    for (let i = 0; i < bipedNameCount; i++) {
      const name = reader.readString();
      if (name.length > 0) {
        bipedNames.push(name);
      }
    }

    // struct BlendWeight { float fWeight[4]; float fBipedID[4]; }
    skinWeights = new Float32Array(vertexCount * 4);
    skinIndices = new Uint16Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) {
      const base = i * 4;
      for (let j = 0; j < 4; j++) {
        skinWeights[base + j] = reader.readFloat32();
      }
      for (let j = 0; j < 4; j++) {
        const rawId = reader.readFloat32();
        skinIndices[base + j] =
          Number.isFinite(rawId) && rawId > 0 ? Math.round(rawId) : 0;
      }
    }
  }

  const billboardCenters =
    vertexMask & IOFVF.POSITION2
      ? readFloat32Block(reader, vertexCount * 3)
      : null;

  const faceCount = reader.readInt32();
  if (faceCount < 0 || faceCount > 5_000_000) {
    throw new Error(`Invalid MSH face count: ${faceCount}`);
  }
  const indices = new Uint16Array(faceCount * 3);
  for (let i = 0; i < indices.length; i++) {
    indices[i] = reader.readUint16();
  }

  const controlPoints: IoMeshControlPoint[] = [];
  if (version === MESH_CONTROL_POINT_VERSION && reader.remaining >= 4) {
    const pointCount = reader.readInt32();
    if (pointCount < 0 || pointCount > 10000) {
      throw new Error(`Invalid MSH control point count: ${pointCount}`);
    }
    for (let i = 0; i < pointCount; i++) {
      const typeIndex = reader.readString();
      const linkedBipedName = reader.readString();
      const extraInfo = reader.readString();
      const point = reader.readVec3();
      controlPoints.push({
        typeIndex,
        linkedBipedName,
        extraInfo,
        point,
      });
    }
  }

  return {
    version,
    meshType,
    vertexMask,
    bboxMin,
    bboxMax,
    boundRadius,
    subMeshes,
    vertexCount,
    positions,
    normals,
    tangents,
    binormals,
    colors,
    uv0,
    uv1,
    bipedNames,
    skinWeights,
    skinIndices,
    billboardCenters,
    faceCount,
    indices,
    controlPoints,
  };
}
