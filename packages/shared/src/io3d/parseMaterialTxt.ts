export type IoTextureUnitDef = {
  texture: string;
  texCoordSet: number;
  colorBlend?: string;
};

export type IoMaterialDef = {
  shaderGroup?: string;
  sceneBlend?: "alpha" | "add" | "screen";
  textureUnits: IoTextureUnitDef[];
  diffuseTexture: string | null;
  lightMapTexture: string | null;
  diffuseTexCoordSet: number;
  outlineColor?: [number, number, number];
  outlineThickness?: number;
};

/**
 * Parses a Lost Saga io3DEngine material script (`.txt` under `resource/material/`).
 * Produces one `IoMaterialDef` per `material { ... }` block matching SubMesh order.
 */
export function parseMaterialTxt(text: string): IoMaterialDef[] {
  const materials: IoMaterialDef[] = [];
  const lines = text.split(/\r?\n/);

  let depth = 0;
  let inMaterial = false;
  let materialDepth = 0;
  let inTexUnit = false;
  let texUnitDepth = 0;

  let currentMat: Omit<IoMaterialDef, "diffuseTexture" | "lightMapTexture" | "diffuseTexCoordSet"> | null = null;
  let currentUnit: IoTextureUnitDef | null = null;

  const finalizeMaterial = () => {
    if (!currentMat) return;
    const units = currentMat.textureUnits;
    let diffuseTexture: string | null = null;
    let lightMapTexture: string | null = null;
    let diffuseTexCoordSet = 0;

    const isLightMap =
      currentMat.shaderGroup?.toLowerCase().includes("lightmap") ?? false;
    if (isLightMap && units.length >= 2) {
      lightMapTexture = units[0].texture;
      diffuseTexture = units[1].texture;
      diffuseTexCoordSet = units[1].texCoordSet;
    } else if (units.length >= 1) {
      diffuseTexture = units[0].texture;
      diffuseTexCoordSet = units[0].texCoordSet;
    }

    materials.push({
      shaderGroup: currentMat.shaderGroup,
      sceneBlend: currentMat.sceneBlend,
      textureUnits: units,
      diffuseTexture,
      lightMapTexture,
      diffuseTexCoordSet,
      outlineColor: currentMat.outlineColor,
      outlineThickness: currentMat.outlineThickness,
    });
    currentMat = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const commentIdx = raw.indexOf("//");
    const line = (commentIdx === -1 ? raw : raw.slice(0, commentIdx)).trim();
    if (!line) continue;

    if (line === "material") {
      if (inMaterial) finalizeMaterial();
      inMaterial = true;
      materialDepth = depth + 1;
      currentMat = { textureUnits: [] };
      continue;
    }

    if (line === "texture_unit" && inMaterial) {
      inTexUnit = true;
      texUnitDepth = depth + 1;
      currentUnit = { texture: "", texCoordSet: 0 };
      continue;
    }

    if (line === "{") {
      depth++;
      continue;
    }

    if (line === "}") {
      if (inTexUnit && depth === texUnitDepth) {
        if (currentUnit && currentUnit.texture.length > 0 && currentMat) {
          currentMat.textureUnits.push(currentUnit);
        }
        currentUnit = null;
        inTexUnit = false;
      }
      if (inMaterial && depth === materialDepth) {
        finalizeMaterial();
        inMaterial = false;
      }
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (!inMaterial || !currentMat) continue;

    if (inTexUnit && currentUnit) {
      if (line.startsWith("texture ")) {
        currentUnit.texture = line.slice("texture ".length).trim();
      } else if (line.startsWith("tex_coord_set ")) {
        const idx = Number.parseInt(
          line.slice("tex_coord_set ".length).trim(),
          10
        );
        if (Number.isFinite(idx)) currentUnit.texCoordSet = idx;
      } else if (line.startsWith("color_blend ")) {
        currentUnit.colorBlend = line.slice("color_blend ".length).trim();
      }
    } else if (line === "scene_blend add src_alpha inv_src_alpha") {
      currentMat.sceneBlend = "alpha";
    } else if (line === "scene_blend add src_alpha one") {
      currentMat.sceneBlend = "add";
    } else if (line === "scene_blend add inv_dest_color one") {
      currentMat.sceneBlend = "screen";
    } else if (line.startsWith("shader_group ")) {
      currentMat.shaderGroup = line.slice("shader_group ".length).trim();
    } else if (line.startsWith("custom_param OutLineColor colorvalue ")) {
      const parts = line
        .slice("custom_param OutLineColor colorvalue ".length)
        .trim()
        .split(/\s+/)
        .map(Number.parseFloat);
      if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
        currentMat.outlineColor = [parts[0], parts[1], parts[2]];
      }
    } else if (line.startsWith("custom_param OutLineThickness float ")) {
      const t = Number.parseFloat(
        line.slice("custom_param OutLineThickness float ".length).trim()
      );
      if (Number.isFinite(t)) {
        currentMat.outlineThickness = t;
      }
    }
  }

  if (inMaterial) finalizeMaterial();
  return materials;
}
