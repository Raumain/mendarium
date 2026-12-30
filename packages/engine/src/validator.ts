import { buildTravelInfo, UNREACHABLE } from "./graph";
import {
  type ActionFamily,
  CREDITS,
  type Evidence,
  type EvidenceKind,
  type EvidenceRole,
  type Investigation,
  type InvestigationPoi,
  type InvestigationSuspect,
  MOVEMENT_MARGIN_TURNS,
  QUESTIONS_PER_SUSPECT,
  RESOLUTION_MAX_TURNS,
  type RedundancyMode,
  TOTAL_TURNS,
  type ValidationCheck,
  type ValidationReport,
} from "./types";

const CHECK_IDS = [
  "unicite",
  "double_unicite",
  "non_trivialite",
  "blanchiment",
  "cout_elimination",
  "verrous_acycliques",
  "redondance",
  "budget",
  "patience",
  "pas_de_lieu_mort",
] as const;

const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  "PRESENCE",
  "ABSENCE",
  "TESTIMONY",
  "DOCUMENT",
  "TRACE_OBJECT",
];
const EVIDENCE_ROLES: readonly EvidenceRole[] = [
  "key",
  "raw_object",
  "analysis",
  "contradiction",
  "secret_proof",
  "mobile_proof",
];
const ACTION_FAMILIES: readonly ActionFamily[] = [
  "Fouille",
  "Interrogatoire",
  "Analyse",
  "Archives",
];

function isIntegerValue(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function hasDuplicates(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function popcount(mask: number): number {
  let value = mask >>> 0;
  let count = 0;
  while (value !== 0) {
    value &= value - 1;
    count += 1;
  }
  return count;
}

function allHypothesesMask(count: number): number {
  let mask = 0;
  for (let index = 0; index < count; index += 1) {
    mask |= 1 << index;
  }
  return mask >>> 0;
}

function suspectProjectionOf(
  survivors: number,
  suspectCount: number,
  mobileCount: number,
): number[] {
  const result: number[] = [];
  for (let suspectIndex = 0; suspectIndex < suspectCount; suspectIndex += 1) {
    let hasSurvivor = false;
    for (let mobileIndex = 0; mobileIndex < mobileCount; mobileIndex += 1) {
      if ((survivors & (1 << (suspectIndex * mobileCount + mobileIndex))) !== 0) {
        hasSurvivor = true;
        break;
      }
    }
    if (hasSurvivor) {
      result.push(suspectIndex);
    }
  }
  return result;
}

function collectStructuralErrors(investigation: Investigation): string[] {
  const errors: string[] = [];

  if (
    typeof investigation.seed !== "string" ||
    typeof investigation.themeId !== "string" ||
    typeof investigation.contentVersion !== "string" ||
    typeof investigation.generatorVersion !== "string"
  ) {
    errors.push("identité incomplète");
  }

  if (investigation.suspects.length === 0) {
    errors.push("aucun suspect");
    return errors;
  }
  if (investigation.mobiles.length === 0) {
    errors.push("aucun mobile");
    return errors;
  }
  if (investigation.locations.length === 0) {
    errors.push("aucun lieu");
    return errors;
  }
  if (investigation.evidence.length === 0) {
    errors.push("aucune preuve");
    return errors;
  }
  if (investigation.evidence.length > 30) {
    errors.push("trop de preuves pour les masques de validation");
  }
  if (investigation.suspects.length * investigation.mobiles.length > 30) {
    errors.push("trop d'hypothèses pour les masques de validation");
  }

  const suspectIds = investigation.suspects.map((suspect) => suspect.id);
  if (hasDuplicates(suspectIds)) {
    errors.push("identifiants de suspects dupliqués");
  }
  const suspectIdSet = new Set(suspectIds);
  if (!suspectIdSet.has(investigation.culpritId)) {
    errors.push("coupable inconnu");
  }
  const suspectById = new Map<string, InvestigationSuspect>();
  for (const suspect of investigation.suspects) {
    suspectById.set(suspect.id, suspect);
  }
  for (const suspect of investigation.suspects) {
    if (suspect.actualTimeline.length !== 5) {
      errors.push(`timeline réelle invalide pour ${suspect.id}`);
    }
    if (suspect.declaredAlibi.length !== 5) {
      errors.push(`alibi déclaré invalide pour ${suspect.id}`);
    }
    if (typeof suspect.secret.isCrime !== "boolean") {
      errors.push(`secret invalide pour ${suspect.id}`);
    } else if (suspect.id === investigation.culpritId) {
      if (suspect.secret.isCrime !== true) {
        errors.push("secret du coupable non criminel");
      }
    } else if (suspect.secret.isCrime !== false) {
      errors.push(`secret d'innocent criminel pour ${suspect.id}`);
    }
    if (typeof suspect.secret.id !== "string" || suspect.secret.id.length === 0) {
      errors.push(`identifiant de secret manquant pour ${suspect.id}`);
    }
    if (suspect.id !== investigation.culpritId) {
      if (suspect.initialLocationId !== investigation.startLocationId) {
        errors.push(`position initiale d'innocent incohérente pour ${suspect.id}`);
      }
      if (
        suspect.actualTimeline.length === 5 &&
        suspect.actualTimeline[4] !== investigation.startLocationId
      ) {
        errors.push(`créneau final d'innocent incohérent pour ${suspect.id}`);
      }
    }
  }

  const mobileIds = investigation.mobiles.map((mobile) => mobile.id);
  if (hasDuplicates(mobileIds)) {
    errors.push("identifiants de mobiles dupliqués");
  }
  const mobileIdSet = new Set(mobileIds);
  if (!mobileIdSet.has(investigation.mobileId)) {
    errors.push("mobile du crime inconnu");
  }

  const locationIds = investigation.locations.map((location) => location.id);
  if (hasDuplicates(locationIds)) {
    errors.push("identifiants de lieux dupliqués");
  }
  const locationIdSet = new Set(locationIds);
  if (!locationIdSet.has(investigation.startLocationId)) {
    errors.push("lieu de départ inconnu");
  }
  if (!locationIdSet.has(investigation.crime.locationId)) {
    errors.push("lieu du crime inconnu");
  }
  if (
    !isIntegerValue(investigation.crime.startSlot) ||
    !isIntegerValue(investigation.crime.endSlot)
  ) {
    errors.push("créneaux du crime non entiers");
  } else if (
    investigation.crime.startSlot < 0 ||
    investigation.crime.endSlot > 4 ||
    investigation.crime.startSlot > investigation.crime.endSlot
  ) {
    errors.push("fenêtre horaire du crime invalide");
  }

  for (const suspect of investigation.suspects) {
    if (!locationIdSet.has(suspect.initialLocationId)) {
      errors.push(`position initiale inconnue pour ${suspect.id}`);
    }
    for (const locationId of suspect.actualTimeline) {
      if (!locationIdSet.has(locationId)) {
        errors.push(`lieu inconnu dans la timeline de ${suspect.id}`);
      }
    }
    for (const locationId of suspect.declaredAlibi) {
      if (!locationIdSet.has(locationId)) {
        errors.push(`lieu inconnu dans l'alibi de ${suspect.id}`);
      }
    }
  }

  const culprit = investigation.suspects.find((suspect) => suspect.id === investigation.culpritId);
  if (
    culprit !== undefined &&
    isIntegerValue(investigation.crime.startSlot) &&
    isIntegerValue(investigation.crime.endSlot) &&
    investigation.crime.startSlot >= 0 &&
    investigation.crime.endSlot <= 4 &&
    investigation.crime.startSlot <= investigation.crime.endSlot
  ) {
    for (let slot = investigation.crime.startSlot; slot <= investigation.crime.endSlot; slot += 1) {
      if (culprit.actualTimeline[slot] !== investigation.crime.locationId) {
        errors.push("le coupable n'occupe pas le lieu du crime pendant la fenêtre");
        break;
      }
    }
    for (let slot = investigation.crime.startSlot; slot <= investigation.crime.endSlot; slot += 1) {
      const actual = culprit.actualTimeline[slot];
      const declared = culprit.declaredAlibi[slot];
      if (actual !== undefined && declared === actual) {
        errors.push("le coupable ne ment pas pendant la fenêtre du crime");
        break;
      }
    }
  }

  for (const suspect of investigation.suspects) {
    if (suspect.id === investigation.culpritId) {
      continue;
    }
    let hasLie = false;
    for (
      let slot = 0;
      slot < suspect.actualTimeline.length && slot < suspect.declaredAlibi.length;
      slot += 1
    ) {
      const actual = suspect.actualTimeline[slot];
      const declared = suspect.declaredAlibi[slot];
      if (actual !== undefined && declared !== undefined && actual !== declared) {
        hasLie = true;
        break;
      }
    }
    if (!hasLie) {
      errors.push(`aucun mensonge pour l'innocent ${suspect.id}`);
    }
  }

  const edgeKeys = new Set<string>();
  for (const edge of investigation.edges) {
    if (!Array.isArray(edge) || edge.length !== 2) {
      errors.push("arête invalide");
      continue;
    }
    const first = edge[0];
    const second = edge[1];
    if (!locationIdSet.has(first) || !locationIdSet.has(second)) {
      errors.push("arête vers un lieu inconnu");
    }
    if (first === second) {
      errors.push("boucle interdite dans les arêtes");
    }
    const key = first < second ? `${first}\u0000${second}` : `${second}\u0000${first}`;
    if (edgeKeys.has(key)) {
      errors.push("arête multiple");
    }
    edgeKeys.add(key);
  }

  const budget = investigation.budget;
  if (
    !isIntegerValue(budget.totalTurns) ||
    !isIntegerValue(budget.resolutionMaxTurns) ||
    !isIntegerValue(budget.movementMarginTurns) ||
    !isIntegerValue(budget.questionsPerSuspect)
  ) {
    errors.push("budget non entier ou invalide");
  } else if (
    budget.totalTurns !== TOTAL_TURNS ||
    budget.resolutionMaxTurns !== RESOLUTION_MAX_TURNS ||
    budget.movementMarginTurns !== MOVEMENT_MARGIN_TURNS ||
    budget.questionsPerSuspect !== QUESTIONS_PER_SUSPECT
  ) {
    errors.push("budget non conforme aux règles");
  }
  for (const family of ACTION_FAMILIES) {
    const credit = budget.credits[family];
    if (!isIntegerValue(credit) || credit !== CREDITS[family]) {
      errors.push(`crédit invalide pour ${family}`);
    }
  }

  const poiIds = new Set<string>();
  const poiLocationById = new Map<string, string>();
  for (const location of investigation.locations) {
    for (const poi of location.pois) {
      if (poiIds.has(poi.id)) {
        errors.push("identifiants de POI dupliqués");
      }
      poiIds.add(poi.id);
      if (!poiLocationById.has(poi.id)) {
        poiLocationById.set(poi.id, location.id);
      }
    }
  }

  const evidenceIds = investigation.evidence.map((evidence) => evidence.id);
  if (hasDuplicates(evidenceIds)) {
    errors.push("identifiants de preuves dupliqués");
  }
  const evidenceIdSet = new Set(evidenceIds);

  for (const evidence of investigation.evidence) {
    if (!EVIDENCE_KINDS.includes(evidence.kind)) {
      errors.push(`type de preuve inconnu pour ${evidence.id}`);
    }
    if (!EVIDENCE_ROLES.includes(evidence.role)) {
      errors.push(`rôle de preuve inconnu pour ${evidence.id}`);
    }
    if (!isIntegerValue(evidence.slot) || evidence.slot < 0 || evidence.slot > 4) {
      errors.push(`créneau de preuve invalide pour ${evidence.id}`);
    }
    if (!suspectIdSet.has(evidence.subjectSuspectId)) {
      errors.push(`sujet inconnu pour ${evidence.id}`);
    }
    if (evidence.secretOf !== null && !suspectIdSet.has(evidence.secretOf)) {
      errors.push(`secret de suspect inconnu pour ${evidence.id}`);
    }
    if (!ACTION_FAMILIES.includes(evidence.action.family)) {
      errors.push(`famille d'action inconnue pour ${evidence.id}`);
    }
    if (!locationIdSet.has(evidence.action.locationId)) {
      errors.push(`lieu d'action inconnu pour ${evidence.id}`);
    }
    const target = evidence.action.target;
    if (target.type === "poi") {
      const poiLocation = poiLocationById.get(target.poiId);
      if (poiLocation === undefined) {
        errors.push(`POI cible inconnu pour ${evidence.id}`);
      } else if (evidence.action.locationId !== poiLocation) {
        errors.push(`lieu d'action incohérent avec le POI cible pour ${evidence.id}`);
      }
    } else if (target.type === "suspect") {
      const targetSuspect = suspectById.get(target.suspectId);
      if (targetSuspect === undefined || target.question !== "confront") {
        errors.push(`suspect cible invalide pour ${evidence.id}`);
      } else if (evidence.action.locationId !== targetSuspect.initialLocationId) {
        errors.push(`lieu d'action incohérent avec le suspect cible pour ${evidence.id}`);
      }
      if (evidence.action.family !== "Interrogatoire") {
        errors.push(`cible suspect hors interrogatoire pour ${evidence.id}`);
      }
    } else if (target.type === "analysis") {
      const analyzed = investigation.evidence.find((item) => item.id === target.itemId);
      if (analyzed === undefined) {
        errors.push(`preuve analysée inconnue pour ${evidence.id}`);
      } else if (evidence.action.locationId !== analyzed.action.locationId) {
        errors.push(`lieu d'action incohérent avec la preuve analysée pour ${evidence.id}`);
      }
    } else {
      errors.push(`cible d'action invalide pour ${evidence.id}`);
    }
    if (evidence.action.family === "Interrogatoire" && target.type !== "suspect") {
      errors.push(`interrogatoire sans cible suspect pour ${evidence.id}`);
    }
    if (evidence.role === "secret_proof") {
      if (evidence.secretOf === null) {
        errors.push(`secret manquant pour la preuve ${evidence.id}`);
      } else {
        if (evidence.secretOf === investigation.culpritId) {
          errors.push(`preuve de secret visant le coupable ${evidence.id}`);
        }
        if (evidence.subjectSuspectId !== evidence.secretOf) {
          errors.push(`sujet incohérent pour la preuve de secret ${evidence.id}`);
        }
        if (target.type !== "suspect" || target.suspectId !== evidence.secretOf) {
          errors.push(`cible incohérente pour la preuve de secret ${evidence.id}`);
        }
      }
    }
    if (evidence.role === "contradiction") {
      const subject = suspectById.get(evidence.subjectSuspectId);
      if (subject === undefined) {
        errors.push(`sujet inconnu pour la contradiction ${evidence.id}`);
      } else {
        if (subject.id === investigation.culpritId) {
          errors.push(`contradiction visant le coupable ${evidence.id}`);
        }
        if (isIntegerValue(evidence.slot) && evidence.slot >= 0 && evidence.slot <= 4) {
          const declared = subject.declaredAlibi[evidence.slot];
          const actual = subject.actualTimeline[evidence.slot];
          if (declared === undefined || actual === undefined) {
            errors.push(`timeline incomplète pour la contradiction ${evidence.id}`);
          } else {
            if (declared === actual) {
              errors.push(`contradiction sans mensonge pour ${evidence.id}`);
            }
            if (evidence.kind === "ABSENCE") {
              if (
                declared !== evidence.action.locationId ||
                actual === evidence.action.locationId
              ) {
                errors.push(`contradiction ABSENCE incohérente pour ${evidence.id}`);
              }
            } else if (evidence.kind === "PRESENCE") {
              if (
                actual !== evidence.action.locationId ||
                declared === evidence.action.locationId
              ) {
                errors.push(`contradiction PRESENCE incohérente pour ${evidence.id}`);
              }
            }
          }
        }
      }
    }
    if (hasDuplicates(evidence.requires)) {
      errors.push(`prérequis dupliqués pour ${evidence.id}`);
    }
    for (const requiredId of evidence.requires) {
      if (!evidenceIdSet.has(requiredId)) {
        errors.push(`prérequis inconnu pour ${evidence.id}`);
      }
      if (requiredId === evidence.id) {
        errors.push(`preuve auto-requise ${evidence.id}`);
      }
    }
    for (const suspectId of evidence.eliminates.suspects) {
      if (!suspectIdSet.has(suspectId)) {
        errors.push(`suspect éliminé inconnu pour ${evidence.id}`);
      }
    }
    for (const mobileId of evidence.eliminates.mobiles) {
      if (!mobileIdSet.has(mobileId)) {
        errors.push(`mobile éliminé inconnu pour ${evidence.id}`);
      }
    }
  }

  const poiById = new Map<string, InvestigationPoi>();
  for (const location of investigation.locations) {
    for (const poi of location.pois) {
      poiById.set(poi.id, poi);
    }
  }
  for (const evidence of investigation.evidence) {
    if (evidence.action.target.type === "poi") {
      const poi = poiById.get(evidence.action.target.poiId);
      if (poi !== undefined && poi.evidenceId !== evidence.id) {
        errors.push(`POI porteur incohérent pour ${evidence.id}`);
      }
    }
  }
  for (const poi of poiById.values()) {
    if (poi.evidenceId !== null) {
      const evidence = investigation.evidence.find((item) => item.id === poi.evidenceId);
      if (evidence === undefined) {
        errors.push(`preuve de POI inconnue pour ${poi.id}`);
      } else if (evidence.action.target.type !== "poi" || evidence.action.target.poiId !== poi.id) {
        errors.push(`preuve de POI incohérente pour ${poi.id}`);
      }
    }
  }

  const travel = buildTravelInfo(locationIds, investigation.edges, investigation.startLocationId);
  if (!travel.connected) {
    errors.push("graphe de lieux non connexe");
  }

  return errors;
}

export function validateInvestigation(investigation: Investigation): ValidationReport {
  const structuralErrors = collectStructuralErrors(investigation);
  if (structuralErrors.length > 0) {
    const detail = `structure invalide: ${structuralErrors[0] ?? "erreur inconnue"}`;
    return {
      valid: false,
      checks: CHECK_IDS.map((id) => ({ id, ok: false, detail })),
      redundancyMode: "none",
      minimalResolutionSets: [],
      budgetFeasibleMinimalSets: [],
      deductionDepth: 0,
      unlockDepth: 0,
      minEliminationCosts: {},
      minResolutionTurns: null,
    };
  }

  const suspects = investigation.suspects;
  const mobiles = investigation.mobiles;
  const evidence = investigation.evidence;
  const suspectCount = suspects.length;
  const mobileCount = mobiles.length;
  const evidenceCount = evidence.length;
  const hypCount = suspectCount * mobileCount;
  const allHypMask = allHypothesesMask(hypCount);

  const suspectIndexById = new Map<string, number>();
  for (let index = 0; index < suspectCount; index += 1) {
    const suspect = suspects[index];
    if (suspect !== undefined) {
      suspectIndexById.set(suspect.id, index);
    }
  }
  const mobileIndexById = new Map<string, number>();
  for (let index = 0; index < mobileCount; index += 1) {
    const mobile = mobiles[index];
    if (mobile !== undefined) {
      mobileIndexById.set(mobile.id, index);
    }
  }
  const culpritIndex = suspectIndexById.get(investigation.culpritId) ?? 0;
  const crimeMobileIndex = mobileIndexById.get(investigation.mobileId) ?? 0;
  const truthBit = 1 << (culpritIndex * mobileCount + crimeMobileIndex);

  const evidenceIndexById = new Map<string, number>();
  for (let index = 0; index < evidenceCount; index += 1) {
    const item = evidence[index];
    if (item !== undefined) {
      evidenceIndexById.set(item.id, index);
    }
  }

  const locationIds = investigation.locations.map((location) => location.id);
  const travel = buildTravelInfo(locationIds, investigation.edges, investigation.startLocationId);
  const startLocationIndex = travel.indexById.get(investigation.startLocationId) ?? 0;

  const closures = new Array<number>(evidenceCount).fill(0);
  const closureStates = new Array<number>(evidenceCount).fill(0);
  let acyclic = true;

  const computeClosure = (index: number): number => {
    const state = closureStates[index] ?? 0;
    if (state === 2) {
      return closures[index] ?? 0;
    }
    if (state === 1) {
      acyclic = false;
      return 0;
    }
    closureStates[index] = 1;
    let mask = 1 << index;
    const current = evidence[index];
    if (current !== undefined) {
      for (const requiredId of current.requires) {
        const requiredIndex = evidenceIndexById.get(requiredId);
        if (requiredIndex !== undefined) {
          mask |= computeClosure(requiredIndex);
        }
      }
    }
    closures[index] = mask;
    closureStates[index] = 2;
    return mask;
  };
  for (let index = 0; index < evidenceCount; index += 1) {
    computeClosure(index);
  }

  const requireMasks = new Array<number>(evidenceCount).fill(0);
  for (let index = 0; index < evidenceCount; index += 1) {
    const current = evidence[index];
    let mask = 0;
    if (current !== undefined) {
      for (const requiredId of current.requires) {
        const requiredIndex = evidenceIndexById.get(requiredId);
        if (requiredIndex !== undefined) {
          mask |= 1 << requiredIndex;
        }
      }
    }
    requireMasks[index] = mask;
  }

  const depths = new Array<number>(evidenceCount).fill(-1);
  const computeDepth = (index: number): number => {
    const known = depths[index];
    if (known !== undefined && known >= 0) {
      return known;
    }
    depths[index] = 0;
    let best = 0;
    const current = evidence[index];
    if (current !== undefined) {
      for (const requiredId of current.requires) {
        const requiredIndex = evidenceIndexById.get(requiredId);
        if (requiredIndex === undefined) {
          continue;
        }
        if (requiredIndex === index) {
          acyclic = false;
          continue;
        }
        const candidate = computeDepth(requiredIndex) + 1;
        if (candidate > best) {
          best = candidate;
        }
      }
    }
    depths[index] = best;
    return best;
  };
  let unlockDepth = 0;
  for (let index = 0; index < evidenceCount; index += 1) {
    const depth = computeDepth(index);
    if (depth > unlockDepth) {
      unlockDepth = depth;
    }
  }

  const elimMasks = new Array<number>(evidenceCount).fill(0);
  for (let index = 0; index < evidenceCount; index += 1) {
    const current = evidence[index];
    if (current === undefined) {
      continue;
    }
    let mask = 0;
    for (const suspectId of current.eliminates.suspects) {
      const suspectIndex = suspectIndexById.get(suspectId);
      if (suspectIndex === undefined) {
        continue;
      }
      for (let mobileIndex = 0; mobileIndex < mobileCount; mobileIndex += 1) {
        mask |= 1 << (suspectIndex * mobileCount + mobileIndex);
      }
    }
    for (const mobileId of current.eliminates.mobiles) {
      const mobileIndex = mobileIndexById.get(mobileId);
      if (mobileIndex === undefined) {
        continue;
      }
      for (let suspectIndex = 0; suspectIndex < suspectCount; suspectIndex += 1) {
        mask |= 1 << (suspectIndex * mobileCount + mobileIndex);
      }
    }
    elimMasks[index] = mask;
  }

  const elimCache = new Map<number, number>();
  const elimOfMask = (mask: number): number => {
    const cached = elimCache.get(mask);
    if (cached !== undefined) {
      return cached;
    }
    let result = 0;
    let rest = mask >>> 0;
    let index = 0;
    while (rest !== 0) {
      if ((rest & 1) !== 0) {
        result |= elimMasks[index] ?? 0;
      }
      rest >>>= 1;
      index += 1;
    }
    elimCache.set(mask, result);
    return result;
  };

  const eliminatingIndices: number[] = [];
  for (let index = 0; index < evidenceCount; index += 1) {
    if ((elimMasks[index] ?? 0) !== 0) {
      eliminatingIndices.push(index);
    }
  }
  const subsetCount = 1 << eliminatingIndices.length;
  const subsetClosures = new Array<number>(subsetCount).fill(0);
  const subsetElims = new Array<number>(subsetCount).fill(0);
  const subsetSizes = new Array<number>(subsetCount).fill(0);
  for (let subset = 1; subset < subsetCount; subset += 1) {
    const lowestBit = subset & -subset;
    const bitIndex = 31 - Math.clz32(lowestBit);
    const previous = subset & (subset - 1);
    const evidenceIndex = eliminatingIndices[bitIndex];
    const closureMask =
      (subsetClosures[previous] ?? 0) |
      (evidenceIndex === undefined ? 0 : (closures[evidenceIndex] ?? 0));
    subsetClosures[subset] = closureMask;
    subsetElims[subset] = elimOfMask(closureMask);
    subsetSizes[subset] = popcount(closureMask);
  }

  const candidateMasks = new Set<number>();
  for (let subset = 1; subset < subsetCount; subset += 1) {
    const survivors = allHypMask & ~(subsetElims[subset] ?? 0);
    if (survivors === truthBit) {
      candidateMasks.add(subsetClosures[subset] ?? 0);
    }
  }
  const sortedCandidates = [...candidateMasks].sort((left, right) => {
    const sizeDifference = popcount(left) - popcount(right);
    return sizeDifference !== 0 ? sizeDifference : left - right;
  });
  const minimalMasks: number[] = [];
  for (const candidate of sortedCandidates) {
    let dominated = false;
    for (const existing of minimalMasks) {
      if ((existing & candidate) === existing) {
        dominated = true;
        break;
      }
    }
    if (!dominated) {
      minimalMasks.push(candidate);
    }
  }

  const evidenceIdsForMask = (mask: number): string[] => {
    const ids: string[] = [];
    for (let index = 0; index < evidenceCount; index += 1) {
      if ((mask & (1 << index)) !== 0) {
        const item = evidence[index];
        if (item !== undefined) {
          ids.push(item.id);
        }
      }
    }
    return ids.sort();
  };

  const minimalSetRecords = minimalMasks.map((mask) => ({
    mask,
    ids: evidenceIdsForMask(mask),
  }));
  minimalSetRecords.sort((left, right) => {
    const leftKey = left.ids.join("\u0000");
    const rightKey = right.ids.join("\u0000");
    if (leftKey < rightKey) {
      return -1;
    }
    if (leftKey > rightKey) {
      return 1;
    }
    return 0;
  });
  const minimalResolutionSets = minimalSetRecords.map((record) => record.ids);

  const minimalEvidenceUnion = minimalMasks.reduce((accumulator, mask) => accumulator | mask, 0);
  let deductionDepth = 0;
  for (let index = 0; index < evidenceCount; index += 1) {
    if ((minimalEvidenceUnion & (1 << index)) !== 0) {
      const depth = computeDepth(index);
      if (depth > deductionDepth) {
        deductionDepth = depth;
      }
    }
  }

  const computeFallbackTurns = (setIndices: readonly number[]): number => {
    const localCount = setIndices.length;
    if (localCount === 0) {
      return 0;
    }
    if (localCount > 20) {
      return UNREACHABLE;
    }
    const localIndexByEvidence = new Map<number, number>();
    for (let localIndex = 0; localIndex < localCount; localIndex += 1) {
      const globalIndex = setIndices[localIndex];
      if (globalIndex !== undefined) {
        localIndexByEvidence.set(globalIndex, localIndex);
      }
    }
    const localRequires = new Array<number>(localCount).fill(0);
    const localLocations = new Array<number>(localCount).fill(-1);
    for (let localIndex = 0; localIndex < localCount; localIndex += 1) {
      const globalIndex = setIndices[localIndex];
      if (globalIndex === undefined) {
        continue;
      }
      const current = evidence[globalIndex];
      if (current === undefined) {
        return UNREACHABLE;
      }
      let requiresMask = 0;
      for (const requiredId of current.requires) {
        const requiredGlobal = evidenceIndexById.get(requiredId);
        const requiredLocal =
          requiredGlobal === undefined ? undefined : localIndexByEvidence.get(requiredGlobal);
        if (requiredLocal === undefined) {
          return UNREACHABLE;
        }
        requiresMask |= 1 << requiredLocal;
      }
      localRequires[localIndex] = requiresMask;
      const locationIndex = travel.indexById.get(current.action.locationId);
      if (locationIndex === undefined) {
        return UNREACHABLE;
      }
      localLocations[localIndex] = locationIndex;
    }

    const locationCount = travel.locationIds.length;
    const stateCount = (1 << localCount) * locationCount;
    if (stateCount > 4_000_000) {
      return UNREACHABLE;
    }
    const distances = new Int32Array(stateCount).fill(-1);
    const queue: number[] = [];
    const startCode = startLocationIndex;
    distances[startCode] = 0;
    queue.push(startCode);
    let head = 0;
    const fullMask = (1 << localCount) - 1;
    while (head < queue.length) {
      const code = queue[head];
      head += 1;
      if (code === undefined) {
        continue;
      }
      const doneMask = Math.floor(code / locationCount);
      const locationIndex = code - doneMask * locationCount;
      const currentDistance = distances[code] ?? -1;
      if (doneMask === fullMask) {
        return currentDistance;
      }
      for (let localIndex = 0; localIndex < localCount; localIndex += 1) {
        if ((doneMask & (1 << localIndex)) !== 0) {
          continue;
        }
        if (((localRequires[localIndex] ?? 0) & ~doneMask) !== 0) {
          continue;
        }
        if ((localLocations[localIndex] ?? -1) !== locationIndex) {
          continue;
        }
        const nextDone = doneMask | (1 << localIndex);
        const nextCode = nextDone * locationCount + locationIndex;
        if ((distances[nextCode] ?? -1) === -1) {
          distances[nextCode] = currentDistance + 1;
          queue.push(nextCode);
        }
      }
      const neighbors = travel.adjacency[locationIndex] ?? [];
      for (const nextLocation of neighbors) {
        const nextCode = doneMask * locationCount + nextLocation;
        if ((distances[nextCode] ?? -1) === -1) {
          distances[nextCode] = currentDistance + 1;
          queue.push(nextCode);
        }
      }
    }
    return UNREACHABLE;
  };

  const evaluateSet = (record: {
    mask: number;
    ids: string[];
  }): { feasible: boolean; turns: number } => {
    const setIndices: number[] = [];
    for (let index = 0; index < evidenceCount; index += 1) {
      if ((record.mask & (1 << index)) !== 0) {
        setIndices.push(index);
      }
    }
    const familyCounts: Record<ActionFamily, number> = {
      Fouille: 0,
      Interrogatoire: 0,
      Analyse: 0,
      Archives: 0,
    };
    const questions = new Map<string, number>();
    const locationIndexByEvidence = new Map<number, number>();
    let allSuspectActionsAtStart = true;
    let locationMask = 0;
    for (const globalIndex of setIndices) {
      const current = evidence[globalIndex];
      if (current === undefined) {
        return { feasible: false, turns: UNREACHABLE };
      }
      familyCounts[current.action.family] += 1;
      const locationIndex = travel.indexById.get(current.action.locationId);
      if (locationIndex === undefined) {
        return { feasible: false, turns: UNREACHABLE };
      }
      locationIndexByEvidence.set(globalIndex, locationIndex);
      locationMask |= 1 << locationIndex;
      if (current.action.target.type === "suspect") {
        const suspectId = current.action.target.suspectId;
        questions.set(suspectId, (questions.get(suspectId) ?? 0) + 1);
        if (current.action.locationId !== investigation.startLocationId) {
          allSuspectActionsAtStart = false;
        }
      }
    }
    let prerequisitesCompatible = true;
    for (const globalIndex of setIndices) {
      const current = evidence[globalIndex];
      const dependencyLocation = locationIndexByEvidence.get(globalIndex);
      if (current === undefined || dependencyLocation === undefined) {
        prerequisitesCompatible = false;
        continue;
      }
      for (const requiredId of current.requires) {
        const requiredGlobal = evidenceIndexById.get(requiredId);
        if (requiredGlobal === undefined) {
          prerequisitesCompatible = false;
          continue;
        }
        const requiredLocation = locationIndexByEvidence.get(requiredGlobal);
        if (requiredLocation === undefined) {
          prerequisitesCompatible = false;
          continue;
        }
        if (
          requiredLocation !== dependencyLocation &&
          requiredLocation !== startLocationIndex &&
          dependencyLocation !== startLocationIndex
        ) {
          prerequisitesCompatible = false;
        }
      }
    }
    let creditsOk = true;
    for (const family of ACTION_FAMILIES) {
      if (familyCounts[family] > investigation.budget.credits[family]) {
        creditsOk = false;
      }
    }
    let patienceOk = true;
    for (const count of questions.values()) {
      if (count > QUESTIONS_PER_SUSPECT) {
        patienceOk = false;
      }
    }
    let turns: number;
    if (allSuspectActionsAtStart && prerequisitesCompatible) {
      const tour = travel.tourCosts[locationMask] ?? UNREACHABLE;
      turns = setIndices.length + tour;
    } else {
      turns = computeFallbackTurns(setIndices);
    }
    const feasible = creditsOk && patienceOk && turns <= investigation.budget.resolutionMaxTurns;
    return { feasible, turns };
  };

  const evaluations = minimalSetRecords.map((record) => ({
    record,
    ...evaluateSet(record),
  }));
  const feasibleEvaluations = evaluations.filter((evaluation) => evaluation.feasible);
  const budgetFeasibleMinimalSets = feasibleEvaluations.map((evaluation) => evaluation.record.ids);

  let minResolutionTurns: number | null = null;
  for (const evaluation of feasibleEvaluations) {
    if (minResolutionTurns === null || evaluation.turns < minResolutionTurns) {
      minResolutionTurns = evaluation.turns;
    }
  }

  const innocentSuspects = suspects.filter((suspect) => suspect.id !== investigation.culpritId);
  const minEliminationCosts: Record<string, number> = {};
  for (const innocent of innocentSuspects) {
    const suspectIndex = suspectIndexById.get(innocent.id);
    let requiredHypotheses = 0;
    if (suspectIndex !== undefined) {
      for (let mobileIndex = 0; mobileIndex < mobileCount; mobileIndex += 1) {
        requiredHypotheses |= 1 << (suspectIndex * mobileCount + mobileIndex);
      }
    }
    let best = 0;
    for (let subset = 1; subset < subsetCount; subset += 1) {
      if (((subsetElims[subset] ?? 0) & requiredHypotheses) !== requiredHypotheses) {
        continue;
      }
      const size = subsetSizes[subset] ?? 0;
      if (best === 0 || size < best) {
        best = size;
      }
    }
    minEliminationCosts[innocent.id] = best;
  }

  const checks: ValidationCheck[] = [];
  const addCheck = (id: string, ok: boolean, detail: string): void => {
    checks.push({ id, ok, detail });
  };

  const allEvidenceMask = (1 << evidenceCount) - 1;
  const allElim = elimOfMask(allEvidenceMask);
  const allSurvivors = allHypMask & ~allElim;
  const allProjection = suspectProjectionOf(allSurvivors, suspectCount, mobileCount);

  const feasibleProjectionsOk =
    feasibleEvaluations.length > 0 &&
    feasibleEvaluations.every((evaluation) => {
      const survivors = allHypMask & ~elimOfMask(evaluation.record.mask);
      const projection = suspectProjectionOf(survivors, suspectCount, mobileCount);
      return projection.length === 1 && projection[0] === culpritIndex;
    });
  const uniciteOk =
    allProjection.length === 1 && allProjection[0] === culpritIndex && feasibleProjectionsOk;
  addCheck(
    "unicite",
    uniciteOk,
    `suspects survivants=${allProjection.length}, ensembles faisables=${feasibleEvaluations.length}`,
  );

  const feasibleTruthOk =
    feasibleEvaluations.length > 0 &&
    feasibleEvaluations.every(
      (evaluation) => (allHypMask & ~elimOfMask(evaluation.record.mask)) === truthBit,
    );
  const doubleUniciteOk = allSurvivors === truthBit && feasibleTruthOk;
  addCheck("double_unicite", doubleUniciteOk, `survivants=${popcount(allSurvivors)}, attendu=1`);

  let aloneOk = true;
  for (let index = 0; index < evidenceCount; index += 1) {
    const survivors = allHypMask & ~elimOfMask(closures[index] ?? 0);
    if (popcount(survivors) < 2) {
      aloneOk = false;
      break;
    }
  }
  let removalOk = minimalMasks.length > 0;
  if (removalOk) {
    for (const minimalMask of minimalMasks) {
      let rest = minimalMask;
      while (rest !== 0) {
        const lowestBit = rest & -rest;
        let available = minimalMask & ~lowestBit;
        let changed = true;
        while (changed) {
          changed = false;
          for (let index = 0; index < evidenceCount; index += 1) {
            if ((available & (1 << index)) === 0) {
              continue;
            }
            const requiresMask = requireMasks[index] ?? 0;
            if ((requiresMask & ~available) !== 0) {
              available &= ~(1 << index);
              changed = true;
            }
          }
        }
        const survivors = allHypMask & ~elimOfMask(available);
        if (popcount(survivors) < 2) {
          removalOk = false;
          break;
        }
        rest &= rest - 1;
      }
      if (!removalOk) {
        break;
      }
    }
  }
  const nonTrivialiteOk = aloneOk && removalOk && deductionDepth >= 3;
  addCheck(
    "non_trivialite",
    nonTrivialiteOk,
    `profondeur=${deductionDepth}, preuves seules=${aloneOk ? "ok" : "ko"}, retrait=${
      removalOk ? "ok" : "ko"
    }`,
  );

  let blanchimentOk = minimalMasks.length > 0 && feasibleEvaluations.length > 0;
  for (const innocent of innocentSuspects) {
    if (innocent.secret.isCrime) {
      blanchimentOk = false;
    }
    let secretProofMask = 0;
    let hasSecretProof = false;
    for (let index = 0; index < evidenceCount; index += 1) {
      const current = evidence[index];
      if (current === undefined) {
        continue;
      }
      if (
        current.role === "secret_proof" &&
        current.secretOf === innocent.id &&
        current.eliminates.suspects.includes(innocent.id)
      ) {
        hasSecretProof = true;
        secretProofMask |= 1 << index;
      }
    }
    if (!hasSecretProof) {
      blanchimentOk = false;
    }
    for (const minimalMask of minimalMasks) {
      if ((minimalMask & secretProofMask) === 0) {
        blanchimentOk = false;
      }
    }
    const feasibleHasSecretProof = feasibleEvaluations.some(
      (evaluation) => (evaluation.record.mask & secretProofMask) !== 0,
    );
    if (!feasibleHasSecretProof) {
      blanchimentOk = false;
    }
    for (const current of evidence) {
      if (
        current.eliminates.suspects.includes(innocent.id) &&
        !(current.role === "secret_proof" && current.secretOf === innocent.id)
      ) {
        blanchimentOk = false;
      }
    }
  }
  addCheck("blanchiment", blanchimentOk, `innocents=${innocentSuspects.length}`);

  let eliminationCostsOk = innocentSuspects.length > 0;
  for (const innocent of innocentSuspects) {
    if ((minEliminationCosts[innocent.id] ?? 0) < 2) {
      eliminationCostsOk = false;
    }
  }
  let contradictionAloneOk = true;
  for (let index = 0; index < evidenceCount; index += 1) {
    const current = evidence[index];
    if (current?.role === "contradiction") {
      const survivors = allHypMask & ~elimOfMask(closures[index] ?? 0);
      if (popcount(survivors) <= 1) {
        contradictionAloneOk = false;
      }
    }
  }
  const coutEliminationOk = eliminationCostsOk && contradictionAloneOk;
  addCheck(
    "cout_elimination",
    coutEliminationOk,
    `coûts=${innocentSuspects
      .map((suspect) => `${suspect.id}:${minEliminationCosts[suspect.id] ?? 0}`)
      .join(",")}`,
  );

  const verrousOk = acyclic && unlockDepth >= 2;
  addCheck("verrous_acycliques", verrousOk, `acyclique=${acyclic}, profondeur=${unlockDepth}`);

  const feasibleMasks = feasibleEvaluations.map((evaluation) => evaluation.record.mask);
  let redundancyMode: RedundancyMode = "none";
  let hasDisjointPair = false;
  for (let leftIndex = 0; leftIndex < feasibleMasks.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < feasibleMasks.length; rightIndex += 1) {
      if (((feasibleMasks[leftIndex] ?? 0) & (feasibleMasks[rightIndex] ?? 0)) === 0) {
        hasDisjointPair = true;
        break;
      }
    }
    if (hasDisjointPair) {
      break;
    }
  }
  if (hasDisjointPair) {
    redundancyMode = "strict";
  } else if (feasibleMasks.length >= 2) {
    let intersection = feasibleMasks[0] ?? 0;
    for (let index = 1; index < feasibleMasks.length; index += 1) {
      intersection &= feasibleMasks[index] ?? 0;
    }
    if (intersection === 0) {
      redundancyMode = "fallback";
    }
  }
  const redondanceOk = redundancyMode !== "none";
  addCheck(
    "redondance",
    redondanceOk,
    `mode=${redundancyMode}, ensembles faisables=${feasibleMasks.length}`,
  );

  const budgetOk =
    feasibleEvaluations.length > 0 &&
    minResolutionTurns !== null &&
    minResolutionTurns <= RESOLUTION_MAX_TURNS &&
    minResolutionTurns <= investigation.budget.resolutionMaxTurns;
  addCheck(
    "budget",
    budgetOk,
    `min=${minResolutionTurns === null ? "aucun" : String(minResolutionTurns)}, max=${RESOLUTION_MAX_TURNS}`,
  );

  const interrogationTotals = new Map<string, number>();
  for (const current of evidence) {
    if (current.action.family === "Interrogatoire" && current.action.target.type === "suspect") {
      const suspectId = current.action.target.suspectId;
      interrogationTotals.set(suspectId, (interrogationTotals.get(suspectId) ?? 0) + 1);
    }
  }
  let patienceOk = feasibleEvaluations.length > 0;
  for (const suspect of suspects) {
    const total = interrogationTotals.get(suspect.id) ?? 0;
    if (total > QUESTIONS_PER_SUSPECT) {
      patienceOk = false;
    }
  }
  for (const evaluation of feasibleEvaluations) {
    const counts = new Map<string, number>();
    let rest = evaluation.record.mask >>> 0;
    let index = 0;
    while (rest !== 0) {
      if ((rest & 1) !== 0) {
        const current = evidence[index];
        if (
          current !== undefined &&
          current.action.family === "Interrogatoire" &&
          current.action.target.type === "suspect"
        ) {
          const suspectId = current.action.target.suspectId;
          counts.set(suspectId, (counts.get(suspectId) ?? 0) + 1);
        }
      }
      rest >>>= 1;
      index += 1;
    }
    for (const count of counts.values()) {
      if (count > QUESTIONS_PER_SUSPECT) {
        patienceOk = false;
      }
    }
  }
  addCheck(
    "patience",
    patienceOk,
    `max par suspect=${Math.max(0, ...interrogationTotals.values(), 0)}`,
  );

  let noDeadPlaceOk = true;
  const evidenceById = new Map<string, Evidence>();
  for (const current of evidence) {
    evidenceById.set(current.id, current);
  }
  for (const location of investigation.locations) {
    let hasUsefulPoi = false;
    for (const poi of location.pois) {
      const useful =
        poi.inMinimalResolutionSet ||
        poi.revealsInnocentSecret ||
        (poi.decoy && poi.falseLeadText !== null && poi.falseLeadText.length > 0);
      if (useful) {
        hasUsefulPoi = true;
      }
      let expectedInMinimal = false;
      let expectedReveals = false;
      if (poi.evidenceId !== null) {
        const evidenceIndex = evidenceIndexById.get(poi.evidenceId);
        if (evidenceIndex === undefined) {
          noDeadPlaceOk = false;
        } else {
          expectedInMinimal = (minimalEvidenceUnion & (1 << evidenceIndex)) !== 0;
          const current = evidenceById.get(poi.evidenceId);
          if (current !== undefined) {
            expectedReveals =
              current.secretOf !== null && current.secretOf !== investigation.culpritId;
          }
        }
      }
      if (poi.inMinimalResolutionSet !== expectedInMinimal) {
        noDeadPlaceOk = false;
      }
      if (poi.revealsInnocentSecret !== expectedReveals) {
        noDeadPlaceOk = false;
      }
      const decoyExpected =
        poi.evidenceId === null && poi.falseLeadText !== null && poi.falseLeadText.length > 0;
      if (poi.decoy !== decoyExpected) {
        noDeadPlaceOk = false;
      }
      if (poi.falseLeadText !== null && poi.falseLeadText.length === 0) {
        noDeadPlaceOk = false;
      }
      if (poi.evidenceId !== null && (poi.decoy || poi.falseLeadText !== null)) {
        noDeadPlaceOk = false;
      }
    }
    if (!hasUsefulPoi) {
      noDeadPlaceOk = false;
    }
  }
  for (const suspect of suspects) {
    const covered = evidence.some((current) => current.subjectSuspectId === suspect.id);
    if (!covered) {
      noDeadPlaceOk = false;
    }
  }
  addCheck(
    "pas_de_lieu_mort",
    noDeadPlaceOk,
    `lieux=${investigation.locations.length}, preuves=${evidenceCount}`,
  );

  return {
    valid: checks.every((check) => check.ok),
    checks,
    redundancyMode,
    minimalResolutionSets,
    budgetFeasibleMinimalSets,
    deductionDepth,
    unlockDepth,
    minEliminationCosts,
    minResolutionTurns,
  };
}
