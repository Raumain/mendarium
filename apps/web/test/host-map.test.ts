import { describe, expect, test } from "bun:test";
import type { PublicState } from "@enquete/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildManorMapLayout, HostMap, type ManorMapRect } from "../src/host-map";
import { buildHostLocationViews } from "../src/host-view";

const MANOIR_EDGES: readonly (readonly [string, string])[] = [
  ["salon", "bibliotheque"],
  ["salon", "cuisine"],
  ["salon", "bureau"],
  ["cuisine", "cave"],
  ["bureau", "jardin"],
];

function overlaps(a: ManorMapRect, b: ManorMapRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function expectNonOverlapping(layout: ReturnType<typeof buildManorMapLayout>): void {
  const rooms = [...layout.rooms.values()];
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rooms[i];
      const b = rooms[j];
      if (a !== undefined && b !== undefined) {
        expect(overlaps(a, b)).toBe(false);
      }
    }
  }
  for (const rect of rooms) {
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(layout.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(layout.height);
  }
}

function roomHtml(html: string, locationId: string): string {
  const marker = `<article class="map-room" data-location="${locationId}"`;
  const start = html.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = html.indexOf("</article>", start);
  return html.slice(start, end);
}

function makeState(): PublicState {
  return {
    roomCode: "ABCDE",
    phase: "investigation",
    seed: "seed-test",
    themeId: "mendarium",
    startLocationId: "salon",
    suspects: [
      {
        id: "amelie",
        name: "Amélie",
        role: "Restauratrice",
        declaredAlibi: ["bibliotheque"],
        locationId: "bibliotheque",
        questionsRemaining: 2,
      },
      {
        id: "suspect-inconnu",
        name: "Bruno",
        role: "Invité",
        declaredAlibi: ["salon"],
        locationId: "salon",
        questionsRemaining: 2,
      },
    ],
    locations: [
      { id: "salon", name: "Salon", description: "Un feu crépite doucement." },
      { id: "bibliotheque", name: "Bibliothèque", description: "Des étagères du sol au plafond." },
      { id: "cuisine", name: "Cuisine", description: "Des casseroles mijotent." },
      { id: "cave", name: "Cave", description: "Des bouteilles poussiéreuses." },
      { id: "jardin", name: "Jardin", description: "Un jardin clos de haies fleuries." },
      { id: "bureau", name: "Bureau", description: "Un bureau de chêne croule sous les dossiers." },
    ],
    edges: MANOIR_EDGES,
    players: [
      { id: "player-1", label: "Joueur 1", connected: true, locationId: "salon" },
      { id: "player-2", label: "Joueur 2", connected: false, locationId: "cave" },
    ],
    discoveredPois: [
      { id: "salon-table-basse", name: "Table basse", locationId: "salon" },
      { id: "cave-lampe", name: "Lampe de cave", locationId: "cave" },
    ],
    lockedPois: [],
    mobiles: [],
    roleCards: [],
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
  };
}

describe("buildManorMapLayout", () => {
  test("place les six pièces du manoir sans chevauchement dans le cadre", () => {
    const ids = ["salon", "bibliotheque", "cuisine", "cave", "jardin", "bureau"];
    const layout = buildManorMapLayout(ids.map((id) => ({ id })));

    expect(layout.width).toBe(1400);
    expect(layout.height).toBe(820);
    expect(layout.rooms.get("bibliotheque")).toEqual({ x: 40, y: 270, width: 270, height: 340 });
    expect(layout.rooms.get("salon")).toEqual({ x: 440, y: 210, width: 300, height: 380 });
    expect(layout.rooms.get("cuisine")).toEqual({ x: 850, y: 50, width: 240, height: 230 });
    expect(layout.rooms.get("cave")).toEqual({ x: 850, y: 500, width: 240, height: 240 });
    expect(layout.rooms.get("bureau")).toEqual({ x: 1160, y: 180, width: 200, height: 250 });
    expect(layout.rooms.get("jardin")).toEqual({ x: 1160, y: 520, width: 200, height: 220 });
    expectNonOverlapping(layout);
  });

  test("bascule sur une grille uniforme pour des identifiants inconnus", () => {
    const ids = ["hall", "salon", "cuisine", "grenier", "cellier"];
    const layout = buildManorMapLayout(ids.map((id) => ({ id })));

    expect(layout.rooms.get("hall")).toEqual({ x: 30, y: 30, width: 360, height: 220 });
    expect(layout.rooms.get("salon")).toEqual({ x: 420, y: 30, width: 360, height: 220 });
    expect(layout.rooms.get("cuisine")).toEqual({ x: 810, y: 30, width: 360, height: 220 });
    expect(layout.rooms.get("grenier")).toEqual({ x: 30, y: 280, width: 360, height: 220 });
    expect(layout.rooms.get("cellier")).toEqual({ x: 420, y: 280, width: 360, height: 220 });
    expectNonOverlapping(layout);
  });
});

describe("HostMap", () => {
  test("rend les pièces, corridors, jetons et légende", () => {
    const state = makeState();
    const html = renderToStaticMarkup(
      createElement(HostMap, {
        locationViews: buildHostLocationViews(state),
        edges: state.edges,
      }),
    );

    for (const id of ["salon", "bibliotheque", "cuisine", "cave", "jardin", "bureau"]) {
      expect(html).toContain(`data-location="${id}"`);
    }
    expect(html.match(/class="map-room"/g)?.length).toBe(6);
    expect(html.match(/data-edge="/g)?.length).toBe(5);
    expect(html).toContain('data-edge="salon-bibliotheque"');
    expect(html).toContain("Joueurs");
    expect(html).toContain("Suspects");

    const salon = roomHtml(html, "salon");
    expect(salon).toContain("Un feu crépite doucement.");
    expect(salon).toContain("map-room-description");
    expect(salon).toContain("Joueur 1");
    expect(salon).toContain("map-token--player");
    expect(salon).toContain("Joueur 1, joueur");
    expect(salon).toContain("Bruno");
    expect(salon).toContain("Bruno, suspect");
    expect(salon).toContain("map-token--suspect");
    expect(salon).toContain("Table basse");

    const bibliotheque = roomHtml(html, "bibliotheque");
    expect(bibliotheque).toContain("Des étagères du sol au plafond.");
    expect(bibliotheque).toContain("Amélie");
    expect(bibliotheque).toContain("Amélie, suspect");
    expect(bibliotheque).toContain("map-token--suspect");
    expect(bibliotheque).toContain("/assets/portraits/amelie.webp");
    expect(bibliotheque).toContain("map-token-mask");
    expect(bibliotheque).not.toContain("Joueur 1");

    const cave = roomHtml(html, "cave");
    expect(cave).toContain("Joueur 2");
    expect(cave).toContain("(absent)");
    expect(cave).toContain("map-token--absent");
    expect(cave).toContain("Lampe de cave");
  });
});
