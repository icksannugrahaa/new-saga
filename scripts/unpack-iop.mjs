#!/usr/bin/env node
/**
 * Zero-dependency CLI unpacker for Lost Saga ioPac (.iop) archives.
 *
 * Lost Saga uses a modified ZipArchive layout where:
 *  - Central Directory header fields have nameLen (+4), extraLen (+6),
 *    flags (+8), method (+10), crc32 (+16), compSize (+20), uncompSize (+24),
 *    commentLen (+32), localOff (+42), and filename starting at +46.
 *  - Local File Header has nameLen (+4) and extraLen (+6); data starts at
 *    localOff + 30 + nameLen + extraLen.
 *  - Encrypted entries (flags & 1) use standard PKZIP ZipCrypto with a
 *    12-byte encryption header before the deflate/stored payload.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LFH = 0x04034b50;

const DEFAULT_PASSWORDS = [
  "iosuccess#@",
  "eE39DkE!%E0",
  "Efedf12-Asv",
  "T*$f40FRjfoe*(fl304d",
];

// Precompute standard CRC32 table for PKZIP ZipCrypto.
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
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

  for (let i = 0; i < password.length; i++) {
    update(password.charCodeAt(i) & 0xff);
  }

  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const temp = (k2 | 2) & 0xffff;
    const keyByte = (Math.imul(temp, temp ^ 1) >>> 8) & 0xff;
    const plain = buf[i] ^ keyByte;
    out[i] = plain;
    update(plain);
  }
  return out;
}

function parseCentralDirectory(fd) {
  const st = fs.fstatSync(fd);
  if (st.size < 22) {
    throw new Error(`Archive too small (${st.size} bytes)`);
  }

  const eocd = Buffer.allocUnsafe(22);
  fs.readSync(fd, eocd, 0, 22, st.size - 22);
  const eocdSig = eocd.readUInt32LE(0);
  if (eocdSig !== SIG_EOCD) {
    throw new Error(`Invalid EOCD signature: 0x${eocdSig.toString(16)}`);
  }

  const totalEntries = eocd.readUInt16LE(10);
  const cdSize = eocd.readUInt32LE(12);
  const cdOff = eocd.readUInt32LE(16);

  const cd = Buffer.allocUnsafe(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOff);

  const entries = [];
  let pos = 0;
  for (let i = 0; i < totalEntries && pos + 46 <= cdSize; i++) {
    const sig = cd.readUInt32LE(pos);
    if (sig !== SIG_CD) {
      throw new Error(
        `Invalid CD signature at offset ${pos} (entry ${i}/${totalEntries}): 0x${sig.toString(16)}`
      );
    }

    const nameLen = cd.readUInt16LE(pos + 4);
    const extraLen = cd.readUInt16LE(pos + 6);
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    const crc32 = cd.readUInt32LE(pos + 16);
    const compSize = cd.readUInt32LE(pos + 20);
    const uncompSize = cd.readUInt32LE(pos + 24);
    const commentLen = cd.readUInt16LE(pos + 32);
    const localOff = cd.readUInt32LE(pos + 42);
    const name = cd.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

    entries.push({
      name,
      flags,
      method,
      crc32,
      compSize,
      uncompSize,
      localOff,
    });

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function decompressEntry(payload, entry) {
  if (entry.method === 8) {
    return zlib.inflateRawSync(payload);
  }
  if (entry.method === 0) {
    return payload;
  }
  throw new Error(
    `Unsupported compression method ${entry.method} for ${entry.name}`
  );
}

function extractEntryData(fd, entry, passwordCandidates, cachedPasswordRef) {
  const lfh = Buffer.allocUnsafe(30);
  fs.readSync(fd, lfh, 0, 30, entry.localOff);
  const lfhSig = lfh.readUInt32LE(0);
  if (lfhSig !== SIG_LFH) {
    throw new Error(
      `Invalid local file header signature for ${entry.name}: 0x${lfhSig.toString(16)}`
    );
  }

  const lfhNameLen = lfh.readUInt16LE(4);
  const lfhExtraLen = lfh.readUInt16LE(6);
  const dataOff = entry.localOff + 30 + lfhNameLen + lfhExtraLen;

  const raw = Buffer.allocUnsafe(entry.compSize);
  fs.readSync(fd, raw, 0, entry.compSize, dataOff);

  const encrypted = (entry.flags & 1) !== 0;
  if (!encrypted) {
    return decompressEntry(raw, entry);
  }

  const tried = new Set();
  const candidates = [];
  if (cachedPasswordRef.value !== null) {
    candidates.push(cachedPasswordRef.value);
    tried.add(cachedPasswordRef.value);
  }
  for (const pw of passwordCandidates) {
    if (!tried.has(pw)) {
      candidates.push(pw);
      tried.add(pw);
    }
  }

  let lastErr = null;
  for (const pw of candidates) {
    try {
      const dec = zipCryptoDecrypt(raw, pw);
      const data = decompressEntry(dec.subarray(12), entry);
      if (data.length !== entry.uncompSize && entry.uncompSize > 0) {
        throw new Error(
          `Size mismatch: got ${data.length}, expected ${entry.uncompSize}`
        );
      }
      cachedPasswordRef.value = pw;
      return data;
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `Failed to decrypt/decompress ${entry.name}: ${lastErr ? lastErr.message : "no matching password"}`
  );
}

function safeOutputPath(outRoot, entryName) {
  const normalized = entryName.replace(/\\/g, "/").replace(/^\/+/, "");
  const resolvedRoot = path.resolve(outRoot);
  const target = path.resolve(resolvedRoot, normalized);
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Unsafe archive path blocked: ${entryName}`);
  }
  return target;
}

function parseArgs(argv) {
  const opts = {
    mode: null,
    iopPath: null,
    outDir: null,
    filter: null,
    limit: Infinity,
    password: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list") {
      opts.mode = "list";
      opts.iopPath = argv[++i];
    } else if (arg === "--extract") {
      opts.mode = "extract";
      opts.iopPath = argv[++i];
    } else if (arg === "--out") {
      opts.outDir = argv[++i];
    } else if (arg === "--filter") {
      opts.filter = new RegExp(argv[++i], "i");
    } else if (arg === "--limit") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Invalid --limit value`);
      }
      opts.limit = n;
    } else if (arg === "--password") {
      opts.password = argv[++i];
    } else if (arg === "--help" || arg === "-h") {
      opts.mode = "help";
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function printUsage() {
  console.log(`Usage:
  node scripts/unpack-iop.mjs --list <iopPath> [--filter <regex>] [--limit <n>]
  node scripts/unpack-iop.mjs --extract <iopPath> --out <dir> [--filter <regex>] [--limit <n>] [--password <pw>]`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.mode === "help" || !opts.mode || !opts.iopPath) {
    printUsage();
    process.exit(opts.mode === "help" ? 0 : 1);
  }
  if (opts.mode === "extract" && !opts.outDir) {
    console.error("Error: --extract requires --out <dir>");
    process.exit(1);
  }

  const fd = fs.openSync(opts.iopPath, "r");
  try {
    const entries = parseCentralDirectory(fd);
    const matching = entries.filter((e) => {
      if (e.name.endsWith("/")) return false;
      return opts.filter ? opts.filter.test(e.name) : true;
    });

    const selected = matching.slice(0, opts.limit);

    if (opts.mode === "list") {
      for (const e of selected) {
        console.log(`${e.uncompSize}\t${e.name}`);
      }
      console.error(
        `# Listed ${selected.length} / ${matching.length} matching (${entries.length} total entries)`
      );
      return;
    }

    const passwordCandidates =
      opts.password !== null ? [opts.password] : DEFAULT_PASSWORDS;
    const cachedPasswordRef = { value: null };
    let extractedCount = 0;

    for (const entry of selected) {
      const data = extractEntryData(
        fd,
        entry,
        passwordCandidates,
        cachedPasswordRef
      );
      const outPath = safeOutputPath(opts.outDir, entry.name);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, data);
      extractedCount++;
      console.log(`Extracted (${data.length} bytes): ${entry.name}`);
    }

    console.error(
      `# Extracted ${extractedCount} file(s) to ${opts.outDir}` +
        (cachedPasswordRef.value ? ` (password matched)` : "")
    );
  } finally {
    fs.closeSync(fd);
  }
}

main();
