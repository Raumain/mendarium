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
      onTakeCard: noop,
      onDropCard: noop,
      onPublishReading: noop,
    }),
  );
}

test("le téléphone ne rend jamais la narration longue réservée à l'hôte", () => {
  const html = renderPhone();
  for (const narration of [LONG_BRIEFING, LONG_INTRO, LONG_OUTRO_SUCCES, LONG_OUTRO_ECHEC]) {
    expect(html).not.toContain(narration);
  }
});

test("les blocs narratifs du téléphone portent la classe de limite à 3 lignes", () => {
  const html = renderPhone();
  expect(html).toContain(
    '<span class="phone-narrative">Alice — Invitée — Hall — Alibi déclaré : créneau 0 : Salon ; créneau 1 : Hall — Faits objectifs : Contradiction : l&#x27;alibi déclaré de Alice ne tient pas au créneau 1. ; Secret découvert : dette</span>',
  );
  expect(html).toContain(
    '<span class="phone-narrative">Réponse de Alice : elle affirme avoir vu Bruno au salon au créneau 1.</span>',
  );
  expect(html).toContain('<span class="phone-narrative">Fait public — manche 2 —');
});

test("les listes du téléphone sont à une ligne par élément dans un conteneur défilable", () => {
  const html = renderPhone();
  for (const heading of ["Suspects", "Lieux connus", "Dossier de preuves", "Carnet"]) {
    expect(html).toContain(heading);
  }
  expect(html.match(/class="phone-list"/g)?.length).toBeGreaterThanOrEqual(4);
  expect(html).not.toContain("<br");
  expect(html).toContain("Alice — Invitée — Hall — Alibi déclaré");
});

test("la feuille de style borne les blocs narratifs à 3 lignes et fige les listes scrollables", async () => {
  const css = await Bun.file(new URL("../src/styles.css", import.meta.url)).text();
  const narrative = css.match(/\.phone-narrative\s*\{[^}]*\}/)?.[0] ?? "";
  expect(narrative).toContain("-webkit-line-clamp: 3;");
  expect(narrative).toContain("overflow: hidden;");
  expect(narrative).toContain("overflow-wrap: anywhere;");

  const list = css.match(/\.phone-list\s*\{[^}]*\}/)?.[0] ?? "";
  expect(list).toContain("max-height:");
  expect(list).toContain("overflow-y: auto;");

  const item = css.match(/\.phone-list > li\s*\{[^}]*\}/)?.[0] ?? "";
  expect(item).toContain("height:");
  expect(item).toContain("white-space: nowrap;");
  expect(item).toContain("overflow: hidden;");
  expect(item).toContain("text-overflow: ellipsis;");
});
