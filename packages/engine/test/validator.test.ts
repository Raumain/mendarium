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
});
