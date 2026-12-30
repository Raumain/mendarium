import { expect, test } from "bun:test";
import type { PrivateReading, PublicState } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PhoneSections } from "../src/routes/play";

const LONG_BRIEFING = "NARRATION-LONGUE-BRIEFING-HOTE";
const LONG_INTRO = "NARRATION-LONGUE-INTRO-HOTE";
const LONG_OUTRO_SUCCES = "NARRATION-LONGUE-SUCCES-HOTE";
const LONG_OUTRO_ECHEC = "NARRATION-LONGUE-ECHEC-HOTE";

function makePhoneState(): PublicState {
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
      briefing: LONG_BRIEFING,
      intro: LONG_INTRO,
      outroSucces: LONG_OUTRO_SUCCES,
      outroEchec: LONG_OUTRO_ECHEC,
    },
    journal: [
      {
        id: "fact-2",
        round: 2,
        text: "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
        kind: "contradiction",
        suspectId: "suspect-1",
      },
      {
        id: "fact-3",
        round: 3,
        text: "Alice cachait une dette importante.",
        kind: "secret",
        suspectId: "suspect-1",
      },
    ],
    frise: [
      { factId: "fact-2", round: 2 },
      { factId: "fact-3", round: 3 },
    ],
    notebook: [
      {
        suspectId: "suspect-1",
        secretId: "secret-1",
        factId: "fact-3",
        round: 3,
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

function renderPhone(state: PublicState = makePhoneState(), readings = READINGS): string {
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

test("le téléphone propose le formulaire de verrouillage puis affiche l'état verrouillé", () => {
  const state = makePhoneState();
  const noop = () => {};
  const unlockedHtml = renderToStaticMarkup(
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
      lockedAccusation: null,
      onLockAccusation: noop,
    }),
  );
  expect(unlockedHtml).toContain("Verrouiller mon accusation");
  expect(unlockedHtml).toContain('for="accusation-suspect"');
  expect(unlockedHtml).toContain('for="accusation-mobile"');
  expect(unlockedHtml).toContain("Choisir un suspect");
  expect(unlockedHtml).toContain("Choisir un mobile");
  expect(unlockedHtml).not.toContain("Accusation verrouillée.");

  const lockedHtml = renderToStaticMarkup(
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
      lockedAccusation: { suspectId: "suspect-1", mobileId: "mobile-1" },
      onLockAccusation: noop,
    }),
  );
  expect(lockedHtml).toContain("Accusation verrouillée.");
  expect(lockedHtml).not.toContain("Verrouiller mon accusation");
});

test("le téléphone ne rend jamais la narration longue réservée à l'hôte", () => {
  const html = renderPhone();
  for (const narration of [LONG_BRIEFING, LONG_INTRO, LONG_OUTRO_SUCCES, LONG_OUTRO_ECHEC]) {
    expect(html).not.toContain(narration);
  }
});

test("le téléphone propose passer la manche en investigation, même sans crédit ni carte de rôle", () => {
  const withoutCredits = makePhoneState();
  const html = renderToStaticMarkup(
    createElement(PhoneSections, {
      state: {
        ...withoutCredits,
        roleCards: withoutCredits.roleCards.map((card) => ({ ...card, creditsRemaining: 0 })),
      },
      readings: READINGS,
      playerId: "player-1",
      onMove: () => {},
      onPassTurn: () => {},
      onTakeCard: () => {},
      onDropCard: () => {},
      onPublishReading: () => {},
      onProposeConvocation: () => {},
      onRespondConvocation: () => {},
    }),
  );
  expect(html).toContain("Passer la manche");
});

test("les blocs narratifs du téléphone sont rendus dans des blocs dédiés non tronqués à une ligne", () => {
  const html = renderPhone();
  const reading = "Réponse de Alice : elle affirme avoir vu Bruno au salon au créneau 1.";
  expect(html).toContain(`<span class="phone-narrative">${reading}</span>`);
  expect(html).toContain('<span class="phone-narrative">Fait public — manche 2 —');
  expect(html).not.toMatch(
    /<li[^>]*class="[^"]*phone-list-line[^"]*"[^>]*>\s*<span class="phone-narrative">/,
  );
});

test("les listes du téléphone sont dans des conteneurs défilables et les lignes simples tiennent sur une ligne", () => {
  const html = renderPhone();
  for (const heading of ["Suspects", "Lieux connus", "Dossier de preuves", "Carnet"]) {
    expect(html).toContain(heading);
  }
  expect(html.match(/class="phone-list"/g)?.length).toBeGreaterThanOrEqual(4);
  expect(html).not.toContain("<br");
  expect(html).toContain(
    '<li class="phone-list-line" title="Hall — lieu actuel — POIs découverts : Tableau">',
  );
  expect(html).toContain('<li class="phone-list-line phone-list-row">');
});

test("chaque ligne suspect utilise le format de liste fixe d'une seule ligne", async () => {
  const html = renderPhone();
  const aliceRow =
    "Alice — Invitée — Hall — Alibi déclaré : créneau 0 : Salon ; créneau 1 : Hall — Faits objectifs : Contradiction : l&#x27;alibi déclaré de Alice ne tient pas au créneau 1. ; Secret découvert : dette";
  const brunoRow =
    "Bruno — Majordome — Salon — Alibi déclaré : créneau 0 : Cuisine — Faits objectifs : aucun";
  expect(html).toContain(`<li class="phone-list-line phone-list-row" title="${aliceRow}">`);
  expect(html).toContain(`<li class="phone-list-line phone-list-row" title="${brunoRow}">`);
  expect(html).not.toContain('<span class="phone-narrative">Alice —');
  expect(html).not.toContain('<span class="phone-narrative">Bruno —');
  expect(html).not.toContain('<li class="phone-list-narrative"><span class="phone-avatar');

  const css = await Bun.file(new URL("../src/styles.css", import.meta.url)).text();
  const suspectText =
    css.match(
      /\.phone-tabpanel \.phone-list > li\.phone-list-line > \.phone-list-text\s*\{[^}]*\}/,
    )?.[0] ?? "";
  expect(suspectText).toContain("overflow: hidden;");
  expect(suspectText).toContain("white-space: nowrap;");
  expect(suspectText).toContain("text-overflow: ellipsis;");
});

test("la feuille de style borne les blocs narratifs à 3 lignes sans les forcer sur une seule ligne et fige les listes simples", async () => {
  const css = await Bun.file(new URL("../src/styles.css", import.meta.url)).text();

  const narrative = css.match(/\.phone-narrative\s*\{[^}]*\}/)?.[0] ?? "";
  expect(narrative).toContain("-webkit-line-clamp: 3;");
  expect(narrative).toContain("line-clamp: 3;");
  expect(narrative).toContain("overflow: hidden;");
  expect(narrative).toContain("overflow-wrap: anywhere;");
  expect(narrative).not.toContain("white-space: nowrap;");
  expect(narrative).not.toContain("height:");

  const list = css.match(/\.phone-list\s*\{[^}]*\}/)?.[0] ?? "";
  expect(list).toContain("max-height:");
  expect(list).toContain("overflow-y: auto;");

  const line = css.match(/\.phone-list > li\.phone-list-line\s*\{[^}]*\}/)?.[0] ?? "";
  expect(line).toContain("height:");
  expect(line).toContain("white-space: nowrap;");
  expect(line).toContain("overflow: hidden;");
  expect(line).toContain("text-overflow: ellipsis;");

  const narrativeItem = css.match(/\.phone-list > li\.phone-list-narrative\s*\{[^}]*\}/)?.[0] ?? "";
  expect(narrativeItem).toContain("display: flex;");
  expect(narrativeItem).not.toContain("white-space: nowrap;");
  expect(narrativeItem).not.toContain("height:");
});
