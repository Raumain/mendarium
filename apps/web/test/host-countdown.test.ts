import { expect, test } from "bun:test";
import type { PublicState } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatHostAccusationCountdown } from "../src/host-view";
import { HostAccusationCountdown } from "../src/routes/host";

function makeState(accusationCountdown: PublicState["accusationCountdown"]): PublicState {
  return {
    roomCode: "ABCDE",
    phase: "investigation",
    seed: "seed-test",
    themeId: "mendarium-manoir",
    startLocationId: "hall",
    suspects: [],
    locations: [{ id: "hall", name: "Hall", description: "Grand hall" }],
    edges: [],
    players: [{ id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" }],
    discoveredPois: [],
    lockedPois: [],
    mobiles: [],
    roleCards: [],
    turns: { total: 20, remaining: 20 },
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
    accusationCountdown,
  };
}

test("formatHostAccusationCountdown affiche les secondes restantes, plancher à 0, null sinon", () => {
  expect(formatHostAccusationCountdown({ endsAt: 61_000, durationSeconds: 60 }, 19_000)).toBe(
    "Révélation dans 42 s",
  );
  expect(formatHostAccusationCountdown({ endsAt: 61_000, durationSeconds: 60 }, 60_500)).toBe(
    "Révélation dans 1 s",
  );
  expect(formatHostAccusationCountdown({ endsAt: 61_000, durationSeconds: 60 }, 99_000)).toBe(
    "Révélation dans 0 s",
  );
  expect(formatHostAccusationCountdown(null, 19_000)).toBeNull();
});

test("HostAccusationCountdown rend le texte quand le décompte est actif et rien sinon", () => {
  const withCountdown = makeState({ endsAt: 1_061_000, durationSeconds: 60 });
  const activeHtml = renderToStaticMarkup(
    createElement(HostAccusationCountdown, { state: withCountdown, now: 1_019_000 }),
  );
  expect(activeHtml).toContain("Révélation dans 42 s");

  const withoutCountdown = makeState(null);
  const idleHtml = renderToStaticMarkup(
    createElement(HostAccusationCountdown, { state: withoutCountdown, now: 1_019_000 }),
  );
  expect(idleHtml).toBe("");
  expect(idleHtml).not.toContain("Révélation dans");
});
