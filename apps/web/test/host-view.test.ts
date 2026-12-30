import { describe, expect, test } from "bun:test";
import type { PublicState } from "@enquete/protocol";
import {
  buildFriseEntries,
  buildHostLocationViews,
  buildRoleCardViews,
  formatHostConvocation,
} from "../src/host-view";

const state: PublicState = {
  roomCode: "ABCDE",
  phase: "investigation",
  seed: "seed-test",
  themeId: "mendarium",
  startLocationId: "hall",
  suspects: [
    {
      id: "suspect-1",
      name: "Alice",
      role: "Invité",
      declaredAlibi: ["hall"],
      locationId: "hall",
      questionsRemaining: 2,
    },
    {
      id: "suspect-2",
      name: "Bruno",
      role: "Majordome",
      declaredAlibi: ["salon"],
      locationId: "salon",
      questionsRemaining: 2,
    },
  ],
  locations: [
    { id: "hall", name: "Hall", description: "Grand hall" },
    { id: "salon", name: "Salon", description: "Salon confortable" },
    { id: "cuisine", name: "Cuisine", description: "Cuisine" },
  ],
  edges: [
    ["hall", "salon"],
    ["salon", "cuisine"],
  ],
  players: [
    { id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" },
    { id: "player-2", label: "Joueur 2", connected: false, locationId: "salon" },
  ],
  discoveredPois: [
    { id: "poi-1", name: "Tableau", locationId: "hall" },
    { id: "poi-2", name: "Coffre", locationId: "salon" },
  ],
  lockedPois: [],
  mobiles: [],
  roleCards: [
    { family: "Fouille", holderId: "player-1", creditsRemaining: 4 },
    { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
    { family: "Analyse", holderId: "inconnu", creditsRemaining: 3 },
    { family: "Archives", holderId: "player-2", creditsRemaining: 2 },
  ],
  turns: { total: 20, remaining: 17 },
  narration: {
    briefing: "Briefing",
    intro: "Intro",
    outroSucces: "Gagné",
    outroEchec: "Perdu",
  },
  journal: [
    { id: "fact-1", round: 1, text: "Premier fait" },
    { id: "fact-2", round: 2, text: "Second fait" },
  ],
  frise: [
    { factId: "fact-1", round: 1 },
    { factId: "fact-manquant", round: 3 },
  ],
  notebook: [],
  connectedPlayers: 1,
  convocation: null,
  accusationCountdown: null,
};

describe("buildHostLocationViews", () => {
  test("calcule les voisins de façon non orientée et déterministe", () => {
    const views = buildHostLocationViews(state);

    expect(views.map((view) => view.id)).toEqual(["hall", "salon", "cuisine"]);
    expect(views[0]?.neighbors.map((neighbor) => neighbor.id)).toEqual(["salon"]);
    expect(views[1]?.neighbors.map((neighbor) => neighbor.id)).toEqual(["hall", "cuisine"]);
    expect(views[2]?.neighbors.map((neighbor) => neighbor.id)).toEqual(["salon"]);
  });

  test("répartit avatars, jetons suspects et points d'intérêt par lieu", () => {
    const views = buildHostLocationViews(state);

    expect(views[0]?.players.map((player) => player.id)).toEqual(["player-1"]);
    expect(views[0]?.suspects.map((suspect) => suspect.id)).toEqual(["suspect-1"]);
    expect(views[0]?.discoveredPois.map((poi) => poi.id)).toEqual(["poi-1"]);

    expect(views[1]?.players.map((player) => player.id)).toEqual(["player-2"]);
    expect(views[1]?.suspects.map((suspect) => suspect.id)).toEqual(["suspect-2"]);
    expect(views[1]?.discoveredPois.map((poi) => poi.id)).toEqual(["poi-2"]);

    expect(views[2]?.players).toEqual([]);
    expect(views[2]?.suspects).toEqual([]);
    expect(views[2]?.discoveredPois).toEqual([]);
  });
});

describe("buildRoleCardViews", () => {
  test("résout le libellé du détenteur ou retombe sur l'id", () => {
    const views = buildRoleCardViews(state);

    expect(views).toEqual([
      { family: "Fouille", creditsRemaining: 4, holderLabel: "Joueur 1" },
      { family: "Interrogatoire", creditsRemaining: 5, holderLabel: "En réserve" },
      { family: "Analyse", creditsRemaining: 3, holderLabel: "inconnu" },
      { family: "Archives", creditsRemaining: 2, holderLabel: "Joueur 2" },
    ]);
  });
});

describe("formatHostConvocation", () => {
  test("décrit l'absence de convocation, une proposition en cours et l'unanimité", () => {
    expect(formatHostConvocation(state)).toBe("Aucune convocation en cours.");
    expect(
      formatHostConvocation({
        ...state,
        convocation: {
          proposerId: "player-1",
          acceptedPlayerIds: ["player-1"],
          unanimous: false,
        },
      }),
    ).toBe("Joueur 1 convoque tout le monde — accepté par Joueur 1.");
    expect(
      formatHostConvocation({
        ...state,
        convocation: {
          proposerId: "player-1",
          acceptedPlayerIds: ["player-1", "player-2"],
          unanimous: true,
        },
      }),
    ).toBe("Tout le monde est convoqué.");
  });

  test("reste vide hors investigation", () => {
    expect(formatHostConvocation({ ...state, phase: "lobby" })).toBe("");
  });
});

describe("buildFriseEntries", () => {
  test("joint la frise au journal et retombe sur le factId", () => {
    const entries = buildFriseEntries(state);

    expect(entries).toEqual([
      { factId: "fact-1", round: 1, text: "Premier fait" },
      { factId: "fact-manquant", round: 3, text: "fact-manquant" },
    ]);
  });
});
