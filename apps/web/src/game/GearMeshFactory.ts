import { taekwonGear } from "./taekwonGear";
import { vikingGear } from "./vikingGear";
import * as THREE from "three";
import { HEROES, HERO_IDS, type GearSlot, type HeroId } from "@san-saga/shared";

export type GearMaterialOverride = {
  color?: string | number;
  texture?: THREE.Texture;
};

/** Resolve which hero originally owns a given skillId */
export function resolveHeroIdForSkill(skillId: string): HeroId {
  for (const heroId of HERO_IDS) {
    const defaults = HEROES[heroId].defaultSkills;
    if (
      defaults.weapon === skillId ||
      defaults.armor === skillId ||
      defaults.helm === skillId ||
      defaults.trinket === skillId
    ) {
      return heroId;
    }
  }
  return "iron_knight";
}

function makeMat(
  color: number,
  roughness = 0.36,
  metalness = 0.45,
  emissive = 0x000000,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function addBox(
  parent: THREE.Group,
  size: [number, number, number],
  mat: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0]
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function getHeroPalette(heroId: HeroId) {
  if (heroId === "taekwon") {
    return {
      primary: makeMat(0xa51422), secondary: makeMat(0x201923),
      dark: makeMat(0x201923), glow: makeMat(0xffbf55),
    };
  }
  if (heroId === "viking") {
    return {
      primary: makeMat(0x16685c), secondary: makeMat(0xb9cbd0),
      dark: makeMat(0x593b26), glow: makeMat(0xca934a),
    };
  }
  if (heroId === "shadow_ranger") {
    return {
      primary: makeMat(0x059669, 0.52, 0.2),
      secondary: makeMat(0x1f2937, 0.65, 0.2),
      dark: makeMat(0x0f172a, 0.7, 0.25),
      glow: makeMat(0x34d399, 0.2, 0.3, 0x34d399, 1.4),
    };
  }
  if (heroId === "titan_heavy") {
    return {
      primary: makeMat(0xea580c, 0.34, 0.6),
      secondary: makeMat(0x451a03, 0.45, 0.55),
      dark: makeMat(0x0f172a, 0.7, 0.25),
      glow: makeMat(0xfbbf24, 0.2, 0.3, 0xfbbf24, 1.4),
    };
  }
  if (heroId === "fire_mage") {
    return {
      primary: makeMat(0xdc2626, 0.48, 0.25),
      secondary: makeMat(0xfef08a, 0.35, 0.3),
      dark: makeMat(0x450a0a, 0.7, 0.2),
      glow: makeMat(0xf97316, 0.2, 0.3, 0xf97316, 1.5),
    };
  }
  if (heroId === "kage_ninja") {
    return {
      primary: makeMat(0x7e22ce, 0.52, 0.22),
      secondary: makeMat(0x1e1b4b, 0.62, 0.22),
      dark: makeMat(0x0f172a, 0.7, 0.25),
      glow: makeMat(0xc084fc, 0.2, 0.3, 0xc084fc, 1.4),
    };
  }
  if (heroId === "wild_boxer") {
    return {
      primary: makeMat(0xb91c1c, 0.42, 0.32),
      secondary: makeMat(0xfde047, 0.3, 0.5),
      dark: makeMat(0x0f172a, 0.7, 0.25),
      glow: makeMat(0xfacc15, 0.2, 0.3, 0xfacc15, 1.4),
    };
  }
  return {
    primary: makeMat(0x2563eb, 0.3, 0.65),
    secondary: makeMat(0xe0f2fe, 0.25, 0.7),
    dark: makeMat(0x0f172a, 0.7, 0.25),
    glow: makeMat(0x38bdf8, 0.2, 0.3, 0x38bdf8, 1.4),
  };
}

/** Build a 3D gear attachment ready to mount inside a character's joint node */
export function createGearAttachment(slot: GearSlot, skillId: string): THREE.Group {
  const sourceHero = resolveHeroIdForSkill(skillId);
  if (sourceHero === "taekwon" && slot !== "armor") return taekwonGear(slot);
  if (sourceHero === "viking" && slot !== "armor") return vikingGear(slot);
  const p = getHeroPalette(sourceHero);
  const group = new THREE.Group();
  group.name = `DynamicGear_${slot}_${sourceHero}`;

  if (slot === "helm") {
    if (sourceHero === "iron_knight") {
      addBox(group, [0.35, 0.34, 0.35], p.secondary, [0, 0.17, 0]);
      addBox(group, [0.28, 0.075, 0.07], p.glow, [0, 0.18, 0.17]);
      addBox(group, [0.37, 0.14, 0.38], p.primary, [0, 0.29, 0]);
      addBox(group, [0.06, 0.24, 0.44], p.glow, [0, 0.42, -0.02]);
    } else if (sourceHero === "shadow_ranger") {
      addBox(group, [0.33, 0.31, 0.33], p.primary, [0, 0.17, -0.02]);
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.46, 4), p.primary);
      hood.position.set(0, 0.35, -0.06);
      hood.rotation.set(-0.24, Math.PI / 4, 0);
      hood.castShadow = true;
      group.add(hood);
      addBox(group, [0.26, 0.08, 0.06], p.glow, [0, 0.17, 0.15]);
    } else if (sourceHero === "fire_mage") {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.06, 16), p.primary);
      brim.position.set(0, 0.34, 0);
      const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.52, 12), p.primary);
      hatCone.position.set(0, 0.58, -0.04);
      hatCone.rotation.x = -0.18;
      group.add(brim, hatCone);
      addBox(group, [0.32, 0.06, 0.32], p.secondary, [0, 0.38, 0]);
    } else if (sourceHero === "kage_ninja") {
      addBox(group, [0.42, 0.14, 0.42], p.secondary, [0, 0.1, 0]);
      addBox(group, [0.43, 0.09, 0.43], p.primary, [0, 0.3, 0]);
      addBox(group, [0.2, 0.07, 0.04], p.glow, [0, 0.3, 0.21]);
    } else if (sourceHero === "wild_boxer") {
      addBox(group, [0.43, 0.14, 0.42], p.primary, [0, 0.31, 0]);
      addBox(group, [0.08, 0.3, 0.18], p.primary, [-0.21, 0.18, 0.02]);
      addBox(group, [0.08, 0.3, 0.18], p.primary, [0.21, 0.18, 0.02]);
    } else {
      addBox(group, [0.36, 0.34, 0.36], p.secondary, [0, 0.17, 0]);
      addBox(group, [0.4, 0.18, 0.4], p.primary, [0, 0.28, 0]);
      addBox(group, [0.28, 0.08, 0.06], p.glow, [0, 0.17, 0.18]);
      const lHorn = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 6), p.glow);
      lHorn.position.set(-0.25, 0.35, 0.04);
      lHorn.rotation.set(0.1, 0, 0.62);
      const rHorn = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 6), p.glow);
      rHorn.position.set(0.25, 0.35, 0.04);
      rHorn.rotation.set(0.1, 0, -0.62);
      group.add(lHorn, rHorn);
    }
    return group;
  }

  if (slot === "armor") {
    addBox(group, [0.66, 0.36, 0.42], p.primary, [0, 0.08, 0]);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), p.glow);
    core.position.set(0, 0.1, 0.23);
    group.add(core);
    addBox(group, [0.24, 0.2, 0.28], sourceHero === "titan_heavy" ? p.secondary : p.primary, [-0.4, 0.24, 0]);
    addBox(group, [0.24, 0.2, 0.28], sourceHero === "titan_heavy" ? p.secondary : p.primary, [0.4, 0.24, 0]);
    return group;
  }

  if (slot === "trinket") {
    if (sourceHero === "iron_knight") {
      addBox(group, [0.56, 0.92, 0.05], p.primary, [0, -0.44, -0.04], [0.14, 0, 0]);
      addBox(group, [0.58, 0.08, 0.06], p.glow, [0, -0.86, -0.1], [0.14, 0, 0]);
    } else if (sourceHero === "shadow_ranger") {
      addBox(group, [0.28, 0.72, 0.05], p.glow, [0.06, -0.28, -0.05], [0.22, 0, -0.08]);
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.52, 8), p.dark);
      quiver.position.set(-0.14, -0.08, -0.06);
      quiver.rotation.set(0.15, 0, -0.35);
      group.add(quiver);
    } else if (sourceHero === "fire_mage") {
      addBox(group, [0.56, 0.84, 0.05], p.primary, [0, -0.4, -0.05], [0.15, 0, 0]);
      addBox(group, [0.58, 0.09, 0.06], p.glow, [0, -0.78, -0.11], [0.15, 0, 0]);
    } else if (sourceHero === "kage_ninja") {
      addBox(group, [0.3, 0.86, 0.05], p.glow, [0.04, -0.34, -0.08], [0.28, 0, -0.12]);
    } else if (sourceHero === "wild_boxer") {
      addBox(group, [0.54, 0.18, 0.34], p.secondary, [0, -0.26, 0.14]);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), p.glow);
      plate.position.set(0, -0.26, 0.33);
      plate.rotation.x = Math.PI / 2;
      group.add(plate);
    } else {
      addBox(group, [0.48, 0.42, 0.24], p.dark, [0, -0.06, -0.08]);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10), p.glow);
      core.position.set(0, -0.06, -0.14);
      core.rotation.x = Math.PI / 2;
      group.add(core);
    }
    return group;
  }

  // Weapon slot
  if (sourceHero === "iron_knight") {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.32, 8), p.dark);
    hilt.position.set(0, -0.04, 0.06);
    hilt.rotation.x = Math.PI / 2;
    group.add(hilt);
    addBox(group, [0.36, 0.07, 0.08], p.secondary, [0, 0, 0.2], [Math.PI / 2, 0, 0]);
    addBox(group, [0.14, 1.32, 0.045], p.secondary, [0, 0, 0.88], [Math.PI / 2, 0, 0]);
    addBox(group, [0.045, 1.18, 0.065], p.glow, [0, 0, 0.84], [Math.PI / 2, 0, 0]);
  } else if (sourceHero === "shadow_ranger") {
    const bow = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.045, 8, 20, Math.PI * 1.15),
      p.glow
    );
    bow.position.set(0, 0.06, 0.22);
    bow.rotation.set(0, Math.PI / 2, -Math.PI * 0.58);
    group.add(bow);
    addBox(group, [0.04, 0.86, 0.02], p.secondary, [0, 0.06, 0.04]);
  } else if (sourceHero === "fire_mage") {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.48, 8), p.secondary);
    staff.position.set(0, 0, 0.66);
    staff.rotation.x = Math.PI / 2;
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), p.glow);
    orb.position.set(0, 0, 1.48);
    group.add(staff, orb);
  } else if (sourceHero === "kage_ninja") {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.26, 8), p.dark);
    hilt.position.set(0, -0.03, 0.05);
    hilt.rotation.x = Math.PI / 2;
    group.add(hilt);
    addBox(group, [0.09, 0.96, 0.035], p.secondary, [0, 0, 0.68], [Math.PI / 2, 0, 0]);
    addBox(group, [0.035, 0.9, 0.045], p.glow, [0, 0, 0.66], [Math.PI / 2, 0, 0]);
  } else if (sourceHero === "wild_boxer") {
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), p.primary);
    glove.position.set(0, 0, 0.24);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.14, 10), p.secondary);
    cuff.position.set(0, 0, 0.02);
    cuff.rotation.x = Math.PI / 2;
    group.add(glove, cuff);
  } else {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.56, 8), p.dark);
    shaft.position.set(0, 0, 0.55);
    shaft.rotation.x = Math.PI / 2;
    group.add(shaft);
    addBox(group, [0.42, 0.38, 0.72], p.primary, [0, 0, 1.3], [Math.PI / 2, 0, 0]);
    addBox(group, [0.45, 0.1, 0.76], p.glow, [0, 0, 1.3], [Math.PI / 2, 0, 0]);
  }
  return group;
}

/** Build a dropped pickup featuring the actual 3D gear mesh + glowing ground ring & beam */
export function createDroppedGearPickup(
  slot: GearSlot,
  skillId: string,
  color: string
): THREE.Group {
  const root = new THREE.Group();

  const itemHolder = new THREE.Group();
  itemHolder.name = "gearItem";
  const mesh = createGearAttachment(slot, skillId);
  if (slot === "weapon") {
    mesh.scale.setScalar(0.62);
    mesh.rotation.x = -Math.PI / 5;
    mesh.position.z = -0.35;
  } else if (slot === "trinket") {
    mesh.scale.setScalar(0.75);
    mesh.position.y = 0.28;
  } else {
    mesh.scale.setScalar(0.95);
    mesh.position.y = -0.05;
  }
  itemHolder.add(mesh);
  root.add(itemHolder);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.22;
  root.add(ring);

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.26, 2.4, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 0.95;
  root.add(beam);

  return root;
}

/** Hook for custom Gear Design (GD) texture/color overrides per slot */
export function applyGearMaterialOverride(
  group: THREE.Object3D,
  override: GearMaterialOverride
): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat || !mat.isMeshStandardMaterial) return;
    if (override.color !== undefined) {
      mat.color.set(override.color);
    }
    if (override.texture) {
      mat.map = override.texture;
      mat.needsUpdate = true;
    }
  });
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) materials.add(m);
      } else if (mesh.material) {
        materials.add(mesh.material);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}
