import { describe, expect, test } from "bun:test";
import { assert, integer, property } from "fast-check";
import {
  deriveAttemptSeed,
  GENERATOR_VERSION,
  generateInvestigation,
  MAX_GENERATION_ATTEMPTS,
  NoValidInvestigationError,
  type ThemePack,
  validateInvestigation,
} from "../src/index";
import { manoirPack } from "./fixtures/manoir";

const rawRuns = process.env.GATE_PROP_RUNS;
const parsedRuns = rawRuns === undefined ? 10000 : Number.parseInt(rawRuns, 10);
const RUNS = Number.isFinite(parsedRuns) && parsedRuns > 0 ? parsedRuns : 10000;

const EXPECTED_CHECK_IDS = [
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
];

function checkSeed(seed: string): void {
  const investigation = generateInvestigation(seed, manoirPack);
  const report = validateInvestigation(investigation);
  if (!report.valid) {
    const failed = report.checks
      .filter((check) => !check.ok)
      .map((check) => `${check.id}: ${check.detail}`)
      .join(" | ");
    throw new Error(`seed ${seed} invalide: ${failed}`);
  }
  if (report.checks.length !== EXPECTED_CHECK_IDS.length) {
    throw new Error(
      `seed ${seed}: ${report.checks.length} checks au lieu de ${EXPECTED_CHECK_IDS.length}`,
    );
  }
  const actualIds = report.checks.map((check) => check.id);
  if (actualIds.join(",") !== EXPECTED_CHECK_IDS.join(",")) {
    throw new Error(`seed ${seed}: identifiants de checks inattendus ${actualIds.join(",")}`);
  }
  if (report.redundancyMode !== "strict") {
    throw new Error(`seed ${seed}: mode de redondance ${report.redundancyMode}`);
  }
  if (report.deductionDepth < 3) {
    throw new Error(`seed ${seed}: profondeur de déduction ${report.deductionDepth}`);
  }
  if (report.unlockDepth < 2) {
    throw new Error(`seed ${seed}: profondeur de verrouillage ${report.unlockDepth}`);
  }
  if (report.minimalResolutionSets.length < 2) {
    throw new Error(`seed ${seed}: ${report.minimalResolutionSets.length} ensemble minimal`);
  }
  if (report.budgetFeasibleMinimalSets.length < 2) {
    throw new Error(`seed ${seed}: ${report.budgetFeasibleMinimalSets.length} ensemble faisable`);
  }
  if (report.minResolutionTurns === null || report.minResolutionTurns > 14) {
    throw new Error(`seed ${seed}: résolution en ${String(report.minResolutionTurns)} manches`);
  }
  if (investigation.evidence.length !== 16) {
    throw new Error(`seed ${seed}: ${investigation.evidence.length} preuves`);
  }
  if (investigation.suspects.length !== 4) {
    throw new Error(`seed ${seed}: ${investigation.suspects.length} suspects`);
  }
  if (investigation.locations.length !== 6) {
    throw new Error(`seed ${seed}: ${investigation.locations.length} lieux`);
  }
  for (const suspect of investigation.suspects) {
    if (suspect.id === investigation.culpritId) {
      continue;
    }
    const cost = report.minEliminationCosts[suspect.id];
    if (cost === undefined || cost < 2) {
      throw new Error(`seed ${seed}: coût d'élimination de ${suspect.id} = ${String(cost)}`);
    }
  }
}

describe("invariants de génération", () => {
  test(`cas générés respectent les dix invariants (${RUNS} itérations)`, () => {
    assert(
      property(integer({ min: 0, max: 2_147_483_647 }), (seedNumber) => {
        checkSeed(`seed-${seedNumber}`);
      }),
      { numRuns: RUNS, seed: 20261230 },
    );
  }, 120_000);

  for (const seed of ["mendarium", "seed-1", "seed-42", "é-à-ç"]) {
    test(`cas ciblé ${seed}`, () => {
      checkSeed(seed);
    });
  }

  test("seed sans enquête valide lève l'erreur typée sans modifier la seed", () => {
    const brokenPack: ThemePack = {
      ...manoirPack,
      locations: manoirPack.locations.map((location) => ({
        ...location,
        pois: location.pois.map((poi) => ({ ...poi, decoy: true })),
      })),
    };
    let caught: unknown;
    try {
      generateInvestigation("seed-impossible", brokenPack);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NoValidInvestigationError);
    if (caught instanceof NoValidInvestigationError) {
      expect(caught.message).toBe("cette seed ne produit pas d'enquête valide, rechargez");
      expect(caught.seed).toBe("seed-impossible");
    }
  });

  test("le générateur est borné à 200 tentatives dérivées de la même seed et des versions", () => {
    expect(MAX_GENERATION_ATTEMPTS).toBe(200);
    const attempts = Array.from({ length: MAX_GENERATION_ATTEMPTS }, (_, attempt) =>
      deriveAttemptSeed(
        "seed-impossible",
        manoirPack.themeId,
        manoirPack.contentVersion,
        GENERATOR_VERSION,
        attempt,
      ),
    );
    expect(new Set(attempts).size).toBe(MAX_GENERATION_ATTEMPTS);
  });
});
