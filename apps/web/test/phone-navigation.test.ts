import { expect, test } from "bun:test";
import type { PrivateReading, PublicState } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PhoneSections } from "../src/routes/play";

function makeState(phase: PublicState["phase"]): PublicState {
  return {
    roomCode: "ABCDE",
    phase,
    seed: "seed-test",
    themeId: "mendarium",
    startLocationId: "hall",
    suspects: [
      {
        id: "suspect-1",
        name: "Alice",
        role: "Invitée",
        declaredAlibi: ["salon", "hall"],
        locationId: "hall",
        questionsRemaining: 1,
      },
      {
        id: "suspect-2",
        name: "Bruno",
        role: "Majordome",
        declaredAlibi: ["cuisine"],
        locationId: "salon",
        questionsRemaining: 2,
      },
    ],
    locations: [
      { id: "hall", name: "Hall", description: "Grand hall" },
      { id: "salon", name: "Salon", description: "Salon" },
      { id: "cuisine", name: "Cuisine", description: "Cuisine" },
    ],
    edges: [
      ["hall", "salon"],
      ["hall", "cuisine"],
    ],
    players: [{ id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" }],
    discoveredPois: [{ id: "poi-1", name: "Tableau", locationId: "hall" }],
    lockedPois: [{ id: "poi-3", name: "Trappe de cave", locationId: "cuisine" }],
    mobiles: [{ id: "mobile-1", label: "Héritage" }],
    roleCards: [
      { family: "Fouille", holderId: "player-1", creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
    ],
    turns: { total: 20, remaining: 17 },
    narration: {
      briefing: "Briefing",
      intro: "Intro",
      outroSucces: "Gagné",
      outroEchec: "Perdu",
    },
    journal: [
      {
        id: "fact-2",
        round: 2,
        text: "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
        kind: "contradiction",
        suspectId: "suspect-1",
      },
    ],
    frise: [{ factId: "fact-2", round: 2 }],
    notebook: [
      {
        suspectId: "suspect-1",
        secretId: "secret-1",
        factId: "fact-2",
        round: 2,
        text: "Secret découvert : dette",
      },
    ],
    connectedPlayers: 1,
    convocation: null,
    accusationCountdown: null,
  };
}

const READINGS: readonly PrivateReading[] = [
  {
    id: "reading-1",
    actorId: "player-1",
    round: 2,
    text: "Réponse de Alice : elle affirme avoir vu Bruno au salon au créneau 1.",
  },
];

function renderPhone(state: PublicState, readings = READINGS): string {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(PhoneSections, {
      state,
      readings,
      playerId: "player-1",
      onMove: noop,
      onPassTurn: noop,
      onTakeCard: noop,
      onDropCard: noop,
      onPublishReading: noop,
      onProposeConvocation: noop,
      onRespondConvocation: noop,
    }),
  );
}

test("le téléphone expose la barre d'onglets et masque les panneaux inactifs", () => {
  const html = renderPhone(makeState("investigation"));

  expect(html).toContain('class="phone-tabbar"');
  for (const label of ["Action", "Enquête", "Carnet", "Accuser"]) {
    expect(html).toContain(`<span>${label}</span>`);
  }

  expect(html).toContain("Action contextuelle");
  expect(html).toContain("Suspects");
  expect(html).toContain("Lieux connus");
  expect(html).toContain("Dossier de preuves");
  expect(html).toContain("Frise");
  expect(html).toContain("Accusation");

  expect(html.match(/<div class="phone-tabpanel">/g)?.length).toBe(1);
  expect(html.match(/class="phone-tabpanel" hidden=""/g)?.length).toBe(3);
  expect(html.match(/class="phone-subpanel" hidden=""/g)?.length).toBe(3);
});

function decodedHtml(state: PublicState): string {
  return renderPhone(state).replaceAll("&#x27;", "'");
}

test("le lobby affiche l'attente du lancement sans barre d'onglets", () => {
  const html = decodedHtml(makeState("lobby"));

  expect(html).toContain("En attente du lancement de l'enquête…");
  expect(html).toContain("/assets/banners/join-table.webp");
  expect(html).toContain("ABCDE");
  expect(html).not.toContain("phone-tabbar");
  expect(html).not.toContain("phone-tabpanel");
});

test("la révélation masque les onglets Action et Accuser", () => {
  const html = decodedHtml(makeState("reveal"));

  expect(html).toContain("Révélation en cours — regardez l'écran hôte.");
  expect(html).toContain("<span>Enquête</span>");
  expect(html).toContain("<span>Carnet</span>");
  expect(html).not.toContain("<span>Action</span>");
  expect(html).not.toContain("<span>Accuser</span>");
  expect(html).not.toContain("Action contextuelle");
  expect(html).not.toContain("Accusation");
  expect(html.match(/class="phone-tabpanel" hidden=""/g)?.length).toBe(1);
});
