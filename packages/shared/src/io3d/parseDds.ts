import { IoBinaryReader } from "./binaryReader.js";

export type IoDdsFormat = "DXT1" | "DXT3" | "DXT5" | "BGRA8" | "RGBA8" | "L8" | "BGR8" | "RGB565";

export type IoDdsData = {
  width: number;
  height: number;
  mipMapCount: number;
  format: IoDdsFormat;
  rgba: Uint8Array;
};

const DDPF_FOURCC = 0x4;
const DDPF_RGB = 0x40;
const DDPF_LUMINANCE = 0x20000;

function decodeRgb565(c: number): [number, number, number] {
  const r = (((c >>> 11) & 31) * 255) / 31;
  const g = (((c >>> 5) & 63) * 255) / 63;
  const b = ((c & 31) * 255) / 31;
  return [r | 0, g | 0, b | 0];
}

function buildDxtColorTable(
  c0: number,
  c1: number,
  forceFourColor: boolean
): Array<[number, number, number, number]> {
  const [r0, g0, b0] = decodeRgb565(c0);
  const [r1, g1, b1] = decodeRgb565(c1);

  if (forceFourColor || c0 > c1) {
    return [
      [r0, g0, b0, 255],
      [r1, g1, b1, 255],
      [((2 * r0 + r1) / 3) | 0, ((2 * g0 + g1) / 3) | 0, ((2 * b0 + b1) / 3) | 0, 255],
      [((r0 + 2 * r1) / 3) | 0, ((g0 + 2 * g1) / 3) | 0, ((b0 + 2 * b1) / 3) | 0, 255],
    ];
  }

  return [
    [r0, g0, b0, 255],
    [r1, g1, b1, 255],
    [((r0 + r1) / 2) | 0, ((g0 + g1) / 2) | 0, ((b0 + b1) / 2) | 0, 255],
    [0, 0, 0, 0],
  ];
}

function decodeDxt1(
  src: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const out = new Uint8Array(width * height * 4);
  const blocksX = Math.max(1, Math.ceil(width / 4));
  const blocksY = Math.max(1, Math.ceil(height / 4));
  let offset = 0;

  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      if (offset + 8 > src.byteLength) return out;
      const c0 = view.getUint16(offset, true);
      const c1 = view.getUint16(offset + 2, true);
      const indices = view.getUint32(offset + 4, true);
      offset += 8;

      const palette = buildDxtColorTable(c0, c1, false);
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const idx = (indices >>> (2 * (py * 4 + px))) & 0x3;
          const color = palette[idx];
          const dst = (y * width + x) * 4;
          out[dst] = color[0];
          out[dst + 1] = color[1];
          out[dst + 2] = color[2];
          out[dst + 3] = color[3];
        }
      }
    }
  }

  return out;
}

function decodeDxt3(
  src: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const out = new Uint8Array(width * height * 4);
  const blocksX = Math.max(1, Math.ceil(width / 4));
  const blocksY = Math.max(1, Math.ceil(height / 4));
  let offset = 0;

  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      if (offset + 16 > src.byteLength) return out;
      const alphaOffset = offset;
      const c0 = view.getUint16(offset + 8, true);
      const c1 = view.getUint16(offset + 10, true);
      const indices = view.getUint32(offset + 12, true);
      offset += 16;

      const palette = buildDxtColorTable(c0, c1, true);
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const pIdx = py * 4 + px;
          const alphaByte = src[alphaOffset + (pIdx >>> 1)];
          const alphaNibble = (pIdx & 1) === 0 ? alphaByte & 0x0f : alphaByte >>> 4;
          const idx = (indices >>> (2 * pIdx)) & 0x3;
          const color = palette[idx];
          const dst = (y * width + x) * 4;
          out[dst] = color[0];
          out[dst + 1] = color[1];
          out[dst + 2] = color[2];
          out[dst + 3] = alphaNibble * 17;
        }
      }
    }
  }

  return out;
}

function buildDxt5AlphaTable(a0: number, a1: number): number[] {
  if (a0 > a1) {
    return [
      a0,
      a1,
      ((6 * a0 + 1 * a1) / 7) | 0,
      ((5 * a0 + 2 * a1) / 7) | 0,
      ((4 * a0 + 3 * a1) / 7) | 0,
      ((3 * a0 + 4 * a1) / 7) | 0,
      ((2 * a0 + 5 * a1) / 7) | 0,
      ((1 * a0 + 6 * a1) / 7) | 0,
    ];
  }
  return [
    a0,
    a1,
    ((4 * a0 + 1 * a1) / 5) | 0,
    ((3 * a0 + 2 * a1) / 5) | 0,
    ((2 * a0 + 3 * a1) / 5) | 0,
    ((1 * a0 + 4 * a1) / 5) | 0,
    0,
    255,
  ];
}

function decodeDxt5(
  src: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const out = new Uint8Array(width * height * 4);
  const blocksX = Math.max(1, Math.ceil(width / 4));
  const blocksY = Math.max(1, Math.ceil(height / 4));
  let offset = 0;

  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      if (offset + 16 > src.byteLength) return out;
      const a0 = src[offset];
      const a1 = src[offset + 1];
      // Split 48-bit alpha index table into two 24-bit chunks to avoid 32-bit JS shift truncation.
      const lo24 =
        src[offset + 2] | (src[offset + 3] << 8) | (src[offset + 4] << 16);
      const hi24 =
        src[offset + 5] | (src[offset + 6] << 8) | (src[offset + 7] << 16);
      const c0 = view.getUint16(offset + 8, true);
      const c1 = view.getUint16(offset + 10, true);
      const indices = view.getUint32(offset + 12, true);
      offset += 16;

      const alphaTable = buildDxt5AlphaTable(a0, a1);
      const palette = buildDxtColorTable(c0, c1, true);

      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const pIdx = py * 4 + px;
          const aIdx =
            pIdx < 8
              ? (lo24 >>> (3 * pIdx)) & 0x7
              : (hi24 >>> (3 * (pIdx - 8))) & 0x7;
          const cIdx = (indices >>> (2 * pIdx)) & 0x3;
          const color = palette[cIdx];
          const dst = (y * width + x) * 4;
          out[dst] = color[0];
          out[dst + 1] = color[1];
          out[dst + 2] = color[2];
          out[dst + 3] = alphaTable[aIdx];
        }
      }
    }
  }

  return out;
}

function decodeUncompressed32(
  src: Uint8Array,
  width: number,
  height: number,
  isBgra: boolean,
  hasAlpha: boolean
): Uint8Array {
  const pixelCount = width * height;
  const out = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    if (o + 3 >= src.byteLength) break;
    if (isBgra) {
      out[o] = src[o + 2];
      out[o + 1] = src[o + 1];
      out[o + 2] = src[o];
      out[o + 3] = hasAlpha ? src[o + 3] : 255;
    } else {
      out[o] = src[o];
      out[o + 1] = src[o + 1];
      out[o + 2] = src[o + 2];
      out[o + 3] = hasAlpha ? src[o + 3] : 255;
    }
  }
  return out;
}

/**
 * Parses and decodes a DirectDraw Surface (`.dds`) texture into RGBA8 pixels.
 * Supports DXT1, DXT3, DXT5, BGRA8, and RGBA8 (top-level mipmap).
 */
export function parseDds(
  buffer: ArrayBufferLike,
  byteOffset = 0,
  byteLength?: number
): IoDdsData {
  const reader = new IoBinaryReader(buffer, byteOffset, byteLength);
  if (reader.remaining < 128) {
    throw new RangeError(`DDS buffer too small: ${reader.remaining} bytes`);
  }

  const magic = reader.readToken4();
  if (magic !== "DDS ") {
    throw new Error(`Invalid DDS magic: "${magic}"`);
  }

  const dwSize = reader.readUint32();
  if (dwSize !== 124) {
    throw new Error(`Unexpected DDS header size: ${dwSize}`);
  }

  reader.seek(12);
  const height = reader.readUint32();
  const width = reader.readUint32();
  reader.seek(28);
  const mipMapCount = reader.readUint32();

  reader.seek(80);
  const pfFlags = reader.readUint32();
  const fourCC = reader.readToken4();
  const rgbBitCount = reader.readUint32();
  const rBitMask = reader.readUint32();
  reader.skip(8); // gBitMask, bBitMask
  const aBitMask = reader.readUint32();

  if (width === 0 || height === 0 || width > 8192 || height > 8192) {
    throw new Error(`Invalid DDS dimensions: ${width}x${height}`);
  }

  reader.seek(128);
  const pixels = reader.readBytes(reader.remaining);

  if (pfFlags & DDPF_FOURCC) {
    if (fourCC === "DXT1") {
      return {
        width,
        height,
        mipMapCount,
        format: "DXT1",
        rgba: decodeDxt1(pixels, width, height),
      };
    }
    if (fourCC === "DXT3") {
      return {
        width,
        height,
        mipMapCount,
        format: "DXT3",
        rgba: decodeDxt3(pixels, width, height),
      };
    }
    if (fourCC === "DXT5") {
      return {
        width,
        height,
        mipMapCount,
        format: "DXT5",
        rgba: decodeDxt5(pixels, width, height),
      };
    }
    throw new Error(`Unsupported DDS FourCC format: "${fourCC}"`);
  }

  if ((pfFlags & DDPF_RGB) && rgbBitCount === 16 && rBitMask === 0xf800) {
    reader.seek(8);
    const hasPitch = (reader.readUint32() & 0x8) !== 0;
    reader.seek(20);
    const pitch = hasPitch ? reader.readUint32() : width * 2;
    if (pitch < width * 2 || pixels.length < pitch * (height - 1) + width * 2) throw Error("Invalid RGB565 surface");
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const src = y * pitch + 2 * x;
        const dst = 4 * (y * width + x);
        rgba.set(decodeRgb565(pixels[src] | pixels[src + 1] << 8), dst);
        rgba[dst + 3] = 255;
      }
    }
    return { width, height, mipMapCount, format: "RGB565", rgba };
  }

  if ((pfFlags & DDPF_RGB) && rgbBitCount === 24 && rBitMask === 0xff0000) {
    reader.seek(8);
    const hasPitch = (reader.readUint32() & 0x8) !== 0;
    reader.seek(20);
    const pitch = hasPitch ? reader.readUint32() : width * 3;
    if (pitch < width * 3 || pixels.length < pitch * (height - 1) + width * 3) throw Error("Invalid BGR8 surface");
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x), src = y * pitch + 3 * x;
        rgba[i] = pixels[src + 2];
        rgba[i + 1] = pixels[src + 1];
        rgba[i + 2] = pixels[src];
        rgba[i + 3] = 255;
      }
    }
    return { width, height, mipMapCount, format: "BGR8", rgba };
  }

  if ((pfFlags & DDPF_LUMINANCE) && rgbBitCount === 8 && rBitMask === 0xff) {
    reader.seek(8);
    const hasPitch = (reader.readUint32() & 0x8) !== 0;
    reader.seek(20);
    const pitch = hasPitch ? reader.readUint32() : width;
    if (pitch < width || pixels.length < pitch * (height - 1) + width) throw Error("Invalid L8 surface");
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x);
        rgba[i] = rgba[i + 1] = rgba[i + 2] = pixels[y * pitch + x];
        rgba[i + 3] = 255;
      }
    }
    return { width, height, mipMapCount, format: "L8", rgba };
  }

  if ((pfFlags & DDPF_RGB) && rgbBitCount === 32) {
    const hasAlpha = aBitMask !== 0;
    if (rBitMask === 0x00ff0000) {
      return {
        width,
        height,
        mipMapCount,
        format: "BGRA8",
        rgba: decodeUncompressed32(pixels, width, height, true, hasAlpha),
      };
    }
    if (rBitMask === 0x000000ff) {
      return {
        width,
        height,
        mipMapCount,
        format: "RGBA8",
        rgba: decodeUncompressed32(pixels, width, height, false, hasAlpha),
      };
    }
  }

  throw new Error(
    `Unsupported DDS pixel format (flags=0x${pfFlags.toString(16)}, bpp=${rgbBitCount}, rMask=0x${rBitMask.toString(16)})`
  );
}
