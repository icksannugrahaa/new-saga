import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { WeaponTrail } from "../src/game/WeaponTrail.ts";

test("a skipped render frame still samples the same curved path from the hand clip", () => {
  const root = new THREE.Group();
  const hand = new THREE.Bone();
  hand.name = "Hand";
  root.add(hand);
  const clip = new THREE.AnimationClip("slash", 1, [
    new THREE.QuaternionKeyframeTrack("Hand.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 1, 0]),
  ]);
  const cue = {
    from: [1, 0, 0], to: [2, 0, 0], pre: 6, frames: 60,
    segments: 21, sampleHz: 100, start: 100, end: 900, span: 200,
  };
  const texture = new THREE.Texture();
  const trail = new WeaponTrail(cue, hand, new THREE.Matrix4(), 1, texture, root, clip);
  const ribbon = root.children[1];
  trail.sync(6);
  assert.equal(ribbon.visible, false);
  trail.sync(36);
  assert.equal(ribbon.visible, true);
  const position = ribbon.geometry.getAttribute("position");
  const stored = position.array.slice();
  assert.ok(Math.abs(position.getY(41) - 2) < 0.001);
  for (let i = 0; i <= 36; i++) trail.sync(i);
  assert.deepEqual(position.array, stored);
  trail.sync(90);
  assert.equal(ribbon.visible, false);
  trail.dispose();
  assert.deepEqual(root.children, [hand]);
  texture.dispose();
});
