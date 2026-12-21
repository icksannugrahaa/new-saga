// Rebuild the small, synchronous module used by both stepWorld runtimes.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const tmp = mkdtempSync(join(tmpdir(), "san-saga-wasm-"));
const client = "src/src/LSClient";
const zig = process.env.ZIG ?? (existsSync(".turbo/ziglang/zig") ? ".turbo/ziglang/zig" : "zig");
const output = "packages/shared/src/sim/wasm/origin.generated.ts";
const source = "packages/shared/native/origin.cpp";

// Inclusive LSClient source lines. Only the selected gameplay code enters the build.
// Frame numbers replace wall time. Gauge arithmetic uses the same precision as saved snapshots.
const parts = [
  ["ioItem", "gauge", 667, 751],
  ["ioWeapon", "chargeDamage", 1221, 1221],
  ["ioWeapon", "finalDamage", 1241, 1241],
  ["PlayEntityHelpStruct.h", "reflect", 541, 547],
  ["ioLaserItem", "laserRecharge", 2236, 2237],
  ["ioLaserItem", "laserSpend", 2353, 2360],
  ["ioRestorationGaugeBuff", "lowest", 295, 303],
  ["VeryOftenUseDefine.h", "compare", 9, 9],
  ["ioBaseChar", "reserve", 17998, 18001],
  ["ioBaseChar", "hp", 21394, 21394],
  ["ioBaseChar", "jump", 9553, 9574],
  ["ioBaseChar", "guard", 19251, 19251],
  ["ioBaseChar", "hitstop", 33481, 33489],
  ["ioBaseChar", "slide", 21153, 21197],
  ["ioBaseChar", "stick", 23034, 23071],
  ["ioBaseChar", "flame", 23085, 23091],
  ["ioBaseCharApplyWoundedNew", "wound", 1308, 1359],
  ["ioBaseCharApplyWoundedNew", "decay", 184, 187],
];
const clientPath = file => client + "/" + file + (file.endsWith(".h") ? "" : ".cpp");
const files = [...new Set(parts.map(([file]) => clientPath(file)))];
try {
  let root = "origin/extracted";
  if (!files.every(file => existsSync(join(root, file)))) {
    root = tmp;
    execFileSync("bsdtar", ["-xf", "origin/LS.rar", "-C", tmp, ...files]);
  }

  const hash = createHash("sha256");
  const lines = new Map();
  for (const path of files) {
    const bytes = readFileSync(join(root, path));
    const encoding = bytes.readUInt16LE() === 0xfeff ? "utf-16le" : "euc-kr";
    lines.set(path, new TextDecoder(encoding).decode(bytes).split(/\r?\n/));
  }
  for (const [file, name, start, end] of parts) {
    const path = clientPath(file);
    let body = lines.get(path).slice(start - 1, end).join("\n") + "\n";
    hash.update(body);
    if (["gauge", "lowest", "reflect"].includes(name)) body = body.replace(/\bfloat\b/g, "double");
    writeFileSync(join(tmp, name + ".inc"), '#line ' + start + ' "' + path + '"\n' + body);
  }
  const digest = hash.digest("hex");
  if (digest !== "400a249bf0873dd5f92bb9923713943c9c661e35e1bd642375d62b5259bb408d") {
    throw Error("LSClient excerpts changed. Review the selected ranges before rebuilding. Digest " + digest);
  }

  const object = join(tmp, "origin.o");
  const binary = join(tmp, "origin.wasm");
  const run = args => execFileSync(zig, args, { stdio: "inherit" });
  run(["c++", "-target", "wasm32-freestanding", "-std=c++17", "-Oz", "-fno-exceptions",
    "-fno-rtti", "-fno-stack-protector", "-ffp-contract=off", "-I", tmp, "-c", source, "-o", object]);
  run(["wasm-ld", "--no-entry", "--strip-all", "--export-memory", "--stack-first",
    "-z", "stack-size=8192", object, "-o", binary]);
  const bytes = readFileSync(binary);
  const module = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(module).length) throw Error("Unexpected host imports");
  const rows = bytes.toString("hex").match(/.{1,64}/g).map(row =>
    "  " + row.match(/../g).map(pair => parseInt(pair, 16)).join(", ") + ",");
  // Numeric ABI only. Generate parameter names from the restricted EXPORT declarations
  // and check arity against the compiled module before writing the shared bindings.
  const adapter = createHash("sha256");
  const instance = new WebAssembly.Instance(module);
  const signatures = [];
  for (const path of [source, "packages/shared/native/gameplay.hpp", "packages/shared/native/geometry.hpp", "packages/shared/native/movement.hpp"]) {
    const cpp = readFileSync(path, "utf8");
    adapter.update(cpp);
    const declaration = /^EXPORT\((\w+)\)\s+([\w* ]+?)\s+\1\(([^)]*)\)/gm;
    for (const [, name, result, params] of cpp.matchAll(declaration)) {
      const args = params ? params.split(",").map(param => {
        const match = param.trim().match(/^(?:bool|int|unsigned|DWORD|double|float)\s+(\w+)$/);
        if (!match) throw Error("Unsupported parameter in " + name + ": " + param);
        return match[1] + ": number";
      }) : [];
      if (instance.exports[name]?.length !== args.length) throw Error("Unexpected signature for " + name);
      signatures.push("  " + name + "(" + args.join(", ") + "): " + (result === "void" ? "void" : "number") + ";");
    }
  }
  if (signatures.length !== Object.keys(instance.exports).length - 1) throw Error("Missing WASM binding");
  const generated = [
    "// Generated by pnpm build:wasm from LSClient and packages/shared/native/origin.cpp.",
    "// LSClient excerpts SHA256 " + digest,
    "// Adapter SHA256 " + adapter.digest("hex"),
    "export interface OriginExports {", "  readonly memory: { readonly buffer: ArrayBuffer };",
    ...signatures, "}", "",
    "export const originBytes = new Uint8Array([", ...rows, "]);", "",
  ].join("\n");
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== generated) throw Error("Stale WASM. Run pnpm build:wasm");
  } else {
    writeFileSync(output, generated);
  }
  console.log("LSClient WASM", bytes.length, "bytes", WebAssembly.Module.exports(module).map(e => e.name));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
