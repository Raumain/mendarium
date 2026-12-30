import { expect, test } from "bun:test";
import type { PublicState, RevealPayload } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildHostRevealView, formatHostAccusation, formatHostPlayerPath } from "../src/host-view";
import { HostRevealSection } from "../src/routes/host";
import { parseServerMessage } from "../src/ws/client";

function makeState(): PublicState {
  return {
    roomCode: "ABCDE",
    phase: "reveal",
    seed: "seed-test",
    themeId: "mendarium-manoir",
    startLocationId: "hall",
    suspects: [
      {
        id: "suspect-1",
        name: "Alice",
        role: "Invitée",
        declaredAlibi: ["salon", "salon", "hall", "cuisine", "jardin"],
        locationId: "salon",
        questionsRemaining: 2,
      },
      {
        id: "suspect-2",
        name: "Bruno",
        role: "Majordome",
        declaredAlibi: ["hall", "cuisine", "cuisine", "hall", "hall"],
        locationId: "hall",
        questionsRemaining: 2,
      },
    ],
    locations: [
      { id: "hall", name: "Hall", description: "Grand hall" },
      { id: "salon", name: "Salon", description: "Salon confortable" },
      { id: "cuisine", name: "Cuisine", description: "Cuisine" },
      { id: "jardin", name: "Jardin", description: "Jardin" },
    ],
    edges: [
      ["hall", "salon"],
      ["salon", "cuisine"],
      ["cuisine", "jardin"],
    ],
    players: [
      { id: "player-1", label: "Joueur 1", connected: true, locationId: "cuisine" },
      { id: "player-2", label: "Joueur 2", connected: true, locationId: "salon" },
      { id: "player-3", label: "Joueur 3", connected: false, locationId: "hall" },
    ],
    discoveredPois: [],
    lockedPois: [],
    mobiles: [
      { id: "mobile-1", label: "Héritage" },
      { id: "mobile-2", label: "Dette" },
    ],
    roleCards: [
      { family: "Fouille", holderId: null, creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
      { family: "Analyse", holderId: null, creditsRemaining: 3 },
      { family: "Archives", holderId: null, creditsRemaining: 3 },
    ],
    turns: { total: 20, remaining: 11 },
    narration: {
      briefing: "Briefing",
      intro: "Intro",
      outroSucces: "Gagné",
      outroEchec: "Perdu",
    },
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 2,
    convocation: null,
    accusationCountdown: null,
  };
}

function makeReveal(overrides: Partial<RevealPayload> = {}): RevealPayload {
  return {
    culpritId: "suspect-1",
    mobileId: "mobile-1",
    method: "Clé de service",
    crimeLocationId: "salon",
    timeline: [
      {
        suspectId: "suspect-1",
        locations: ["salon", "salon", "hall", "cuisine", "jardin"],
      },
      {
        suspectId: "suspect-2",
        locations: ["hall", "cuisine", "cuisine", "hall", "hall"],
      },
    ],
    decisiveEvidence: [
      {
        id: "a-mobile",
        role: "mobile_proof",
        suspectId: "suspect-1",
        text: "Le registre désigne le mobile Héritage.",
      },
      {
        id: "a-secret-i1",
        role: "secret_proof",
        suspectId: "suspect-2",
        text: "Bruno avoue une dette ancienne.",
      },
    ],
    playerPaths: [
      { playerId: "player-1", locations: ["hall", "salon", "cuisine"] },
      { playerId: "player-2", locations: ["hall", "salon"] },
    ],
    accusations: [
      {
        playerId: "player-1",
        status: "locked",
        suspectId: "suspect-1",
        mobileId: "mobile-1",
      },
      {
        playerId: "player-2",
        status: "locked",
        suspectId: "suspect-1",
        mobileId: "mobile-2",
      },
      { playerId: "player-3", status: "abstention" },
    ],
    resolved: true,
    turnsRemaining: 11,
    totalTurns: 20,
    ...overrides,
  };
}

test("buildHostRevealView résout tous les noms de la révélation et détaille chaque accusation", () => {
  const view = buildHostRevealView(makeReveal(), makeState());

  expect(view).toEqual({
    culpritName: "Alice",
    culpritRole: "Invitée",
    mobileLabel: "Héritage",
    method: "Clé de service",
    crimeLocationName: "Salon",
    timeline: [
      {
        suspectId: "suspect-1",
        suspectName: "Alice",
        locations: ["Salon", "Salon", "Hall", "Cuisine", "Jardin"],
      },
      {
        suspectId: "suspect-2",
        suspectName: "Bruno",
        locations: ["Hall", "Cuisine", "Cuisine", "Hall", "Hall"],
      },
    ],
    decisiveEvidence: [
      {
        id: "a-mobile",
        suspectName: "Alice",
        text: "Le registre désigne le mobile Héritage.",
      },
      {
        id: "a-secret-i1",
        suspectName: "Bruno",
        text: "Bruno avoue une dette ancienne.",
      },
    ],
    playerPaths: [
      {
        playerId: "player-1",
        playerLabel: "Joueur 1",
        locations: ["Hall", "Salon", "Cuisine"],
      },
      {
        playerId: "player-2",
        playerLabel: "Joueur 2",
        locations: ["Hall", "Salon"],
      },
    ],
    accusations: [
      {
        playerId: "player-1",
        playerLabel: "Joueur 1",
        status: "locked",
        suspectLabel: "Alice",
        mobileLabel: "Héritage",
        suspectCorrect: true,
        mobileCorrect: true,
        correct: true,
      },
      {
        playerId: "player-2",
        playerLabel: "Joueur 2",
        status: "locked",
        suspectLabel: "Alice",
        mobileLabel: "Dette",
        suspectCorrect: true,
        mobileCorrect: false,
        correct: false,
      },
      {
        playerId: "player-3",
        playerLabel: "Joueur 3",
        status: "abstention",
        suspectLabel: null,
        mobileLabel: null,
        suspectCorrect: false,
        mobileCorrect: false,
        correct: false,
      },
    ],
  });
});

test("les formats d'accusation et de chemin détaillent chaque joueur", () => {
  const view = buildHostRevealView(makeReveal(), makeState());
  const [correct, wrongMobile, abstention] = view.accusations;
  if (correct === undefined || wrongMobile === undefined || abstention === undefined) {
    throw new Error("trois accusations de test sont attendues");
  }

  expect(formatHostAccusation(correct)).toBe("Joueur 1 — Alice / Héritage — exacte");
  expect(formatHostAccusation(wrongMobile)).toBe(
    "Joueur 2 — Alice / Dette — inexacte (suspect correct, mobile incorrect)",
  );
  expect(formatHostAccusation(abstention)).toBe("Joueur 3 — abstention");
  expect(
    formatHostPlayerPath(view.playerPaths[0] ?? { playerId: "", playerLabel: "", locations: [] }),
  ).toBe("Joueur 1 — Hall → Salon → Cuisine");
});

test("l'hôte montre simultanément coupable, timeline réelle, preuves décisives, chemins, accusations et score", () => {
  const html = renderToStaticMarkup(
    createElement(HostRevealSection, { reveal: makeReveal(), state: makeState() }),
  );

  for (const expected of [
    "Révélation",
    "Coupable",
    "Alice",
    "Mobile : Héritage",
    "Méthode : Clé de service",
    "Lieu du crime : Salon",
    "Score coopératif",
    "Résolu : Oui — Élégance : 11 / 20 manches restantes",
    "Timeline réelle",
    "Bruno",
    "Jardin",
    "Preuves décisives",
    "Le registre désigne le mobile Héritage.",
    "Bruno avoue une dette ancienne.",
    "Chemin de chaque joueur",
    "Joueur 1 — Hall → Salon → Cuisine",
    "Joueur 2 — Hall → Salon",
    "Accusations individuelles",
    "Joueur 1 — Alice / Héritage — exacte",
    "Joueur 2 — Alice / Dette — inexacte (suspect correct, mobile incorrect)",
    "Joueur 3 — abstention",
  ]) {
    expect(html).toContain(expected);
  }
});

test("parseServerMessage accepte un reveal complet et rejette des preuves décisives ou chemins invalides", () => {
  const reveal = makeReveal();
  expect(parseServerMessage(JSON.stringify({ type: "reveal", reveal }))).toEqual({
    type: "reveal",
    reveal,
  });

  const { decisiveEvidence: _decisiveEvidence, ...withoutEvidence } = reveal;
  expect(
    parseServerMessage(JSON.stringify({ type: "reveal", reveal: withoutEvidence })),
  ).toBeNull();
  const { playerPaths: _playerPaths, ...withoutPaths } = reveal;
  expect(parseServerMessage(JSON.stringify({ type: "reveal", reveal: withoutPaths }))).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({
        type: "reveal",
        reveal: { ...reveal, decisiveEvidence: [{ id: "a-mobile", role: "mobile_proof" }] },
      }),
    ),
  ).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({
        type: "reveal",
        reveal: { ...reveal, playerPaths: [{ playerId: "player-1", locations: [12] }] },
      }),
    ),
  ).toBeNull();
});
