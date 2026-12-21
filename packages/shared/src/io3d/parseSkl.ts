import { IoBinaryReader } from "./binaryReader.js";

export const SKELETON_VERSION = 1000;

export type IoBipedData = {
  name: string;
  localPos: [number, number, number];
  localRot: [number, number, number, number];
  invPos: [number, number, number];
  invRot: [number, number, number, number];
  objectTM: Float32Array;
  parentName: string;
  children: string[];
};

export type IoSkeletonData = {
  version: number;
  bipeds: IoBipedData[];
  linkedSkeleton: string | null;
};

/**
 * Parses a Lost Saga io3DEngine `.skl` skeleton file.
 * Matches `ioSkeletonManager::LoadFileInternal` layout.
 */
export function parseSkl(
  buffer: ArrayBufferLike,
  byteOffset = 0,
  byteLength?: number
): IoSkeletonData {
  const reader = new IoBinaryReader(buffer, byteOffset, byteLength);
  const token = reader.readToken4();
  if (token !== "SKL\0" && token !== "SKL ") {
    const printable = token.replace(/\0/g, "\\0");
    throw new Error(`Invalid SKL token: "${printable}"`);
  }

  const version = reader.readInt32();
  const bipedCount = reader.readInt32();
  if (bipedCount < 0 || bipedCount > 10000) {
    throw new Error(`Invalid SKL biped count: ${bipedCount}`);
  }

  const bipeds: IoBipedData[] = [];
  for (let i = 0; i < bipedCount; i++) {
    const name = reader.readString();
    const localPos = reader.readVec3();
    const localRot = reader.readQuat();
    const invPos = reader.readVec3();
    const invRot = reader.readQuat();
    const objectTM = reader.readMat4();
    const parentName = reader.readString();
    const childCount = reader.readInt32();
    if (childCount < 0 || childCount > 10000) {
      throw new Error(
        `Invalid SKL child count (${childCount}) for biped "${name}"`
      );
    }
    const children: string[] = [];
    for (let c = 0; c < childCount; c++) {
      children.push(reader.readString());
    }

    bipeds.push({
      name,
      localPos,
      localRot,
      invPos,
      invRot,
      objectTM,
      parentName,
      children,
    });
  }

  let linkedSkeleton: string | null = null;
  if (reader.remaining >= 4) {
    const name = reader.readString();
    linkedSkeleton = name.length > 0 ? name : null;
  }

  return {
    version,
    bipeds,
    linkedSkeleton,
  };
}
