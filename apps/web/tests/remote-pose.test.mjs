import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleRemotePose } from "../src/game/remotePose.ts";

const a = {
  heroId: "iron_knight", state: "ATTACK_COMBO", activeMoveId: "combo", moveHitId: 1,
  stateFrame: 4, pos: { x: 0, y: 1, z: 2 }, facing: Math.PI - 0.2,
};
const b = { ...a, stateFrame: 8, pos: { x: 2, y: 1, z: 0 }, facing: -a.facing };
const sample = (timeMs, p) => ({ timeMs, players: new Map([["p", p]]) });

test("remote movement, shortest yaw and attack use the same delayed clock", () => {
  const history = [sample(100, a), sample(166, b)];
  const pose = sampleRemotePose(history, "p", 133);
  assert.deepEqual(pose.pos, { x: 1, y: 1, z: 1 });
  assert.equal(pose.facing, Math.PI);
  assert.equal(pose.stateFrame, 6);
  assert.equal(a.stateFrame, 4);
  assert.equal(sampleRemotePose(history, "p", 70), a);
  assert.equal(sampleRemotePose(history, "p", 190), b);
});

test("remote actions switch at the snapshot boundary without blending across a swap", () => {
  const next = { ...b, moveHitId: 2, stateFrame: 1 };
  const swap = { ...a, heroId: "wild_boxer" };
  const history = [sample(100, a), sample(166, next), sample(232, swap)];
  assert.equal(sampleRemotePose(history, "p", 165).stateFrame, 4);
  assert.equal(sampleRemotePose(history, "p", 166), next);
  assert.equal(sampleRemotePose(history, "p", 220), next);
  assert.equal(sampleRemotePose(history, "p", 232), swap);
});
