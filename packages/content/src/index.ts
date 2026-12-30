import { type ThemePack, validateThemePack } from "./schemas";
import manoirJson from "./theme/manoir.json" with { type: "json" };

export * from "./schemas";

const manoirPack = validateThemePack(manoirJson);

export const themes: readonly ThemePack[] = Object.freeze([manoirPack]);

export function getTheme(themeId: string): ThemePack {
  const theme = themes.find((candidate) => candidate.themeId === themeId);
  if (theme === undefined) {
    const available = themes.map((candidate) => candidate.themeId).join(", ");
    throw new Error(`Thème inconnu : "${themeId}". Thèmes disponibles : ${available}`);
  }
  return theme;
}
