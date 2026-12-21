import { CLASSIC_KEYS } from "./skillKeys.ts";
import {
  LS_COMMON,
  BTN_ATTACK,
  BTN_DASH,
  BTN_GUARD,
  BTN_JUMP,
  BTN_PICKUP,
  BTN_SKILL_A,
  BTN_SKILL_H,
  BTN_SKILL_T,
  BTN_SKILL_W,
  SWAP_BUTTONS,
  SWAP_INDEX_MASK,
  swapButton,
  BTN_SWAP_NEXT,
  DEFAULT_KEYBINDINGS,
  type ControlPreset,
  type InputFrame,
  type Keybindings,
} from "@san-saga/shared";

import { pageSize, turnPage, useRosterPage } from "./rosterPage.ts";

const DOUBLE_TAP_WINDOW_MS = LS_COMMON.doubleTap;
// ioUserKeyInput::EvaluateActionKey groups A/S/D within 50 ms.
const CHORD_WINDOW_MS = 50;
const CLASSIC_ACTIONS = BTN_ATTACK | BTN_GUARD | BTN_JUMP;

function resolveClassicAction(bits: number): number {
  switch (bits) {
    case BTN_JUMP | BTN_GUARD | BTN_ATTACK: return BTN_SKILL_A;
    case BTN_GUARD | BTN_ATTACK: return BTN_SKILL_W;
    case BTN_JUMP | BTN_ATTACK: return BTN_SKILL_H;
    case BTN_JUMP | BTN_GUARD: return BTN_SKILL_T;
    default: return bits;
  }
}

export class InputBuffer {
  private keys = new Set<string>();
  private mouseLeft = false;
  private mouseRight = false;
  private latchedButtons = 0;
  private seq = 1;
  private onToggleDebug?: () => void;
  private active = true;
  private keybindings: Keybindings = { ...DEFAULT_KEYBINDINGS };
  private preset: ControlPreset = "lost_saga";
  private pendingAction = 0;
  private chordDeadline = 0;
  private consumedActions = 0;
  private lastTap: { x: number; z: number; time: number } | null = null;
  private dashDirection: { x: number; z: number } | null = null;

  private finishChord(): void {
    const action = resolveClassicAction(this.pendingAction);
    this.latchedButtons |= action;
    if (action !== this.pendingAction) this.consumedActions |= this.pendingAction;
    this.pendingAction = 0;
  }

  private direction(): { x: number; z: number } {
    const down = (arrow: string, wasd: string) =>
      Number(this.keys.has(arrow) || (this.preset === "modern" && this.keys.has(wasd)));
    return {
      x: down("ArrowRight", "KeyD") - down("ArrowLeft", "KeyA"),
      z: down("ArrowDown", "KeyS") - down("ArrowUp", "KeyW"),
    };
  }

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target as HTMLElement | null)?.tagName === "SELECT"
    ) {
      return;
    }
    if (!this.active) return;
    const code = e.code;
    if (code === "PageUp" || code === "PageDown") {
      e.preventDefault();
      if (!e.repeat) turnPage(code === "PageUp" ? -1 : 1);
      return;
    }
    if (code === "F3" || code === "Backquote") {
      e.preventDefault();
      if (!e.repeat) this.onToggleDebug?.();
      return;
    }
    if (
      code === "Space" ||
      code === "Tab" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      e.preventDefault();
    }

    if (e.repeat) return;
    const now = performance.now();
    const before = this.direction();
    // Resolve once so holding a number across page changes cannot switch heroes.
    const mapped = this.preset === "modern" ? this.codeToButtonModern(code) : this.codeToButtonLostSaga(code);
    const slot = SWAP_BUTTONS.indexOf(mapped);
    if (slot >= 0) {
      this.queueSwap(useRosterPage.getState() * pageSize + slot);
      return;
    }
    this.keys.add(code);
    const dir = this.direction();
    if (before.x !== dir.x || before.z !== dir.z) {
      // A dash requires direction → neutral → same direction.
      const prev = this.lastTap;
      if (!before.x && !before.z && prev && prev.x === dir.x && prev.z === dir.z &&
          now - prev.time <= DOUBLE_TAP_WINDOW_MS) {
        this.latchedButtons |= BTN_DASH;
        this.dashDirection = dir;
        this.lastTap = null;
      } else {
        this.lastTap = { ...dir, time: now };
      }
    }

    if (this.preset === "modern") {
      this.latchedButtons |= this.codeToButtonModern(code);
      return;
    }
    const bit = this.codeToButtonLostSaga(code);
    if (!(bit & CLASSIC_ACTIONS)) {
      this.latchedButtons |= bit;
      return;
    }
    if (this.pendingAction && now >= this.chordDeadline) this.finishChord();
    if (!this.pendingAction) this.chordDeadline = now + CHORD_WINDOW_MS;
    this.pendingAction |= bit;
    // Counter immediately once S has been held through the chord window.
    if (this.pendingAction === CLASSIC_ACTIONS ||
        (bit === BTN_ATTACK && this.keys.has("KeyS") && this.pendingAction === BTN_ATTACK)) {
      this.finishChord();
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent) => {
    if (this.preset === "lost_saga") {
      const bit = this.codeToButtonLostSaga(e.code);
      if (this.pendingAction & bit) this.finishChord();
      this.consumedActions &= ~bit;
    }
    this.keys.delete(e.code);
  };

  private readonly handleMouseDown = (e: MouseEvent) => {
    if (!this.active) return;
    if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-ui-interactive]")) return;

    if (e.button === 0) {
      this.mouseLeft = true;
      this.latchedButtons |= BTN_ATTACK;
    } else if (e.button === 2) {
      this.mouseRight = true;
      this.latchedButtons |= BTN_GUARD;
    }
  };

  private readonly handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeft = false;
    if (e.button === 2) this.mouseRight = false;
  };

  private readonly handleContextMenu = (e: MouseEvent) => {
    if (this.active) {
      e.preventDefault();
    }
  };

  private readonly handleBlur = () => {
    this.keys.clear();
    this.lastTap = null;
    this.dashDirection = null;
    this.pendingAction = 0;
    this.consumedActions = 0;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.latchedButtons = 0;
  };

  constructor(onToggleDebug?: () => void) {
    this.onToggleDebug = onToggleDebug;
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("mousedown", this.handleMouseDown);
    window.addEventListener("mouseup", this.handleMouseUp);
    window.addEventListener("contextmenu", this.handleContextMenu);
    window.addEventListener("blur", this.handleBlur);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.handleBlur();
    }
  }

  setKeybindings(bindings: Keybindings): void {
    this.keybindings = { ...bindings };
  }

  setPreset(preset: ControlPreset): void {
    this.preset = preset;
    this.handleBlur();
  }

  private codeToButtonModern(code: string): number {
    // WASD is reserved for movement in modern preset
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD"
    ) {
      return 0;
    }
    const kb = this.keybindings;
    if (code === "KeyJ" || code === kb.attack) return BTN_ATTACK;
    if (code === "Space" || code === "KeyK" || code === kb.jump) return BTN_JUMP;
    if (
      code === kb.dash ||
      code === "ShiftLeft" ||
      code === "ShiftRight" ||
      code === "KeyL"
    ) {
      return BTN_DASH;
    }
    if (code === "KeyC" || code === "KeyU" || code === kb.guard) return BTN_GUARD;
    if (code === kb.skillWeapon || code === "KeyR") return BTN_SKILL_W;
    if (code === kb.skillArmor || (kb.skillArmor === "KeyW" && code === "KeyF")) {
      return BTN_SKILL_A;
    }
    if (code === kb.skillHelm || code === "KeyE") return BTN_SKILL_H;
    if (code === kb.skillTrinket || code === "KeyQ") return BTN_SKILL_T;
    if (code === kb.swapNext) return BTN_SWAP_NEXT;
    const slot = [kb.swap1, kb.swap2, kb.swap3, kb.swap4, kb.swap5, kb.swap6, kb.swap7, kb.swap8].indexOf(code);
    if (slot >= 0) return SWAP_BUTTONS[slot];
    return 0;
  }

  private codeToButtonLostSaga(code: string): number {
    if (code === "KeyD") return BTN_ATTACK;
    if (code === "Space") return BTN_PICKUP;
    if (code === "KeyA") return BTN_JUMP;
    if (code === "KeyS") return BTN_GUARD;
    if (code === "Key" + CLASSIC_KEYS.trinket) return BTN_SKILL_T;
    if (code === "Key" + CLASSIC_KEYS.helm) return BTN_SKILL_H;
    if (code === "Key" + CLASSIC_KEYS.armor) return BTN_SKILL_A;
    if (code === "Key" + CLASSIC_KEYS.weapon) return BTN_SKILL_W;
    if (code === "ShiftLeft" || code === "ShiftRight") return BTN_DASH;
    if (code === "Tab") return BTN_SWAP_NEXT;
    if (/^Digit[1-8]$/.test(code)) return SWAP_BUTTONS[Number(code[5]) - 1];
    return 0;
  }

  queueAction(button: number): void {
    if (this.active) this.latchedButtons |= button;
  }

  queueSwap(index: number): void {
    const button = swapButton(index);
    if (!this.active || !button) return;
    const mask = SWAP_BUTTONS.reduce((bits, bit) => bits | bit, SWAP_INDEX_MASK);
    this.latchedButtons = (this.latchedButtons & ~mask) | button;
  }

  sample(): InputFrame {
    if (!this.active) {
      return { seq: this.seq++, moveX: 0, moveZ: 0, buttons: 0 };
    }

    if (this.pendingAction && performance.now() >= this.chordDeadline) this.finishChord();
    const { x: moveX, z: moveZ } = this.dashDirection ?? this.direction();
    this.dashDirection = null;
    let buttons = this.latchedButtons;
    this.latchedButtons = 0;

    for (const code of this.keys) {
      if (this.preset === "modern") {
        buttons |= this.codeToButtonModern(code);
      } else {
        const bit = this.codeToButtonLostSaga(code);
        if (bit & this.consumedActions) continue;
        // Guard is immediate. A and D resolve on release or when the chord closes.
        if ((bit & this.pendingAction) && bit !== BTN_GUARD) continue;
        buttons |= bit;
      }
    }

    if (this.mouseLeft) buttons |= BTN_ATTACK;
    if (this.mouseRight) buttons |= BTN_GUARD;

    return {
      seq: this.seq++,
      moveX,
      moveZ,
      buttons,
    };
  }

  resetSeq(): void {
    useRosterPage.setState(0);
    this.seq = 1;
    this.handleBlur();
  }

  dispose(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("mousedown", this.handleMouseDown);
    window.removeEventListener("mouseup", this.handleMouseUp);
    window.removeEventListener("contextmenu", this.handleContextMenu);
    window.removeEventListener("blur", this.handleBlur);
  }
}
