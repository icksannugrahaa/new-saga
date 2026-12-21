import { IoBinaryReader } from "./binaryReader.js";

export const ANIMATION_VER_DEFAULT = 4000;
export const ANIMATION_VER_COMP4 = 4001;
export const ANIMATION_VER_COMP8 = 4002;

export type IoAnimationEvent = {
  type: string;
  subInfo: string;
  time: number;
};

export type IoAnimationKeyFrame = {
  rot: [number, number, number, number];
  trans: [number, number, number];
  timeMs: number;
};

export type IoAnimationTrack = {
  bipedName: string;
  weight: number;
  keyFrames: IoAnimationKeyFrame[];
};

export type IoAnimationData = {
  version: number;
  events: IoAnimationEvent[];
  totalTimeMs: number;
  tracks: IoAnimationTrack[];
};

/**
 * Matches `QComp::DecompSmallThree` in `QuaternionCompression.cpp`.
 * Top 2 bits store index of the omitted largest positive component (0=x,1=y,2=z,3=w).
 */
export function decompSmallThree(
  dwRot: number
): [number, number, number, number] {
  const maxIdx = (dwRot >>> 30) & 0x3;
  const fVal: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const bitShift = 10 * (2 - i);
    const val = (dwRot >>> bitShift) & 0x3ff;
    fVal[i] = 2.0 * (val / 1023.0) - 1.0;
  }

  const sqSum = fVal[0] * fVal[0] + fVal[1] * fVal[1] + fVal[2] * fVal[2];
  const extraVal = Math.sqrt(Math.max(0, 1.0 - sqSum));

  const out: [number, number, number, number] = [0, 0, 0, 0];
  let k = 0;
  for (let j = 0; j < 4; j++) {
    if (j !== maxIdx) {
      out[j] = fVal[k++];
    } else {
      out[j] = extraVal;
    }
  }
  return out;
}

const INV_UINT16_MAX = 1.0 / 65535.0;

/**
 * Matches `QComp::Decomp8Bytes` in `QuaternionCompression.cpp`.
 */
export function decomp8Bytes(
  dwHigh: number,
  dwLow: number
): [number, number, number, number] {
  const x = (((dwHigh >>> 16) & 0xffff) * INV_UINT16_MAX) * 2.0 - 1.0;
  const y = ((dwHigh & 0xffff) * INV_UINT16_MAX) * 2.0 - 1.0;
  const z = (((dwLow >>> 16) & 0xffff) * INV_UINT16_MAX) * 2.0 - 1.0;
  const w = (dwLow & 0xffff) * INV_UINT16_MAX;
  return [x, y, z, w];
}

/**
 * Parses a Lost Saga io3DEngine `.ani` animation file.
 * Matches `ioAnimationManager::LoadFileInternal` layout.
 */
export function parseAni(
  buffer: ArrayBufferLike,
  byteOffset = 0,
  byteLength?: number
): IoAnimationData {
  const reader = new IoBinaryReader(buffer, byteOffset, byteLength);
  const token = reader.readToken4();
  if (token !== "ANI\0") {
    const printable = token.replace(/\0/g, "\\0");
    throw new Error(`Invalid ANI token: "${printable}"`);
  }

  const version = reader.readInt32();
  if (
    version !== ANIMATION_VER_DEFAULT &&
    version !== ANIMATION_VER_COMP4 &&
    version !== ANIMATION_VER_COMP8
  ) {
    throw new Error(`Unsupported ANI version: ${version}`);
  }

  const eventCount = reader.readInt32();
  if (eventCount < 0 || eventCount > 10000) {
    throw new Error(`Invalid ANI event count: ${eventCount}`);
  }
  const events: IoAnimationEvent[] = [];
  for (let i = 0; i < eventCount; i++) {
    events.push({
      type: reader.readString(),
      subInfo: reader.readString(),
      time: reader.readFloat32(),
    });
  }

  const totalTimeMs = reader.readInt32();
  const trackCount = reader.readInt32();
  if (trackCount < 0 || trackCount > 10000) {
    throw new Error(`Invalid ANI track count: ${trackCount}`);
  }

  const tracks: IoAnimationTrack[] = [];
  for (let t = 0; t < trackCount; t++) {
    const bipedName = reader.readString();
    const weight = reader.readFloat32();
    const keyFrameCount = reader.readInt32();
    if (keyFrameCount < 0 || keyFrameCount > 1_000_000) {
      throw new Error(
        `Invalid ANI keyframe count (${keyFrameCount}) for track "${bipedName}"`
      );
    }

    const keyFrames: IoAnimationKeyFrame[] = [];
    for (let k = 0; k < keyFrameCount; k++) {
      let rot: [number, number, number, number];
      if (version === ANIMATION_VER_COMP4) {
        rot = decompSmallThree(reader.readUint32());
      } else if (version === ANIMATION_VER_COMP8) {
        const high = reader.readUint32();
        const low = reader.readUint32();
        rot = decomp8Bytes(high, low);
      } else {
        rot = reader.readQuat();
      }
      const trans = reader.readVec3();
      const timeMs = reader.readInt32();
      keyFrames.push({ rot, trans, timeMs });
    }

    tracks.push({
      bipedName,
      weight,
      keyFrames,
    });
  }

  return {
    version,
    events,
    totalTimeMs,
    tracks,
  };
}
