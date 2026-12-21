import { WeaponTrail, type TrailCue } from "./WeaponTrail";
import * as THREE from "three";
import { parseMsh } from "@san-saga/shared";
import { buildThreeMesh } from "./io3d/io3dThreeBridge";

export function contactKey(id: string, index?: number) {
  return index ? id + "#" + index : id;
}

type Layer = {
  mesh?: string;
  solid?: boolean;
  glow?: string;
  rotation?: [number, number, number, number];
  yaw?: number;
  texture: string;
  w: number;
  h: number;
  bone: string;
  wait: number;
  life: number;
  offset: number[];
  alpha: number[];
  color: number[];
  scale: number[];
  add: boolean;
  plane: boolean;
  angles: number[];
  count: number;
  emitRate?: number;
  detached?: boolean;
  speed: number;
  dir: number[];
  spread: number;
};
type ScaleCue = { bone: string; start: number; end: number; ramp: number; size: [number, number, number] };
type Pack = {
  trails?: Record<string, TrailCue[]>;
  scales?: Record<string, ScaleCue[]>;
  cues: Record<string, [number, string][]>;
  effects: Record<string, Layer[]>;
};
type LiveLayer = {
  object: THREE.Sprite | THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial | THREE.MeshBasicMaterial[]>;
  layer: Layer;
  start: number;
  origin: THREE.Vector3;
  velocity: THREE.Vector3;
  opacity: number;
  emission?: { cycle: number; position: THREE.Vector3 };
};
const plane = new THREE.PlaneGeometry(1, 1);
let pack: Pack | undefined;
let loading: Promise<void> | undefined;
const geometries = new Map<string, THREE.BufferGeometry>();
const textures = new Map<string, THREE.Texture>();

// Each source curve is a series of [normalised time, value, ...] tuples.
function sample(curve: number[], size: number, channel: number, t: number, fallback: number) {
  if (!curve.length) return fallback;
  const stride = size + 1;
  let i = 0;
  while (i + stride < curve.length && curve[i + stride] <= t) i += stride;
  const current = curve[i + channel];
  if (i + stride >= curve.length || t <= curve[i]) return current;
  const fraction = (t - curve[i]) / (curve[i + stride] - curve[i]);
  return THREE.MathUtils.lerp(current, curve[i + stride + channel], fraction);
}

// Character layers follow their biped and the action clock. World effects
// reuse the same textures and geometry without inheriting a character pose.
export class OriginEffects {
  private trails: WeaponTrail[] = [];
  private sizes: { bone: THREE.Bone; cue: ScaleCue }[] = [];
  private live: LiveLayer[] = [];
  private move: string | null = null;

  constructor(
    readonly root = new THREE.Group(),
    private bones = new Map<string, THREE.Bone>(),
    private scale = 0.01,
    fetchTexture?: (file: string) => Promise<THREE.Texture | null>,
    private skeleton?: THREE.Skeleton
  ) {
    if (!fetchTexture) return;
    loading ??= fetch("/assets/heroes/effects.json")
      .then(response => response.json())
      .then(async (data: Pack) => {
        const layers = Object.values(data.effects).flat();
        const files = new Set(layers.map(layer => layer.texture));
        for (const layer of layers) if (layer.glow) files.add(layer.glow);
        for (const cue of Object.values(data.trails ?? {}).flat()) files.add(cue.texture);
        const meshes = new Set(layers.flatMap(layer => layer.mesh ? [layer.mesh] : []));
        await Promise.all([...meshes].map(async name => {
          const response = await fetch("/assets/heroes/meshes/" + name + ".msh");
          if (!response.ok) return;
          const msh = parseMsh(await response.arrayBuffer());
          const material = new THREE.MeshBasicMaterial();
          const model = buildThreeMesh(msh, undefined, material, { scale: this.scale, flipZ: true });
          material.dispose();
          geometries.set(name, model.geometry);
        }));
        await Promise.all([...files].map(async file => {
          const texture = await fetchTexture(file);
          if (texture) textures.set(file, texture);
        }));
        pack = data;
      })
      .catch(() => { /* An effect load failure should not block character loading. */ });
  }

  static supports(name: string) {
    return !!(pack?.cues[name]?.length || pack?.trails?.[name]?.length);
  }

  get duration() {
    return this.live.reduce((max, item) => Math.max(max, item.start + item.layer.life), 0);
  }

  sync(move: string | null, frame: number, repeat = false, clip?: THREE.AnimationClip) {
    if (!pack) return;
    if (this.move !== move) {
      this.dispose();
      this.move = move;
      if (move && this.skeleton) {
        for (const cue of pack.scales?.[move] ?? []) {
          const bone = this.bones.get(cue.bone);
          if (bone) this.sizes.push({ bone, cue });
        }
      }
      for (const [at, name] of (move && pack.cues[move]) || []) {
        for (const layer of pack.effects[name]) {
          const map = textures.get(layer.texture);
          if (!map && !layer.solid) continue;
          const floor = !layer.mesh && (move?.startsWith("target:") || layer.plane || layer.texture.startsWith("magic_circle"));
          // Stagger a small pool of overlapping sprites for sustained emitters.
          const count = layer.emitRate ? Math.min(4, Math.ceil(layer.emitRate * layer.life / 60)) :
            layer.speed || layer.angles?.[0] !== layer.angles?.[1] ? layer.count : 1;
          for (let i = 0; i < count; i++) {
            const options = {
              map: map ?? null, transparent: !layer.solid, depthWrite: !!layer.solid, toneMapped: false,
              blending: layer.add ? THREE.AdditiveBlending : THREE.NormalBlending,
            } as const;
            let object: LiveLayer["object"];
            if (layer.mesh) {
              const geometry = geometries.get(layer.mesh);
              if (!geometry) continue;
              const body = new THREE.MeshBasicMaterial({ ...options, side: THREE.DoubleSide });
              if (layer.solid) {
                if (!map) body.color.set(0x353535);
                if (!geometry.boundingBox) geometry.computeBoundingBox();
              }
              const glow = layer.glow && textures.get(layer.glow);
              object = new THREE.Mesh(geometry, glow ? [body, new THREE.MeshBasicMaterial({
                map: glow, side: THREE.DoubleSide, transparent: true, depthWrite: false,
                toneMapped: false, blending: THREE.AdditiveBlending,
              })] : body);
              if (layer.rotation) {
                const [x,y,z,w] = layer.rotation;
                object.quaternion.set(-x,-y,z,w).normalize();
              }
              object.rotateY(-THREE.MathUtils.degToRad(layer.yaw ?? 0));
            } else if (floor) {
              object = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ ...options, side: THREE.DoubleSide }));
              object.rotation.x = -Math.PI / 2;
            } else {
              const material = new THREE.SpriteMaterial(options);
              const [first = 0, last = first] = layer.angles ?? [];
              material.rotation = THREE.MathUtils.degToRad(first + (last - first) * (i + 0.5) / count);
              object = new THREE.Sprite(material);
            }
            const [x = 0, y = 0, z = 0] = layer.offset;
            object.position.set(x, y, -z).multiplyScalar(this.scale);
            const bone = this.bones.get(layer.bone) ?? (layer.bone === "bip01" ? this.bones.get("Bip01") : undefined);
            (bone ?? this.root).add(object);
            const [dx = 0, dy = 0, dz = 0] = layer.dir;
            const velocity = new THREE.Vector3(dx, dy, -dz);
            if (count > 1 && layer.spread) {
              const offset = Math.sin(THREE.MathUtils.degToRad(Math.min(90, layer.spread)));
              const angle = 2 * Math.PI * i / count;
              velocity.x += Math.cos(angle) * offset;
              velocity.z += Math.sin(angle) * offset;
            }
            velocity.normalize().multiplyScalar((layer.speed || 0) * this.scale / 60);
            const phase = layer.emitRate ? Math.floor(i * layer.life / count) : 0;
            const emission = layer.detached ? { cycle: -1, position: new THREE.Vector3() } : undefined;
            this.live.push({ object, layer, start: at + layer.wait + phase, origin: object.position.clone(), emission,
              velocity, opacity: layer.mesh && !layer.add ? 1 : (layer.add ? 0.76 : 0.58) / Math.sqrt(count) });
          }
        }
      }
    }
    for (const { bone, cue } of this.sizes) {
      const weight = THREE.MathUtils.clamp(Math.min(frame - cue.start, cue.end - frame) / cue.ramp, 0, 1);
      const [x, y, z] = cue.size;
      bone.scale.set(1 + weight * (x-1), 1 + weight * (y-1), 1 + weight * (z-1));
    }
    // Windup and main attack use different clips, including on borrowed gear.
    if (!this.trails.length && clip && move && this.skeleton) {
      for (const cue of pack.trails?.[move] ?? []) {
        if (clip.name !== cue.clip && !clip.name.endsWith("_" + cue.clip)) continue;
        const bone = this.bones.get(cue.bone);
        const map = textures.get(cue.texture);
        if (!bone || !map) continue;
        const inverse = this.skeleton.boneInverses[this.skeleton.bones.indexOf(bone)];
        this.trails.push(new WeaponTrail(cue, bone, inverse, this.scale, map, this.root, clip));
      }
    }
    for (const trail of this.trails) trail.sync(frame);
    for (const { object, layer, start, origin, velocity, opacity, emission } of this.live) {
      const elapsed = frame - start;
      const age = repeat && elapsed >= 0 ? elapsed % layer.life : elapsed;
      const t = age / layer.life;
      object.visible = t >= 0 && t < 1;
      if (!object.visible) continue;
      if (emission && object.parent) {
        // follow_parent none keeps smoke at its emission point during a launch.
        const cycle = Math.floor(elapsed / layer.life);
        if (cycle !== emission.cycle) {
          emission.cycle = cycle;
          object.parent.localToWorld(emission.position.copy(origin));
        }
        object.parent.worldToLocal(object.position.copy(emission.position).addScaledVector(velocity, age));
      } else {
        object.position.copy(origin).addScaledVector(velocity, age);
      }
      const { color, alpha, scale, w, h } = layer;
      const rgb = (index: number) => sample(color, 3, index, t, 255) / 255;
      if (!layer.solid && !Array.isArray(object.material)) {
        object.material.color.setRGB(rgb(1), rgb(2), rgb(3), THREE.SRGBColorSpace);
        object.material.opacity = sample(alpha, 1, 1, t, 1 - t) * opacity;
      }
      if (layer.mesh) {
        object.scale.set(sample(scale, 3, 1, t, 1), sample(scale, 3, 2, t, 1), sample(scale, 3, 3, t, 1));
        continue;
      }
      object.scale.set(
        this.scale * w * sample(scale, 2, 1, t, 1),
        this.scale * h * sample(scale, 2, 2, t, 1), 1
      );
    }
  }

  get floorOffset() {
    const body = this.live.find(item => item.layer.solid)?.object;
    return body instanceof THREE.Mesh ? -(body.geometry.boundingBox?.min.y ?? 0) : 0;
  }

  dispose() {
    for (const { bone } of this.sizes) bone.scale.setScalar(1);
    for (const trail of this.trails) trail.dispose();
    this.trails = [];
    this.sizes = [];
    for (const { object } of this.live) {
      object.removeFromParent();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
      else object.material.dispose();
    }
    this.live = [];
    this.move = null;
  }
}
