// Schéma runtime sans dépendance : le PRD mentionne Zod, mais aucune dépendance runtime n'est
// déclarée dans la stack, le gate tourne hors réseau avec --frozen-lockfile, et la spec n'exige
// qu'un schéma.
import { QUESTION_FAMILIES, type QuestionFamily } from "@enquete/protocol";

export { QUESTION_FAMILIES, type QuestionFamily };

export const THEME_SCHEMA_VERSION = 1;

export const EVIDENCE_KINDS = [
  "PRESENCE",
  "ABSENCE",
  "TESTIMONY",
  "DOCUMENT",
  "TRACE_OBJECT",
] as const;

export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const TEMPLATE_VARIABLES = ["suspect", "lieu", "creneau", "objet"] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export const EXCLUDED_LEXICON = [
  "sang",
  "sangs",
  "sanglant",
  "sanglante",
  "sanglants",
  "sanglantes",
  "ensanglanté",
  "ensanglantée",
  "ensanglantés",
  "ensanglantées",
  "plaie",
  "plaies",
  "blessure",
  "blessures",
  "agonie",
  "agonies",
  "hurlement",
  "hurlements",
  "viscère",
  "viscères",
  "perforé",
  "perforée",
  "perforés",
  "perforées",
  "transpercé",
  "transpercée",
  "transpercés",
  "transpercées",
  "poignard",
  "poignards",
  "poignardé",
  "poignardée",
  "poignardés",
  "poignardées",
  "égorgé",
  "égorgée",
  "égorgés",
  "égorgées",
  "cadavre",
  "cadavres",
] as const;

export interface Poi {
  id: string;
  name: string;
  decoy: boolean;
}

export interface ThemeLocation {
  id: string;
  name: string;
  description: string;
  pois: Poi[];
}

export interface ThemeCharacter {
  id: string;
  name: string;
  role: string;
  voice: string;
  portrait?: string;
}

export interface EvidenceTemplate {
  id: string;
  kind: EvidenceKind;
  slots: string[];
  text: string;
  unlocks?: string;
  requires?: string;
}

export interface SecretDefinition {
  id: string;
  label: string;
  revealTemplate: string;
}

export interface MobileDefinition {
  id: string;
  label: string;
  method: string;
}

export interface SuspectNarration {
  answerTemplates: Record<string, string>;
}

export interface PoiNarration {
  foundText: string;
}

export interface ThemeNarration {
  briefing: string;
  intro: string;
  outro_succes: string;
  outro_echec: string;
  suspects: Record<string, SuspectNarration>;
  pois: Record<string, PoiNarration>;
}

export interface ThemePack {
  schemaVersion: number;
  contentVersion: string;
  themeId: string;
  title: string;
  subtitle: string;
  characters: ThemeCharacter[];
  locations: ThemeLocation[];
  edges: [string, string][];
  startLocationId: string;
  secrets: SecretDefinition[];
  mobiles: MobileDefinition[];
  narration: ThemeNarration;
  evidenceTemplates: EvidenceTemplate[];
}

export class ThemePackValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Pack de thème invalide :\n- ${issues.join("\n- ")}`);
    this.name = "ThemePackValidationError";
    this.issues = issues;
  }
}

const EVIDENCE_KIND_SET = new Set<string>(EVIDENCE_KINDS);
const TEMPLATE_VARIABLE_SET = new Set<string>(TEMPLATE_VARIABLES);
const QUESTION_FAMILY_SET = new Set<string>(QUESTION_FAMILIES);
const SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function normalizeForLexicon(value: string): string {
  return stripDiacritics(value).toLowerCase();
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const EXCLUDED_LEXICON_PATTERNS = EXCLUDED_LEXICON.map(
  (term) =>
    new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeForRegExp(normalizeForLexicon(term))}(?![\\p{L}\\p{N}])`,
      "u",
    ),
);

function findExcludedLexiconTerms(text: string): string[] {
  const normalized = normalizeForLexicon(text);
  const found: string[] = [];
  for (let index = 0; index < EXCLUDED_LEXICON.length; index += 1) {
    const pattern = EXCLUDED_LEXICON_PATTERNS[index];
    if (pattern?.test(normalized) === true) {
      const term = EXCLUDED_LEXICON[index];
      if (term !== undefined) {
        found.push(term);
      }
    }
  }
  return found;
}

export function containsExcludedLexicon(text: string): boolean {
  return findExcludedLexiconTerms(text).length > 0;
}

interface ExtractedTemplateMarkers {
  markers: string[];
  malformed: string[];
}

function extractTemplateMarkers(text: string): ExtractedTemplateMarkers {
  const markers: string[] = [];
  const malformed: string[] = [];
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === "{") {
      const closingIndex = text.indexOf("}", index + 1);
      if (closingIndex === -1) {
        malformed.push(text.slice(index));
        break;
      }
      const content = text.slice(index + 1, closingIndex);
      if (content.includes("{")) {
        malformed.push(text.slice(index, closingIndex + 1));
        index = closingIndex + 1;
        continue;
      }
      markers.push(content);
      index = closingIndex + 1;
      continue;
    }
    if (character === "}") {
      malformed.push("}");
      index += 1;
      continue;
    }
    index += 1;
  }
  return { markers, malformed };
}

function stripTemplateMarkers(text: string): string {
  return text.replace(/\{[^{}]*\}/g, " ");
}

function findLiteralNames(
  text: string,
  names: readonly string[],
  caseSensitive = false,
): string[] {
  const stripped = stripTemplateMarkers(text);
  const normalized = caseSensitive ? stripDiacritics(stripped) : normalizeForLexicon(stripped);
  const found: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const normalizedName = caseSensitive
      ? stripDiacritics(name.trim())
      : normalizeForLexicon(name.trim());
    if (normalizedName.length === 0 || seen.has(name)) {
      continue;
    }
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeForRegExp(normalizedName)}(?![\\p{L}\\p{N}])`,
      "u",
    );
    if (pattern.test(normalized)) {
      found.push(name);
      seen.add(name);
    }
  }
  return found;
}

function validateLiteralNames(
  text: string,
  path: string,
  characterNames: readonly string[],
  locationNames: readonly string[],
  issues: string[],
  locationCaseSensitive = false,
): void {
  const literalCharacters = findLiteralNames(text, characterNames);
  if (literalCharacters.length > 0) {
    issues.push(`${path} contient un nom de personnage en dur : ${literalCharacters.join(", ")}`);
  }
  // Dans les textes libres, les noms de lieu sont des noms propres : les minuscules désignent le
  // nom commun (« un jardin », « la cave ») et ne référencent pas un lieu généré. Les gabarits
  // gardent la détection insensible à la casse.
  const literalLocations = findLiteralNames(text, locationNames, locationCaseSensitive);
  if (literalLocations.length > 0) {
    issues.push(`${path} contient un nom de lieu en dur : ${literalLocations.join(", ")}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function formatValue(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function collectRecursiveIssues(value: unknown, path: string, issues: string[]): void {
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      issues.push(`${path} doit être un entier (reçu : ${String(value)})`);
    }
    return;
  }
  if (typeof value === "string") {
    const excludedTerms = findExcludedLexiconTerms(value);
    if (excludedTerms.length > 0) {
      issues.push(`${path} contient un terme du lexique exclu : ${excludedTerms.join(", ")}`);
    }
    const extracted = extractTemplateMarkers(value);
    for (const fragment of extracted.malformed) {
      issues.push(`${path} contient une accolade de gabarit mal formée : ${formatValue(fragment)}`);
    }
    for (const marker of extracted.markers) {
      if (!TEMPLATE_VARIABLE_SET.has(marker)) {
        issues.push(`${path} utilise une variable de gabarit inconnue : {${marker}}`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectRecursiveIssues(item, `${path}[${index}]`, issues);
    });
    return;
  }
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      collectRecursiveIssues(child, `${path}.${key}`, issues);
    }
  }
}

function validateCharacters(
  value: unknown,
  issues: string[],
): { characterIds: Set<string>; characterNames: string[] } {
  const characterIds = new Set<string>();
  const characterNames: string[] = [];
  if (!Array.isArray(value)) {
    issues.push("characters doit être un tableau");
    return { characterIds, characterNames };
  }
  if (value.length !== 8) {
    issues.push(`characters doit contenir exactement 8 personnages (reçu : ${value.length})`);
  }
  const seen = new Set<string>();
  value.forEach((rawCharacter, index) => {
    const path = `characters[${index}]`;
    if (!isRecord(rawCharacter)) {
      issues.push(`${path} doit être un objet`);
      return;
    }
    for (const field of ["id", "name", "role", "voice"] as const) {
      if (!isNonEmptyString(rawCharacter[field])) {
        issues.push(`${path}.${field} doit être une chaîne non vide`);
      }
    }
    if (isNonEmptyString(rawCharacter.name)) {
      characterNames.push(rawCharacter.name);
    }
    if (rawCharacter.portrait !== undefined && typeof rawCharacter.portrait !== "string") {
      issues.push(`${path}.portrait doit être une chaîne`);
    }
    if (isNonEmptyString(rawCharacter.id)) {
      if (seen.has(rawCharacter.id)) {
        issues.push(`${path}.id en double : ${rawCharacter.id}`);
      }
      seen.add(rawCharacter.id);
      characterIds.add(rawCharacter.id);
    }
  });
  return { characterIds, characterNames };
}

function validateLocations(
  value: unknown,
  characterNames: readonly string[],
  issues: string[],
): { locationIds: string[]; locationNames: string[]; poiIds: Set<string> } {
  const locationIds: string[] = [];
  const locationNames: string[] = [];
  const poiIds = new Set<string>();
  const descriptions: { path: string; text: string }[] = [];
  if (!Array.isArray(value)) {
    issues.push("locations doit être un tableau");
    return { locationIds, locationNames, poiIds };
  }
  if (value.length !== 6) {
    issues.push(`locations doit contenir exactement 6 lieux (reçu : ${value.length})`);
  }
  const seenLocations = new Set<string>();
  value.forEach((rawLocation, locationIndex) => {
    const path = `locations[${locationIndex}]`;
    if (!isRecord(rawLocation)) {
      issues.push(`${path} doit être un objet`);
      return;
    }
    for (const field of ["id", "name", "description"] as const) {
      if (!isNonEmptyString(rawLocation[field])) {
        issues.push(`${path}.${field} doit être une chaîne non vide`);
      }
    }
    if (isNonEmptyString(rawLocation.description)) {
      descriptions.push({ path: `${path}.description`, text: rawLocation.description });
    }
    if (isNonEmptyString(rawLocation.name)) {
      locationNames.push(rawLocation.name);
    }
    if (isNonEmptyString(rawLocation.id)) {
      if (seenLocations.has(rawLocation.id)) {
        issues.push(`${path}.id en double : ${rawLocation.id}`);
      }
      seenLocations.add(rawLocation.id);
      locationIds.push(rawLocation.id);
    }
    if (!Array.isArray(rawLocation.pois) || rawLocation.pois.length === 0) {
      issues.push(`${path}.pois doit être un tableau non vide`);
      return;
    }
    rawLocation.pois.forEach((rawPoi, poiIndex) => {
      const poiPath = `${path}.pois[${poiIndex}]`;
      if (!isRecord(rawPoi)) {
        issues.push(`${poiPath} doit être un objet`);
        return;
      }
      if (!isNonEmptyString(rawPoi.id)) {
        issues.push(`${poiPath}.id doit être une chaîne non vide`);
      }
      if (!isNonEmptyString(rawPoi.name)) {
        issues.push(`${poiPath}.name doit être une chaîne non vide`);
      }
      if (typeof rawPoi.decoy !== "boolean") {
        issues.push(`${poiPath}.decoy doit être un booléen`);
      }
      if (isNonEmptyString(rawPoi.id)) {
        if (poiIds.has(rawPoi.id)) {
          issues.push(`${poiPath}.id en double : ${rawPoi.id}`);
        }
        poiIds.add(rawPoi.id);
      }
    });
  });
  for (const description of descriptions) {
    validateLiteralNames(
      description.text,
      description.path,
      characterNames,
      locationNames,
      issues,
      true,
    );
  }
  return { locationIds, locationNames, poiIds };
}

function validateEdges(
  value: unknown,
  locationIds: readonly string[],
  startLocationId: unknown,
  issues: string[],
): void {
  const locationSet = new Set(locationIds);
  if (!isNonEmptyString(startLocationId) || !locationSet.has(startLocationId)) {
    issues.push(
      `startLocationId doit désigner un lieu connu (reçu : ${formatValue(startLocationId)})`,
    );
  }
  if (!Array.isArray(value)) {
    issues.push("edges doit être un tableau");
    return;
  }
  const edgeKeys = new Set<string>();
  const validEdges: [string, string][] = [];
  value.forEach((rawEdge, index) => {
    const path = `edges[${index}]`;
    if (
      !Array.isArray(rawEdge) ||
      rawEdge.length !== 2 ||
      typeof rawEdge[0] !== "string" ||
      typeof rawEdge[1] !== "string"
    ) {
      issues.push(`${path} doit être une paire de deux identifiants de lieux`);
      return;
    }
    const first = rawEdge[0];
    const second = rawEdge[1];
    if (!locationSet.has(first)) {
      issues.push(`${path} référence un lieu inconnu : ${first}`);
    }
    if (!locationSet.has(second)) {
      issues.push(`${path} référence un lieu inconnu : ${second}`);
    }
    if (first === second) {
      issues.push(`${path} est une boucle interdite : ${first}`);
      return;
    }
    const key = first < second ? `${first}\u0000${second}` : `${second}\u0000${first}`;
    if (edgeKeys.has(key)) {
      issues.push(`${path} est une arête en double : ${first} - ${second}`);
      return;
    }
    edgeKeys.add(key);
    if (locationSet.has(first) && locationSet.has(second)) {
      validEdges.push([first, second]);
    }
  });

  if (locationIds.length === 0) {
    return;
  }
  const adjacency = new Map<string, Set<string>>();
  for (const locationId of locationIds) {
    adjacency.set(locationId, new Set());
  }
  for (const [first, second] of validEdges) {
    adjacency.get(first)?.add(second);
    adjacency.get(second)?.add(first);
  }
  if (!isNonEmptyString(startLocationId) || !locationSet.has(startLocationId)) {
    return;
  }
  const distances = new Map<string, number>();
  distances.set(startLocationId, 0);
  const queue: string[] = [startLocationId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) {
      continue;
    }
    const currentDistance = distances.get(current) ?? 0;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!distances.has(neighbor)) {
        distances.set(neighbor, currentDistance + 1);
        queue.push(neighbor);
      }
    }
  }
  for (const locationId of locationIds) {
    const distance = distances.get(locationId);
    if (distance === undefined) {
      issues.push(
        `le graphe des lieux n'est pas connexe : ${locationId} est inatteignable depuis ${startLocationId}`,
      );
    } else if (distance > 2) {
      issues.push(
        `le lieu ${locationId} est à ${distance} sauts de ${startLocationId} (maximum 2)`,
      );
    }
  }
}

function validateSecrets(
  value: unknown,
  characterNames: readonly string[],
  locationNames: readonly string[],
  issues: string[],
): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.push("secrets doit être un tableau non vide");
    return;
  }
  const seen = new Set<string>();
  value.forEach((rawSecret, index) => {
    const path = `secrets[${index}]`;
    if (!isRecord(rawSecret)) {
      issues.push(`${path} doit être un objet`);
      return;
    }
    for (const field of ["id", "label", "revealTemplate"] as const) {
      if (!isNonEmptyString(rawSecret[field])) {
        issues.push(`${path}.${field} doit être une chaîne non vide`);
      }
    }
    if (isNonEmptyString(rawSecret.id)) {
      if (seen.has(rawSecret.id)) {
        issues.push(`${path}.id en double : ${rawSecret.id}`);
      }
      seen.add(rawSecret.id);
    }
    if (isNonEmptyString(rawSecret.label)) {
      validateLiteralNames(
        rawSecret.label,
        `${path}.label`,
        characterNames,
        locationNames,
        issues,
        true,
      );
    }
    if (isNonEmptyString(rawSecret.revealTemplate)) {
      validateLiteralNames(
        rawSecret.revealTemplate,
        `${path}.revealTemplate`,
        characterNames,
        locationNames,
        issues,
      );
      const markers = extractTemplateMarkers(rawSecret.revealTemplate).markers;
      if (!markers.includes("suspect")) {
        issues.push(`${path}.revealTemplate doit contenir le marqueur {suspect}`);
      }
    }
  });
}

function validateMobiles(
  value: unknown,
  characterNames: readonly string[],
  locationNames: readonly string[],
  issues: string[],
): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.push("mobiles doit être un tableau non vide");
    return;
  }
  const seen = new Set<string>();
  value.forEach((rawMobile, index) => {
    const path = `mobiles[${index}]`;
    if (!isRecord(rawMobile)) {
      issues.push(`${path} doit être un objet`);
      return;
    }
    for (const field of ["id", "label", "method"] as const) {
      if (!isNonEmptyString(rawMobile[field])) {
        issues.push(`${path}.${field} doit être une chaîne non vide`);
      }
    }
    for (const field of ["label", "method"] as const) {
      if (isNonEmptyString(rawMobile[field])) {
        validateLiteralNames(
          rawMobile[field],
          `${path}.${field}`,
          characterNames,
          locationNames,
          issues,
          true,
        );
      }
    }
    if (isNonEmptyString(rawMobile.id)) {
      if (seen.has(rawMobile.id)) {
        issues.push(`${path}.id en double : ${rawMobile.id}`);
      }
      seen.add(rawMobile.id);
    }
  });
}

function validateNarration(
  value: unknown,
  characterIds: ReadonlySet<string>,
  poiIds: ReadonlySet<string>,
  characterNames: readonly string[],
  locationNames: readonly string[],
  issues: string[],
): void {
  if (!isRecord(value)) {
    issues.push("narration doit être un objet");
    return;
  }
  for (const field of ["briefing", "intro", "outro_succes", "outro_echec"] as const) {
    if (!isNonEmptyString(value[field])) {
      issues.push(`narration.${field} doit être une chaîne non vide`);
    } else {
      validateLiteralNames(
        value[field],
        `narration.${field}`,
        characterNames,
        locationNames,
        issues,
        true,
      );
    }
  }

  if (!isRecord(value.suspects)) {
    issues.push("narration.suspects doit être un objet");
  } else {
    const suspects = value.suspects;
    for (const characterId of characterIds) {
      if (!(characterId in suspects)) {
        issues.push(`narration.suspects.${characterId} est manquant`);
      }
    }
    for (const key of Object.keys(suspects)) {
      if (!characterIds.has(key)) {
        issues.push(`narration.suspects contient un suspect inconnu : ${key}`);
      }
    }
    for (const [suspectId, rawEntry] of Object.entries(suspects)) {
      const path = `narration.suspects.${suspectId}`;
      if (!isRecord(rawEntry)) {
        issues.push(`${path} doit être un objet`);
        continue;
      }
      if (!isRecord(rawEntry.answerTemplates)) {
        issues.push(`${path}.answerTemplates doit être un objet`);
        continue;
      }
      const templates = rawEntry.answerTemplates;
      for (const family of QUESTION_FAMILIES) {
        if (!(family in templates)) {
          issues.push(`${path}.answerTemplates.${family} est manquant`);
        }
      }
      for (const key of Object.keys(templates)) {
        if (!QUESTION_FAMILY_SET.has(key)) {
          issues.push(`${path}.answerTemplates contient une famille inconnue : ${key}`);
        }
      }
      for (const family of QUESTION_FAMILIES) {
        if (!(family in templates)) {
          continue;
        }
        const rawAnswer = templates[family];
        if (!isNonEmptyString(rawAnswer)) {
          issues.push(`${path}.answerTemplates.${family} doit être une chaîne non vide`);
          continue;
        }
        const extracted = extractTemplateMarkers(rawAnswer);
        const hasAuthorizedMarker = extracted.markers.some((marker) =>
          TEMPLATE_VARIABLE_SET.has(marker),
        );
        if (!hasAuthorizedMarker) {
          issues.push(
            `${path}.answerTemplates.${family} doit contenir au moins un marqueur parmi ${TEMPLATE_VARIABLES.join(", ")}`,
          );
        }
        validateLiteralNames(
          rawAnswer,
          `${path}.answerTemplates.${family}`,
          characterNames,
          locationNames,
          issues,
        );
      }
    }
  }

  if (!isRecord(value.pois)) {
    issues.push("narration.pois doit être un objet");
  } else {
    const poisNarration = value.pois;
    for (const poiId of poiIds) {
      if (!(poiId in poisNarration)) {
        issues.push(`narration.pois.${poiId} est manquant`);
      }
    }
    for (const key of Object.keys(poisNarration)) {
      if (!poiIds.has(key)) {
        issues.push(`narration.pois contient un POI inconnu : ${key}`);
      }
    }
    for (const [poiId, rawEntry] of Object.entries(poisNarration)) {
      const path = `narration.pois.${poiId}`;
      if (!isRecord(rawEntry)) {
        issues.push(`${path} doit être un objet`);
        continue;
      }
      if (!isNonEmptyString(rawEntry.foundText)) {
        issues.push(`${path}.foundText doit être une chaîne non vide`);
      } else {
        validateLiteralNames(
          rawEntry.foundText,
          `${path}.foundText`,
          characterNames,
          locationNames,
          issues,
          true,
        );
      }
    }
  }
}

function validateEvidenceTemplates(
  value: unknown,
  characterNames: readonly string[],
  locationNames: readonly string[],
  issues: string[],
): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.push("evidenceTemplates doit être un tableau non vide");
    return;
  }
  const seen = new Set<string>();
  value.forEach((rawTemplate, index) => {
    const path = `evidenceTemplates[${index}]`;
    if (!isRecord(rawTemplate)) {
      issues.push(`${path} doit être un objet`);
      return;
    }
    if (!isNonEmptyString(rawTemplate.id)) {
      issues.push(`${path}.id doit être une chaîne non vide`);
    } else if (seen.has(rawTemplate.id)) {
      issues.push(`${path}.id en double : ${rawTemplate.id}`);
    } else {
      seen.add(rawTemplate.id);
    }
    if (!isNonEmptyString(rawTemplate.kind) || !EVIDENCE_KIND_SET.has(rawTemplate.kind)) {
      issues.push(
        `${path}.kind doit être un des types ${EVIDENCE_KINDS.join(", ")} (reçu : ${formatValue(rawTemplate.kind)})`,
      );
    }
    const slotList: string[] = [];
    if (!Array.isArray(rawTemplate.slots)) {
      issues.push(`${path}.slots doit être un tableau`);
    } else {
      const seenSlots = new Set<string>();
      rawTemplate.slots.forEach((rawSlot, slotIndex) => {
        if (typeof rawSlot !== "string" || !TEMPLATE_VARIABLE_SET.has(rawSlot)) {
          issues.push(
            `${path}.slots[${slotIndex}] doit être une variable parmi ${TEMPLATE_VARIABLES.join(", ")} (reçu : ${formatValue(rawSlot)})`,
          );
          return;
        }
        if (seenSlots.has(rawSlot)) {
          issues.push(`${path}.slots contient un doublon : ${rawSlot}`);
          return;
        }
        seenSlots.add(rawSlot);
        slotList.push(rawSlot);
      });
    }
    if (!isNonEmptyString(rawTemplate.text)) {
      issues.push(`${path}.text doit être une chaîne non vide`);
    } else {
      const extracted = extractTemplateMarkers(rawTemplate.text);
      for (const marker of extracted.markers) {
        if (!slotList.includes(marker)) {
          issues.push(`${path}.text utilise {${marker}} absent de slots`);
        }
      }
      validateLiteralNames(
        rawTemplate.text,
        `${path}.text`,
        characterNames,
        locationNames,
        issues,
      );
    }
    for (const field of ["unlocks", "requires"] as const) {
      const optionalValue = rawTemplate[field];
      if (optionalValue !== undefined && !isNonEmptyString(optionalValue)) {
        issues.push(`${path}.${field} doit être une chaîne non vide lorsqu'il est présent`);
      }
    }
  });
}

export function validateThemePack(input: unknown): ThemePack {
  if (!isRecord(input)) {
    throw new ThemePackValidationError(["le pack doit être un objet JSON"]);
  }
  const issues: string[] = [];
  collectRecursiveIssues(input, "pack", issues);

  if (!Number.isInteger(input.schemaVersion) || input.schemaVersion !== THEME_SCHEMA_VERSION) {
    issues.push(
      `schemaVersion doit être l'entier ${THEME_SCHEMA_VERSION} (reçu : ${formatValue(input.schemaVersion)})`,
    );
  }
  if (!isNonEmptyString(input.contentVersion) || !SEMVER_PATTERN.test(input.contentVersion)) {
    issues.push(
      `contentVersion doit être une version semver X.Y.Z (reçu : ${formatValue(input.contentVersion)})`,
    );
  }
  for (const field of ["themeId", "title", "subtitle"] as const) {
    if (!isNonEmptyString(input[field])) {
      issues.push(`${field} doit être une chaîne non vide`);
    }
  }

  const { characterIds, characterNames } = validateCharacters(input.characters, issues);
  const { locationIds, locationNames, poiIds } = validateLocations(
    input.locations,
    characterNames,
    issues,
  );
  validateEdges(input.edges, locationIds, input.startLocationId, issues);
  validateSecrets(input.secrets, characterNames, locationNames, issues);
  validateMobiles(input.mobiles, characterNames, locationNames, issues);
  validateNarration(input.narration, characterIds, poiIds, characterNames, locationNames, issues);
  validateEvidenceTemplates(input.evidenceTemplates, characterNames, locationNames, issues);

  if (issues.length > 0) {
    throw new ThemePackValidationError(issues);
  }
  return input as unknown as ThemePack;
}
