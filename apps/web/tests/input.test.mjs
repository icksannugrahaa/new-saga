import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BTN_ATTACK, BTN_DASH, BTN_GUARD, BTN_JUMP, BTN_SWAP_NEXT, SWAP_BUTTONS,
  BTN_SKILL_A, BTN_SKILL_H, BTN_SKILL_T, BTN_SKILL_W,
} from "@san-saga/shared";
import { InputBuffer } from "../src/game/InputBuffer.ts";

globalThis.window = new EventTarget();
globalThis.HTMLInputElement = class {};
globalThis.HTMLTextAreaElement = class {};

function keyboard(t) {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const input = new InputBuffer();
  t.after(() => input.dispose());
  const key = (type, code) => window.dispatchEvent(Object.assign(new Event(type), { code }));
  return {
    input,
    down: code => key("keydown", code),
    up: code => key("keyup", code),
    advance: ms => { now += ms; },
    buttons: () => input.sample().buttons,
  };
}

test("classic skill chords consume their components, including rolled ASD", t => {
  const { down, up, advance, buttons } = keyboard(t);
  for (const [keys, expected] of [
    ["AS", BTN_SKILL_T], ["AD", BTN_SKILL_H], ["SD", BTN_SKILL_W],
    ["ASD", BTN_SKILL_A], ["DSA", BTN_SKILL_A],
  ]) {
    for (const letter of keys) {
      down("Key" + letter);
      advance(15);
    }
    advance(50);
    assert.equal(buttons(), expected, keys);
    for (const letter of keys) {
      up("Key" + letter);
      assert.equal(buttons(), 0);
    }
  }
});

test("classic W triggers the helm skill (AD) and E triggers the armor skill (ASD)", t => {
  const { down, up, buttons } = keyboard(t);
  for (const [code, expected] of [["KeyW", BTN_SKILL_H], ["KeyE", BTN_SKILL_A]]) {
    down(code);
    assert.equal(buttons(), expected, code);
    up(code);
    assert.equal(buttons(), 0);
  }
});

test("holding guard enables a counter and R remains a weapon skill", t => {
  const { down, up, advance, buttons } = keyboard(t);
  down("KeyS");
  assert.equal(buttons(), BTN_GUARD);
  advance(80);
  down("KeyD");
  up("KeyD");
  assert.equal(buttons(), BTN_GUARD | BTN_ATTACK);
  down("KeyR");
  assert.equal(buttons(), BTN_GUARD | BTN_SKILL_W);
});

test("jump then attack stays separate after the chord window", t => {
  const { down, up, advance, buttons } = keyboard(t);
  down("KeyA");
  advance(60);
  assert.equal(buttons(), BTN_JUMP);
  down("KeyD");
  up("KeyD");
  assert.equal(buttons(), BTN_ATTACK | BTN_JUMP);
  assert.equal(buttons(), BTN_JUMP);
});

test("dash needs consecutive taps and preserves direction between samples", t => {
  const { input, down, up, advance, buttons } = keyboard(t);
  for (const code of ["ArrowUp", "ArrowLeft", "ArrowUp"]) {
    down(code);
    up(code);
    advance(35);
    assert.equal(buttons(), 0);
  }
  down("ArrowUp");
  up("ArrowUp");
  const frame = input.sample();
  assert.equal(frame.buttons, BTN_DASH);
  assert.equal(frame.moveZ, -1);
  assert.equal(input.sample().moveZ, 0);
});

test("blur drops pending chords and dash history, modern WASD stays movement", t => {
  const { input, down, up, advance, buttons } = keyboard(t);
  down("ArrowDown");
  up("ArrowDown");
  down("KeyD");
  window.dispatchEvent(new Event("blur"));
  advance(75);
  down("ArrowDown");
  assert.equal(buttons(), 0);
  input.setPreset("modern");
  down("KeyD");
  down("KeyF");
  const frame = input.sample();
  assert.equal(frame.buttons, BTN_SKILL_A);
  assert.equal(frame.moveX, 1);
  up("KeyF");
  down("KeyW");
  down("KeyE");
  const next = input.sample();
  assert.equal(next.moveZ, -1);
  assert.equal(next.buttons, BTN_SKILL_H);
});

test("all eight swap hotkeys, Tab and HUD slot clicks work in either preset", t => {
  const { input, down, up, buttons } = keyboard(t);
  for (const preset of ["lost_saga", "modern"]) {
    input.setPreset(preset);
    SWAP_BUTTONS.forEach((bit, i) => {
      const code = "Digit" + (i+1);
      down(code);
      up(code);
      assert.equal(buttons(), bit);
      input.queueSwap(i);
      assert.equal(buttons(), bit);
      assert.equal(buttons(), 0);
    });
    down("Tab");
    up("Tab");
    assert.equal(buttons(), BTN_SWAP_NEXT);
  }
});

test("pages select absolute slots in both control presets and never combine two numbers", t => {
  const { input, down, up, buttons } = keyboard(t);
  for (const preset of ["lost_saga", "modern"]) {
    input.setPreset(preset);
    input.resetSeq();
    down("PageUp");
    down("Digit4");
    assert.equal(buttons(), 28 << 18);
    down("PageDown");
    assert.equal(buttons(), 0);
    up("Digit4");
    down("PageDown");
    down("Digit1");
    down("Digit2");
    assert.equal(buttons(), 10 << 18);
    input.queueSwap(27);
    assert.equal(buttons(), 28 << 18);
    input.queueSwap(28);
    assert.equal(buttons(), 0);
  }
  input.resetSeq();
});
