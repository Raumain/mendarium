import { describe, expect, test } from "bun:test";
import { generateInvestigation, validateInvestigation } from "../src/index";
import { manoirPack } from "./fixtures/manoir";

function validBase() {
  const investigation = generateInvestigation("mendarium", manoirPack);
  expect(validateInvestigation(investigation).valid).toBe(true);
  return investigation;
}

function findContradiction(investigation: ReturnType<typeof validBase>) {
  const contradiction = investigation.evidence.find(
    (evidence) => evidence.role === "contradiction",
  );
  if (contradiction === undefined) {
    throw new Error("aucune contradiction");
  }
  return contradiction;
}

describe("validator — mutations invalides", () => {
  test("contradiction dont l'alibi déclaré égale le réel est invalide", () => {
    const mutated = structuredClone(validBase());
    const contradiction = findContradiction(mutated);
    const suspect = mutated.suspects.find((item) => item.id === contradiction.subjectSuspectId);
    if (suspect === undefined) {
      throw new Error("suspect introuvable");
    }
    const actual = suspect.actualTimeline[contradiction.slot];
    if (actual === undefined) {
      throw new Error("créneau introuvable");
    }
    suspect.declaredAlibi[contradiction.slot] = actual;
    expect(validateInvestigation(mutated).valid).toBe(false);
  });

  test("lieu d'action d'une preuve de POI modifié est invalide", () => {
    const mutated = structuredClone(validBase());
    const evidence = mutated.evidence.find((item) => item.action.target.type === "poi");
    if (evidence === undefined) {
      throw new Error("preuve de POI introuvable");
    }
    const otherLocation = mutated.locations.find(
      (location) => location.id !== evidence.action.locationId,
    );
    if (otherLocation === undefined) {
      throw new Error("autre lieu introuvable");
    }
    evidence.action.locationId = otherLocation.id;
    expect(validateInvestigation(mutated).valid).toBe(false);
  });

  test("crédits gonflés sont invalides", () => {
    const mutated = structuredClone(validBase());
    mutated.budget.credits.Fouille += 1;
    expect(validateInvestigation(mutated).valid).toBe(false);
  });

  test("un cycle dans le graphe de déverrouillage rend l'enquête invalide", () => {
    const mutated = structuredClone(validBase());
    const locked = mutated.evidence.find((item) => item.requires.length > 0);
    if (locked === undefined) {
      throw new Error("preuve verrouillée introuvable");
    }
    const prerequisiteId = locked.requires[0];
    if (prerequisiteId === undefined) {
      throw new Error("prérequis introuvable");
    }
    const prerequisite = mutated.evidence.find((item) => item.id === prerequisiteId);
    if (prerequisite === undefined) {
      throw new Error("preuve prérequise introuvable");
    }
    prerequisite.requires = [...prerequisite.requires, locked.id];

    const report = validateInvestigation(mutated);
    expect(report.valid).toBe(false);
    const unlockCheck = report.checks.find((check) => check.id === "verrous_acycliques");
    expect(unlockCheck?.ok).toBe(false);
  });

  test("le repli de redondance intersecte les ensembles minimaux de résolution", () => {
    const mutated = structuredClone(validBase());
    const key = mutated.evidence.find((item) => item.id === "a-key");
    if (key === undefined || key.action.target.type !== "poi") {
      throw new Error("preuve a-key introuvable");
    }
    const poiId = key.action.target.poiId;
    const sourceLocation = mutated.locations.find(
      (location) => location.id === key.action.locationId,
    );
    const targetLocation = mutated.locations.find((location) => location.id === "cave");
    if (sourceLocation === undefined || targetLocation === undefined) {
      throw new Error("lieu introuvable");
    }
    const poiIndex = sourceLocation.pois.findIndex((poi) => poi.id === poiId);
    const poi = sourceLocation.pois.splice(poiIndex, 1)[0];
    if (poi === undefined) {
      throw new Error("POI introuvable");
    }
    targetLocation.pois.push(poi);
    key.action.locationId = targetLocation.id;

    const report = validateInvestigation(mutated);
    const redondanceCheck = report.checks.find((check) => check.id === "redondance");
    expect(report.valid).toBe(true);
    expect(report.redundancyMode).toBe("fallback");
    expect(redondanceCheck?.ok).toBe(true);
    expect(report.minimalResolutionSets.length).toBeGreaterThanOrEqual(2);
    const [firstSet = [], ...otherSets] = report.minimalResolutionSets;
    const sharedEvidence = otherSets.reduce<string[]>(
      (shared, set) => shared.filter((id) => set.includes(id)),
      [...firstSet],
    );
    expect(sharedEvidence).toEqual([]);
    expect(report.budgetFeasibleMinimalSets.length).toBeGreaterThanOrEqual(1);
    const feasibleSets = report.budgetFeasibleMinimalSets.map((set) => new Set(set));
    const hasDisjointFeasiblePair = feasibleSets.some((left, leftIndex) =>
      feasibleSets.some(
        (right, rightIndex) => rightIndex > leftIndex && [...left].every((id) => !right.has(id)),
      ),
    );
    expect(hasDisjointFeasiblePair).toBe(false);
  });
});
