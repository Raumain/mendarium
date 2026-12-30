import { describe, expect, test } from "bun:test";
import { areAdjacent } from "../src/index";

describe("areAdjacent — graphe non orienté", () => {
  const edges: readonly (readonly [string, string])[] = [
    ["hall", "salon"],
    ["salon", "cuisine"],
    ["boucle", "boucle"],
  ];

  test("une arête relie les deux sens", () => {
    expect(areAdjacent(edges, "hall", "salon")).toBe(true);
    expect(areAdjacent(edges, "salon", "hall")).toBe(true);
    expect(areAdjacent(edges, "salon", "cuisine")).toBe(true);
    expect(areAdjacent(edges, "cuisine", "salon")).toBe(true);
  });

  test("un lieu n'est jamais adjacent à lui-même", () => {
    expect(areAdjacent(edges, "hall", "hall")).toBe(false);
    expect(areAdjacent(edges, "salon", "salon")).toBe(false);
  });

  test("un lieu inconnu n'est pas adjacent", () => {
    expect(areAdjacent(edges, "hall", "inconnu")).toBe(false);
    expect(areAdjacent(edges, "inconnu", "salon")).toBe(false);
    expect(areAdjacent([], "hall", "salon")).toBe(false);
  });

  test("une boucle ne rend pas un lieu adjacent", () => {
    expect(areAdjacent(edges, "boucle", "boucle")).toBe(false);
  });

  test("une arête absente ou une chaîne de deux arêtes ne rend pas adjacents", () => {
    expect(areAdjacent(edges, "hall", "cuisine")).toBe(false);
    expect(areAdjacent(edges, "salon", "jardin")).toBe(false);
  });
});
