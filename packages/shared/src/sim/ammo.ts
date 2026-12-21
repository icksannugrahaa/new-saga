import { doubles, origin } from "./wasm/origin.js";
import { weaponHero } from "../data/heroes/index.js";
import { LS_HEROES } from "../data/catalog/lsAttackCues.js";
import { ticks } from "../data/attackTiming.js";
import { TICK_RATE } from "./constants.js";
import type { PlayerState } from "../types/index.js";

// Store rounds on the roster slot. Swapping away and back cannot refill a gun.
export function magazine(p: PlayerState) {
  if (!p.equippedGear.weapon) return;
  const id = weaponHero(p);
  const data = LS_HEROES[id];
  const slot = p.roster[p.activeHeroIndex];
  if (!slot || !("magazine" in data || "coolMax" in data)) return;
  const max = "coolMax" in data ? data.coolMax : data.magazine;
  const cost = "coolUse" in data ? data.coolUse : 1;
  return { slot, id, data, max, cost, value: slot.ammoWeapon === id ? slot.ammo ?? max : max };
}

export function tickMagazine(p: PlayerState, refill = false) {
  const gun = magazine(p);
  if (!gun) return;
  const { slot, data, max, value } = gun;
  slot.ammoWeapon = gun.id;
  const i = origin.reload(value, max, slot.reloadTicks ?? 0,
    "reloadMs" in data ? ticks(data.reloadMs) : 0, 1000 / TICK_RATE,
    Number("coolMax" in data), Number(p.state === "GUARD"), Number(refill)) / 8;
  slot.ammo = doubles[i];
  slot.reloadTicks = doubles[i + 1];
}

export function spendRound(p: PlayerState) {
  const gun = magazine(p);
  if (!gun) return true;
  const remaining = origin.spendRound(gun.value, gun.cost);
  if (remaining < 0) return false;
  gun.slot.ammoWeapon = gun.id;
  gun.slot.ammo = remaining;
  return true;
}
