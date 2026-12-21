// Sample Shipping CMS boxes once at import time, using the same bind pose,
// handedness and root-motion rules as the client renderer. No Three.js on the server.
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { parseSkl, TICK_RATE } from "../../../packages/shared/dist/index.js";
import { buildThreeAnimationClip, buildThreeSkeleton } from "../src/game/io3d/io3dThreeBridge.ts";

const options = { scale: 0.0135, flipZ: true };
const ticks = ms => Math.round(ms * TICK_RATE / 1000);
const vector = (values, i) => new THREE.Vector3(values[i], values[i+1], -values[i+2]);
const rounded = value => Math.round(value * 10000) / 10000;

export function bakeContacts(root, manifest, bindings) {
  function load(name) {
    const b = readFileSync(root + "/skeletons/" + name);
    return parseSkl(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  }
  const rig = buildThreeSkeleton(load(manifest.skeleton), options, load(manifest.linkedSkeleton));
  const tree = new THREE.Group();
  tree.add(...rig.rootBones);
  const mixer = new THREE.AnimationMixer(tree);
  return (hero, key, ani, move) => {
    const starts = ani.events.filter(e => e.type === "fire_s" && e.subInfo);
    if (!starts.length) return;
    const skill = key.includes("skill_") && !(hero === "wild_boxer" && key === "jump_skill_weapon");
    const clip = buildThreeAnimationClip(ani, key, options, rig.linkOffsetRates, !skill, rig.restPositions);
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const pre = ticks(move.pre ?? 0);
    const length = Math.max(1, ticks(ani.totalTimeMs * move.rate));
    const frame = t => Math.max(1, pre + ticks(t * move.rate));
    const boxes = {};
    for (const start of starts) {
      const box = bindings[hero]?.[start.subInfo] ?? bindings.human[start.subInfo];
      if (!box) throw Error("Missing CMS for " + hero + "." + key + " " + start.subInfo);
      const { data, scale, offset } = box;
      const bone = rig.boneByName.get(box.bone);
      if (!bone) throw Error("Missing bone " + box.bone);
      const inverse = rig.skeleton.boneInverses[rig.skeleton.bones.indexOf(bone)];
      const center = vector(data, 0).addScaledVector(vector(data, 9), -offset).multiplyScalar(options.scale);
      const axes = [0,1,2].map(i => vector(data, 3+i*3).multiplyScalar(data[12+i] * scale * options.scale));
      const end = ani.events.find(e => e.type === "fire_e" && e.time >= start.time)?.time ?? start.time;
      const first = frame(start.time), last = frame(end);
      for (let f = first; f <= last; f++) {
        // ioContactWeapon tests the start, midpoint and end of a swing.
        const at = tick => THREE.MathUtils.clamp((tick-pre) * ani.totalTimeMs / length, start.time, end);
        const from = f === first ? start.time : at(f-1);
        const to = f === last ? end : at(f);
        for (const t of new Set([from, (from+to)/2, to])) {
          mixer.setTime(t / 1000);
          bone.updateWorldMatrix(true, false);
          const matrix = new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, inverse);
          const basis = new THREE.Matrix3().setFromMatrix4(matrix);
          const row = center.clone().applyMatrix4(matrix).toArray();
          for (const axis of axes) row.push(...axis.clone().applyMatrix3(basis).toArray());
          (boxes[f] ??= []).push(row.map(rounded));
        }
      }
    }
    action.stop();
    mixer.uncacheClip(clip);
    return boxes;
  };
}
