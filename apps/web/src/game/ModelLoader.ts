import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export type ModelInstance = {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentClip: string | null;
  playClip: (name: string, loop?: boolean, forceRestart?: boolean) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const loader = new GLTFLoader();
const gltfCache = new Map<string, GLTF | null>();
const pendingCache = new Map<string, Promise<GLTF | null>>();

function hasGltfMagic(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const bytes = new Uint8Array(buf, 0, 4);
  // "glTF" in ASCII: 0x67 0x6C 0x54 0x46
  return (
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  );
}

async function fetchGltfIfPresent(url: string): Promise<GLTF | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("text/html")) return null;
    const buf = await res.arrayBuffer();
    if (!hasGltfMagic(buf)) return null;

    return await new Promise<GLTF | null>((resolve) => {
      loader.parse(
        buf,
        "",
        (gltf) => resolve(gltf),
        () => resolve(null)
      );
    });
  } catch {
    return null;
  }
}

export async function loadModelInstance(url: string): Promise<ModelInstance | null> {
  let gltf: GLTF | null | undefined = gltfCache.get(url);
  if (gltf === undefined) {
    let promise = pendingCache.get(url);
    if (!promise) {
      promise = fetchGltfIfPresent(url).then((result) => {
        gltfCache.set(url, result);
        pendingCache.delete(url);
        return result;
      });
      pendingCache.set(url, promise);
    }
    gltf = await promise;
  }

  if (!gltf) return null;

  const root = cloneSkinned(gltf.scene);
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of gltf.animations) {
    actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
  }

  const instance: ModelInstance = {
    root,
    mixer,
    actions,
    currentClip: null,
    playClip(name: string, loop = true, forceRestart = false) {
      const key = name.toLowerCase();
      if (!forceRestart && this.currentClip === key) return;
      const next = this.actions.get(key) ?? this.actions.get("idle");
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
        next.crossFadeFrom(prev, 0.08, false);
      }
      next.play();
      this.currentClip = key;
    },
    update(dt: number) {
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };

  if (instance.actions.has("idle")) {
    instance.playClip("idle", true);
  }

  return instance;
}
