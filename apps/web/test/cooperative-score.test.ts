import { expect, test } from "bun:test";
import type { RevealPayload } from "@enquete/protocol";
import { buildHostCooperativeScore, formatHostCooperativeScore } from "../src/host-view";
import { parseServerMessage } from "../src/ws/client";

function makeReveal(overrides: Partial<RevealPayload> = {}): RevealPayload {
  return {
    culpritId: "suspect-1",
    mobileId: "mobile-1",
    method: "Méthode",
    crimeLocationId: "salon",
    timeline: [],
    decisiveEvidence: [],
    playerPaths: [],
    accusations: [],
    resolved: true,
    turnsRemaining: 11,
    totalTurns: 20,
    ...overrides,
  };
}

test("formatHostCooperativeScore affiche résolu et manches restantes sur 20", () => {
  expect(buildHostCooperativeScore(makeReveal())).toEqual({
    resolved: true,
    turnsRemaining: 11,
    totalTurns: 20,
  });
  expect(formatHostCooperativeScore(makeReveal())).toBe(
    "Résolu : Oui — Élégance : 11 / 20 manches restantes",
  );
  expect(formatHostCooperativeScore(makeReveal({ resolved: false, turnsRemaining: 4 }))).toBe(
    "Résolu : Non — Élégance : 4 / 20 manches restantes",
  );
});

test("parseServerMessage accepte un reveal complet et rejette un score manquant ou invalide", () => {
  const reveal = makeReveal();
  expect(parseServerMessage(JSON.stringify({ type: "reveal", reveal }))).toEqual({
    type: "reveal",
    reveal,
  });

  const { turnsRemaining: _turnsRemaining, ...withoutTurns } = reveal;
  expect(parseServerMessage(JSON.stringify({ type: "reveal", reveal: withoutTurns }))).toBeNull();
  const { totalTurns: _totalTurns, ...withoutTotal } = reveal;
  expect(parseServerMessage(JSON.stringify({ type: "reveal", reveal: withoutTotal }))).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({ type: "reveal", reveal: { ...reveal, turnsRemaining: -1 } }),
    ),
  ).toBeNull();
  expect(
    parseServerMessage(JSON.stringify({ type: "reveal", reveal: { ...reveal, totalTurns: 0 } })),
  ).toBeNull();
});
