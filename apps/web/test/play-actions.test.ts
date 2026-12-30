import { expect, test } from "bun:test";
import type { PrivateReading, PublicState } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildActionMessage,
  buildAnalyseMessage,
  buildArchivesMessage,
  buildConfrontationMessage,
  buildFouilleMessage,
  buildInterrogationMessage,
  buildPhoneActionContext,
} from "../src/play";
import { PhoneSections } from "../src/routes/play";

function makeActionState(overrides: Partial<PublicState> = {}): PublicState {
  return {
    roomCode: "ABCDE",
    phase: "investigation",
    seed: "seed-test",
    themeId: "mendarium",
    startLocationId: "hall",
    suspects: [
      {
        id: "suspect-1",
        name: "Alice",
        role: "Invitée",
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
        questionsRemaining: 1,
      },
      {
        id: "suspect-3",
        name: "Claire",
        role: "Peintre",
        declaredAlibi: ["hall"],
        locationId: "hall",
        questionsRemaining: 0,
      },
    ],
    locations: [
      { id: "hall", name: "Hall", description: "Grand hall" },
      { id: "salon", name: "Salon", description: "Salon" },
    ],
    edges: [["hall", "salon"]],
    players: [{ id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" }],
    pois: [
      { id: "poi-1", name: "Tableau", locationId: "hall" },
      { id: "poi-2", name: "Coffre", locationId: "salon" },
      { id: "poi-3", name: "Bureau", locationId: "hall" },
    ],
    discoveredPois: [{ id: "poi-1", name: "Tableau", locationId: "hall" }],
    lockedPois: [{ id: "poi-3", name: "Bureau", locationId: "hall" }],
    analysisTargets: [
      { itemId: "a-raw", name: "Tableau", locationId: "hall", available: true },
      { itemId: "b-raw", name: "Coffre", locationId: "salon", available: true },
      { itemId: "c-raw", name: "Bureau", locationId: "hall", available: false },
    ],
    confrontations: [
      { suspectId: "suspect-1", pieceId: "a-analysis", pieceLabel: "une trace matérielle" },
      { suspectId: "suspect-2", pieceId: "b-contra", pieceLabel: "Coffre" },
    ],
    mobiles: [{ id: "mobile-1", label: "Héritage" }],
    roleCards: [
      { family: "Fouille", holderId: "player-1", creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: "player-1", creditsRemaining: 5 },
      { family: "Analyse", holderId: "player-1", creditsRemaining: 3 },
      { family: "Archives", holderId: "player-1", creditsRemaining: 3 },
    ],
    turns: { total: 20, remaining: 17 },
    narration: {
      briefing: "Briefing",
      intro: "Intro",
      outroSucces: "Gagné",
      outroEchec: "Perdu",
    },
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 1,
    convocation: null,
    accusationCountdown: null,
    ...overrides,
  };
}

const READINGS: readonly PrivateReading[] = [
  {
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: "Lecture privée.",
  },
];

test("chaque famille construit un submit valide avec sa cible ou son evidenceId", () => {
  expect(buildFouilleMessage("a-1", "poi-1")).toEqual({
    type: "submit",
    actionId: "a-1",
    turn: {
      kind: "action",
      family: "Fouille",
      target: { type: "poi", poiId: "poi-1" },
    },
  });
  expect(buildArchivesMessage("a-2", "poi-2")).toEqual({
    type: "submit",
    actionId: "a-2",
    turn: {
      kind: "action",
      family: "Archives",
      target: { type: "poi", poiId: "poi-2" },
    },
  });
  expect(buildAnalyseMessage("a-3", "a-raw")).toEqual({
    type: "submit",
    actionId: "a-3",
    turn: {
      kind: "action",
      family: "Analyse",
      target: { type: "analysis", itemId: "a-raw" },
    },
  });
  expect(buildInterrogationMessage("a-4", "suspect-1", "ou_etiez_vous")).toEqual({
    type: "submit",
    actionId: "a-4",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId: "suspect-1", question: "ou_etiez_vous" },
    },
  });
  expect(buildInterrogationMessage("a-5", "suspect-1", "parlez_moi_de_x", "suspect-2")).toEqual({
    type: "submit",
    actionId: "a-5",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: {
        type: "suspect",
        suspectId: "suspect-1",
        question: "parlez_moi_de_x",
        aboutSuspectId: "suspect-2",
      },
    },
  });
  expect(buildConfrontationMessage("a-6", "suspect-1", "a-analysis")).toEqual({
    type: "submit",
    actionId: "a-6",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId: "suspect-1", question: "confronte_a_piece" },
      evidenceId: "a-analysis",
    },
  });
});

test("buildActionMessage route chaque commande du téléphone vers son constructeur", () => {
  expect(buildActionMessage("f", { kind: "fouille", poiId: "poi-1" })).toEqual(
    buildFouilleMessage("f", "poi-1"),
  );
  expect(buildActionMessage("a", { kind: "archives", poiId: "poi-2" })).toEqual(
    buildArchivesMessage("a", "poi-2"),
  );
  expect(buildActionMessage("n", { kind: "analyse", itemId: "a-raw" })).toEqual(
    buildAnalyseMessage("n", "a-raw"),
  );
  expect(
    buildActionMessage("q", {
      kind: "question",
      suspectId: "suspect-1",
      question: "parlez_moi_de_x",
      aboutSuspectId: "suspect-2",
    }),
  ).toEqual(buildInterrogationMessage("q", "suspect-1", "parlez_moi_de_x", "suspect-2"));
  expect(
    buildActionMessage("c", {
      kind: "confrontation",
      suspectId: "suspect-1",
      evidenceId: "a-analysis",
    }),
  ).toEqual(buildConfrontationMessage("c", "suspect-1", "a-analysis"));
});

test("buildPhoneActionContext expose les cibles contextuelles du lieu et gate par carte et crédits", () => {
  const context = buildPhoneActionContext(makeActionState(), "player-1");
  expect(context.canUseFamily).toEqual({
    Fouille: true,
    Interrogatoire: true,
    Analyse: true,
    Archives: true,
  });
  expect(context.pois).toEqual([
    { id: "poi-1", name: "Tableau", locked: false },
    { id: "poi-3", name: "Bureau", locked: true },
  ]);
  expect(context.analyses).toEqual([{ itemId: "a-raw", name: "Tableau" }]);
  expect(context.suspects).toEqual([
    {
      id: "suspect-1",
      name: "Alice",
      questionsRemaining: 2,
      otherSuspects: [
        { id: "suspect-2", name: "Bruno" },
        { id: "suspect-3", name: "Claire" },
      ],
      confrontations: [{ pieceId: "a-analysis", pieceLabel: "une trace matérielle" }],
    },
    {
      id: "suspect-3",
      name: "Claire",
      questionsRemaining: 0,
      otherSuspects: [
        { id: "suspect-1", name: "Alice" },
        { id: "suspect-2", name: "Bruno" },
      ],
      confrontations: [],
    },
  ]);

  const gated = buildPhoneActionContext(
    makeActionState({
      roleCards: [
        { family: "Fouille", holderId: null, creditsRemaining: 4 },
        { family: "Interrogatoire", holderId: "player-1", creditsRemaining: 0 },
        { family: "Analyse", holderId: "player-2", creditsRemaining: 3 },
        { family: "Archives", holderId: "player-1", creditsRemaining: 3 },
      ],
    }),
    "player-1",
  );
  expect(gated.canUseFamily).toEqual({
    Fouille: false,
    Interrogatoire: false,
    Analyse: false,
    Archives: true,
  });
  expect(buildPhoneActionContext(makeActionState({ phase: "lobby" }), "player-1")).toEqual({
    canUseFamily: { Fouille: false, Interrogatoire: false, Analyse: false, Archives: false },
    pois: [],
    analyses: [],
    suspects: [],
  });
  expect(
    buildPhoneActionContext(makeActionState({ turns: { total: 20, remaining: 0 } }), "player-1"),
  ).toEqual({
    canUseFamily: { Fouille: false, Interrogatoire: false, Analyse: false, Archives: false },
    pois: [],
    analyses: [],
    suspects: [],
  });
  expect(buildPhoneActionContext(makeActionState(), undefined).pois).toEqual([]);
});

function renderPhone(state: PublicState): string {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(PhoneSections, {
      state,
      readings: READINGS,
      playerId: "player-1",
      onMove: noop,
      onPassTurn: noop,
      onTakeCard: noop,
      onDropCard: noop,
      onPublishReading: noop,
      onProposeConvocation: noop,
      onRespondConvocation: noop,
      onAction: noop,
    }),
  );
}

test("le téléphone rend les actions contextuelles de toutes les familles pour les cibles présentes", () => {
  const html = renderPhone(makeActionState());
  expect(html).toContain("Fouiller — Tableau");
  expect(html).toContain("Fouiller — Bureau");
  expect(html).not.toContain("Fouiller — Coffre");
  expect(html).toContain("Consulter — Tableau");
  expect(html).toContain("Analyser — Tableau");
  expect(html).not.toContain("Analyser — Bureau");
  expect(html).toContain("Alice — questions restantes : 2");
  expect(html).toContain("Alice — Où étiez-vous ?");
  expect(html).toContain("Alice — Qui avez-vous vu ?");
  expect(html).toContain("Alice — Parlez-moi de Bruno");
  expect(html).toContain("Alice — Parlez-moi de Claire");
  expect(html).toContain("Confronté à une trace matérielle — Alice");
  expect(html).toContain("Plus de questions pour Claire.");
  expect(html).not.toContain("Bruno — Où étiez-vous ?");
  expect(html).not.toContain("Confronté à Coffre — Alice");
});

test("le téléphone masque les actions sans carte détenue ou sans crédit restant", () => {
  const withoutCards = renderPhone(
    makeActionState({
      roleCards: [
        { family: "Fouille", holderId: null, creditsRemaining: 4 },
        { family: "Interrogatoire", holderId: "player-2", creditsRemaining: 5 },
        { family: "Analyse", holderId: null, creditsRemaining: 3 },
        { family: "Archives", holderId: null, creditsRemaining: 3 },
      ],
    }),
  );
  expect(withoutCards).not.toContain("Fouiller — Tableau");
  expect(withoutCards).not.toContain("Consulter — Tableau");
  expect(withoutCards).not.toContain("Analyser — Tableau");
  expect(withoutCards).not.toContain("Alice — Où étiez-vous ?");

  const withoutCredits = renderPhone(
    makeActionState({
      roleCards: [
        { family: "Fouille", holderId: "player-1", creditsRemaining: 0 },
        { family: "Interrogatoire", holderId: "player-1", creditsRemaining: 0 },
        { family: "Analyse", holderId: "player-1", creditsRemaining: 0 },
        { family: "Archives", holderId: "player-1", creditsRemaining: 0 },
      ],
    }),
  );
  expect(withoutCredits).not.toContain("Fouiller — Tableau");
  expect(withoutCredits).not.toContain("Consulter — Tableau");
  expect(withoutCredits).not.toContain("Analyser — Tableau");
  expect(withoutCredits).not.toContain("Alice — Où étiez-vous ?");
});
