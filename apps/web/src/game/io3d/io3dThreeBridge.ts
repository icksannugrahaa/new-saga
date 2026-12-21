import * as THREE from "three";
import type {
  IoAnimationData,
  IoCollisionMeshData,
  IoDdsData,
  IoMaterialDef,
  IoMeshData,
  IoSkeletonData,
} from "@san-saga/shared";

export type Io3dConvertOptions = {
  /** Scale factor from Lost Saga centimeters to Three.js meters (default: 0.01). */
  scale?: number;
  /** Flip Z axis (and reverse triangle winding / negate quat x,y) for LH→RH conversion (default: true). */
  flipZ?: boolean;
};

export type BuiltIo3dSkeleton = {
  rootBones: THREE.Bone[];
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
  boneByName: Map<string, THREE.Bone>;
  linkOffsetRates: Map<string, number>;
  restPositions: Map<string, [number, number, number]>;
};

const DEFAULT_SCALE = 0.01;
const DEFAULT_FLIP_Z = true;
// Explicit identity bindMatrix prevents Three.js SkinnedMesh.bind() from calling
// skeleton.calculateInverses() and overwriting linked-skeleton boneInverses with live poses.
const IDENTITY_BIND_MATRIX = new THREE.Matrix4();

function convertObjectTM(
  m: Float32Array,
  scale: number,
  flipZ: boolean
): THREE.Matrix4 {
  const s = flipZ ? -1 : 1;
  return new THREE.Matrix4().set(
    m[0],     m[4],     s * m[8],  m[12] * scale,
    m[1],     m[5],     s * m[9],  m[13] * scale,
    s * m[2], s * m[6], m[10],     s * m[14] * scale,
    0,        0,        0,         1
  );
}

function ensureSmoothOutlineNormal(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute("outlineNormal")) return;
  const posAttr = geometry.getAttribute("position");
  const nrmAttr = geometry.getAttribute("normal");
  if (!posAttr || !nrmAttr) return;

  const accum = new Map<string, [number, number, number]>();
  for (let i = 0; i < posAttr.count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 10000)},${Math.round(posAttr.getY(i) * 10000)},${Math.round(posAttr.getZ(i) * 10000)}`;
    const cur = accum.get(key);
    const nx = nrmAttr.getX(i);
    const ny = nrmAttr.getY(i);
    const nz = nrmAttr.getZ(i);
    if (cur) {
      cur[0] += nx;
      cur[1] += ny;
      cur[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  const smooth = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 10000)},${Math.round(posAttr.getY(i) * 10000)},${Math.round(posAttr.getZ(i) * 10000)}`;
    const sum = accum.get(key)!;
    const len = Math.hypot(sum[0], sum[1], sum[2]);
    if (len > 1e-5) {
      smooth[i * 3] = sum[0] / len;
      smooth[i * 3 + 1] = sum[1] / len;
      smooth[i * 3 + 2] = sum[2] / len;
    } else {
      smooth[i * 3] = nrmAttr.getX(i);
      smooth[i * 3 + 1] = nrmAttr.getY(i);
      smooth[i * 3 + 2] = nrmAttr.getZ(i);
    }
  }
  geometry.setAttribute("outlineNormal", new THREE.Float32BufferAttribute(smooth, 3));
}

function resolveOptions(opts?: Io3dConvertOptions): {
  scale: number;
  flipZ: boolean;
} {
  return {
    scale: opts?.scale ?? DEFAULT_SCALE,
    flipZ: opts?.flipZ ?? DEFAULT_FLIP_Z,
  };
}

function convertPos(
  x: number,
  y: number,
  z: number,
  scale: number,
  flipZ: boolean
): [number, number, number] {
  return [x * scale, y * scale, flipZ ? -z * scale : z * scale];
}

function convertQuat(
  x: number,
  y: number,
  z: number,
  w: number,
  flipZ: boolean
): [number, number, number, number] {
  return flipZ ? [-x, -y, z, w] : [x, y, z, w];
}

function assembleBoneHierarchy(
  skl: IoSkeletonData,
  scale: number,
  flipZ: boolean
): {
  rootBones: THREE.Bone[];
  bones: THREE.Bone[];
  boneByName: Map<string, THREE.Bone>;
} {
  const bones: THREE.Bone[] = [];
  const boneByName = new Map<string, THREE.Bone>();

  for (const biped of skl.bipeds) {
    const bone = new THREE.Bone();
    bone.name = biped.name;
    const [px, py, pz] = convertPos(
      biped.localPos[0],
      biped.localPos[1],
      biped.localPos[2],
      scale,
      flipZ
    );
    bone.position.set(px, py, pz);

    const [qx, qy, qz, qw] = convertQuat(
      biped.localRot[0],
      biped.localRot[1],
      biped.localRot[2],
      biped.localRot[3],
      flipZ
    );
    bone.quaternion.set(qx, qy, qz, qw);
    bone.updateMatrix();

    bones.push(bone);
    boneByName.set(biped.name, bone);
  }

  const rootBones: THREE.Bone[] = [];
  for (let i = 0; i < skl.bipeds.length; i++) {
    const biped = skl.bipeds[i];
    const bone = bones[i];
    const parent =
      biped.parentName.length > 0
        ? boneByName.get(biped.parentName)
        : undefined;
    if (parent && parent !== bone) {
      parent.add(bone);
    } else {
      rootBones.push(bone);
    }
  }

  for (const root of rootBones) {
    root.updateMatrixWorld(true);
  }

  return { rootBones, bones, boneByName };
}

/**
 * Builds a Three.js `Skeleton` hierarchy from a parsed `.skl` skeleton.
 * When `linkedBindSkl` (e.g. `normal.skl`) is provided, uses its world transforms
 * for inverse bind matrices and computes `linkOffsetRates` matching `ioBiped.cpp`.
 */
export function buildThreeSkeleton(
  skl: IoSkeletonData,
  opts?: Io3dConvertOptions,
  linkedBindSkl?: IoSkeletonData
): BuiltIo3dSkeleton {
  const { scale, flipZ } = resolveOptions(opts);
  const { rootBones, bones, boneByName } = assembleBoneHierarchy(
    skl,
    scale,
    flipZ
  );

  const restPositions = new Map<string, [number, number, number]>();
  for (const biped of skl.bipeds) {
    restPositions.set(biped.name, [
      biped.localPos[0],
      biped.localPos[1],
      biped.localPos[2],
    ]);
  }

  const linkOffsetRates = new Map<string, number>();
  let boneInverses: THREE.Matrix4[];

  if (linkedBindSkl) {
    const linkedBipedByName = new Map(
      linkedBindSkl.bipeds.map((b) => [b.name, b])
    );

    boneInverses = bones.map((bone, i) => {
      const ownBiped = skl.bipeds[i];
      const linkedBiped = linkedBipedByName.get(bone.name);
      const invRigid = new THREE.Matrix4().copy(bone.matrixWorld).invert();

      if (linkedBiped) {
        const ownLen = Math.hypot(
          ownBiped.localPos[0],
          ownBiped.localPos[1],
          ownBiped.localPos[2]
        );
        const linkLen = Math.hypot(
          linkedBiped.localPos[0],
          linkedBiped.localPos[1],
          linkedBiped.localPos[2]
        );
        linkOffsetRates.set(
          bone.name,
          linkLen > 1e-4 ? ownLen / linkLen : 1.0
        );

        // Exact port of ioRcBiped::MakeOffsetTM & ioBiped::InitializeByRcBiped:
        // m_BipedSpaceTM = inv(normal.objectTM) * human_man.objectTM * human_man.BipedSpaceTM
        // Transposed to column-vector RH: invRigid * manObj * inv(normObj)
        const manObj = convertObjectTM(ownBiped.objectTM, scale, flipZ);
        const normObjInv = convertObjectTM(linkedBiped.objectTM, scale, flipZ).invert();
        return invRigid.multiply(manObj).multiply(normObjInv);
      }

      linkOffsetRates.set(bone.name, 1.0);
      return invRigid;
    });
  } else {
    boneInverses = bones.map((bone) => {
      linkOffsetRates.set(bone.name, 1.0);
      return new THREE.Matrix4().copy(bone.matrixWorld).invert();
    });
  }

  const skeleton = new THREE.Skeleton(bones, boneInverses);
  return {
    rootBones,
    bones,
    skeleton,
    boneByName,
    linkOffsetRates,
    restPositions,
  };
}

/**
 * Builds a Three.js `SkinnedMesh` (when skeleton + weights are present) or `Mesh`
 * from a parsed `.msh` mesh.
 */
export function buildThreeMesh(
  msh: IoMeshData,
  skeleton?: THREE.Skeleton,
  material?: THREE.Material,
  opts?: Io3dConvertOptions
): THREE.Mesh | THREE.SkinnedMesh {
  const { scale, flipZ } = resolveOptions(opts);
  const geometry = new THREE.BufferGeometry();

  if (msh.positions) {
    const pos = new Float32Array(msh.positions.length);
    for (let i = 0; i < msh.positions.length; i += 3) {
      pos[i] = msh.positions[i] * scale;
      pos[i + 1] = msh.positions[i + 1] * scale;
      pos[i + 2] = flipZ ? -msh.positions[i + 2] * scale : msh.positions[i + 2] * scale;
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  }

  if (msh.normals) {
    const nrm = new Float32Array(msh.normals.length);
    for (let i = 0; i < msh.normals.length; i += 3) {
      nrm[i] = msh.normals[i];
      nrm[i + 1] = msh.normals[i + 1];
      nrm[i + 2] = flipZ ? -msh.normals[i + 2] : msh.normals[i + 2];
    }
    geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  }

  if (msh.uv0) {
    const uv = new Float32Array(msh.uv0.length);
    for (let i = 0; i < msh.uv0.length; i += 2) {
      uv[i] = msh.uv0[i];
      // DirectX top-left UV origin -> OpenGL/Three.js bottom-left
      uv[i + 1] = 1.0 - msh.uv0[i + 1];
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }

  if (msh.indices.length > 0) {
    const idx = new Uint16Array(msh.indices.length);
    if (flipZ) {
      for (let i = 0; i < msh.indices.length; i += 3) {
        idx[i] = msh.indices[i];
        idx[i + 1] = msh.indices[i + 2];
        idx[i + 2] = msh.indices[i + 1];
      }
    } else {
      idx.set(msh.indices);
    }
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  for (let i = 0; i < msh.subMeshes.length; i++) {
    const sub = msh.subMeshes[i];
    if (sub.faceCount > 0) {
      geometry.addGroup(sub.indexStart, sub.faceCount * 3, i);
    }
  }

  if (!msh.normals && msh.positions) {
    geometry.computeVertexNormals();
  }

  const mat =
    material ??
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.65,
      metalness: 0.15,
    });

  if (skeleton && msh.skinWeights && msh.skinIndices) {
    // Remap mesh-local bipedIndices to skeleton bone indices when bipedNames are known.
    const mappedIndices = new Uint16Array(msh.skinIndices.length);
    const boneIndexByName = new Map<string, number>();
    for (let i = 0; i < skeleton.bones.length; i++) {
      boneIndexByName.set(skeleton.bones[i].name, i);
    }

    if (msh.bipedNames.length > 0) {
      const remap = msh.bipedNames.map(
        (name) => boneIndexByName.get(name) ?? 0
      );
      for (let i = 0; i < msh.skinIndices.length; i++) {
        const localId = msh.skinIndices[i];
        mappedIndices[i] =
          localId < remap.length ? remap[localId] : Math.min(localId, skeleton.bones.length - 1);
      }
    } else {
      mappedIndices.set(msh.skinIndices);
    }

    geometry.setAttribute(
      "skinIndex",
      new THREE.Uint16BufferAttribute(mappedIndices, 4)
    );
    geometry.setAttribute(
      "skinWeight",
      new THREE.Float32BufferAttribute(msh.skinWeights, 4)
    );

    const mesh = new THREE.SkinnedMesh(geometry, mat);
    mesh.bind(skeleton, IDENTITY_BIND_MATRIX);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a Three.js `AnimationClip` from a parsed `.ani` animation.
 * Applies `linkOffsetRates` (`ioBiped.h:64`) and optionally pins `Bip01` X/Z root motion
 * so characters never drift away from their physics capsule/shadow.
 */
export function buildThreeAnimationClip(
  ani: IoAnimationData,
  name = "io3d_clip",
  opts?: Io3dConvertOptions,
  linkOffsetRates?: Map<string, number>,
  pinRootXZ = false,
  restPositions?: Map<string, [number, number, number]>
): THREE.AnimationClip {
  const { scale, flipZ } = resolveOptions(opts);
  const keyframeTracks: THREE.KeyframeTrack[] = [];

  for (const track of ani.tracks) {
    if (track.keyFrames.length === 0) continue;

    const times = new Float32Array(track.keyFrames.length);
    const positions = new Float32Array(track.keyFrames.length * 3);
    const quaternions = new Float32Array(track.keyFrames.length * 4);
    const linkRate = linkOffsetRates?.get(track.bipedName) ?? 1.0;
    const isRoot = pinRootXZ && track.bipedName === "Bip01";
    const restPos = isRoot ? restPositions?.get("Bip01") : undefined;

    for (let i = 0; i < track.keyFrames.length; i++) {
      const kf = track.keyFrames[i];
      times[i] = kf.timeMs / 1000;

      const rawX = isRoot ? (restPos ? restPos[0] : 0) : kf.trans[0] * linkRate;
      const maxRootY = restPos ? Math.max(95, restPos[1] * 1.28) : 95;
      const rawY = isRoot
        ? Math.max(5, Math.min(maxRootY, kf.trans[1] * linkRate))
        : kf.trans[1] * linkRate;
      const rawZ = isRoot ? (restPos ? restPos[2] : 0) : kf.trans[2] * linkRate;

      const [px, py, pz] = convertPos(rawX, rawY, rawZ, scale, flipZ);
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;

      const [qx, qy, qz, qw] = convertQuat(
        kf.rot[0],
        kf.rot[1],
        kf.rot[2],
        kf.rot[3],
        flipZ
      );
      quaternions[i * 4] = qx;
      quaternions[i * 4 + 1] = qy;
      quaternions[i * 4 + 2] = qz;
      quaternions[i * 4 + 3] = qw;
    }

    keyframeTracks.push(
      new THREE.VectorKeyframeTrack(
        `${track.bipedName}.position`,
        times,
        positions
      )
    );
    keyframeTracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${track.bipedName}.quaternion`,
        times,
        quaternions
      )
    );
  }

  const duration = Math.max(0, ani.totalTimeMs / 1000);
  return new THREE.AnimationClip(name, duration, keyframeTracks);
}

/**
 * Builds a Three.js `DataTexture` from a decoded `.dds` image.
 * Uses `flipY = true` to match DirectX->OpenGL UV conversion (`v = 1 - v`)
 * and stay consistent with standard PNG/JPG `TextureLoader` textures.
 */
export function buildThreeDdsTexture(dds: IoDdsData): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    dds.rgba,
    dds.width,
    dds.height,
    THREE.RGBAFormat
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Applies a `.dds` or custom Gear Design (GD) texture across all meshes in `target`.
 */
export function applyGearDesignTexture(
  target: THREE.Object3D,
  texture: THREE.Texture
): void {
  target.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.SkinnedMesh;
    if (!mesh.isMesh) return;

    const applyMat = (m: THREE.Material): THREE.Material => {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.map = texture;
        m.color.setHex(0xffffff);
        m.transparent = true;
        m.alphaTest = 0.05;
        m.needsUpdate = true;
        return m;
      }
      return new THREE.MeshStandardMaterial({
        map: texture,
        color: 0xffffff,
        roughness: 0.6,
        metalness: 0.1,
        transparent: true,
        alphaTest: 0.05,
      });
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(applyMat);
    } else if (mesh.material) {
      mesh.material = applyMat(mesh.material);
    }
  });
}

let cachedToonRamp: THREE.DataTexture | null = null;
let cachedOutlineMat: THREE.MeshBasicMaterial | null = null;

/**
 * Returns a cached 3-band toon ramp texture for Lost Saga anime cel-shading.
 */
export function createToonGradientMap(): THREE.DataTexture {
  if (cachedToonRamp) return cachedToonRamp;
  const data = new Uint8Array([110, 195, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedToonRamp = tex;
  return tex;
}

function getToonOutlineMaterial(): THREE.MeshBasicMaterial {
  if (cachedOutlineMat) return cachedOutlineMat;
  cachedOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x0b0f19,
    side: THREE.BackSide,
  });
  return cachedOutlineMat;
}

/**
 * Converts standard materials under `target` to cel-shaded `MeshToonMaterial`
 * and optionally adds an `ioEdgeRender`-style black inverted-hull silhouette outline.
 */
export function applyToonCelShading(
  target: THREE.Object3D,
  addOutline = true,
  outlineScale = 1.04
): void {
  const gradientMap = createToonGradientMap();
  const outlineMat = getToonOutlineMaterial();
  const meshes: THREE.Mesh[] = [];

  target.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData?.isToonOutline) {
      meshes.push(mesh);
    }
  });

  for (const mesh of meshes) {
    const convert = (m: THREE.Material): THREE.Material => {
      if (m instanceof THREE.MeshToonMaterial) {
        if (!m.gradientMap) m.gradientMap = gradientMap;
        m.needsUpdate = true;
        return m;
      }
      if (m instanceof THREE.MeshStandardMaterial) {
        // Keep bright emissive accents un-outlined glow pieces if heavily emissive.
        return new THREE.MeshToonMaterial({
          color: m.color.clone(),
          map: m.map,
          emissive: m.emissive.clone(),
          emissiveIntensity: m.emissiveIntensity,
          transparent: m.transparent,
          opacity: m.opacity,
          alphaTest: m.alphaTest,
          side: m.side,
          gradientMap,
        });
      }
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(convert);
    } else if (mesh.material) {
      mesh.material = convert(mesh.material);
    }

    const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh;
    const hasOutline = mesh.children.some((c) => c.userData?.isToonOutline);
    if (addOutline && !isSkinned && !hasOutline && mesh.geometry) {
      const outline = new THREE.Mesh(mesh.geometry, outlineMat);
      outline.userData.isToonOutline = true;
      outline.scale.setScalar(outlineScale);
      outline.castShadow = false;
      outline.receiveShadow = false;
      mesh.add(outline);
    }
  }
}

/**
 * Builds a multi-submesh Three.js `Mesh` from an `.msh`, parsed `.txt` material defs,
 * and decoded `.dds` textures (supports `uv0` lightmap + `uv1` diffuse via `texture.channel`).
 */
export function buildThreeMultiMaterialMesh(
  msh: IoMeshData,
  materials: IoMaterialDef[],
  texturesByName: Map<string, THREE.Texture>,
  opts?: Io3dConvertOptions
): THREE.Mesh {
  const { scale, flipZ } = resolveOptions(opts);
  const geometry = new THREE.BufferGeometry();

  if (msh.positions) {
    const pos = new Float32Array(msh.positions.length);
    for (let i = 0; i < msh.positions.length; i += 3) {
      pos[i] = msh.positions[i] * scale;
      pos[i + 1] = msh.positions[i + 1] * scale;
      pos[i + 2] = flipZ ? -msh.positions[i + 2] * scale : msh.positions[i + 2] * scale;
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  }

  if (msh.normals) {
    const nrm = new Float32Array(msh.normals.length);
    for (let i = 0; i < msh.normals.length; i += 3) {
      nrm[i] = msh.normals[i];
      nrm[i + 1] = msh.normals[i + 1];
      nrm[i + 2] = flipZ ? -msh.normals[i + 2] : msh.normals[i + 2];
    }
    geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  }

  if (msh.uv0) {
    const uv0 = new Float32Array(msh.uv0.length);
    for (let i = 0; i < msh.uv0.length; i += 2) {
      uv0[i] = msh.uv0[i];
      uv0[i + 1] = 1.0 - msh.uv0[i + 1];
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv0, 2));
  }

  if (msh.uv1) {
    const uv1 = new Float32Array(msh.uv1.length);
    for (let i = 0; i < msh.uv1.length; i += 2) {
      uv1[i] = msh.uv1[i];
      uv1[i + 1] = 1.0 - msh.uv1[i + 1];
    }
    geometry.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
  }

  if (msh.indices.length > 0) {
    const idx = new Uint16Array(msh.indices.length);
    if (flipZ) {
      for (let i = 0; i < msh.indices.length; i += 3) {
        idx[i] = msh.indices[i];
        idx[i + 1] = msh.indices[i + 2];
        idx[i + 2] = msh.indices[i + 1];
      }
    } else {
      idx.set(msh.indices);
    }
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  if (!msh.normals && msh.positions) {
    geometry.computeVertexNormals();
  }

  const materialList: THREE.Material[] = [];
  const count = Math.max(1, msh.subMeshes.length);
  for (let i = 0; i < count; i++) {
    const sub = msh.subMeshes[i];
    if (sub && sub.faceCount > 0) {
      geometry.addGroup(sub.indexStart, sub.faceCount * 3, i);
    }
    const def = materials[i];
    const diffKey = def?.diffuseTexture?.toLowerCase() ?? "";
    const lmKey = def?.lightMapTexture?.toLowerCase() ?? "";
    const rawDiff = diffKey ? texturesByName.get(diffKey) : undefined;
    const rawLm = lmKey ? texturesByName.get(lmKey) : undefined;

    let diffTex: THREE.Texture | undefined;
    if (rawDiff) {
      diffTex = rawDiff.clone();
      diffTex.channel = msh.uv1 && def?.diffuseTexCoordSet === 1 ? 1 : 0;
      diffTex.needsUpdate = true;
    }

    let lmTex: THREE.Texture | undefined;
    if (rawLm && msh.uv0) {
      lmTex = rawLm.clone();
      lmTex.channel = 0;
      lmTex.needsUpdate = true;
    }

    materialList.push(
      new THREE.MeshStandardMaterial({
        color: diffTex ? 0xffffff : 0xd6d3d1,
        map: diffTex ?? null,
        lightMap: lmTex ?? null,
        lightMapIntensity: lmTex ? 0.9 : 0,
        roughness: 0.78,
        metalness: 0.08,
        side: THREE.DoubleSide,
      })
    );
  }

  const mesh = new THREE.Mesh(
    geometry,
    materialList.length === 1 ? materialList[0] : materialList
  );
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a debug wireframe `LineSegments` mesh from a parsed `.cms` collision mesh.
 */
export function buildThreeCollisionWireframe(
  cms: IoCollisionMeshData,
  opts?: Io3dConvertOptions
): THREE.LineSegments {
  const { scale, flipZ } = resolveOptions(opts);
  const geometry = new THREE.BufferGeometry();
  const pos = new Float32Array(cms.vertices.length);
  for (let i = 0; i < cms.vertices.length; i += 3) {
    pos[i] = cms.vertices[i] * scale;
    pos[i + 1] = cms.vertices[i + 1] * scale;
    pos[i + 2] = flipZ ? -cms.vertices[i + 2] * scale : cms.vertices[i + 2] * scale;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(cms.indices), 1));
  const wire = new THREE.WireframeGeometry(geometry);
  geometry.dispose();
  const mat = new THREE.LineBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.5,
  });
  return new THREE.LineSegments(wire, mat);
}

/**
 * Builds a cel-shaded Three.js `SkinnedMesh` for a modular Lost Saga character part
 * (body, face, hair, armor, helm, cloak, weapon) bound to the shared skeleton.
 */
export function buildThreeSkinnedPart(
  msh: IoMeshData,
  materials: IoMaterialDef[],
  texturesByName: Map<string, THREE.Texture>,
  skeleton: THREE.Skeleton,
  opts?: Io3dConvertOptions
): THREE.SkinnedMesh {
  const { scale, flipZ } = resolveOptions(opts);
  const geometry = new THREE.BufferGeometry();

  if (msh.positions) {
    const pos = new Float32Array(msh.positions.length);
    for (let i = 0; i < msh.positions.length; i += 3) {
      pos[i] = msh.positions[i] * scale;
      pos[i + 1] = msh.positions[i + 1] * scale;
      pos[i + 2] = flipZ ? -msh.positions[i + 2] * scale : msh.positions[i + 2] * scale;
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  }

  if (msh.normals) {
    const nrm = new Float32Array(msh.normals.length);
    for (let i = 0; i < msh.normals.length; i += 3) {
      nrm[i] = msh.normals[i];
      nrm[i + 1] = msh.normals[i + 1];
      nrm[i + 2] = flipZ ? -msh.normals[i + 2] : msh.normals[i + 2];
    }
    geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  }

  if (msh.uv0) {
    const uv = new Float32Array(msh.uv0.length);
    for (let i = 0; i < msh.uv0.length; i += 2) {
      uv[i] = msh.uv0[i];
      uv[i + 1] = 1.0 - msh.uv0[i + 1];
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }

  if (msh.indices.length > 0) {
    const idx = new Uint16Array(msh.indices.length);
    if (flipZ) {
      for (let i = 0; i < msh.indices.length; i += 3) {
        idx[i] = msh.indices[i];
        idx[i + 1] = msh.indices[i + 2];
        idx[i + 2] = msh.indices[i + 1];
      }
    } else {
      idx.set(msh.indices);
    }
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  if (!msh.normals && msh.positions) {
    geometry.computeVertexNormals();
  }

  // Remap mesh-local biped indices to shared skeleton indices.
  const boneIndexByName = new Map<string, number>();
  for (let i = 0; i < skeleton.bones.length; i++) {
    boneIndexByName.set(skeleton.bones[i].name, i);
  }

  const mappedIndices = new Uint16Array(msh.vertexCount * 4);
  const weights = msh.skinWeights
    ? new Float32Array(msh.skinWeights)
    : new Float32Array(msh.vertexCount * 4);

  if (msh.skinIndices && msh.skinWeights) {
    const remap = msh.bipedNames.map((name) => boneIndexByName.get(name) ?? 0);
    for (let i = 0; i < msh.skinIndices.length; i++) {
      const localId = msh.skinIndices[i];
      mappedIndices[i] =
        localId < remap.length
          ? remap[localId]
          : Math.min(localId, Math.max(0, skeleton.bones.length - 1));
    }
  } else {
    for (let i = 0; i < msh.vertexCount; i++) {
      weights[i * 4] = 1.0;
    }
  }

  geometry.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(mappedIndices, 4)
  );
  geometry.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(weights, 4)
  );

  const gradientMap = createToonGradientMap();
  const matList: THREE.Material[] = [];
  const count = Math.max(1, msh.subMeshes.length);
  for (let i = 0; i < count; i++) {
    const sub = msh.subMeshes[i];
    if (sub && sub.faceCount > 0) {
      geometry.addGroup(sub.indexStart, sub.faceCount * 3, i);
    }
    const def = materials[i];
    const diffKey = def?.diffuseTexture?.toLowerCase() ?? "";
    // The hero pack flattens texture paths, including effecttexture\spikey_eff.dds.
    const diffTex = texturesByName.get(diffKey) ?? texturesByName.get(diffKey.split(/[\\/]/).pop()!);
    const skin = def?.textureUnits.some(unit => unit.colorBlend === "blend_texture_alpha texture tfactor");
    const blend = def?.sceneBlend;
    const mat = new THREE.MeshToonMaterial({
      color: diffTex ? 0xffffff : 0xfde68a,
      map: diffTex ?? null,
      gradientMap,
      transparent: !!blend,
      depthWrite: !blend,
      alphaTest: skin || blend ? 0 : 0.1,
      side: THREE.DoubleSide,
    });
    if (skin) {
      // Alpha selects between the skin colour and details such as eyes.
      // Keep the cached DDS intact, as another submesh may use it directly.
      mat.customProgramCacheKey = () => "io3d-skin";
      mat.onBeforeCompile = shader => {
        shader.uniforms.skinColor = { value: new THREE.Color(0xf5c695) };
        shader.fragmentShader = "uniform vec3 skinColor;\n" + shader.fragmentShader.replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          diffuseColor = vec4(mix(skinColor, diffuseColor.rgb, diffuseColor.a), 1.0);`
        );
      };
    } else if (blend === "add") {
      mat.blending = THREE.AdditiveBlending;
    } else if (blend === "screen") {
      mat.blending = THREE.CustomBlending;
      mat.blendSrc = THREE.OneMinusDstColorFactor;
      mat.blendDst = THREE.OneFactor;
    }
    matList.push(mat);
  }

  const skinned = new THREE.SkinnedMesh(
    geometry,
    matList.length === 1 ? matList[0] : matList
  );
  skinned.bind(skeleton, IDENTITY_BIND_MATRIX);
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  // Prevent bind-pose bounding sphere from culling animated limbs/weapons
  skinned.frustumCulled = false;
  return skinned;
}

/**
 * Creates a GPU-skinned `BackSide` cartoon outline (`AnimateOutLine` parity)
 * sharing the same geometry and skeleton as `skinned`.
 * Uses position-welded `outlineNormal` skinned exactly once in post-skinning space
 * to prevent both double-skinning explosions and hard-edge seam splits.
 */
export function buildThreeSkinnedOutline(
  skinned: THREE.SkinnedMesh,
  materials: IoMaterialDef[],
  inflate = 0.0055
): THREE.SkinnedMesh {
  ensureSmoothOutlineNormal(skinned.geometry);
  const oc = materials[0]?.outlineColor;
  const color = oc ? new THREE.Color(oc[0], oc[1], oc[2]) : new THREE.Color(0x1c1917);
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  mat.customProgramCacheKey = () => `io3d-skinned-outline-v2-${inflate.toFixed(4)}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 outlineNormal;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>
vec3 skinnedOutlineNrm = ( bindMatrix * vec4( outlineNormal, 0.0 ) ).xyz;
mat4 outlineSkinMat = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
skinnedOutlineNrm = ( bindMatrixInverse * outlineSkinMat * vec4( skinnedOutlineNrm, 0.0 ) ).xyz;
float outlineNrmLen = length( skinnedOutlineNrm );
if ( outlineNrmLen > 0.0001 ) {
  transformed += ( skinnedOutlineNrm / outlineNrmLen ) * ${inflate.toFixed(4)};
}`
    );
  };
  // An opaque shell behind a visor or glow would hide everything behind it.
  const outlineMaterials = materials.length > 1 && materials.some(def => !def.outlineColor)
    ? materials.map(def => def.outlineColor ? mat : new THREE.MeshBasicMaterial({ visible: false }))
    : mat;
  const outline = new THREE.SkinnedMesh(skinned.geometry, outlineMaterials);
  outline.bind(skinned.skeleton, IDENTITY_BIND_MATRIX);
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.frustumCulled = false;
  outline.userData.isToonOutline = true;
  return outline;
}
