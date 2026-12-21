import { getHero, getSkill, type HeroId } from "@san-saga/shared";

const root = "/assets/origin/hud/";
const code = (itemCode: number) => String(itemCode % 100000).padStart(3,"0");
export const sprite = (name: string) => "url(" + root + name + ".png)";
export const portrait = (id: HeroId) => root + code(getSkill(getHero(id).defaultSkills.weapon).itemCode) + ".png";

export function skillIcon(id: string) {
  const skill = getSkill(id);
  const suffix = { weapon: "weapon", armor: "armor", helm: "cap", trinket: "cloak" };
  return root + "s" + code(skill.itemCode) + "_" + suffix[skill.slot] + ".png";
}
