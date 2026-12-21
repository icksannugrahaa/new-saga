import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { taekwonGear } from "../src/game/taekwonGear.ts";
import { vikingGear } from "../src/game/vikingGear.ts";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// Polyfill FileReader for Three.js GLTFExporter binary mode in Node.js
if (typeof globalThis.FileReader === "undefined") {
  globalThis.FileReader = class {
    result = null;
    onloadend = null;
    onerror = null;
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString("base64");
          this.result = `data:${blob.type || "application/octet-stream"};base64,${b64}`;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
  };
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "..", "public", "assets", "models");
mkdirSync(OUT_DIR, { recursive: true });

// ── Keyframe Helpers ──────────────────────────────────────────────────────
function qTrack(jointName, times, eulersDeg) {
  const values = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "XYZ");
  for (const [rx, ry, rz] of eulersDeg) {
    e.set(
      THREE.MathUtils.degToRad(rx),
      THREE.MathUtils.degToRad(ry),
      THREE.MathUtils.degToRad(rz),
      "XYZ"
    );
    q.setFromEuler(e).normalize();
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${jointName}.quaternion`, times, values);
}

function pTrack(jointName, times, positions) {
  const values = [];
  for (const [x, y, z] of positions) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${jointName}.position`, times, values);
}

function sTrack(jointName, times, scales) {
  const values = [];
  for (const [x, y, z] of scales) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${jointName}.scale`, times, values);
}

function makeClip(name, duration, tracks) {
  return new THREE.AnimationClip(name, duration, tracks);
}

// ── Rig Builder ───────────────────────────────────────────────────────────
function createMat(color, roughness = 0.38, metalness = 0.35, emissive = null, emissiveIntensity = 0) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive: emissive !== null ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    emissiveIntensity,
  });
}

function addMesh(parent, geom, mat, pos = [0, 0, 0], rot = [0, 0, 0], name = "") {
  const m = new THREE.Mesh(geom, mat);
  if (name) m.name = name;
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

function buildHeroRig(heroId) {
  const isKnight = heroId === "iron_knight";
  const isRanger = heroId === "shadow_ranger";
  const isHeavy = heroId === "titan_heavy";
  const isMage = heroId === "fire_mage";
  const isNinja = heroId === "kage_ninja";
  const isTaekwon = heroId === "taekwon";
  const isViking = heroId === "viking";
  const isBoxer = heroId === "wild_boxer";

  // Lost Saga ~1:3.5 chibi/SD anime proportions: compact body, shorter punchy legs, larger expressive head
  const scaleW = isHeavy ? 1.24 : isBoxer ? 1.06 : isRanger || isNinja ? 0.9 : 1.0;
  const scaleH = isHeavy ? 1.04 : isRanger || isNinja ? 0.94 : isMage ? 0.96 : 0.98;
  const hipY = 0.72 * scaleH;

  const root = new THREE.Group();
  root.name = "Root";

  const hips = new THREE.Group();
  hips.name = "Hips";
  hips.position.set(0, hipY, 0);
  root.add(hips);

  const spine = new THREE.Group();
  spine.name = "Spine";
  spine.position.set(0, 0.11 * scaleH, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.name = "Chest";
  chest.position.set(0, 0.2 * scaleH, 0);
  spine.add(chest);

  const head = new THREE.Group();
  head.name = "Head";
  head.position.set(0, 0.28 * scaleH, 0);
  chest.add(head);

  const backAccent = new THREE.Group();
  backAccent.name = "BackAccent";
  backAccent.position.set(0, 0.16 * scaleH, -0.22 * scaleW);
  chest.add(backAccent);

  const shoulderL = new THREE.Group();
  shoulderL.name = "ShoulderL";
  shoulderL.position.set(-0.34 * scaleW, 0.17 * scaleH, 0);
  chest.add(shoulderL);

  const armL = new THREE.Group();
  armL.name = "ArmL";
  armL.position.set(-0.07 * scaleW, -0.02, 0);
  shoulderL.add(armL);

  const forearmL = new THREE.Group();
  forearmL.name = "ForearmL";
  forearmL.position.set(0, -0.24 * scaleH, 0);
  armL.add(forearmL);

  const shoulderR = new THREE.Group();
  shoulderR.name = "ShoulderR";
  shoulderR.position.set(0.34 * scaleW, 0.17 * scaleH, 0);
  chest.add(shoulderR);

  const armR = new THREE.Group();
  armR.name = "ArmR";
  armR.position.set(0.07 * scaleW, -0.02, 0);
  shoulderR.add(armR);

  const forearmR = new THREE.Group();
  forearmR.name = "ForearmR";
  forearmR.position.set(0, -0.24 * scaleH, 0);
  armR.add(forearmR);

  const weaponMount = new THREE.Group();
  weaponMount.name = "WeaponMount";
  weaponMount.position.set(0, -0.22 * scaleH, 0.12);
  forearmR.add(weaponMount);

  const thighL = new THREE.Group();
  thighL.name = "ThighL";
  thighL.position.set(-0.16 * scaleW, -0.05, 0);
  hips.add(thighL);

  const shinL = new THREE.Group();
  shinL.name = "ShinL";
  shinL.position.set(0, -0.3 * scaleH, 0);
  thighL.add(shinL);

  const footL = new THREE.Group();
  footL.name = "FootL";
  footL.position.set(0, -0.3 * scaleH, 0.04);
  shinL.add(footL);

  const thighR = new THREE.Group();
  thighR.name = "ThighR";
  thighR.position.set(0.16 * scaleW, -0.05, 0);
  hips.add(thighR);

  const shinR = new THREE.Group();
  shinR.name = "ShinR";
  shinR.position.set(0, -0.3 * scaleH, 0);
  thighR.add(shinR);

  const footR = new THREE.Group();
  footR.name = "FootR";
  footR.position.set(0, -0.3 * scaleH, 0.04);
  shinR.add(footR);

  // Materials per hero
  const primaryMat = isKnight
    ? createMat(0x2563eb, 0.3, 0.65)
    : isRanger
      ? createMat(0x059669, 0.55, 0.2)
      : isMage
        ? createMat(0xdc2626, 0.48, 0.25)
        : isNinja
          ? createMat(0x7e22ce, 0.52, 0.22)
          : isBoxer
            ? createMat(0xb91c1c, 0.42, 0.32)
            : createMat(isTaekwon ? 0xa51422 : isViking ? 0x16685c : 0xea580c, 0.34, 0.6);

  const secondaryMat = isKnight
    ? createMat(0xe0f2fe, 0.25, 0.7)
    : isRanger
      ? createMat(0x1f2937, 0.65, 0.18)
      : isMage
        ? createMat(0xfef08a, 0.35, 0.3)
        : isNinja
          ? createMat(0x1e1b4b, 0.62, 0.22)
          : isBoxer
            ? createMat(0xfde047, 0.3, 0.5)
            : createMat(isTaekwon ? 0x201923 : isViking ? 0xb9cbd0 : 0x451a03, 0.45, 0.55);

  const darkMat = createMat(0x0f172a, 0.7, 0.25);

  const glowColor = isKnight
    ? 0x38bdf8
    : isRanger
      ? 0x34d399
      : isMage
        ? 0xf97316
        : isNinja
          ? 0xc084fc
          : isBoxer
            ? 0xfacc15
            : 0xfbbf24;
  const glowMat = createMat(glowColor, 0.2, 0.3, glowColor, 1.5);

  // ── Shared BaseBody (always visible even when all 4 gear slots drop!) ───
  const skinMat = createMat(0xf1d2b6, 0.65, 0.05);
  const underSuitMat = createMat(0x1e293b, 0.72, 0.2);
  const eyeDarkMat = createMat(0x0f172a, 0.2, 0.1);
  const eyeWhiteMat = createMat(0xffffff, 0.15, 0.05, 0xffffff, 0.4);

  // Pelvis / Belt base
  addMesh(hips, new THREE.BoxGeometry(0.4 * scaleW, 0.14, 0.27 * scaleW), underSuitMat, [0, 0.02, 0]);
  // Waist / Spine base
  addMesh(spine, new THREE.BoxGeometry(0.35 * scaleW, 0.2 * scaleH, 0.24 * scaleW), underSuitMat, [0, 0.04, 0]);
  // Base torso under-suit (compact SD torso)
  addMesh(
    chest,
    new THREE.BoxGeometry(0.48 * scaleW, 0.28 * scaleH, 0.29 * scaleW),
    underSuitMat,
    [0, 0.07 * scaleH, 0],
    [0, 0, 0],
    "BaseBody_Chest"
  );
  // Base neck
  addMesh(chest, new THREE.CylinderGeometry(0.1 * scaleW, 0.12 * scaleW, 0.1, 10), skinMat, [0, 0.24 * scaleH, 0]);

  // Chibi SD Head (larger expressive anime head facing +Z, always visible when helm drops)
  addMesh(head, new THREE.BoxGeometry(0.4, 0.38, 0.38), skinMat, [0, 0.2, 0], [0, 0, 0], "BaseBody_Head");
  // Dual expressive anime eyes + white sparkle highlights + brow ridge
  for (const sx of [-0.095, 0.095]) {
    addMesh(head, new THREE.BoxGeometry(0.085, 0.1, 0.03), eyeDarkMat, [sx, 0.19, 0.185]);
    addMesh(head, new THREE.BoxGeometry(0.035, 0.04, 0.035), eyeWhiteMat, [sx - 0.015, 0.215, 0.192]);
    addMesh(head, new THREE.BoxGeometry(0.1, 0.025, 0.035), darkMat, [sx, 0.265, 0.188]);
  }
  // Layered spiky chibi hair on BaseBody
  addMesh(head, new THREE.BoxGeometry(0.43, 0.13, 0.41), darkMat, [0, 0.35, -0.01]);
  addMesh(head, new THREE.ConeGeometry(0.11, 0.22, 4), darkMat, [-0.14, 0.43, 0.02], [0.25, 0, 0.45]);
  addMesh(head, new THREE.ConeGeometry(0.12, 0.24, 4), darkMat, [0.0, 0.45, -0.02], [-0.2, 0.2, 0.0]);
  addMesh(head, new THREE.ConeGeometry(0.11, 0.22, 4), darkMat, [0.14, 0.43, 0.02], [0.25, 0, -0.45]);

  // Base limbs & oversized SD boots
  for (const [thigh, shin, foot] of [
    [thighL, shinL, footL],
    [thighR, shinR, footR],
  ]) {
    addMesh(thigh, new THREE.BoxGeometry(0.17 * scaleW, 0.29 * scaleH, 0.18 * scaleW), underSuitMat, [0, -0.15 * scaleH, 0]);
    addMesh(shin, new THREE.BoxGeometry(0.16 * scaleW, 0.29 * scaleH, 0.17 * scaleW), underSuitMat, [0, -0.15 * scaleH, 0]);
    addMesh(foot, new THREE.BoxGeometry(0.2 * scaleW, 0.13, 0.32 * scaleW), darkMat, [0, -0.04, 0.06]);
  }
  for (const [arm, forearm] of [
    [armL, forearmL],
    [armR, forearmR],
  ]) {
    addMesh(arm, new THREE.BoxGeometry(0.13 * scaleW, 0.23 * scaleH, 0.14 * scaleW), underSuitMat, [0, -0.12 * scaleH, 0]);
    addMesh(forearm, new THREE.BoxGeometry(0.15 * scaleW, 0.22 * scaleH, 0.16 * scaleW), underSuitMat, [0, -0.11 * scaleH, 0]);
    addMesh(forearm, new THREE.BoxGeometry(0.14 * scaleW, 0.1, 0.15 * scaleW), skinMat, [0, -0.22 * scaleH, 0]);
  }

  // ── Modular Gear Slot Groups (hidden/swapped individually on Gear Drop!) ─
  const gearHelm = new THREE.Group();
  gearHelm.name = "GearSlot_helm";
  head.add(gearHelm);

  const gearArmorChest = new THREE.Group();
  gearArmorChest.name = "GearSlot_armor_chest";
  chest.add(gearArmorChest);

  const gearArmorShoulderL = new THREE.Group();
  gearArmorShoulderL.name = "GearSlot_armor_shoulderL";
  shoulderL.add(gearArmorShoulderL);

  const gearArmorShoulderR = new THREE.Group();
  gearArmorShoulderR.name = "GearSlot_armor_shoulderR";
  shoulderR.add(gearArmorShoulderR);

  const gearTrinket = new THREE.Group();
  gearTrinket.name = "GearSlot_trinket";
  backAccent.add(gearTrinket);

  const gearWeapon = new THREE.Group();
  gearWeapon.name = "GearSlot_weapon";
  weaponMount.add(gearWeapon);

  // Armor slot: cuirass plates, chest core emblem, belt buckle, shoulder pauldrons
  addMesh(
    gearArmorChest,
    new THREE.BoxGeometry(0.64 * scaleW, 0.36 * scaleH, 0.4 * scaleW),
    primaryMat,
    [0, 0.08 * scaleH, 0]
  );
  addMesh(
    gearArmorChest,
    new THREE.OctahedronGeometry(isHeavy ? 0.13 : 0.095, 0),
    glowMat,
    [0, 0.1 * scaleH, 0.22 * scaleW]
  );
  addMesh(gearArmorChest, new THREE.CylinderGeometry(0.19 * scaleW, 0.23 * scaleW, 0.09, 10), darkMat, [0, 0.27 * scaleH, 0]);

  const pauldronSize = isHeavy ? 0.36 : isKnight ? 0.24 : 0.17;
  for (const shoulderSlot of [gearArmorShoulderL, gearArmorShoulderR]) {
    addMesh(
      shoulderSlot,
      new THREE.BoxGeometry(pauldronSize, pauldronSize * 0.85, pauldronSize * 1.15),
      isHeavy ? secondaryMat : primaryMat,
      [0, 0.06, 0]
    );
    if (isHeavy) {
      addMesh(shoulderSlot, new THREE.ConeGeometry(0.07, 0.22, 6), glowMat, [0, 0.26, 0]);
    }
  }

  // Helm, Trinket, and Weapon slot geometry per hero
  if (isKnight) {
    // Helm: Crested Knight Helm + Glowing Visor
    addMesh(gearHelm, new THREE.BoxGeometry(0.35, 0.34, 0.35), secondaryMat, [0, 0.17, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.28, 0.075, 0.07), glowMat, [0, 0.18, 0.17]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.37, 0.14, 0.38), primaryMat, [0, 0.29, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.06, 0.24, 0.44), glowMat, [0, 0.42, -0.02]);

    // Trinket: Flowing Blue Cape
    addMesh(gearTrinket, new THREE.BoxGeometry(0.56, 0.92, 0.05), createMat(0x1d4ed8, 0.78, 0.1), [0, -0.44, -0.04], [0.14, 0, 0]);
    addMesh(gearTrinket, new THREE.BoxGeometry(0.58, 0.08, 0.06), glowMat, [0, -0.86, -0.1], [0.14, 0, 0]);

    // Weapon: Rune Greatsword
    addMesh(gearWeapon, new THREE.CylinderGeometry(0.032, 0.036, 0.32, 8), darkMat, [0, -0.04, 0.06], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.36, 0.07, 0.08), secondaryMat, [0, 0, 0.2], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.14, 1.32, 0.045), secondaryMat, [0, 0, 0.88], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.045, 1.18, 0.065), glowMat, [0, 0, 0.84], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.ConeGeometry(0.1, 0.22, 4), secondaryMat, [0, 0, 1.62], [Math.PI / 2, Math.PI / 4, 0]);
  } else if (isRanger) {
    // Helm: Pointed Hood + Mask
    addMesh(gearHelm, new THREE.BoxGeometry(0.33, 0.31, 0.33), primaryMat, [0, 0.17, -0.02]);
    addMesh(gearHelm, new THREE.ConeGeometry(0.32, 0.46, 4), primaryMat, [0, 0.35, -0.06], [-0.24, Math.PI / 4, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.26, 0.08, 0.06), glowMat, [0, 0.17, 0.15]);

    // Trinket: Emerald Scarf + Quiver
    addMesh(gearTrinket, new THREE.BoxGeometry(0.28, 0.72, 0.05), glowMat, [0.06, -0.28, -0.05], [0.22, 0, -0.08]);
    addMesh(gearTrinket, new THREE.CylinderGeometry(0.08, 0.07, 0.52, 8), darkMat, [-0.14, -0.08, -0.06], [0.15, 0, -0.35]);
    addMesh(gearTrinket, new THREE.ConeGeometry(0.04, 0.14, 6), glowMat, [-0.22, 0.2, -0.02], [0.15, 0, -0.35]);

    // Weapon: Arcane Bow
    addMesh(
      gearWeapon,
      new THREE.TorusGeometry(0.46, 0.045, 8, 20, Math.PI * 1.15),
      glowMat,
      [0, 0.06, 0.22],
      [0, Math.PI / 2, -Math.PI * 0.58]
    );
    addMesh(gearWeapon, new THREE.BoxGeometry(0.04, 0.86, 0.02), createMat(0xd1fae5, 0.2, 0.2, 0x34d399, 1.2), [0, 0.06, 0.04]);
  } else if (isHeavy) {
    // Helm: Horned Siege Helm
    addMesh(gearHelm, new THREE.BoxGeometry(0.46, 0.42, 0.44), secondaryMat, [0, 0.21, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.5, 0.18, 0.48), primaryMat, [0, 0.34, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.32, 0.08, 0.06), glowMat, [0, 0.2, 0.22]);
    addMesh(gearHelm, new THREE.ConeGeometry(0.085, 0.38, 6), glowMat, [-0.29, 0.42, 0.04], [0.1, 0, 0.62]);
    addMesh(gearHelm, new THREE.ConeGeometry(0.085, 0.38, 6), glowMat, [0.29, 0.42, 0.04], [0.1, 0, -0.62]);

    // Trinket: Heavy Furnace Reactor Pack
    addMesh(gearTrinket, new THREE.BoxGeometry(0.48, 0.42, 0.24), darkMat, [0, -0.06, -0.08]);
    addMesh(gearTrinket, new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10), glowMat, [0, -0.06, -0.14], [Math.PI / 2, 0, 0]);

    // Weapon: Colossal Seismic Warhammer
    addMesh(gearWeapon, new THREE.CylinderGeometry(0.055, 0.065, 1.56, 8), darkMat, [0, 0, 0.55], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.44, 0.4, 0.76), primaryMat, [0, 0, 1.3], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.47, 0.1, 0.8), glowMat, [0, 0, 1.3], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.48, 0.08, 0.46), secondaryMat, [0, 0.22, 1.3], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.48, 0.08, 0.46), secondaryMat, [0, -0.22, 1.3], [Math.PI / 2, 0, 0]);
  } else if (isMage) {
    // Helm: Wide-Brimmed Wizard Hat
    addMesh(gearHelm, new THREE.CylinderGeometry(0.42, 0.44, 0.06, 16), primaryMat, [0, 0.36, 0]);
    addMesh(gearHelm, new THREE.ConeGeometry(0.27, 0.54, 12), primaryMat, [0, 0.62, -0.04], [-0.18, 0, 0]);
    addMesh(gearHelm, new THREE.TorusGeometry(0.23, 0.035, 8, 16), secondaryMat, [0, 0.4, 0], [Math.PI / 2, 0, 0]);

    // Trinket: Crimson Flame Cloak
    addMesh(gearTrinket, new THREE.BoxGeometry(0.58, 0.82, 0.05), primaryMat, [0, -0.38, -0.05], [0.16, 0, 0]);
    addMesh(gearTrinket, new THREE.BoxGeometry(0.6, 0.09, 0.06), glowMat, [0, -0.76, -0.11], [0.16, 0, 0]);

    // Weapon: Ruby Fire Staff
    addMesh(gearWeapon, new THREE.CylinderGeometry(0.04, 0.045, 1.48, 8), secondaryMat, [0, 0, 0.66], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.OctahedronGeometry(0.19, 0), glowMat, [0, 0, 1.48]);
    addMesh(gearWeapon, new THREE.TorusGeometry(0.25, 0.03, 6, 16), primaryMat, [0, 0, 1.48]);
  } else if (isNinja) {
    // Helm: Shinobi Cowl + Headband
    addMesh(gearHelm, new THREE.BoxGeometry(0.43, 0.14, 0.42), secondaryMat, [0, 0.1, 0.01]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.44, 0.09, 0.43), primaryMat, [0, 0.31, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.2, 0.07, 0.04), glowMat, [0, 0.31, 0.215]);

    // Trinket: Trailing Purple Scarf
    addMesh(gearTrinket, new THREE.BoxGeometry(0.32, 0.86, 0.05), glowMat, [0.04, -0.34, -0.08], [0.28, 0, -0.12]);

    // Weapon: Tanto Blade
    addMesh(gearWeapon, new THREE.CylinderGeometry(0.028, 0.03, 0.26, 8), darkMat, [0, -0.03, 0.05], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.22, 0.05, 0.06), secondaryMat, [0, 0, 0.17], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.09, 0.96, 0.035), secondaryMat, [0, 0, 0.68], [Math.PI / 2, 0, 0]);
    addMesh(gearWeapon, new THREE.BoxGeometry(0.035, 0.9, 0.045), glowMat, [0, 0, 0.66], [Math.PI / 2, 0, 0]);
  } else if (isTaekwon) {
    gearHelm.add(taekwonGear("helm"));
    gearTrinket.add(taekwonGear("trinket"));
    gearWeapon.add(taekwonGear("weapon"));
  } else if (isViking) {
    gearHelm.add(vikingGear("helm"));
    gearTrinket.add(vikingGear("trinket"));
    gearWeapon.add(vikingGear("weapon"));
  } else if (isBoxer) {
    // Helm: Boxing Headgear
    addMesh(gearHelm, new THREE.BoxGeometry(0.44, 0.14, 0.43), primaryMat, [0, 0.32, 0]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.08, 0.32, 0.18), primaryMat, [-0.21, 0.19, 0.02]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.08, 0.32, 0.18), primaryMat, [0.21, 0.19, 0.02]);
    addMesh(gearHelm, new THREE.BoxGeometry(0.2, 0.06, 0.04), glowMat, [0, 0.32, 0.215]);

    // Trinket: Championship Belt Pack
    addMesh(gearTrinket, new THREE.BoxGeometry(0.56, 0.18, 0.34), secondaryMat, [0, -0.26, 0.14]);
    addMesh(gearTrinket, new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), glowMat, [0, -0.26, 0.33], [Math.PI / 2, 0, 0]);

    // Weapon: Oversized Red Boxing Glove
    addMesh(gearWeapon, new THREE.SphereGeometry(0.26, 12, 10), primaryMat, [0, 0, 0.24]);
    addMesh(gearWeapon, new THREE.CylinderGeometry(0.15, 0.16, 0.14, 10), secondaryMat, [0, 0, 0.02], [Math.PI / 2, 0, 0]);
  }

  return { root, hipY };
}

// ── 23 Named Animation Clips per Hero ─────────────────────────────────────
function buildAnimations(heroId, hipY) {
  const isKnight = heroId === "iron_knight";
  const isHeavy = heroId === "titan_heavy";
  const isRanger = heroId === "shadow_ranger";
  const speedScale = isHeavy ? 1.25 : isRanger ? 0.92 : 1.0;

  return [
    // 1. idle
    makeClip("idle", 1.6, [
      pTrack("Hips", [0, 0.8, 1.6], [[0, hipY, 0], [0, hipY - 0.045, 0], [0, hipY, 0]]),
      qTrack("Spine", [0, 0.8, 1.6], [[2, 0, 0], [5, 0, 0], [2, 0, 0]]),
      qTrack("ArmR", [0, 0.8, 1.6], [[-12, 0, 10], [-18, 0, 12], [-12, 0, 10]]),
      qTrack("ForearmR", [0, 0.8, 1.6], [[-22, 0, 0], [-28, 0, 0], [-22, 0, 0]]),
      qTrack("ArmL", [0, 0.8, 1.6], [[8, 0, -10], [12, 0, -12], [8, 0, -10]]),
      qTrack("BackAccent", [0, 0.8, 1.6], [[6, 0, 0], [14, 0, 0], [6, 0, 0]]),
    ]),

    // 2. run
    makeClip("run", 0.56 * speedScale, [
      pTrack("Hips", [0, 0.14 * speedScale, 0.28 * speedScale, 0.42 * speedScale, 0.56 * speedScale], [
        [0, hipY - 0.02, 0],
        [0, hipY + 0.07, 0],
        [0, hipY - 0.02, 0],
        [0, hipY + 0.07, 0],
        [0, hipY - 0.02, 0],
      ]),
      qTrack("Spine", [0, 0.28 * speedScale, 0.56 * speedScale], [[14, -6, 0], [14, 6, 0], [14, -6, 0]]),
      qTrack("ThighL", [0, 0.28 * speedScale, 0.56 * speedScale], [[-42, 0, 0], [42, 0, 0], [-42, 0, 0]]),
      qTrack("ShinL", [0, 0.28 * speedScale, 0.56 * speedScale], [[12, 0, 0], [48, 0, 0], [12, 0, 0]]),
      qTrack("ThighR", [0, 0.28 * speedScale, 0.56 * speedScale], [[42, 0, 0], [-42, 0, 0], [42, 0, 0]]),
      qTrack("ShinR", [0, 0.28 * speedScale, 0.56 * speedScale], [[48, 0, 0], [12, 0, 0], [48, 0, 0]]),
      qTrack("ArmL", [0, 0.28 * speedScale, 0.56 * speedScale], [[36, 0, -8], [-38, 0, -8], [36, 0, -8]]),
      qTrack("ArmR", [0, 0.28 * speedScale, 0.56 * speedScale], [[-30, 0, 10], [26, 0, 10], [-30, 0, 10]]),
      qTrack("BackAccent", [0, 0.28 * speedScale, 0.56 * speedScale], [[28, 0, 0], [40, 0, 0], [28, 0, 0]]),
    ]),

    // 3. dash
    makeClip("dash", 0.32, [
      pTrack("Hips", [0, 0.16, 0.32], [[0, hipY - 0.1, 0], [0, hipY - 0.13, 0], [0, hipY - 0.1, 0]]),
      qTrack("Spine", [0, 0.32], [[34, 0, 0], [34, 0, 0]]),
      qTrack("Head", [0, 0.32], [[-28, 0, 0], [-28, 0, 0]]),
      qTrack("ArmL", [0, 0.32], [[56, 0, -18], [56, 0, -18]]),
      qTrack("ArmR", [0, 0.32], [[52, 0, 18], [52, 0, 18]]),
      qTrack("ThighL", [0, 0.32], [[35, 0, 0], [35, 0, 0]]),
      qTrack("ThighR", [0, 0.32], [[-28, 0, 0], [-28, 0, 0]]),
      qTrack("BackAccent", [0, 0.16, 0.32], [[54, 0, 0], [66, 0, 0], [54, 0, 0]]),
    ]),

    // 4. jump
    makeClip("jump", 0.36, [
      pTrack("Hips", [0, 0.18, 0.36], [[0, hipY - 0.16, 0], [0, hipY + 0.08, 0], [0, hipY + 0.04, 0]]),
      qTrack("ThighL", [0, 0.18, 0.36], [[28, 0, 0], [-36, 0, 0], [-28, 0, 0]]),
      qTrack("ShinL", [0, 0.36], [[28, 0, 0], [54, 0, 0]]),
      qTrack("ThighR", [0, 0.18, 0.36], [[20, 0, 0], [18, 0, 0], [14, 0, 0]]),
      qTrack("ArmL", [0, 0.36], [[18, 0, -24], [-42, 0, -34]]),
      qTrack("ArmR", [0, 0.36], [[14, 0, 24], [-48, 0, 32]]),
    ]),

    // 5. fall
    makeClip("fall", 0.48, [
      qTrack("Spine", [0, 0.24, 0.48], [[-8, 0, 0], [-14, 0, 0], [-8, 0, 0]]),
      qTrack("ArmL", [0, 0.24, 0.48], [[-18, 0, -55], [-26, 0, -64], [-18, 0, -55]]),
      qTrack("ArmR", [0, 0.24, 0.48], [[-18, 0, 55], [-26, 0, 64], [-18, 0, 55]]),
      qTrack("ThighL", [0, 0.48], [[16, 0, -8], [22, 0, -8]]),
      qTrack("ThighR", [0, 0.48], [[-14, 0, 8], [-20, 0, 8]]),
      qTrack("BackAccent", [0, 0.24, 0.48], [[45, 0, 0], [60, 0, 0], [45, 0, 0]]),
    ]),

    // 6. atk_1 (right-to-left horizontal cleave / bow shot / hammer swing)
    makeClip("atk_1", 0.36 * speedScale, isRanger
      ? [
          qTrack("Spine", [0, 0.12, 0.36], [[0, -28, 0], [0, -18, 0], [0, 0, 0]]),
          qTrack("ArmR", [0, 0.12, 0.36], [[-86, 0, 12], [-96, 0, 8], [-16, 0, 10]]),
          qTrack("ArmL", [0, 0.12, 0.36], [[-82, 22, 0], [-65, 32, -22], [8, 0, -10]]),
        ]
      : [
          qTrack("Spine", [0, 0.1 * speedScale, 0.22 * speedScale, 0.36 * speedScale], [[0, -34, 0], [8, -42, 0], [16, 46, 0], [0, 0, 0]]),
          qTrack("ArmR", [0, 0.1 * speedScale, 0.22 * speedScale, 0.36 * speedScale], [[-72, -32, 34], [-88, -36, 48], [-82, 52, -26], [-14, 0, 10]]),
          qTrack("ForearmR", [0, 0.22 * speedScale, 0.36 * speedScale], [[-28, 0, 0], [-10, 0, 0], [-20, 0, 0]]),
          qTrack("ThighR", [0, 0.22 * speedScale, 0.36 * speedScale], [[0, 0, 0], [-24, 0, 0], [0, 0, 0]]),
        ]),

    // 7. atk_2 (reverse cross slash / follow-up shot / heavy uppercut)
    makeClip("atk_2", 0.38 * speedScale, isRanger
      ? [
          qTrack("Spine", [0, 0.12, 0.38], [[0, 26, 0], [-6, 16, 0], [0, 0, 0]]),
          qTrack("ArmR", [0, 0.12, 0.38], [[-88, -10, 6], [-102, -8, 12], [-14, 0, 10]]),
          qTrack("ArmL", [0, 0.12, 0.38], [[-80, 16, -12], [-58, 28, -28], [8, 0, -10]]),
        ]
      : [
          qTrack("Spine", [0, 0.11 * speedScale, 0.24 * speedScale, 0.38 * speedScale], [[4, 38, 0], [8, 44, 0], [18, -48, 0], [0, 0, 0]]),
          qTrack("ArmR", [0, 0.11 * speedScale, 0.24 * speedScale, 0.38 * speedScale], [[-74, 48, -32], [-96, 56, -38], [-78, -52, 42], [-14, 0, 10]]),
          qTrack("ArmL", [0, 0.24 * speedScale, 0.38 * speedScale], [[14, 0, -24], [-32, 0, -28], [8, 0, -10]]),
        ]),

    // 8. atk_3 (uppercut launcher / heavy shot / guard-break slam)
    makeClip("atk_3", 0.44 * speedScale, [
      pTrack("Hips", [0, 0.14 * speedScale, 0.28 * speedScale, 0.44 * speedScale], [
        [0, hipY - 0.12, 0],
        [0, hipY - 0.08, 0],
        [0, hipY + 0.08, 0],
        [0, hipY, 0],
      ]),
      qTrack("Spine", [0, 0.14 * speedScale, 0.28 * speedScale, 0.44 * speedScale], [[18, -22, 0], [-14, 24, 0], [-20, 30, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.14 * speedScale, 0.28 * speedScale, 0.44 * speedScale], [[28, 0, 26], [-138, 12, 18], [-152, 16, 12], [-14, 0, 10]]),
    ]),

    // 9. atk_4 (overhead finisher)
    makeClip("atk_4", 0.56 * speedScale, [
      pTrack("Hips", [0, 0.18 * speedScale, 0.34 * speedScale, 0.56 * speedScale], [
        [0, hipY + 0.08, 0],
        [0, hipY - 0.16, 0],
        [0, hipY - 0.12, 0],
        [0, hipY, 0],
      ]),
      qTrack("Spine", [0, 0.18 * speedScale, 0.34 * speedScale, 0.56 * speedScale], [[-22, 0, 0], [34, 0, 0], [28, 0, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.18 * speedScale, 0.34 * speedScale, 0.56 * speedScale], [[-158, 0, 8], [-44, 0, 4], [-58, 0, 6], [-14, 0, 10]]),
      qTrack("ArmL", [0, 0.18 * speedScale, 0.34 * speedScale, 0.56 * speedScale], [[-145, 0, -16], [-32, 0, -14], [-40, 0, -12], [8, 0, -10]]),
    ]),

    // 10. atk_dash (lunging charge)
    makeClip("atk_dash", 0.46 * speedScale, [
      pTrack("Hips", [0, 0.16, 0.46], [[0, hipY - 0.14, 0], [0, hipY - 0.08, 0.12], [0, hipY, 0]]),
      qTrack("Spine", [0, 0.16, 0.46], [[32, -26, 0], [38, 22, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.16, 0.46], [[-88, -14, 18], [-98, 26, -12], [-14, 0, 10]]),
      qTrack("ThighL", [0, 0.2, 0.46], [[-48, 0, 0], [-36, 0, 0], [0, 0, 0]]),
      qTrack("ThighR", [0, 0.2, 0.46], [[38, 0, 0], [32, 0, 0], [0, 0, 0]]),
    ]),

    // 11. atk_jump (aerial downward strike)
    makeClip("atk_jump", 0.42, [
      qTrack("Spine", [0, 0.15, 0.42], [[-18, 0, 0], [28, 12, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.15, 0.42], [[-152, 0, 16], [-36, 18, -8], [-16, 0, 10]]),
      qTrack("ThighL", [0, 0.42], [[-32, 0, 0], [-14, 0, 0]]),
      qTrack("ThighR", [0, 0.42], [[24, 0, 0], [10, 0, 0]]),
    ]),

    // 12. guard
    makeClip("guard", 0.6, [
      pTrack("Hips", [0, 0.3, 0.6], [[0, hipY - 0.1, 0], [0, hipY - 0.12, 0], [0, hipY - 0.1, 0]]),
      qTrack("Spine", [0, 0.6], [[10, 0, 0], [10, 0, 0]]),
      qTrack("ArmL", [0, 0.6], [[-72, 24, -26], [-72, 24, -26]]),
      qTrack("ForearmL", [0, 0.6], [[-46, 0, 0], [-46, 0, 0]]),
      qTrack("ArmR", [0, 0.6], [[-76, -24, 26], [-76, -24, 26]]),
      qTrack("ForearmR", [0, 0.6], [[-46, 0, 0], [-46, 0, 0]]),
    ]),

    // 13. guard_break
    makeClip("guard_break", 0.9, [
      qTrack("Spine", [0, 0.25, 0.55, 0.9], [[-28, 0, -10], [-22, 0, 12], [-18, 0, -8], [0, 0, 0]]),
      qTrack("ArmL", [0, 0.3, 0.9], [[18, 0, -68], [22, 0, -60], [8, 0, -10]]),
      qTrack("ArmR", [0, 0.3, 0.9], [[18, 0, 68], [22, 0, 60], [-14, 0, 10]]),
      qTrack("Head", [0, 0.45, 0.9], [[-22, -16, 0], [-18, 16, 0], [0, 0, 0]]),
    ]),

    // 14. hitstun
    makeClip("hitstun", 0.36, [
      pTrack("Hips", [0, 0.12, 0.36], [[0, hipY - 0.04, 0], [0, hipY - 0.06, -0.06], [0, hipY, 0]]),
      qTrack("Spine", [0, 0.12, 0.36], [[-26, 0, 8], [-22, 0, -6], [0, 0, 0]]),
      qTrack("Head", [0, 0.12, 0.36], [[-20, 0, 0], [-14, 0, 0], [0, 0, 0]]),
      qTrack("ArmL", [0, 0.36], [[-42, 0, -34], [8, 0, -10]]),
      qTrack("ArmR", [0, 0.36], [[-38, 0, 34], [-14, 0, 10]]),
    ]),

    // 15. juggle (airborne tumble)
    makeClip("juggle", 0.6, [
      qTrack("Hips", [0, 0.3, 0.6], [[-95, 0, 0], [-275, 0, 0], [-455, 0, 0]]),
      qTrack("ArmL", [0, 0.6], [[-20, 0, -72], [-20, 0, -72]]),
      qTrack("ArmR", [0, 0.6], [[-20, 0, 72], [-20, 0, 72]]),
      qTrack("ThighL", [0, 0.6], [[-28, 0, -12], [-28, 0, -12]]),
      qTrack("ThighR", [0, 0.6], [[28, 0, 12], [28, 0, 12]]),
    ]),

    // 16. knockdown
    makeClip("knockdown", 0.72, [
      pTrack("Hips", [0, 0.2, 0.72], [[0, hipY - 0.1, 0], [0, 0.22, 0], [0, 0.22, 0]]),
      qTrack("Hips", [0, 0.2, 0.72], [[0, 0, 0], [-88, 0, 0], [-88, 0, 0]]),
      qTrack("ArmL", [0, 0.2, 0.72], [[0, 0, -45], [0, 0, -72], [0, 0, -72]]),
      qTrack("ArmR", [0, 0.2, 0.72], [[0, 0, 45], [0, 0, 72], [0, 0, 72]]),
    ]),

    // 17. getup
    makeClip("getup", 0.48, [
      pTrack("Hips", [0, 0.24, 0.48], [[0, 0.22, 0], [0, hipY - 0.12, 0], [0, hipY, 0]]),
      qTrack("Hips", [0, 0.24, 0.48], [[-88, 0, 0], [-28, 0, 0], [0, 0, 0]]),
      qTrack("Spine", [0, 0.24, 0.48], [[20, 0, 0], [18, 0, 0], [0, 0, 0]]),
    ]),

    // 18. skill_weapon (spinning tempest / piercing rail / seismic slam)
    makeClip("skill_weapon", 0.6, isKnight
      ? [
          qTrack("Hips", [0, 0.3, 0.6], [[0, 0, 0], [0, 360, 0], [0, 720, 0]]),
          qTrack("Spine", [0, 0.6], [[18, 0, 0], [18, 0, 0]]),
          qTrack("ArmR", [0, 0.6], [[-88, 0, 62], [-88, 0, 62]]),
          qTrack("ArmL", [0, 0.6], [[-20, 0, -48], [-20, 0, -48]]),
        ]
      : [
          pTrack("Hips", [0, 0.22, 0.38, 0.6], [[0, hipY + 0.1, 0], [0, hipY - 0.18, 0], [0, hipY - 0.14, 0], [0, hipY, 0]]),
          qTrack("Spine", [0, 0.22, 0.38, 0.6], [[-24, 0, 0], [38, 0, 0], [24, 0, 0], [0, 0, 0]]),
          qTrack("ArmR", [0, 0.22, 0.38, 0.6], [[-160, 0, 8], [-46, 0, 8], [-62, 0, 8], [-14, 0, 10]]),
          qTrack("ArmL", [0, 0.22, 0.38, 0.6], [[-152, 0, -10], [-42, 0, -12], [-56, 0, -12], [8, 0, -10]]),
        ]),

    // 19. skill_armor (counter burst / backflip blast / fortress aura)
    makeClip("skill_armor", 0.5, isRanger
      ? [
          pTrack("Hips", [0, 0.25, 0.5], [[0, hipY, 0], [0, hipY + 0.36, 0], [0, hipY, 0]]),
          qTrack("Hips", [0, 0.25, 0.5], [[0, 0, 0], [-180, 0, 0], [-360, 0, 0]]),
          qTrack("ArmR", [0, 0.25, 0.5], [[-88, 0, 0], [-95, 0, 0], [-14, 0, 10]]),
        ]
      : [
          pTrack("Hips", [0, 0.16, 0.5], [[0, hipY - 0.16, 0], [0, hipY + 0.04, 0], [0, hipY, 0]]),
          qTrack("Spine", [0, 0.16, 0.5], [[16, 0, 0], [-18, 0, 0], [0, 0, 0]]),
          qTrack("ArmL", [0, 0.16, 0.5], [[-60, 28, -28], [-22, -16, -78], [8, 0, -10]]),
          qTrack("ArmR", [0, 0.16, 0.5], [[-60, -28, 28], [-22, 16, 78], [-14, 0, 10]]),
        ]),

    // 20. skill_helm (sky breaker / trap nova / war cry)
    makeClip("skill_helm", 0.56, [
      pTrack("Hips", [0, 0.18, 0.36, 0.56], [[0, hipY - 0.16, 0], [0, hipY + 0.24, 0], [0, hipY + 0.12, 0], [0, hipY, 0]]),
      qTrack("Spine", [0, 0.18, 0.36, 0.56], [[18, 0, 0], [-22, 0, 0], [10, 0, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.18, 0.36, 0.56], [[24, 0, 16], [-164, 0, 12], [-140, 0, 10], [-14, 0, 10]]),
      qTrack("ArmL", [0, 0.18, 0.36, 0.56], [[24, 0, -16], [-152, 0, -16], [-128, 0, -14], [8, 0, -10]]),
    ]),

    // 21. skill_trinket (phantom step / gale barrage / colossus leap)
    makeClip("skill_trinket", 0.48, [
      pTrack("Hips", [0, 0.16, 0.32, 0.48], [[0, hipY - 0.12, 0], [0, hipY - 0.06, 0.18], [0, hipY - 0.08, 0.08], [0, hipY, 0]]),
      qTrack("Spine", [0, 0.16, 0.32, 0.48], [[34, -24, 0], [32, 42, 0], [16, 18, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.16, 0.32, 0.48], [[-88, -32, 24], [-96, 48, -18], [-64, 16, 0], [-14, 0, 10]]),
    ]),

    // 22. swap_in (hero entry spin & pose)
    makeClip("swap_in", 0.42, [
      sTrack("Root", [0, 0.2, 0.42], [[0.2, 1.4, 0.2], [1.1, 0.94, 1.1], [1, 1, 1]]),
      qTrack("Hips", [0, 0.22, 0.42], [[0, -180, 0], [0, 12, 0], [0, 0, 0]]),
      qTrack("ArmR", [0, 0.22, 0.42], [[-120, 0, 24], [-34, 0, 18], [-14, 0, 10]]),
    ]),

    // 23. ko (collapse)
    makeClip("ko", 0.8, [
      pTrack("Hips", [0, 0.28, 0.8], [[0, hipY, 0], [0, 0.24, 0], [0, 0.22, 0]]),
      qTrack("Hips", [0, 0.28, 0.8], [[0, 0, 0], [-90, 0, 18], [-90, 0, 18]]),
      qTrack("ArmL", [0, 0.28, 0.8], [[0, 0, -24], [0, 0, -78], [0, 0, -78]]),
      qTrack("ArmR", [0, 0.28, 0.8], [[0, 0, 24], [0, 0, 78], [0, 0, 78]]),
      qTrack("Head", [0, 0.28, 0.8], [[0, 0, 0], [-16, 22, 0], [-16, 22, 0]]),
    ]),
  ];
}

// ── Export Pipeline ───────────────────────────────────────────────────────
async function exportHero(heroId) {
  const { root, hipY } = buildHeroRig(heroId);
  const scene = new THREE.Scene();
  scene.add(root);
  const animations = buildAnimations(heroId, hipY);

  const exporter = new GLTFExporter();
  const glbBuffer = await new Promise((res, rej) => {
    exporter.parse(
      scene,
      (result) => res(result),
      (err) => rej(err),
      { binary: true, animations }
    );
  });

  const outPath = resolve(OUT_DIR, `${heroId}.glb`);
  writeFileSync(outPath, Buffer.from(glbBuffer));
  console.log(
    `[generate-hero-glbs] ${heroId}.glb -> ${(glbBuffer.byteLength / 1024).toFixed(1)} KB (${animations.length} clips)`
  );
}

const HERO_IDS = [
  "iron_knight",
  "shadow_ranger",
  "titan_heavy",
  "fire_mage",
  "kage_ninja",
  "wild_boxer",
  "viking",
  "taekwon",
];
for (const id of HERO_IDS) {
  if (process.argv.length === 2 || process.argv.slice(2).includes(id)) await exportHero(id);
}
