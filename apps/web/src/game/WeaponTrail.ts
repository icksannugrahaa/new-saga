import * as THREE from "three";

export type TrailCue = {
  bone: string;
  from: [number, number, number];
  to: [number, number, number];
  texture: string;
  clip: string;
  segments: number;
  sampleHz: number;
  start: number;
  end: number;
  span: number;
  pre: number;
  frames: number;
};

type Paths = { from: THREE.CatmullRomCurve3; to: THREE.CatmullRomCurve3 };
const paths = new WeakMap<THREE.AnimationClip, Map<TrailCue, Paths>>();

// Sample the hand's ancestor chain at the ANI event's frequency rather than
// the render FPS. Use the weapon skin's inverse bind matrix for both anchors.
function samplePaths(clip: THREE.AnimationClip, cue: TrailCue, bone: THREE.Bone, inverse: THREE.Matrix4, scale: number) {
  let cache = paths.get(clip);
  if (!cache) paths.set(clip, cache = new Map());
  const existing = cache.get(cue);
  if (existing) return existing;

  const tracks = new Map(clip.tracks.map(track => [track.name, track.InterpolantFactoryMethodLinear()]));
  const chain = [];
  for (let node: THREE.Object3D | null = bone; node instanceof THREE.Bone; node = node.parent) {
    chain.unshift({
      pos: tracks.get(node.name + ".position"), rot: tracks.get(node.name + ".quaternion"),
      position: node.position.clone(), quaternion: node.quaternion.clone(),
    });
  }
  const local = ([x,y,z]: number[]) => new THREE.Vector3(x,y,-z).multiplyScalar(scale).applyMatrix4(inverse);
  const a = local(cue.from), b = local(cue.to);
  const from = [], to = [];
  const transform = new THREE.Matrix4(), matrix = new THREE.Matrix4(), unit = new THREE.Vector3(1,1,1);
  const steps = Math.max(2, Math.ceil((cue.end - cue.start) * cue.sampleHz / 1000));
  for (let i = 0; i <= steps; i++) {
    const t = THREE.MathUtils.lerp(cue.start, cue.end, i / steps) / 1000;
    transform.identity();
    for (const { pos, rot, position, quaternion } of chain) {
      if (pos) position.fromArray(pos.evaluate(t));
      if (rot) quaternion.fromArray(rot.evaluate(t));
      transform.multiply(matrix.compose(position, quaternion, unit));
    }
    from.push(a.clone().applyMatrix4(transform));
    to.push(b.clone().applyMatrix4(transform));
  }
  const result = {
    from: new THREE.CatmullRomCurve3(from, false, "catmullrom"),
    to: new THREE.CatmullRomCurve3(to, false, "catmullrom"),
  };
  cache.set(cue, result);
  return result;
}

export class WeaponTrail {
  private ribbon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private positions: THREE.BufferAttribute;
  private curves: Paths;
  private point = new THREE.Vector3();
  private msPerFrame: number;
  private cue: TrailCue;

  constructor(cue: TrailCue, bone: THREE.Bone, inverse: THREE.Matrix4, scale: number,
              texture: THREE.Texture, root: THREE.Group, clip: THREE.AnimationClip) {
    this.cue = cue;
    this.msPerFrame = clip.duration * 1000 / cue.frames;
    this.curves = samplePaths(clip, cue, bone, inverse, scale);
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(cue.segments * 6), 3);
    geometry.setAttribute("position", this.positions);
    const indices = [], uv = [];
    for (let i = 0; i < cue.segments; i++) {
      const u = i / (cue.segments - 1);
      uv.push(u, 0, u, 1);
      const v = i * 2;
      if (i) indices.push(v-2, v-1, v, v, v-1, v+1);
    }
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    this.ribbon = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false, opacity: 0.85,
    }));
    this.ribbon.frustumCulled = false;
    root.add(this.ribbon);
  }

  sync(frame: number) {
    const { pre, start, end, span, segments } = this.cue;
    const now = (frame - pre) * this.msPerFrame;
    // ioMeshTrailer retains the final strip for one span then closes it over 200 ms.
    const close = THREE.MathUtils.clamp((now - end - Math.min(span, end - start)) / 200, 0, 1);
    this.ribbon.visible = now > start && close < 1;
    if (!this.ribbon.visible) return;
    const head = Math.min(now, end);
    const tail = THREE.MathUtils.lerp(Math.max(start, head - span), head, close);
    for (let i = 0; i < segments; i++) {
      // At the first visible frame, lerp can round a fraction below start.
      // CatmullRomCurve3 expects a parameter inside the closed unit interval.
      const time = THREE.MathUtils.lerp(tail, head, i / (segments - 1));
      const t = THREE.MathUtils.clamp((time - start) / (end - start), 0, 1);
      this.curves.from.getPoint(t, this.point);
      this.positions.setXYZ(2*i, this.point.x, this.point.y, this.point.z);
      this.curves.to.getPoint(t, this.point);
      this.positions.setXYZ(2*i+1, this.point.x, this.point.y, this.point.z);
    }
    this.positions.needsUpdate = true;
  }

  dispose() {
    this.ribbon.removeFromParent();
    this.ribbon.geometry.dispose();
    this.ribbon.material.dispose();
  }
}
