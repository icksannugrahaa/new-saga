export type IniSection = Record<string, string>;
export type IniDocument = Record<string, IniSection>;

/**
 * Pure INI parser matching Lost Saga server/client `.ini` config files.
 * Skips blank lines and `;` / `//` comments, handles `key = value` pairs.
 */
export function parseLsIni(text: string): IniDocument {
  const doc: IniDocument = {};
  let currentSection = "";

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      trimmed.length === 0 ||
      trimmed.startsWith(";") ||
      trimmed.startsWith("//")
    ) {
      continue;
    }

    if (trimmed.startsWith("[")) {
      const closeIdx = trimmed.indexOf("]");
      if (closeIdx > 1) {
        currentSection = trimmed.slice(1, closeIdx).trim();
        if (!doc[currentSection]) {
          doc[currentSection] = {};
        }
      }
      continue;
    }

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    const commentIdx = value.indexOf(";");
    if (commentIdx !== -1) {
      value = value.slice(0, commentIdx).trim();
    }

    if (!currentSection) {
      if (!doc[""]) doc[""] = {};
      doc[""][key] = value;
    } else {
      if (!doc[currentSection]) doc[currentSection] = {};
      doc[currentSection][key] = value;
    }
  }

  return doc;
}

export function iniString(
  section: IniSection | undefined,
  key: string,
  fallback = ""
): string {
  if (!section) return fallback;
  const val = section[key];
  return val !== undefined ? val : fallback;
}

export function iniInt(
  section: IniSection | undefined,
  key: string,
  fallback = 0
): number {
  if (!section) return fallback;
  const raw = section[key];
  if (raw === undefined || raw.length === 0) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Parses C++-style float literals including trailing `f`/`F` suffixes (e.g. `0.1f`, `5.00f`).
 */
export function iniFloat(
  section: IniSection | undefined,
  key: string,
  fallback = 0
): number {
  if (!section) return fallback;
  const raw = section[key];
  if (raw === undefined || raw.length === 0) return fallback;
  const cleaned = raw.replace(/[fF]$/, "");
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}
