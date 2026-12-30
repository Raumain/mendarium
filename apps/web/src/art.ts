import type { ActionFamily } from "@enquete/protocol";

export type FamilyKey = "fouille" | "interrogatoire" | "analyse" | "archives";
export type MobileKey = "heritage" | "jalousie" | "rancoeur" | "silence";

export const HERO_IMAGE = "/assets/hero-manoir.webp";
export const EMBLEM_IMAGE = "/assets/brand/emblem.webp";
export const JOIN_TABLE_BANNER = "/assets/banners/join-table.webp";
export const REVEAL_SUCCESS_BANNER = "/assets/banners/reveal-success.webp";
export const REVEAL_FAIL_BANNER = "/assets/banners/reveal-fail.webp";
export const THEME_TITLE = "Le dîner du manoir Mendarium";
export const TAGLINE = "Un dîner cosy qui tourne au mystère";

const LOCATION_IDS = new Set(["salon", "bibliotheque", "cuisine", "cave", "jardin", "bureau"]);
const CHARACTER_IDS = new Set([
  "amelie",
  "basile",
  "claire",
  "damien",
  "elise",
  "fabien",
  "gaspard",
  "henriette",
]);
const FAMILY_KEYS: Record<ActionFamily, FamilyKey> = {
  Fouille: "fouille",
  Interrogatoire: "interrogatoire",
  Analyse: "analyse",
  Archives: "archives",
};
const MOBILE_KEYS: Record<string, MobileKey> = {
  heritage: "heritage",
  jalousie: "jalousie",
  rancoeur: "rancoeur",
  silence: "silence",
};

function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .toLowerCase()
    .trim();
}

export function locationImage(locationId: string): string | null {
  return LOCATION_IDS.has(locationId) ? `/assets/locations/${locationId}.webp` : null;
}

export function portraitFor(idOrName: string): string | null {
  const key = normalizeKey(idOrName);
  return CHARACTER_IDS.has(key) ? `/assets/portraits/${key}.webp` : null;
}

export function initials(label: string): string {
  const words = label
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  const letters = `${first}${last}`.toUpperCase();
  return letters === "" ? "?" : letters;
}

export function playerColorClass(key: string): string {
  const match = /player-(\d+)/.exec(key);
  let raw: number;
  if (match?.[1] !== undefined) {
    raw = Number.parseInt(match[1], 10) - 1;
  } else {
    raw = 0;
    for (const char of normalizeKey(key)) {
      raw += char.codePointAt(0) ?? 0;
    }
  }
  const slot = (((raw % 4) + 4) % 4) + 1;
  return `player-${slot}`;
}

export function familyKey(family: ActionFamily): FamilyKey {
  return FAMILY_KEYS[family];
}

export function mobileKey(id: string, label: string): MobileKey | null {
  for (const candidate of [id, label]) {
    const key = normalizeKey(candidate);
    const direct = MOBILE_KEYS[key];
    if (direct !== undefined) {
      return direct;
    }
  }
  return null;
}
