import { buildTravelInfo, UNREACHABLE } from "./graph";
import { fnv1a32, Prng } from "./prng";
import {
  type ActionFamily,
  CREDITS,
  type Evidence,
  type EvidenceKind,
  type EvidenceRole,
  type EvidenceTarget,
  type EvidenceTemplate,
  type Investigation,
  type InvestigationBudget,
  type InvestigationLocation,
  type InvestigationPoi,
  type InvestigationSuspect,
  MOVEMENT_MARGIN_TURNS,
  type MobileDefinition,
  type Poi,
  QUESTIONS_PER_SUSPECT,
  RESOLUTION_MAX_TURNS,
  type SecretDefinition,
  type SuspectSecret,
  type ThemeCharacter,
  type ThemePack,
  TOTAL_TURNS,
} from "./types";
import { validateInvestigation } from "./validator";

export const GENERATOR_VERSION = "1.0.0";
export const MAX_GENERATION_ATTEMPTS = 200;
export const NO_VALID_INVESTIGATION_MESSAGE =
  "cette seed ne produit pas d'enquête valide, rechargez";

export class NoValidInvestigationError extends Error {
  readonly seed: string;

  constructor(seed: string) {
    super(NO_VALID_INVESTIGATION_MESSAGE);
    this.name = "NoValidInvestigationError";
    this.seed = seed;
  }
}

export function deriveAttemptSeed(
  seed: string,
  themeId: string,
  contentVersion: string,
  generatorVersion: string,
  attempt: number,
): number {
  return fnv1a32([seed, themeId, contentVersion, generatorVersion, String(attempt)].join("\u0000"));
}

function compareById(left: { id: string }, right: { id: string }): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return 0;
}

function interpolateAll(
  template: string,
  values: { suspect: string; lieu: string; creneau: string; objet: string },
): string {
  return template
    .split("{suspect}")
    .join(values.suspect)
    .split("{lieu}")
    .join(values.lieu)
    .split("{creneau}")
    .join(values.creneau)
    .split("{objet}")
    .join(values.objet);
}

function interpolateSuspect(template: string, suspect: string): string {
  return template.split("{suspect}").join(suspect);
}

function pickOtherLocation(rng: Prng, locationIds: readonly string[], avoidId: string): string {
  const candidates = locationIds.filter((id) => id !== avoidId);
  if (candidates.length === 0) {
    return avoidId;
  }
  return rng.pick(candidates);
}

function fallbackTemplateFor(kind: EvidenceKind): string {
  switch (kind) {
    case "PRESENCE":
      return "{suspect} était bien à {lieu} au créneau {creneau}.";
    case "ABSENCE":
      return "{suspect} n'a pas pu se trouver à {lieu} au créneau {creneau}.";
    case "TESTIMONY":
      return "Le témoignage recueilli à {lieu} évoque {objet} et le comportement de {suspect}.";
    case "DOCUMENT":
      return "Un document consulté à {lieu} mentionne {objet} au créneau {creneau}.";
    case "TRACE_OBJECT":
      return "Une trace matérielle liée à {objet} est relevée à {lieu} au créneau {creneau}.";
    default:
      return "{objet} à {lieu} au créneau {creneau}.";
  }
}

interface PoiEntry {
  poi: Poi;
  locationId: string;
}

interface PathAPoiSelection {
  key: PoiEntry;
  raw: PoiEntry;
  contraI2: PoiEntry;
  contraI3: PoiEntry;
  mobile: PoiEntry;
}

interface PathBPoiSelection {
  contraI1: PoiEntry;
  contraI2: PoiEntry;
  contraI3: PoiEntry;
  mobile: PoiEntry;
}

function tryGenerate(seed: string, pack: ThemePack, rng: Prng): Investigation | null {
  const characters = [...pack.characters].sort(compareById);
  if (characters.length < 4) {
    return null;
  }
  const chosenSuspects = rng.shuffle(characters).slice(0, 4).sort(compareById);
  const culpritCharacter = rng.pick(chosenSuspects);
  const innocents = chosenSuspects.filter((character) => character.id !== culpritCharacter.id);
  const [i1, i2, i3] = innocents;
  if (i1 === undefined || i2 === undefined || i3 === undefined) {
    return null;
  }

  const locations = [...pack.locations];
  if (locations.length === 0 || locations.length > 20) {
    return null;
  }
  const locationIds = locations.map((location) => location.id);
  if (!locationIds.includes(pack.startLocationId)) {
    return null;
  }

  const mobilesSorted = [...pack.mobiles].sort(compareById);
  if (mobilesSorted.length === 0) {
    return null;
  }
  const chosenMobile: MobileDefinition = rng.pick(mobilesSorted);
  const wrongMobiles = mobilesSorted
    .filter((mobile) => mobile.id !== chosenMobile.id)
    .map((mobile) => mobile.id)
    .sort();

  const crimeLocation = rng.pick(locations);
  const windowLength = rng.bool() ? 1 : 2;
  const startSlot = rng.int(0, 3);
  const endSlot = startSlot + (windowLength - 1);
  const slotPrimary = startSlot;
  const slotSecondary = (startSlot + 1) % 4;

  if (pack.secrets.length === 0) {
    return null;
  }
  const shuffledSecrets: SecretDefinition[] = rng.shuffle(pack.secrets);
  const secretForInnocent = new Map<string, SecretDefinition>();
  const innocentsOrdered: ThemeCharacter[] = [i1, i2, i3];
  for (let index = 0; index < innocentsOrdered.length; index += 1) {
    const innocent = innocentsOrdered[index];
    if (innocent === undefined) {
      return null;
    }
    const secretToUse = shuffledSecrets[index % shuffledSecrets.length];
    if (secretToUse === undefined) {
      return null;
    }
    secretForInnocent.set(innocent.id, secretToUse);
  }

  const culpritSecret: SuspectSecret = {
    id: "crime",
    label: "Le crime du manoir",
    isCrime: true,
    revealText: `${culpritCharacter.name} est l'auteur du crime, avec ${chosenMobile.method}.`,
  };

  const nonDecoyEntriesByLocation = new Map<string, PoiEntry[]>();
  for (const location of locations) {
    const entries: PoiEntry[] = [];
    for (const poi of location.pois) {
      if (!poi.decoy) {
        entries.push({ poi, locationId: location.id });
      }
    }
    nonDecoyEntriesByLocation.set(location.id, entries);
  }

  const travel = buildTravelInfo(locationIds, pack.edges, pack.startLocationId);
  if (!travel.connected) {
    return null;
  }
  const locationCount = locations.length;
  const maskLimit = 1 << locationCount;

  const feasibleAMasks: number[] = [];
  for (let mask = 1; mask < maskLimit; mask += 1) {
    const tour = travel.tourCosts[mask] ?? UNREACHABLE;
    if (tour + 9 > RESOLUTION_MAX_TURNS) {
      continue;
    }
    let total = 0;
    let hasPair = false;
    for (let index = 0; index < locationCount; index += 1) {
      if ((mask & (1 << index)) === 0) {
        continue;
      }
      const location = locations[index];
      if (location === undefined) {
        continue;
      }
      const count = (nonDecoyEntriesByLocation.get(location.id) ?? []).length;
      total += count;
      if (count >= 2) {
        hasPair = true;
      }
    }
    if (total >= 5 && hasPair) {
      feasibleAMasks.push(mask);
    }
  }
  if (feasibleAMasks.length === 0) {
    return null;
  }

  const selectPathA = (mask: number): PathAPoiSelection | null => {
    const keyLocationCandidates: string[] = [];
    const entriesInMask: PoiEntry[] = [];
    for (let index = 0; index < locationCount; index += 1) {
      if ((mask & (1 << index)) === 0) {
        continue;
      }
      const location = locations[index];
      if (location === undefined) {
        continue;
      }
      const entries = nonDecoyEntriesByLocation.get(location.id) ?? [];
      entriesInMask.push(...entries);
      if (entries.length >= 2) {
        keyLocationCandidates.push(location.id);
      }
    }
    if (keyLocationCandidates.length === 0) {
      return null;
    }
    const keyLocationId = rng.pick(keyLocationCandidates);
    const keyPool = rng.shuffle(nonDecoyEntriesByLocation.get(keyLocationId) ?? []);
    const key = keyPool[0];
    const raw = keyPool[1];
    if (key === undefined || raw === undefined) {
      return null;
    }
    const remaining = entriesInMask.filter(
      (entry) => entry.poi.id !== key.poi.id && entry.poi.id !== raw.poi.id,
    );
    if (remaining.length < 3) {
      return null;
    }
    const shuffledRemaining = rng.shuffle(remaining);
    const contraI2 = shuffledRemaining[0];
    const contraI3 = shuffledRemaining[1];
    const mobile = shuffledRemaining[2];
    if (contraI2 === undefined || contraI3 === undefined || mobile === undefined) {
      return null;
    }
    return { key, raw, contraI2, contraI3, mobile };
  };

  const selectPathB = (usedPoiIds: ReadonlySet<string>): PathBPoiSelection | null => {
    const remainingByLocation = new Map<string, PoiEntry[]>();
    for (const location of locations) {
      const entries = (nonDecoyEntriesByLocation.get(location.id) ?? []).filter(
        (entry) => !usedPoiIds.has(entry.poi.id),
      );
      remainingByLocation.set(location.id, entries);
    }
    const feasibleMasks: number[] = [];
    for (let mask = 1; mask < maskLimit; mask += 1) {
      const tour = travel.tourCosts[mask] ?? UNREACHABLE;
      if (tour + 7 > RESOLUTION_MAX_TURNS) {
        continue;
      }
      let total = 0;
      for (let index = 0; index < locationCount; index += 1) {
        if ((mask & (1 << index)) === 0) {
          continue;
        }
        const location = locations[index];
        if (location !== undefined) {
          total += (remainingByLocation.get(location.id) ?? []).length;
        }
      }
      if (total >= 4) {
        feasibleMasks.push(mask);
      }
    }
    if (feasibleMasks.length === 0) {
      return null;
    }
    const shuffledMasks = rng.shuffle(feasibleMasks);
    for (const mask of shuffledMasks) {
      const pool: PoiEntry[] = [];
      for (let index = 0; index < locationCount; index += 1) {
        if ((mask & (1 << index)) === 0) {
          continue;
        }
        const location = locations[index];
        if (location !== undefined) {
          pool.push(...(remainingByLocation.get(location.id) ?? []));
        }
      }
      if (pool.length < 4) {
        continue;
      }
      const shuffledPool = rng.shuffle(pool);
      const contraI1 = shuffledPool[0];
      const contraI2 = shuffledPool[1];
      const contraI3 = shuffledPool[2];
      const mobile = shuffledPool[3];
      if (
        contraI1 === undefined ||
        contraI2 === undefined ||
        contraI3 === undefined ||
        mobile === undefined
      ) {
        continue;
      }
      return { contraI1, contraI2, contraI3, mobile };
    }
    return null;
  };

  let selectedA: PathAPoiSelection | null = null;
  let selectedB: PathBPoiSelection | null = null;
  const shuffledAMasks = rng.shuffle(feasibleAMasks);
  for (const mask of shuffledAMasks) {
    const candidateA = selectPathA(mask);
    if (candidateA === null) {
      continue;
    }
    const usedPoiIds = new Set([
      candidateA.key.poi.id,
      candidateA.raw.poi.id,
      candidateA.contraI2.poi.id,
      candidateA.contraI3.poi.id,
      candidateA.mobile.poi.id,
    ]);
    const candidateB = selectPathB(usedPoiIds);
    if (candidateB === null) {
      continue;
    }
    selectedA = candidateA;
    selectedB = candidateB;
    break;
  }
  if (selectedA === null || selectedB === null) {
    return null;
  }
  const pathA = selectedA;
  const pathB = selectedB;

  const suspectStates: InvestigationSuspect[] = [];
  for (const suspectCharacter of chosenSuspects) {
    const isCulprit = suspectCharacter.id === culpritCharacter.id;
    let secret: SuspectSecret;
    if (isCulprit) {
      secret = culpritSecret;
    } else {
      const secretDefinition = secretForInnocent.get(suspectCharacter.id);
      if (secretDefinition === undefined) {
        return null;
      }
      secret = {
        id: secretDefinition.id,
        label: secretDefinition.label,
        isCrime: false,
        revealText: interpolateSuspect(secretDefinition.revealTemplate, suspectCharacter.name),
      };
    }

    const actualTimeline: string[] = [];
    for (let slot = 0; slot < 5; slot += 1) {
      if (isCulprit && slot >= startSlot && slot <= endSlot) {
        actualTimeline.push(crimeLocation.id);
      } else {
        actualTimeline.push(rng.pick(locationIds));
      }
    }
    if (!isCulprit) {
      actualTimeline[4] = pack.startLocationId;
    }
    const declaredAlibi = [...actualTimeline];
    if (isCulprit) {
      const lie = pickOtherLocation(rng, locationIds, crimeLocation.id);
      for (let slot = startSlot; slot <= endSlot; slot += 1) {
        declaredAlibi[slot] = lie;
      }
    } else if (suspectCharacter.id === i1.id) {
      const declaredLocation = pathB.contraI1.locationId;
      declaredAlibi[slotPrimary] = declaredLocation;
      actualTimeline[slotPrimary] = pickOtherLocation(rng, locationIds, declaredLocation);
    } else if (suspectCharacter.id === i2.id) {
      const aContraLocation = pathA.contraI2.locationId;
      declaredAlibi[slotPrimary] = aContraLocation;
      actualTimeline[slotPrimary] = pickOtherLocation(rng, locationIds, aContraLocation);
      const bContraLocation = pathB.contraI2.locationId;
      actualTimeline[slotSecondary] = bContraLocation;
      declaredAlibi[slotSecondary] = pickOtherLocation(rng, locationIds, bContraLocation);
    } else if (suspectCharacter.id === i3.id) {
      const aContraLocation = pathA.contraI3.locationId;
      declaredAlibi[slotPrimary] = aContraLocation;
      actualTimeline[slotPrimary] = pickOtherLocation(rng, locationIds, aContraLocation);
      const bContraLocation = pathB.contraI3.locationId;
      declaredAlibi[slotSecondary] = bContraLocation;
      actualTimeline[slotSecondary] = pickOtherLocation(rng, locationIds, bContraLocation);
    }
    const lastLocation = actualTimeline[4];
    if (lastLocation === undefined) {
      return null;
    }
    const initialLocationId = isCulprit ? lastLocation : pack.startLocationId;
    suspectStates.push({
      id: suspectCharacter.id,
      name: suspectCharacter.name,
      role: suspectCharacter.role,
      initialLocationId,
      actualTimeline,
      declaredAlibi,
      secret,
    });
  }

  const templatesByKind = new Map<EvidenceKind, EvidenceTemplate[]>();
  for (const template of pack.evidenceTemplates) {
    const existing = templatesByKind.get(template.kind);
    if (existing === undefined) {
      templatesByKind.set(template.kind, [template]);
    } else {
      existing.push(template);
    }
  }

  const locationNameById = new Map<string, string>();
  const poiNameById = new Map<string, string>();
  for (const location of locations) {
    locationNameById.set(location.id, location.name);
    for (const poi of location.pois) {
      poiNameById.set(poi.id, poi.name);
    }
  }
  const suspectStateById = new Map<string, InvestigationSuspect>();
  for (const suspectState of suspectStates) {
    suspectStateById.set(suspectState.id, suspectState);
  }

  const buildEvidence = (
    id: string,
    kind: EvidenceKind,
    role: EvidenceRole,
    slot: number,
    subjectSuspectId: string,
    secretOf: string | null,
    family: ActionFamily,
    locationId: string,
    target: EvidenceTarget,
    requires: string[],
    eliminates: { suspects: string[]; mobiles: string[] },
  ): Evidence => {
    const templates = templatesByKind.get(kind) ?? [];
    const chosenTemplate = templates.length > 0 ? rng.pick(templates) : null;
    const subject = suspectStateById.get(subjectSuspectId);
    const suspectName = subject?.name ?? subjectSuspectId;
    let objet: string;
    if (target.type === "poi") {
      objet = poiNameById.get(target.poiId) ?? "un objet";
    } else if (secretOf !== null) {
      const secretSubject = suspectStateById.get(secretOf);
      objet = secretSubject?.secret.label ?? "un secret";
    } else {
      objet = chosenMobile.label;
    }
    const values = {
      suspect: suspectName,
      lieu: locationNameById.get(locationId) ?? locationId,
      creneau: String(slot),
      objet,
    };
    const text = chosenTemplate
      ? interpolateAll(chosenTemplate.text, values)
      : interpolateAll(fallbackTemplateFor(kind), values);
    const templateId = chosenTemplate
      ? chosenTemplate.id
      : `fallback-${kind.toLowerCase().replaceAll("_", "-")}`;
    return {
      id,
      kind,
      templateId,
      text,
      slot,
      role,
      subjectSuspectId,
      secretOf,
      action: { family, locationId, target },
      requires,
      eliminates,
    };
  };

  const emptyEliminates = { suspects: [], mobiles: [] };
  const evidenceList: Evidence[] = [
    buildEvidence(
      "a-key",
      "DOCUMENT",
      "key",
      startSlot,
      i1.id,
      i1.id,
      "Fouille",
      pathA.key.locationId,
      { type: "poi", poiId: pathA.key.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "a-raw",
      "TRACE_OBJECT",
      "raw_object",
      startSlot,
      i1.id,
      i1.id,
      "Fouille",
      pathA.raw.locationId,
      { type: "poi", poiId: pathA.raw.poi.id },
      ["a-key"],
      emptyEliminates,
    ),
    buildEvidence(
      "a-analysis",
      "TRACE_OBJECT",
      "analysis",
      startSlot,
      i1.id,
      i1.id,
      "Analyse",
      pathA.raw.locationId,
      { type: "analysis", itemId: "a-raw" },
      ["a-raw"],
      emptyEliminates,
    ),
    buildEvidence(
      "a-secret-i1",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i1.id,
      i1.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i1.id, question: "confront" },
      ["a-analysis"],
      { suspects: [i1.id], mobiles: [] },
    ),
    buildEvidence(
      "a-contra-i2",
      "ABSENCE",
      "contradiction",
      slotPrimary,
      i2.id,
      i2.id,
      "Archives",
      pathA.contraI2.locationId,
      { type: "poi", poiId: pathA.contraI2.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "a-secret-i2",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i2.id,
      i2.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i2.id, question: "confront" },
      ["a-contra-i2"],
      { suspects: [i2.id], mobiles: [] },
    ),
    buildEvidence(
      "a-contra-i3",
      "ABSENCE",
      "contradiction",
      slotPrimary,
      i3.id,
      i3.id,
      "Fouille",
      pathA.contraI3.locationId,
      { type: "poi", poiId: pathA.contraI3.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "a-secret-i3",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i3.id,
      i3.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i3.id, question: "confront" },
      ["a-contra-i3"],
      { suspects: [i3.id], mobiles: [] },
    ),
    buildEvidence(
      "a-mobile",
      "DOCUMENT",
      "mobile_proof",
      startSlot,
      culpritCharacter.id,
      null,
      "Archives",
      pathA.mobile.locationId,
      { type: "poi", poiId: pathA.mobile.poi.id },
      [],
      { suspects: [], mobiles: wrongMobiles },
    ),
    buildEvidence(
      "b-contra-i1",
      "ABSENCE",
      "contradiction",
      slotPrimary,
      i1.id,
      i1.id,
      "Archives",
      pathB.contraI1.locationId,
      { type: "poi", poiId: pathB.contraI1.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "b-secret-i1",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i1.id,
      i1.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i1.id, question: "confront" },
      ["b-contra-i1"],
      { suspects: [i1.id], mobiles: [] },
    ),
    buildEvidence(
      "b-contra-i2",
      "PRESENCE",
      "contradiction",
      slotSecondary,
      i2.id,
      i2.id,
      "Fouille",
      pathB.contraI2.locationId,
      { type: "poi", poiId: pathB.contraI2.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "b-secret-i2",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i2.id,
      i2.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i2.id, question: "confront" },
      ["b-contra-i2"],
      { suspects: [i2.id], mobiles: [] },
    ),
    buildEvidence(
      "b-contra-i3",
      "ABSENCE",
      "contradiction",
      slotSecondary,
      i3.id,
      i3.id,
      "Archives",
      pathB.contraI3.locationId,
      { type: "poi", poiId: pathB.contraI3.poi.id },
      [],
      emptyEliminates,
    ),
    buildEvidence(
      "b-secret-i3",
      "TESTIMONY",
      "secret_proof",
      startSlot,
      i3.id,
      i3.id,
      "Interrogatoire",
      pack.startLocationId,
      { type: "suspect", suspectId: i3.id, question: "confront" },
      ["b-contra-i3"],
      { suspects: [i3.id], mobiles: [] },
    ),
    buildEvidence(
      "b-mobile",
      "DOCUMENT",
      "mobile_proof",
      startSlot,
      culpritCharacter.id,
      null,
      "Fouille",
      pathB.mobile.locationId,
      { type: "poi", poiId: pathB.mobile.poi.id },
      [],
      { suspects: [], mobiles: wrongMobiles },
    ),
  ];

  const evidenceByPoiId = new Map<string, Evidence>();
  for (const evidence of evidenceList) {
    if (evidence.action.target.type === "poi") {
      const poiId = evidence.action.target.poiId;
      if (evidenceByPoiId.has(poiId)) {
        return null;
      }
      evidenceByPoiId.set(poiId, evidence);
    }
  }

  const investigationLocations: InvestigationLocation[] = locations.map((location) => ({
    id: location.id,
    name: location.name,
    pois: location.pois.map((poi): InvestigationPoi => {
      const evidence = evidenceByPoiId.get(poi.id);
      const evidenceId = evidence === undefined ? null : evidence.id;
      const isDecoy = poi.decoy && evidenceId === null;
      const narrationText = pack.narration.pois[poi.id]?.foundText;
      const falseLeadText = isDecoy
        ? narrationText !== undefined && narrationText.length > 0
          ? narrationText
          : "Aucun indice utile ici."
        : null;
      const revealsInnocentSecret =
        evidence !== undefined &&
        evidence.secretOf !== null &&
        evidence.secretOf !== culpritCharacter.id;
      return {
        id: poi.id,
        name: poi.name,
        evidenceId,
        falseLeadText,
        inMinimalResolutionSet: evidence !== undefined,
        revealsInnocentSecret,
        decoy: isDecoy,
      };
    }),
  }));

  const sortedEvidence = [...evidenceList].sort(compareById);
  const mobiles = mobilesSorted.map((mobile) => ({ id: mobile.id, label: mobile.label }));
  const budget: InvestigationBudget = {
    totalTurns: TOTAL_TURNS,
    resolutionMaxTurns: RESOLUTION_MAX_TURNS,
    movementMarginTurns: MOVEMENT_MARGIN_TURNS,
    credits: {
      Fouille: CREDITS.Fouille,
      Interrogatoire: CREDITS.Interrogatoire,
      Analyse: CREDITS.Analyse,
      Archives: CREDITS.Archives,
    },
    questionsPerSuspect: QUESTIONS_PER_SUSPECT,
  };

  return {
    seed,
    themeId: pack.themeId,
    contentVersion: pack.contentVersion,
    generatorVersion: GENERATOR_VERSION,
    culpritId: culpritCharacter.id,
    mobileId: chosenMobile.id,
    method: chosenMobile.method,
    crime: {
      locationId: crimeLocation.id,
      startSlot,
      endSlot,
    },
    startLocationId: pack.startLocationId,
    edges: pack.edges.map(([first, second]): [string, string] => [first, second]),
    mobiles,
    suspects: suspectStates,
    locations: investigationLocations,
    evidence: sortedEvidence,
    budget,
  };
}

export function generateInvestigation(seed: string, pack: ThemePack): Investigation {
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const attemptSeed = deriveAttemptSeed(
      seed,
      pack.themeId,
      pack.contentVersion,
      GENERATOR_VERSION,
      attempt,
    );
    const rng = new Prng(attemptSeed);
    const candidate = tryGenerate(seed, pack, rng);
    if (candidate !== null && validateInvestigation(candidate).valid) {
      return candidate;
    }
  }
  throw new NoValidInvestigationError(seed);
}
