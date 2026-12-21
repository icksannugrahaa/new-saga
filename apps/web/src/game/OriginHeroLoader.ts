import * as THREE from "three";
import { OriginEffects } from "./OriginEffects";
import {
  GEAR_SLOTS,
  parseAni,
  parseDds,
  parseMaterialTxt,
  parseMsh,
  parseSkl,
  type GearSlot,
  type HeroId,
  type IoAnimationData,
  type IoMaterialDef,
  type IoMeshData,
  type IoSkeletonData,
} from "@san-saga/shared";
import { resolveHeroIdForSkill } from "./GearMeshFactory";
import {
  buildThreeDdsTexture,
  buildThreeMultiMaterialMesh,
  buildThreeSkeleton,
  buildThreeSkinnedOutline,
  buildThreeSkinnedPart,
  buildThreeAnimationClip,
} from "./io3d/io3dThreeBridge";

type OriginPartEntry = {
  mesh: string;
  material: string | null;
  textures: string[];
};

type OriginHeroGearSet = {
  armor: string;
  helm: string;
  trinket: string;
  weapon: string;
  hairMode: "none" | "half" | "bind" | "full";
};

type OriginHeroesManifest = {
  skeleton: string;
  linkedSkeleton: string;
  baseParts: {
    body: string;
    face: string;
    hair: string;
    halfHair: string;
    bindHair?: string;
  };
  parts: Record<string, OriginPartEntry>;
  heroes: Record<HeroId, OriginHeroGearSet>;
  clips: Record<HeroId, Record<string, string>>;
  castEffects: Record<HeroId, {
    bombPart?: string;
    props?: Partial<Record<GearSlot, [string, string, string]>>;
  }>;
};

type CachedPart = {
  msh: IoMeshData;
  materials: IoMaterialDef[];
  textures: Map<string, THREE.Texture>;
};

export type OriginCharacterInstance = {
  root: THREE.Group;
  effects: OriginEffects;
  statusEffects: OriginEffects;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentClip: string | null;
  playClip: (name: string, loop?: boolean, forceRestart?: boolean) => void;
  syncEquippedGear: (
    heroId: HeroId,
    equippedGear: Record<GearSlot, string | null>,
    phase?: { slot: GearSlot | null; clip: string; bomb: boolean }
  ) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const BASE_URL = "/assets/origin/heroes";
// Scale Lost Saga crouched combat stance to match San Saga ~2.0m hurtbox height.
const ORIGIN_CHAR_OPTS = { scale: 0.0135, flipZ: true };

let manifestPromise: Promise<OriginHeroesManifest | null> | null = null;
let sharedSkelPromise: Promise<{
  main: IoSkeletonData;
  linked: IoSkeletonData;
} | null> | null = null;
const partCache = new Map<string, Promise<CachedPart | null>>();
// Clips are immutable on the common skeleton. Actions stay instance-local.
const clipCache = new Map<string, THREE.AnimationClip>();
const aniCache = new Map<string, Promise<IoAnimationData | null>>();
const textureCache = new Map<string, Promise<THREE.Texture | null>>();

function fetchManifest(): Promise<OriginHeroesManifest | null> {
  if (manifestPromise) return manifestPromise;
  manifestPromise = fetch(`${BASE_URL}/manifest.json`)
    .then(async (res) => {
      if (!res.ok) return null;
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("text/html")) return null;
      return (await res.json()) as OriginHeroesManifest;
    })
    .catch(() => null);
  return manifestPromise;
}

function fetchSkeletonPair(
  manifest: OriginHeroesManifest
): Promise<{ main: IoSkeletonData; linked: IoSkeletonData } | null> {
  if (sharedSkelPromise) return sharedSkelPromise;
  sharedSkelPromise = Promise.all([
    fetch(`${BASE_URL}/skeletons/${manifest.skeleton}`).then((r) => {
      if (!r.ok) throw new Error("skl fetch failed");
      return r.arrayBuffer();
    }),
    fetch(`${BASE_URL}/skeletons/${manifest.linkedSkeleton}`).then((r) => {
      if (!r.ok) throw new Error("linked skl fetch failed");
      return r.arrayBuffer();
    }),
  ])
    .then(([mainBuf, linkedBuf]) => ({
      main: parseSkl(mainBuf),
      linked: parseSkl(linkedBuf),
    }))
    .catch(() => null);
  return sharedSkelPromise;
}

function fetchTexture(texName: string): Promise<THREE.Texture | null> {
  const key = texName.toLowerCase();
  const cached = textureCache.get(key);
  if (cached) return cached;
  const p = fetch(`${BASE_URL}/textures/${texName}`)
    .then(async (res) => {
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      return buildThreeDdsTexture(parseDds(buf));
    })
    .catch(() => null);
  textureCache.set(key, p);
  return p;
}

function fetchPart(
  manifest: OriginHeroesManifest,
  partName: string
): Promise<CachedPart | null> {
  const cached = partCache.get(partName);
  if (cached) return cached;
  const entry = manifest.parts[partName];
  if (!entry) return Promise.resolve(null);

  const p = Promise.all([
    fetch(`${BASE_URL}/meshes/${entry.mesh}`).then((r) => {
      if (!r.ok) throw new Error(`mesh ${entry.mesh}`);
      return r.arrayBuffer();
    }),
    entry.material
      ? fetch(`${BASE_URL}/materials/${entry.material}`).then((r) =>
          r.ok ? r.text() : ""
        )
      : Promise.resolve(""),
    Promise.all(
      entry.textures.map(async (texName) => ({
        key: texName.toLowerCase(),
        tex: await fetchTexture(texName),
      }))
    ),
  ])
    .then(([mshBuf, matText, texEntries]) => {
      const textures = new Map<string, THREE.Texture>();
      for (const t of texEntries) {
        if (t.tex) textures.set(t.key, t.tex);
      }
      return {
        msh: parseMsh(mshBuf),
        materials: matText ? parseMaterialTxt(matText) : [],
        textures,
      };
    })
    .catch(() => null);

  partCache.set(partName, p);
  return p;
}

/** Reuse the equipped part in its bind pose, centred around the pickup ring. */
export async function loadDroppedPart(slot: GearSlot, skillId: string) {
  const manifest = await fetchManifest();
  if (!manifest) return null;
  const name = manifest.heroes[resolveHeroIdForSkill(skillId)][slot];
  const part = await fetchPart(manifest, name);
  if (!part) return null;
  const mesh = buildThreeMultiMaterialMesh(part.msh, part.materials, part.textures, ORIGIN_CHAR_OPTS);
  mesh.geometry.center();
  mesh.geometry.computeBoundingSphere();
  const radius = mesh.geometry.boundingSphere?.radius || 1;
  const size = slot === "weapon" ? 0.76 : 0.47;
  mesh.scale.setScalar(size / radius);
  mesh.position.y = size * 0.45;
  // The static mesh builder clones the part's textures to select UV channels.
  for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.addEventListener("dispose", () => {
        mat.map?.dispose();
        mat.lightMap?.dispose();
      });
    }
  }
  return mesh;
}

function fetchAni(fileName: string): Promise<IoAnimationData | null> {
  const cached = aniCache.get(fileName);
  if (cached) return cached;
  const p = fetch(`${BASE_URL}/animations/${fileName}`)
    .then(async (res) => {
      if (!res.ok) return null;
      return parseAni(await res.arrayBuffer());
    })
    .catch(() => null);
  aniCache.set(fileName, p);
  return p;
}

/**
 * Loads a playable Lost Saga character assembled from locally extracted
 * `.skl` (`human_man.skl` + `normal.skl`), `.msh`, `.txt`, `.dds`, and `.ani` files.
 * Returns `null` cleanly if `/assets/origin/heroes/manifest.json` is unavailable.
 */
export async function loadOriginCharacter(
  heroId: HeroId
): Promise<OriginCharacterInstance | null> {
  const manifest = await fetchManifest();
  if (!manifest) return null;

  const skelPair = await fetchSkeletonPair(manifest);
  if (!skelPair) return null;

  const builtSkel = buildThreeSkeleton(
    skelPair.main,
    ORIGIN_CHAR_OPTS,
    skelPair.linked
  );

  const root = new THREE.Group();
  root.name = `OriginHero_${heroId}`;
  // After flipZ, Lost Saga .ani poses already face +Z in Three.js
  for (const rb of builtSkel.rootBones) {
    root.add(rb);
  }

  const partsGroup = new THREE.Group();
  partsGroup.name = "OriginParts";
  root.add(partsGroup);

  const mountedParts = new Map<string, THREE.SkinnedMesh>();
  const mountedOutlines = new Map<string, THREE.SkinnedMesh>();
  const loadingParts = new Set<string>();
  let disposed = false;

  const mountPartSync = (partName: string, data: CachedPart) => {
    if (disposed || mountedParts.has(partName)) return;
    const skinned = buildThreeSkinnedPart(
      data.msh,
      data.materials,
      data.textures,
      builtSkel.skeleton,
      ORIGIN_CHAR_OPTS
    );
    skinned.name = `Part_${partName}`;
    partsGroup.add(skinned);
    mountedParts.set(partName, skinned);

    if (partName !== manifest.baseParts.face && data.materials.some(m => m.outlineColor)) {
      const outline = buildThreeSkinnedOutline(skinned, data.materials, 0.0055);
      outline.name = `Outline_${partName}`;
      partsGroup.add(outline);
      mountedOutlines.set(partName, outline);
    }

    if (lastDesiredParts) {
      const show = lastDesiredParts.has(partName);
      skinned.visible = show;
      const outline = mountedOutlines.get(partName);
      if (outline) outline.visible = show;
    }
  };

  const ensurePartVisible = (partName: string, visible: boolean) => {
    const existing = mountedParts.get(partName);
    if (existing) {
      existing.visible = visible;
      const existingOutline = mountedOutlines.get(partName);
      if (existingOutline) existingOutline.visible = visible;
      return;
    }
    if (!visible || loadingParts.has(partName)) return;
    loadingParts.add(partName);
    void fetchPart(manifest, partName).then((data) => {
      loadingParts.delete(partName);
      if (disposed || !data) return;
      mountPartSync(partName, data);
    });
  };

  let lastDesiredParts: Set<string> | null = null;
  let lastGearKey = "";

  const syncEquippedGear = (
    currentHeroId: HeroId,
    equippedGear: Record<GearSlot, string | null>,
    phase?: { slot: GearSlot | null; clip: string; bomb: boolean }
  ) => {
    const item = phase?.slot && equippedGear[phase.slot];
    const owner = item && resolveHeroIdForSkill(item);
    const propSet = owner && phase?.slot && manifest.castEffects[owner]?.props?.[phase.slot];
    const clip = phase?.clip ?? "";
    const prop = propSet && !clip.includes("ready_") && propSet[clip.startsWith("finish_") ? 2 : clip.startsWith("loop_") ? 1 : 0];
    const bomb = phase?.bomb && manifest.castEffects.captain_hook.bombPart;
    const key = `${currentHeroId}|${equippedGear.weapon ?? ""}|${equippedGear.armor ?? ""}|${equippedGear.helm ?? ""}|${equippedGear.trinket ?? ""}`;
    const visibleKey = [key, prop, bomb].join("|");
    if (visibleKey === lastGearKey) return;
    lastGearKey = visibleKey;

    // Mixed gear uses its own owner's animation on the common skeleton.
    for (const slot of GEAR_SLOTS) {
      const id = equippedGear[slot];
      if (!id) continue;
      const owner = resolveHeroIdForSkill(id);
      if (owner === currentHeroId) continue;
      if (slot === "armor") {
        for (const [key, file] of Object.entries(manifest.clips[owner])) {
          if (key.startsWith("tumble_")) void loadClip(id + "_" + key, file);
        }
      }
      if (slot === "weapon") {
        for (const [key, file] of Object.entries(manifest.clips[owner])) {
          if (!key.includes("skill_")) void loadClip(id + "_" + key, file);
        }
      }
      for (const prefix of ["skill_", "ready_", "jump_skill_", "jump_ready_", "loop_", "finish_",
          "down_skill_", "down_ready_", "follow_skill_", "stand_skill_", "attack_skill_"]) {
        const clip = prefix + slot;
        const file = manifest.clips[owner]?.[clip];
        if (file) void loadClip(id + "_" + clip, file);
      }
    }

    const desired = new Set<string>();
    desired.add(manifest.baseParts.face);

    // Show the base outfit while this slot is empty.
    if (equippedGear.armor === null) {
      desired.add(manifest.baseParts.body);
    } else {
      const armorOwner = resolveHeroIdForSkill(equippedGear.armor);
      desired.add(manifest.heroes[armorOwner].armor);
    }

    // Helm & Hair rule (exact Lost Saga behavior)
    if (equippedGear.helm === null) {
      desired.add(manifest.baseParts.hair);
    } else {
      const helmOwner = resolveHeroIdForSkill(equippedGear.helm);
      const gearSet = manifest.heroes[helmOwner];
      desired.add(gearSet.helm);
      if (gearSet.hairMode === "half") {
        desired.add(manifest.baseParts.halfHair);
      } else if (gearSet.hairMode === "bind" && manifest.baseParts.bindHair) {
        desired.add(manifest.baseParts.bindHair);
      } else if (gearSet.hairMode === "full") {
        desired.add(manifest.baseParts.hair);
      }
    }

    // Trinket (cloak / quiver / horns)
    if (equippedGear.trinket !== null) {
      const trinketOwner = resolveHeroIdForSkill(equippedGear.trinket);
      desired.add(manifest.heroes[trinketOwner].trinket);
    }

    // Weapon
    if (equippedGear.weapon !== null) {
      const weaponOwner = resolveHeroIdForSkill(equippedGear.weapon);
      desired.add(manifest.heroes[weaponOwner].weapon);
    }

    if (prop && owner && phase?.slot) {
      // The spare revolver is in the left hand. The shock effect covers both forearms.
      if (prop !== "western_gun_left" && prop !== "eff_space_armor") {
        if (equippedGear.weapon) desired.delete(manifest.heroes[resolveHeroIdForSkill(equippedGear.weapon)].weapon);
        if (phase.slot === "trinket") desired.delete(manifest.heroes[owner].trinket);
      }
      desired.add(prop);
    }
    if (bomb) desired.add(bomb);
    lastDesiredParts = desired;

    // Hide previously mounted parts no longer desired
    for (const [name, mesh] of mountedParts) {
      const show = desired.has(name);
      mesh.visible = show;
      const outline = mountedOutlines.get(name);
      if (outline) outline.visible = show;
    }
    // Mount any newly desired parts
    for (const name of desired) {
      ensurePartVisible(name, true);
    }
  };

  // Preload default set immediately so hero appears complete on frame 1
  const defaultSet = manifest.heroes[heroId];
  const initialLoads = [
    manifest.baseParts.face,
    manifest.baseParts.body,
    manifest.baseParts.hair,
    manifest.baseParts.halfHair,
    ...(manifest.baseParts.bindHair ? [manifest.baseParts.bindHair] : []),
    defaultSet.armor,
    defaultSet.helm,
    defaultSet.trinket,
    defaultSet.weapon,
    ...new Set(Object.values(manifest.castEffects[heroId]?.props ?? {}).flat()),
    ...(manifest.castEffects[heroId]?.bombPart ? [manifest.castEffects[heroId].bombPart!] : []),
  ];
  const loadedInitial = await Promise.all(
    initialLoads.map(async (p) => ({
      name: p,
      data: await fetchPart(manifest, p),
    }))
  );
  for (const item of loadedInitial) {
    if (item.data) {
      mountPartSync(item.name, item.data);
      const mesh = mountedParts.get(item.name);
      if (mesh) mesh.visible = false;
      const outline = mountedOutlines.get(item.name);
      if (outline) outline.visible = false;
    }
  }

  // Preload & build animation clips for this hero
  const heroClipMap = manifest.clips[heroId] ?? {};
  const mixerRoot = builtSkel.rootBones[0] ?? root;
  const mixer = new THREE.AnimationMixer(mixerRoot);
  const actions = new Map<string, THREE.AnimationAction>();

  async function loadClip(clipKey: string, fileName: string) {
    if (actions.has(clipKey)) return;
    const ani = await fetchAni(fileName);
    if (!ani || disposed || actions.has(clipKey)) return;
    const key = fileName + "/" + clipKey;
    let clip = clipCache.get(key);
    if (!clip) {
      // Skills include local jumps and turns on Bip01. Locomotion alone needs
      // a pinned root because the simulation already moves the character.
      const authoredRoot = clipKey.startsWith("impact_") ||
        (fileName !== "boxer_sd_jump_action.ani" && /(?:^|_)(?:skill|ready|loop|finish)_(?:weapon|armor|helm|trinket)$/.test(clipKey));
      clip = buildThreeAnimationClip(
        ani, clipKey, ORIGIN_CHAR_OPTS, builtSkel.linkOffsetRates, !authoredRoot, builtSkel.restPositions
      );
      clipCache.set(key, clip);
    }
    actions.set(clipKey.toLowerCase(), mixer.clipAction(clip));
  }

  await Promise.all(Object.entries(heroClipMap).map(([key, file]) => loadClip(key, file)));

  const instance: OriginCharacterInstance = {
    root,
    effects: new OriginEffects(root, builtSkel.boneByName, ORIGIN_CHAR_OPTS.scale, fetchTexture, builtSkel.skeleton),
    statusEffects: new OriginEffects(root, builtSkel.boneByName, ORIGIN_CHAR_OPTS.scale),
    mixer,
    actions,
    currentClip: null,
    playClip(name: string, loop = true, forceRestart = false) {
      const requested = name.toLowerCase();
      // A mixed gear clip can still be loading. Keep the fallback's real
      // name so the next update can start the requested action once it exists.
      const key = this.actions.has(requested) ? requested : "idle";
      if (!forceRestart && this.currentClip === key) return;
      const next = this.actions.get(key);
      if (!next) return;
      const prev = this.currentClip ? this.actions.get(this.currentClip) : undefined;
      for (const act of this.actions.values()) {
        if (act !== prev && act !== next) {
          act.stop();
        }
      }
      next.stopFading();
      next.reset();
      next.setEffectiveTimeScale(1);
      next.setEffectiveWeight(1);
      next.setLoop(
        loop ? THREE.LoopRepeat : THREE.LoopOnce,
        loop ? Infinity : 1
      );
      next.clampWhenFinished = !loop;
      if (prev && prev !== next) {
        prev.stopFading();
        prev.enabled = true;
        prev.setEffectiveWeight(1);
        next.crossFadeFrom(prev, loop ? 0.055 : 0.035, false);
      }
      next.play();
      this.currentClip = key;
    },
    syncEquippedGear,
    update(dt: number) {
      mixer.update(dt);
    },
    dispose() {
      disposed = true;
      this.effects.dispose();
      this.statusEffects.dispose();
      mixer.stopAllAction();
      mixer.uncacheRoot(mixerRoot);
      for (const mesh of mountedParts.values()) {
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const m of mats) m.dispose();
      }
      for (const outline of mountedOutlines.values()) {
        const mats = Array.isArray(outline.material)
          ? outline.material
          : [outline.material];
        for (const m of mats) m.dispose();
      }
      mountedOutlines.clear();
      mountedParts.clear();
    },
  };

  if (instance.actions.has("idle")) {
    instance.playClip("idle", true);
  }

  return instance;
}
