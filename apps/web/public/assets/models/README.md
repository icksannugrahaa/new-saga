# Custom `.glb` Models Pipeline (San Saga)

Place optional `.glb` models in this directory to override the procedural placeholder characters and arena automatically at runtime.

## Expected Filenames
- `iron_knight.glb` — Melee Fighter (Iron Knight)
- `shadow_ranger.glb` — Ranged / Marksman (Shadow Ranger)
- `titan_heavy.glb` — Tank / Heavy (Titan Heavy)
- `fire_mage.glb` — Fire Mage
- `kage_ninja.glb` — Kage Ninja
- `wild_boxer.glb` — Wild Boxer
- `viking.glb` — Viking
- `taekwon.glb` — Taekwon Master
- `sky_platform.glb` — Optional arena visual override (keep physical bounds aligned with `SKY_PLATFORM_ARENA`: `22m × 22m`, surface at `y = 0`)

## Blender Export Guidelines (`losa-mesh-tools-blender-plugin` / glTF 2.0)
- Forward axis: `+Z` (`+Y` up), origin at character feet (`y = 0`).
- Recommended character height: `~1.8m – 2.05m`, target `3k – 10k` triangles, textures `512px – 1024px`.
- Missing files are safely ignored — the game falls back to the procedural Three.js rig without errors.

## Animation Clip Naming Convention
Use lowercase clip names so `EntityView.ts` maps FSM states automatically:
- Movement: `idle`, `run`, `dash`, `jump`, `fall`
- Attacks: `atk_1`, `atk_2`, `atk_3`, `atk_4`, `atk_dash`, `atk_jump`
- Defense / Hit: `guard`, `guard_break`, `hitstun`, `juggle`, `knockdown`, `getup`
- Skills / Swap: `skill_weapon`, `skill_armor`, `skill_helm`, `skill_trinket`, `swap_in`, `ko`
