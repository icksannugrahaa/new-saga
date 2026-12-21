#!/usr/bin/env node
/**
 * Zero-dependency extractor that pulls a Lost Saga map bundle
 * (`.msh`, `.txt` material script, optional `.cms` collision mesh, and referenced `.dds` textures)
 * from `Shipping/map.iop` into gitignored `apps/web/public/assets/origin/maps/<mapName>/`.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const DEFAULT_MAP_IOP = "origin/extracted/src/src/io3DEngine/Shipping/map.iop";
const OUT_BASE = "apps/web/public/assets/origin/maps";
const DEFAULT_PASSWORDS = [
  "iosuccess#@",
  "eE39DkE!%E0",
  "Efedf12-Asv",
  "T*$f40FRjfoe*(fl304d",
];

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LFH = 0x04034b50;

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32Byte(crc, b) {
  return ((crc >>> 8) ^ CRC_TABLE[(crc ^ b) & 0xff]) >>> 0;
}

function zipCryptoDecrypt(buf, password) {
  let k0 = 0x12345678;
  let k1 = 0x23456789;
  let k2 = 0x34567890;
  const update = (b) => {
    k0 = crc32Byte(k0, b);
    k1 = (Math.imul((k1 + (k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k2 = crc32Byte(k2, k1 >>> 24);
  };
  for (let i = 0; i < password.length; i++) update(password.charCodeAt(i) & 0xff);
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const t = (k2 | 2) & 0xffff;
    const p = buf[i] ^ ((Math.imul(t, t ^ 1) >>> 8) & 0xff);
    out[i] = p;
    update(p);
  }
  return out;
}

function loadIndex(fd) {
  const st = fs.fstatSync(fd);
  const eocd = Buffer.allocUnsafe(22);
  fs.readSync(fd, eocd, 0, 22, st.size - 22);
  if (eocd.readUInt32LE(0) !== SIG_EOCD) {
    throw new Error("Invalid EOCD signature");
  }
  const total = eocd.readUInt16LE(10);
  const cdSize = eocd.readUInt32LE(12);
  const cdOff = eocd.readUInt32LE(16);
  const cd = Buffer.allocUnsafe(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOff);

  const byLowerPath = new Map();
  const byLowerBase = new Map();
  let pos = 0;
  for (let i = 0; i < total && pos + 46 <= cdSize; i++) {
    if (cd.readUInt32LE(pos) !== SIG_CD) break;
    const nameLen = cd.readUInt16LE(pos + 4);
    const extraLen = cd.readUInt16LE(pos + 6);
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    const compSize = cd.readUInt32LE(pos + 20);
    const uncompSize = cd.readUInt32LE(pos + 24);
    const commentLen = cd.readUInt16LE(pos + 32);
    const localOff = cd.readUInt32LE(pos + 42);
    const name = cd.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;

    const entry = { name, flags, method, compSize, uncompSize, localOff };
    const lower = name.toLowerCase();
    byLowerPath.set(lower, entry);
    const base = path.posix.basename(lower);
    if (!byLowerBase.has(base)) byLowerBase.set(base, entry);
  }
  return { byLowerPath, byLowerBase };
}

function readEntry(fd, entry, pwRef) {
  const lfh = Buffer.allocUnsafe(30);
  fs.readSync(fd, lfh, 0, 30, entry.localOff);
  if (lfh.readUInt32LE(0) !== SIG_LFH) {
    throw new Error(`Bad LFH for ${entry.name}`);
  }
  const dataOff =
    entry.localOff + 30 + lfh.readUInt16LE(4) + lfh.readUInt16LE(6);
  const raw = Buffer.allocUnsafe(entry.compSize);
  fs.readSync(fd, raw, 0, entry.compSize, dataOff);

  const decryptAndInflate = (pw) => {
    const payload =
      entry.flags & 1 ? zipCryptoDecrypt(raw, pw).subarray(12) : raw;
    return entry.method === 8 ? zlib.inflateRawSync(payload) : payload;
  };

  if (pwRef.value !== null || !(entry.flags & 1)) {
    return decryptAndInflate(pwRef.value ?? "");
  }

  for (const pw of DEFAULT_PASSWORDS) {
    try {
      const data = decryptAndInflate(pw);
      pwRef.value = pw;
      return data;
    } catch {
      // try next password
    }
  }
  throw new Error(`Unable to decrypt ${entry.name}`);
}

function extractReferencedTextures(matText) {
  const names = new Set();
  const re = /^\s*texture\s+([^\s/\\;]+)/gim;
  let m;
  while ((m = re.exec(matText)) !== null) {
    names.add(m[1].trim());
  }
  return Array.from(names);
}

/**
 * Computes the playable center fighting floor elevation (`floorYCm`) and center
 * (`floorCenterCm: [cx, cz]`) from a `.cms` collision mesh (`CMS\0` v5000).
 */
function computeCmsFloorInfo(cmsBuf) {
  if (!cmsBuf || cmsBuf.length < 16) {
    return { floorYCm: 0, floorCenterCm: [0, 0] };
  }
  if (cmsBuf.subarray(0, 4).toString("ascii") !== "CMS\0") {
    return { floorYCm: 0, floorCenterCm: [0, 0] };
  }
  const vertexCount = cmsBuf.readInt32LE(8);
  const vOff = 12;
  const fOff = vOff + vertexCount * 12;
  if (vertexCount <= 0 || fOff + 4 > cmsBuf.length) {
    return { floorYCm: 0, floorCenterCm: [0, 0] };
  }
  const faceCount = cmsBuf.readInt32LE(fOff);
  const iOff = fOff + 4;
  if (faceCount <= 0 || iOff + faceCount * 6 > cmsBuf.length) {
    return { floorYCm: 0, floorCenterCm: [0, 0] };
  }

  const getV = (idx) => {
    const o = vOff + idx * 12;
    return [
      cmsBuf.readFloatLE(o),
      cmsBuf.readFloatLE(o + 4),
      cmsBuf.readFloatLE(o + 8),
    ];
  };

  const centerFloorYs = [];
  for (let f = 0; f < faceCount; f++) {
    const i0 = cmsBuf.readUInt16LE(iOff + f * 6);
    const i1 = cmsBuf.readUInt16LE(iOff + f * 6 + 2);
    const i2 = cmsBuf.readUInt16LE(iOff + f * 6 + 4);
    if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount) continue;
    const a = getV(i0);
    const b = getV(i1);
    const c = getV(i2);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-3 || Math.abs(ny / len) <= 0.85) continue;
    const mx = (a[0] + b[0] + c[0]) / 3;
    const my = (a[1] + b[1] + c[1]) / 3;
    const mz = (a[2] + b[2] + c[2]) / 3;
    if (Math.hypot(mx, mz) < 600) {
      centerFloorYs.push(Math.round(my));
    }
  }

  if (centerFloorYs.length === 0) {
    return { floorYCm: 0, floorCenterCm: [0, 0] };
  }
  const floorYCm = Math.max(...centerFloorYs);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let f = 0; f < faceCount; f++) {
    const i0 = cmsBuf.readUInt16LE(iOff + f * 6);
    const i1 = cmsBuf.readUInt16LE(iOff + f * 6 + 2);
    const i2 = cmsBuf.readUInt16LE(iOff + f * 6 + 4);
    if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount) continue;
    const a = getV(i0);
    const b = getV(i1);
    const c = getV(i2);
    const my = (a[1] + b[1] + c[1]) / 3;
    if (Math.abs(my - floorYCm) < 50) {
      for (const p of [a, b, c]) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[2] < minZ) minZ = p[2];
        if (p[2] > maxZ) maxZ = p[2];
      }
    }
  }

  const cx = Number.isFinite(minX) ? Math.round((minX + maxX) * 0.5) : 0;
  const cz = Number.isFinite(minZ) ? Math.round((minZ + maxZ) * 0.5) : 0;
  return { floorYCm, floorCenterCm: [cx, cz] };
}

function main() {
  const args = process.argv.slice(2);
  let iopPath = DEFAULT_MAP_IOP;
  const mapNames = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--iop") {
      iopPath = args[++i];
    } else if (!args[i].startsWith("--")) {
      mapNames.push(args[i]);
    }
  }
  if (mapNames.length === 0) {
    console.log(
      "Usage: node scripts/extract-origin-map.mjs [--iop <map.iop>] <mapName...>"
    );
    process.exit(1);
  }

  const fd = fs.openSync(iopPath, "r");
  try {
    const { byLowerPath, byLowerBase } = loadIndex(fd);
    const pwRef = { value: null };

    for (const mapName of mapNames) {
      const lower = mapName.toLowerCase();
      const mshEntry = byLowerPath.get(`resource/mesh/${lower}.msh`);
      const matEntry = byLowerPath.get(`resource/material/${lower}.txt`);
      const cmsEntry =
        byLowerPath.get(`resource/mesh/${lower}_c.cms`) ??
        byLowerPath.get(`resource/mesh/${lower}.cms`);

      if (!mshEntry || !matEntry) {
        console.error(
          `Skipping "${mapName}": missing .msh (${!!mshEntry}) or .txt (${!!matEntry})`
        );
        continue;
      }

      const outDir = path.join(OUT_BASE, mapName);
      const texDir = path.join(outDir, "textures");
      fs.mkdirSync(texDir, { recursive: true });

      const mshBuf = readEntry(fd, mshEntry, pwRef);
      const matBuf = readEntry(fd, matEntry, pwRef);
      fs.writeFileSync(path.join(outDir, `${mapName}.msh`), mshBuf);
      fs.writeFileSync(path.join(outDir, `${mapName}.txt`), matBuf);

      let collisionFile = null;
      let floorInfo = { floorYCm: 0, floorCenterCm: [0, 0] };
      if (cmsEntry) {
        const cmsBuf = readEntry(fd, cmsEntry, pwRef);
        collisionFile = `${mapName}.cms`;
        fs.writeFileSync(path.join(outDir, collisionFile), cmsBuf);
        floorInfo = computeCmsFloorInfo(cmsBuf);
      }

      const matText = matBuf.toString("latin1");
      const texNames = extractReferencedTextures(matText);
      const extractedTextures = [];
      const missingTextures = [];

      for (const texName of texNames) {
        const texLower = texName.toLowerCase();
        const texEntry =
          byLowerPath.get(`resource/texture/${texLower}`) ??
          byLowerPath.get(`resource/mesh/${texLower}`) ??
          byLowerBase.get(texLower);
        if (!texEntry) {
          missingTextures.push(texName);
          continue;
        }
        const texBuf = readEntry(fd, texEntry, pwRef);
        fs.writeFileSync(path.join(texDir, texName), texBuf);
        extractedTextures.push(texName);
      }

      const manifest = {
        name: mapName,
        meshFile: `${mapName}.msh`,
        materialFile: `${mapName}.txt`,
        collisionFile,
        floorYCm: floorInfo.floorYCm,
        floorCenterCm: floorInfo.floorCenterCm,
        textures: extractedTextures,
        missingTextures,
      };
      fs.writeFileSync(
        path.join(outDir, "manifest.json"),
        JSON.stringify(manifest, null, 2)
      );

      console.log(
        `Extracted map "${mapName}" -> ${outDir} (msh=${mshBuf.length}B, cms=${collisionFile ? "yes" : "no"}, floorY=${floorInfo.floorYCm}cm, center=[${floorInfo.floorCenterCm[0]},${floorInfo.floorCenterCm[1]}], textures=${extractedTextures.length}/${texNames.length})`
      );
      if (missingTextures.length > 0) {
        console.warn(`  Missing textures:`, missingTextures);
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

main();
