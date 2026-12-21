import { create } from "zustand";
import { HERO_IDS, SWAP_BUTTONS } from "@san-saga/shared";

export const pageSize = SWAP_BUTTONS.length;
export const pages = Math.ceil(HERO_IDS.length / pageSize);
export const useRosterPage = create<number>(() => 0);
export function turnPage(direction: number) {
  useRosterPage.setState(page => (page + direction + pages) % pages);
}
