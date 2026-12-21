import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANIMATION_VER_COMP4,
  ANIMATION_VER_COMP8,
  ANIMATION_VER_DEFAULT,
  COL_MESH_VERSION,
  IOFVF,
  MESH_CONTROL_POINT_VERSION,
  SKELETON_VERSION,
  decomp8Bytes,
  decompSmallThree,
  parseAni,
  parseCms,
  parseDds,
  parseMaterialTxt,
  parseMsh,
  parseSkl,
  sampleCmsFloorHeight,
} from "../index.js";

class BinaryWriter {
  private chunks: Uint8Array[] = [];

  writeBytes(bytes: Uint8Array): void {
    this.chunks.push(bytes);
  }

  writeAscii(text: string): void {
    const buf = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      buf[i] = text.charCodeAt(i);
    }
    this.chunks.push(buf);
  }

  writeInt32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setInt32(0, value, true);
    this.chunks.push(new Uint8Array(buf));
  }

  writeUint32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, value >>> 0, true);
    this.chunks.push(new Uint8Array(buf));
  }

  writeUint16(value: number): void {
    const buf = new ArrayBuffer(2);
    new DataView(buf).setUint16(0, value & 0xffff, true);
    this.chunks.push(new Uint8Array(buf));
  }

  writeFloat32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, true);
    this.chunks.push(new Uint8Array(buf));
  }

  writeString(str: string): void {
    const bytes = new TextEncoder().encode(str);
    this.writeInt32(bytes.length);
    if (bytes.length > 0) {
      this.writeBytes(bytes);
    }
  }

  toArrayBuffer(): ArrayBuffer {
    const total = this.chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out.buffer;
  }
}

function compSmallThree(q: [number, number, number, number]): number {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  const n: [number, number, number, number] = [
    q[0] / len,
    q[1] / len,
    q[2] / len,
    q[3] / len,
  ];
  let maxIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (Math.abs(n[i]) > Math.abs(n[maxIdx])) maxIdx = i;
  }
  if (n[maxIdx] < 0) {
    n[0] = -n[0];
    n[1] = -n[1];
    n[2] = -n[2];
    n[3] = -n[3];
  }
  let packed = (maxIdx << 30) >>> 0;
  let k = 0;
  for (let i = 0; i < 4; i++) {
    if (i === maxIdx) continue;
    const v = Math.max(
      0,
      Math.min(1023, Math.trunc((n[i] + 1.0) * 0.5 * 1023.0))
    );
    packed = (packed | (v << (10 * (2 - k)))) >>> 0;
    k++;
  }
  return packed >>> 0;
}

function comp8Bytes(q: [number, number, number, number]): [number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  const n: [number, number, number, number] = [
    q[0] / len,
    q[1] / len,
    q[2] / len,
    q[3] / len,
  ];
  if (n[3] < 0) {
    n[0] = -n[0];
    n[1] = -n[1];
    n[2] = -n[2];
    n[3] = -n[3];
  }
  const q16 = (val: number) =>
    Math.max(0, Math.min(65535, Math.trunc(val * 65535.0)));
  const high = ((q16((n[0] + 1) * 0.5) << 16) | q16((n[1] + 1) * 0.5)) >>> 0;
  const low = ((q16((n[2] + 1) * 0.5) << 16) | q16(n[3])) >>> 0;
  return [high, low];
}

function assertAllFinite(arr: ArrayLike<number>, label: string): void {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`Non-finite float at ${label}[${i}]: ${arr[i]}`);
    }
  }
}

describe("io3d quaternion decompression", () => {
  it("decompSmallThree reconstructs identity and arbitrary unit quaternions", () => {
    const cases: Array<[number, number, number, number]> = [
      [0, 0, 0, 1],
      [0.2, -0.4, 0.5, 0.7416],
      [0.8, 0.1, -0.2, 0.5568],
      [-0.1, 0.9, 0.1, 0.4123],
    ];
    for (const q of cases) {
      const len = Math.hypot(q[0], q[1], q[2], q[3]);
      const expected = q.map((v) => v / len);
      const out = decompSmallThree(compSmallThree(q));
      assertAllFinite(out, "decompSmallThree");
      const outLen = Math.hypot(out[0], out[1], out[2], out[3]);
      expect(outLen).toBeCloseTo(1.0, 2);
      const dot = Math.abs(
        out[0] * expected[0] +
          out[1] * expected[1] +
          out[2] * expected[2] +
          out[3] * expected[3]
      );
      expect(dot).toBeGreaterThan(0.999);
    }
  });

  it("decompSmallThree clamps negative sqrt inputs without NaN", () => {
    // Pack maximum magnitudes (1.0, 1.0, 1.0) so sqSum = 3 > 1
    const packed = ((3 << 30) | (1023 << 20) | (1023 << 10) | 1023) >>> 0;
    const out = decompSmallThree(packed);
    assertAllFinite(out, "decompSmallThree-clamp");
    expect(out[3]).toBe(0);
  });

  it("decomp8Bytes reconstructs normalized quaternions accurately", () => {
    const cases: Array<[number, number, number, number]> = [
      [0, 0, 0, 1],
      [0.1, 0.2, 0.3, 0.9274],
      [-0.5, 0.5, -0.5, 0.5],
    ];
    for (const q of cases) {
      const len = Math.hypot(q[0], q[1], q[2], q[3]);
      const expected = q.map((v) => v / len);
      const [hi, lo] = comp8Bytes(q);
      const out = decomp8Bytes(hi, lo);
      assertAllFinite(out, "decomp8Bytes");
      const dot = Math.abs(
        out[0] * expected[0] +
          out[1] * expected[1] +
          out[2] * expected[2] +
          out[3] * expected[3]
      );
      expect(dot).toBeGreaterThan(0.9999);
    }
  });
});

describe("io3d synthetic binary fixtures", () => {
  it("parses a synthetic SKL file with hierarchy and linked skeleton", () => {
    const w = new BinaryWriter();
    w.writeAscii("SKL\0");
    w.writeInt32(SKELETON_VERSION);
    w.writeInt32(2);

    // Biped 0: root
    w.writeString("Bip01");
    w.writeFloat32(0);
    w.writeFloat32(100);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(1);
    w.writeFloat32(0);
    w.writeFloat32(-100);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(1);
    for (let i = 0; i < 16; i++) w.writeFloat32(i % 5 === 0 ? 1 : 0);
    w.writeString("");
    w.writeInt32(1);
    w.writeString("Bip01 Spine");

    // Biped 1: child
    w.writeString("Bip01 Spine");
    w.writeFloat32(0);
    w.writeFloat32(20);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(1);
    w.writeFloat32(0);
    w.writeFloat32(-120);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(0);
    w.writeFloat32(1);
    for (let i = 0; i < 16; i++) w.writeFloat32(i % 5 === 0 ? 1 : 0);
    w.writeString("Bip01");
    w.writeInt32(0);

    w.writeString("base_man");

    const skl = parseSkl(w.toArrayBuffer());
    expect(skl.version).toBe(SKELETON_VERSION);
    expect(skl.bipeds).toHaveLength(2);
    expect(skl.bipeds[0].name).toBe("Bip01");
    expect(skl.bipeds[0].children).toEqual(["Bip01 Spine"]);
    expect(skl.bipeds[1].parentName).toBe("Bip01");
    expect(skl.linkedSkeleton).toBe("base_man");
  });

  it("parses a synthetic skinned MSH v2002 file with control points", () => {
    const w = new BinaryWriter();
    w.writeAscii("MSH\0");
    w.writeInt32(MESH_CONTROL_POINT_VERSION);
    w.writeInt32(1); // MT_ANIMATION
    w.writeUint32(IOFVF.POSITION | IOFVF.NORMAL | IOFVF.UV0 | IOFVF.WEIGHTS);
    // bbox min/max + radius
    w.writeFloat32(-1);
    w.writeFloat32(0);
    w.writeFloat32(-1);
    w.writeFloat32(1);
    w.writeFloat32(2);
    w.writeFloat32(1);
    w.writeFloat32(2.5);
    // 1 submesh
    w.writeInt32(1);
    w.writeInt32(0);
    w.writeInt32(3);
    w.writeInt32(0);
    w.writeInt32(1);
    // 3 vertices
    w.writeInt32(3);
    // positions
    const pos = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    for (const v of pos) w.writeFloat32(v);
    // normals
    const nrm = [0, 0, 1, 0, 0, 1, 0, 0, 1];
    for (const v of nrm) w.writeFloat32(v);
    // uv0
    const uv = [0, 0, 1, 0, 0, 1];
    for (const v of uv) w.writeFloat32(v);
    // weights
    w.writeInt32(2);
    w.writeString("Bip01");
    w.writeString("Bip01 Spine");
    for (let i = 0; i < 3; i++) {
      // fWeight[4]
      w.writeFloat32(0.75);
      w.writeFloat32(0.25);
      w.writeFloat32(0);
      w.writeFloat32(0);
      // fBipedID[4]
      w.writeFloat32(0);
      w.writeFloat32(1);
      w.writeFloat32(0);
      w.writeFloat32(0);
    }
    // 1 face
    w.writeInt32(1);
    w.writeUint16(0);
    w.writeUint16(1);
    w.writeUint16(2);
    // 1 control point
    w.writeInt32(1);
    w.writeString("hand_r");
    w.writeString("Bip01 R Hand");
    w.writeString("weapon");
    w.writeFloat32(0.5);
    w.writeFloat32(1.0);
    w.writeFloat32(0.2);

    const msh = parseMsh(w.toArrayBuffer());
    expect(msh.version).toBe(MESH_CONTROL_POINT_VERSION);
    expect(msh.vertexCount).toBe(3);
    expect(msh.faceCount).toBe(1);
    expect(msh.bipedNames).toEqual(["Bip01", "Bip01 Spine"]);
    expect(Array.from(msh.skinWeights!.slice(0, 4))).toEqual([
      0.75, 0.25, 0, 0,
    ]);
    expect(Array.from(msh.skinIndices!.slice(0, 4))).toEqual([0, 1, 0, 0]);
    expect(msh.controlPoints).toHaveLength(1);
    expect(msh.controlPoints[0].linkedBipedName).toBe("Bip01 R Hand");
  });

  it("parses synthetic ANI files for DEFAULT, COMP4, and COMP8", () => {
    for (const version of [
      ANIMATION_VER_DEFAULT,
      ANIMATION_VER_COMP4,
      ANIMATION_VER_COMP8,
    ]) {
      const w = new BinaryWriter();
      w.writeAscii("ANI\0");
      w.writeInt32(version);
      w.writeInt32(1);
      w.writeString("attack");
      w.writeString("hit_1");
      w.writeFloat32(0.25);
      w.writeInt32(500); // totalTimeMs
      w.writeInt32(1); // trackCount
      w.writeString("Bip01");
      w.writeFloat32(1.0);
      w.writeInt32(2); // keyframes

      const q: [number, number, number, number] = [0, 0, 0, 1];
      for (let k = 0; k < 2; k++) {
        if (version === ANIMATION_VER_COMP4) {
          w.writeUint32(compSmallThree(q));
        } else if (version === ANIMATION_VER_COMP8) {
          const [hi, lo] = comp8Bytes(q);
          w.writeUint32(hi);
          w.writeUint32(lo);
        } else {
          for (const c of q) w.writeFloat32(c);
        }
        w.writeFloat32(k * 10);
        w.writeFloat32(0);
        w.writeFloat32(0);
        w.writeInt32(k * 500);
      }

      const ani = parseAni(w.toArrayBuffer());
      expect(ani.version).toBe(version);
      expect(ani.totalTimeMs).toBe(500);
      expect(ani.events).toHaveLength(1);
      expect(ani.tracks).toHaveLength(1);
      expect(ani.tracks[0].keyFrames).toHaveLength(2);
      expect(ani.tracks[0].keyFrames[1].trans[0]).toBeCloseTo(10, 4);
      assertAllFinite(ani.tracks[0].keyFrames[0].rot, `ani-v${version}`);
    }
  });
});

function makeDdsHeader(
  width: number,
  height: number,
  opts: {
    pfFlags: number;
    fourCC?: string;
    bpp?: number;
    rMask?: number;
    aMask?: number;
  }
): Uint8Array {
  const hdr = new Uint8Array(128);
  const v = new DataView(hdr.buffer);
  hdr[0] = 0x44; // D
  hdr[1] = 0x44; // D
  hdr[2] = 0x53; // S
  hdr[3] = 0x20; // space
  v.setUint32(4, 124, true);
  v.setUint32(12, height, true);
  v.setUint32(16, width, true);
  v.setUint32(28, 1, true);
  v.setUint32(80, opts.pfFlags, true);
  if (opts.fourCC) {
    for (let i = 0; i < 4; i++) hdr[84 + i] = opts.fourCC.charCodeAt(i);
  }
  v.setUint32(88, opts.bpp ?? 0, true);
  v.setUint32(92, opts.rMask ?? 0, true);
  v.setUint32(104, opts.aMask ?? 0, true);
  return hdr;
}

describe("io3d DDS parser", () => {
  it("reads RGB565 effects with padded rows", () => {
    const header = makeDdsHeader(1, 2, { pfFlags: 0x40, bpp: 16, rMask: 0xf800 });
    const view = new DataView(header.buffer);
    view.setUint32(8, 8, true);
    view.setUint32(20, 4, true);
    const data = new Uint8Array([...header, 0, 248, 0, 0, 224, 7]);
    expect([...parseDds(data.buffer).rgba]).toEqual([255, 0, 0, 255, 0, 255, 0, 255]);
    expect(() => parseDds(data.slice(0, -1).buffer)).toThrow("Invalid RGB565 surface");
  });

  it("reads pitched 24-bit BGR particle textures", () => {
    const header = makeDdsHeader(1, 2, { pfFlags: 0x40, bpp: 24, rMask: 0xff0000 });
    const view = new DataView(header.buffer);
    view.setUint32(8, 8, true);
    view.setUint32(20, 4, true);
    const data = new Uint8Array([...header, 3, 2, 1, 0, 6, 5, 4]);
    expect([...parseDds(data.buffer).rgba]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
    expect(() => parseDds(data.slice(0, -1).buffer)).toThrow("Invalid BGR8 surface");
  });

  it("expands pitched particle luminance textures to opaque RGBA", () => {
    const header = makeDdsHeader(2, 2, { pfFlags: 0x20000, bpp: 8, rMask: 0xff });
    new DataView(header.buffer).setUint32(8, 0x8, true);
    new DataView(header.buffer).setUint32(20, 4, true);
    const data = new Uint8Array([...header, 10, 80, 0, 0, 150, 250]);
    const dds = parseDds(data.buffer);
    expect(dds.format).toBe("L8");
    expect([...dds.rgba]).toEqual([10,10,10,255, 80,80,80,255, 150,150,150,255, 250,250,250,255]);
    expect(() => parseDds(data.slice(0, -1).buffer)).toThrow("Invalid L8 surface");
  });

  it("decodes synthetic DXT1 4x4 block (4-color opaque and 3-color transparent)", () => {
    // c0 = 0xF800 (red, 63488) > c1 = 0x001F (blue, 31)
    const header = makeDdsHeader(4, 4, { pfFlags: 0x4, fourCC: "DXT1" });
    const data = new Uint8Array(header.length + 8);
    data.set(header, 0);
    const v = new DataView(data.buffer);
    v.setUint16(128, 0xf800, true);
    v.setUint16(130, 0x001f, true);
    // pixel 0 -> index 0 (red), pixel 1 -> index 1 (blue), pixel 2 -> index 2 (blend)
    v.setUint32(132, 0b00_10_01_00, true);

    const dds = parseDds(data.buffer);
    expect(dds.format).toBe("DXT1");
    expect(dds.width).toBe(4);
    expect(dds.height).toBe(4);
    expect(Array.from(dds.rgba.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(dds.rgba.slice(4, 8))).toEqual([0, 0, 255, 255]);
    expect(dds.rgba[8]).toBe(170);
    expect(dds.rgba[10]).toBe(85);
    expect(dds.rgba[11]).toBe(255);

    // 3-color + transparent mode: c0 <= c1
    v.setUint16(128, 0x001f, true);
    v.setUint16(130, 0xf800, true);
    v.setUint32(132, 0b11, true); // pixel 0 -> index 3 (transparent)
    const ddsT = parseDds(data.buffer);
    expect(Array.from(ddsT.rgba.slice(0, 4))).toEqual([0, 0, 0, 0]);
  });

  it("decodes synthetic DXT3 4x4 block with explicit 4-bit alpha", () => {
    const header = makeDdsHeader(4, 4, { pfFlags: 0x4, fourCC: "DXT3" });
    const data = new Uint8Array(header.length + 16);
    data.set(header, 0);
    // pixel 0 nibble = 0x5 (alpha 85), pixel 1 nibble = 0xF (alpha 255)
    data[128] = 0xf5;
    const v = new DataView(data.buffer);
    v.setUint16(136, 0x07e0, true); // green
    v.setUint16(138, 0x0000, true);
    v.setUint32(140, 0, true);

    const dds = parseDds(data.buffer);
    expect(dds.format).toBe("DXT3");
    expect(Array.from(dds.rgba.slice(0, 4))).toEqual([0, 255, 0, 85]);
    expect(Array.from(dds.rgba.slice(4, 8))).toEqual([0, 255, 0, 255]);
  });

  it("decodes synthetic DXT5 4x4 block with 48-bit alpha indices (including pixels 8..15)", () => {
    const header = makeDdsHeader(4, 4, { pfFlags: 0x4, fourCC: "DXT5" });
    const data = new Uint8Array(header.length + 16);
    data.set(header, 0);
    data[128] = 200; // a0
    data[129] = 60; // a1 (a0 > a1 -> 8 interpolated values)
    // pixel 0 -> index 1 (a1=60), pixel 8 -> index 0 (a0=200), pixel 9 -> index 1 (a1=60)
    data[130] = 0b001; // lo24: pixel 0 = 1
    data[133] = 0b001_000; // hi24: pixel 8 = 0, pixel 9 = 1
    const v = new DataView(data.buffer);
    v.setUint16(136, 0xffff, true); // white
    v.setUint16(138, 0x0000, true);
    v.setUint32(140, 0, true);

    const dds = parseDds(data.buffer);
    expect(dds.format).toBe("DXT5");
    expect(Array.from(dds.rgba.slice(0, 4))).toEqual([255, 255, 255, 60]);
    expect(Array.from(dds.rgba.slice(8 * 4, 8 * 4 + 4))).toEqual([255, 255, 255, 200]);
    expect(Array.from(dds.rgba.slice(9 * 4, 9 * 4 + 4))).toEqual([255, 255, 255, 60]);
  });

  it("decodes synthetic uncompressed BGRA8", () => {
    const header = makeDdsHeader(2, 1, {
      pfFlags: 0x41,
      bpp: 32,
      rMask: 0x00ff0000,
      aMask: 0xff000000,
    });
    const data = new Uint8Array(header.length + 8);
    data.set(header, 0);
    // B=10, G=20, R=30, A=40
    data.set([10, 20, 30, 40, 255, 0, 128, 255], 128);

    const dds = parseDds(data.buffer);
    expect(dds.format).toBe("BGRA8");
    expect(Array.from(dds.rgba)).toEqual([30, 20, 10, 40, 128, 0, 255, 255]);
  });
});

function findSampleFiles(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findSampleFiles(full, ext));
    } else if (entry.name.toLowerCase().endsWith(ext)) {
      results.push(full);
    }
  }
  return results.sort();
}

// The web pack retains the original binary formats even after the large client
// extraction has been removed. Prefer the dedicated samples when available.
const extractedSamples = path.resolve(process.cwd(), "../../origin/unpacked/sample");
const SAMPLE_ROOT = existsSync(extractedSamples)
  ? extractedSamples
  : path.resolve(process.cwd(), "../../apps/web/public/assets/origin/heroes");
const hasSamples = existsSync(SAMPLE_ROOT);

describe.skipIf(!hasSamples)("io3d real extracted LS sample assets", () => {
  it("parses all extracted .skl sample files without NaN", () => {
    const files = findSampleFiles(SAMPLE_ROOT, ".skl");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const buf = readFileSync(file);
      const skl = parseSkl(buf.buffer, buf.byteOffset, buf.byteLength);
      expect(skl.bipeds.length).toBeGreaterThan(0);
      for (const b of skl.bipeds) {
        assertAllFinite(b.localPos, `${file}:${b.name}.localPos`);
        assertAllFinite(b.localRot, `${file}:${b.name}.localRot`);
        assertAllFinite(b.objectTM, `${file}:${b.name}.objectTM`);
      }
    }
  });

  it("parses all extracted .msh sample files without NaN", () => {
    const files = findSampleFiles(SAMPLE_ROOT, ".msh");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const buf = readFileSync(file);
      const msh = parseMsh(buf.buffer, buf.byteOffset, buf.byteLength);
      expect(msh.vertexCount).toBeGreaterThan(0);
      expect(msh.faceCount).toBeGreaterThan(0);
      expect(msh.indices.length).toBe(msh.faceCount * 3);
      if (msh.positions) assertAllFinite(msh.positions, `${file}:positions`);
      if (msh.normals) assertAllFinite(msh.normals, `${file}:normals`);
      if (msh.uv0) assertAllFinite(msh.uv0, `${file}:uv0`);
      if (msh.skinWeights)
        assertAllFinite(msh.skinWeights, `${file}:skinWeights`);
    }
  });

  it("parses all extracted .ani sample files without NaN", () => {
    const files = findSampleFiles(SAMPLE_ROOT, ".ani");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const buf = readFileSync(file);
      const ani = parseAni(buf.buffer, buf.byteOffset, buf.byteLength);
      expect(ani.totalTimeMs).toBeGreaterThanOrEqual(0);
      expect(ani.tracks.length).toBeGreaterThan(0);
      for (const t of ani.tracks) {
        for (const kf of t.keyFrames) {
          assertAllFinite(kf.rot, `${file}:${t.bipedName}.rot`);
          assertAllFinite(kf.trans, `${file}:${t.bipedName}.trans`);
        }
      }
    }
  });

  it("parses all extracted .dds sample files into valid RGBA buffers", () => {
    const files = findSampleFiles(SAMPLE_ROOT, ".dds");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const buf = readFileSync(file);
      const dds = parseDds(buf.buffer, buf.byteOffset, buf.byteLength);
      expect(dds.width).toBeGreaterThan(0);
      expect(dds.height).toBeGreaterThan(0);
      expect(dds.rgba.length).toBe(dds.width * dds.height * 4);
    }
  });
});

describe("io3d CMS collision & material script parsers", () => {
  it("parses synthetic CMS v5000 file and computes bounding box", () => {
    const w = new BinaryWriter();
    w.writeAscii("CMS\0");
    w.writeInt32(COL_MESH_VERSION);
    w.writeInt32(3);
    w.writeFloat32(-10);
    w.writeFloat32(0);
    w.writeFloat32(5);
    w.writeFloat32(20);
    w.writeFloat32(15);
    w.writeFloat32(-5);
    w.writeFloat32(0);
    w.writeFloat32(2);
    w.writeFloat32(0);
    w.writeInt32(1);
    w.writeUint16(0);
    w.writeUint16(1);
    w.writeUint16(2);

    const cms = parseCms(w.toArrayBuffer());
    expect(cms.version).toBe(COL_MESH_VERSION);
    expect(cms.vertexCount).toBe(3);
    expect(cms.faceCount).toBe(1);
    expect(cms.bboxMin).toEqual([-10, 0, -5]);
    expect(cms.bboxMax).toEqual([20, 15, 5]);
  });

  it("samples walkable floor height from CMS triangles via sampleCmsFloorHeight", () => {
    const w = new BinaryWriter();
    w.writeAscii("CMS\0");
    w.writeInt32(COL_MESH_VERSION);
    // Two triangles: floor at Y=100, elevated ledge at Y=250
    w.writeInt32(6);
    // Tri 0: (-100, 100, -100), (100, 100, -100), (0, 100, 100)
    w.writeFloat32(-100); w.writeFloat32(100); w.writeFloat32(-100);
    w.writeFloat32(100); w.writeFloat32(100); w.writeFloat32(-100);
    w.writeFloat32(0); w.writeFloat32(100); w.writeFloat32(100);
    // Tri 1: (-50, 250, -50), (50, 250, -50), (0, 250, 50)
    w.writeFloat32(-50); w.writeFloat32(250); w.writeFloat32(-50);
    w.writeFloat32(50); w.writeFloat32(250); w.writeFloat32(-50);
    w.writeFloat32(0); w.writeFloat32(250); w.writeFloat32(50);
    w.writeInt32(2);
    w.writeUint16(0); w.writeUint16(1); w.writeUint16(2);
    w.writeUint16(3); w.writeUint16(4); w.writeUint16(5);

    const cms = parseCms(w.toArrayBuffer());
    expect(sampleCmsFloorHeight(cms, 0, 0)).toBeCloseTo(250, 3);
    expect(sampleCmsFloorHeight(cms, 0, 0, 200)).toBeCloseTo(100, 3);
    expect(sampleCmsFloorHeight(cms, 0, 75)).toBeCloseTo(100, 3);
    expect(sampleCmsFloorHeight(cms, 500, 500)).toBeNull();
  });

  it("parses LightMap and single-texture material blocks", () => {
    const script = `
material
{
  technique
  {
    pass
    {
      shader_group LightMap
      texture_unit
      {
        texture colosseum01_lm.dds
      }
      texture_unit
      {
        texture colosseum_field.dds
        tex_coord_set 1
        color_blend modulate texture current
      }
    }
  }
}
material
{
  technique
  {
    pass
    {
      texture_unit
      {
        texture plain_wall.dds
      }
    }
  }
}
`;
    const mats = parseMaterialTxt(script);
    expect(mats).toHaveLength(2);
    expect(mats[0].lightMapTexture).toBe("colosseum01_lm.dds");
    expect(mats[0].diffuseTexture).toBe("colosseum_field.dds");
    expect(mats[0].diffuseTexCoordSet).toBe(1);
    expect(mats[1].lightMapTexture).toBeNull();
    expect(mats[1].diffuseTexture).toBe("plain_wall.dds");
    expect(mats[1].diffuseTexCoordSet).toBe(0);
  });

  const COLOSSEUM_DIR = path.resolve(
    process.cwd(),
    "../../apps/web/public/assets/origin/maps/colosseum01"
  );
  it.skipIf(!existsSync(COLOSSEUM_DIR))(
    "parses extracted colosseum01 .cms, .msh, and .txt files",
    () => {
      const cmsBuf = readFileSync(path.join(COLOSSEUM_DIR, "colosseum01.cms"));
      const cms = parseCms(cmsBuf.buffer, cmsBuf.byteOffset, cmsBuf.byteLength);
      expect(cms.vertexCount).toBeGreaterThan(0);
      expect(cms.faceCount).toBeGreaterThan(0);

      const mshBuf = readFileSync(path.join(COLOSSEUM_DIR, "colosseum01.msh"));
      const msh = parseMsh(mshBuf.buffer, mshBuf.byteOffset, mshBuf.byteLength);
      expect(msh.subMeshes.length).toBeGreaterThan(0);

      const matText = readFileSync(
        path.join(COLOSSEUM_DIR, "colosseum01.txt"),
        "utf8"
      );
      const mats = parseMaterialTxt(matText);
      expect(mats.length).toBe(msh.subMeshes.length);
      expect(mats[0].diffuseTexture).toBe("colosseum_field.dds");
    }
  );

  it("parses AnimateToonShade diffuse texture and AnimateOutLine color/thickness", () => {
    const script = `
material
{
  technique
  {
    pass
    {
      shader_group AnimateToonShade
      texture_unit
      {
        use_light_texture true
      }
      texture_unit
      {
        texture knight_body.dds
        tex_coord_set 1
      }
    }
    pass
    {
      shader_group AnimateOutLine
      custom_param OutLineColor colorvalue 0.325 0.310 0.275 1.000
      custom_param OutLineThickness float 1.450
    }
  }
}
`;
    const mats = parseMaterialTxt(script);
    expect(mats).toHaveLength(1);
    expect(mats[0].diffuseTexture).toBe("knight_body.dds");
    expect(mats[0].outlineColor).toEqual([0.325, 0.31, 0.275]);
    expect(mats[0].outlineThickness).toBeCloseTo(1.45, 3);
  });

  const HEROES_DIR = path.resolve(
    process.cwd(),
    "../../apps/web/public/assets/origin/heroes"
  );
  it.skipIf(!existsSync(HEROES_DIR))(
    "parses extracted human_man.skl, normal.skl, and knight_body.msh",
    () => {
      const manBuf = readFileSync(
        path.join(HEROES_DIR, "skeletons/human_man.skl")
      );
      const normBuf = readFileSync(
        path.join(HEROES_DIR, "skeletons/normal.skl")
      );
      const man = parseSkl(manBuf.buffer, manBuf.byteOffset, manBuf.byteLength);
      const norm = parseSkl(
        normBuf.buffer,
        normBuf.byteOffset,
        normBuf.byteLength
      );
      expect(man.linkedSkeleton).toBe("normal.skl");
      expect(man.bipeds.length).toBe(52);
      expect(norm.bipeds.length).toBe(man.bipeds.length);

      const bodyBuf = readFileSync(
        path.join(HEROES_DIR, "meshes/knight_body.msh")
      );
      const body = parseMsh(
        bodyBuf.buffer,
        bodyBuf.byteOffset,
        bodyBuf.byteLength
      );
      expect(body.vertexCount).toBeGreaterThan(0);
      expect(body.skinWeights).not.toBeNull();
    }
  );
});
