import { expect, test } from "bun:test";
import { type ActionFamily, CREDITS } from "@enquete/engine";
import {
  confirmAction,
  confirmMove,
  emptyRoleCards,
  initialTurnBudget,
  isAccusationForced,
  maxActionsForMoves,
  type RoleCardHolders,
  type TurnBudget,
} from "../src/machine/turn-budget";

const FAMILIES: readonly ActionFamily[] = ["Fouille", "Interrogatoire", "Analyse", "Archives"];
const ALL_CARDS_ALICE: RoleCardHolders = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
};

function confirmOk(budget: TurnBudget, cardHolders: RoleCardHolders, family: ActionFamily) {
  const outcome = confirmAction(budget, cardHolders, family, cardHolders[family] ?? "personne");
  if (!outcome.ok) {
    throw new Error(`action ${family} refusée : ${outcome.code}`);
  }
  return outcome.budget;
}

function moveOk(budget: TurnBudget) {
  const outcome = confirmMove(budget);
  if (!outcome.ok) {
    throw new Error(`déplacement refusé : ${outcome.code}`);
  }
  return outcome.budget;
}

test("le budget initial offre 20 manches, 0 déplacement et les crédits 4/5/3/3", () => {
  const budget = initialTurnBudget();

  expect(budget.turnsRemaining).toBe(20);
  expect(budget.movesUsed).toBe(0);
  expect(budget.creditsRemaining).toEqual({
    Fouille: 4,
    Interrogatoire: 5,
    Analyse: 3,
    Archives: 3,
  });
  const total = FAMILIES.reduce((sum, family) => sum + budget.creditsRemaining[family], 0);
  expect(total).toBe(15);
});

test("une action confirmée par le détenteur consomme 1 manche et 1 crédit de sa seule famille", () => {
  for (const family of FAMILIES) {
    const before = initialTurnBudget();
    const outcome = confirmAction(before, ALL_CARDS_ALICE, family, "alice");

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      throw new Error("le détenteur doit pouvoir confirmer son action");
    }
    expect(outcome.budget.turnsRemaining).toBe(19);
    expect(outcome.budget.movesUsed).toBe(0);
    expect(outcome.budget.creditsRemaining[family]).toBe(before.creditsRemaining[family] - 1);
    for (const other of FAMILIES) {
      if (other !== family) {
        expect(outcome.budget.creditsRemaining[other]).toBe(before.creditsRemaining[other]);
      }
    }
  }
});

test("les crédits sont plafonnés par famille : pas d'emprunt entre familles", () => {
  let budget = initialTurnBudget();
  for (let i = 0; i < CREDITS.Fouille; i += 1) {
    budget = confirmOk(budget, ALL_CARDS_ALICE, "Fouille");
  }

  expect(budget.creditsRemaining.Fouille).toBe(0);
  expect(budget.turnsRemaining).toBe(16);

  const refused = confirmAction(budget, ALL_CARDS_ALICE, "Fouille", "alice");
  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("la 5e action Fouille doit être refusée");
  }
  expect(refused.code).toBe("OUT_OF_CREDITS");
  expect(refused.budget).toEqual(budget);
  expect(refused.budget.turnsRemaining).toBe(16);
  expect(refused.budget.creditsRemaining).toEqual({
    Fouille: 0,
    Interrogatoire: 5,
    Analyse: 3,
    Archives: 3,
  });
});

test("seule la carte de rôle correspondante permet la famille", () => {
  const budget = initialTurnBudget();
  const cards: RoleCardHolders = {
    ...emptyRoleCards(),
    Fouille: "bob",
  };

  const wrongHolder = confirmAction(budget, cards, "Fouille", "alice");
  expect(wrongHolder.ok).toBe(false);
  if (wrongHolder.ok) {
    throw new Error("un joueur sans la carte doit être refusé");
  }
  expect(wrongHolder.code).toBe("ROLE_CARD_NOT_HELD");
  expect(wrongHolder.budget).toEqual(budget);

  const inReserve = confirmAction(budget, cards, "Analyse", "bob");
  expect(inReserve.ok).toBe(false);
  if (inReserve.ok) {
    throw new Error("une carte en réserve ne doit pas être utilisable");
  }
  expect(inReserve.code).toBe("ROLE_CARD_NOT_HELD");
  expect(inReserve.budget).toEqual(budget);

  const holder = confirmAction(budget, cards, "Fouille", "bob");
  expect(holder.ok).toBe(true);

  let multi = confirmOk(budget, ALL_CARDS_ALICE, "Fouille");
  multi = confirmOk(multi, ALL_CARDS_ALICE, "Archives");
  expect(multi.creditsRemaining.Fouille).toBe(3);
  expect(multi.creditsRemaining.Archives).toBe(2);
  expect(multi.turnsRemaining).toBe(18);
});

test("un déplacement coûte 1 manche et 0 crédit", () => {
  const before = initialTurnBudget();
  const outcome = confirmMove(before);

  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("un déplacement doit être accepté tant qu'il reste des manches");
  }
  expect(outcome.budget.turnsRemaining).toBe(19);
  expect(outcome.budget.movesUsed).toBe(1);
  expect(outcome.budget.creditsRemaining).toEqual(before.creditsRemaining);
});

test("les 5 premiers déplacements ne réduisent pas le maximum d'actions, les suivants oui", () => {
  expect(maxActionsForMoves(0)).toBe(15);
  expect(maxActionsForMoves(5)).toBe(15);
  expect(maxActionsForMoves(6)).toBe(14);
  expect(maxActionsForMoves(7)).toBe(13);
  expect(maxActionsForMoves(20)).toBe(0);
  expect(maxActionsForMoves(25)).toBe(0);
});

test("un 21e déplacement est impossible après 20 manches", () => {
  let budget = initialTurnBudget();
  for (let i = 0; i < 20; i += 1) {
    budget = moveOk(budget);
  }

  expect(budget.turnsRemaining).toBe(0);
  expect(budget.movesUsed).toBe(20);

  const refused = confirmMove(budget);
  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("un 21e déplacement doit être refusé");
  }
  expect(refused.code).toBe("NO_TURNS_REMAINING");
  expect(refused.budget).toEqual(budget);
});

test("l'épuisement des crédits ne force pas l'accusation ; celui des manches si", () => {
  let budget = initialTurnBudget();
  for (const family of FAMILIES) {
    for (let i = 0; i < CREDITS[family]; i += 1) {
      budget = confirmOk(budget, ALL_CARDS_ALICE, family);
    }
  }

  expect(budget.turnsRemaining).toBe(5);
  expect(isAccusationForced(budget)).toBe(false);

  for (let i = 0; i < 5; i += 1) {
    budget = moveOk(budget);
  }

  expect(budget.turnsRemaining).toBe(0);
  expect(isAccusationForced(budget)).toBe(true);

  const refused = confirmAction(budget, ALL_CARDS_ALICE, "Fouille", "alice");
  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("aucune action n'est possible sans manche");
  }
  expect(refused.code).toBe("NO_TURNS_REMAINING");
});

test("les opérations ne mutent jamais l'état d'entrée", () => {
  const budget = initialTurnBudget();
  Object.freeze(budget.creditsRemaining);
  Object.freeze(budget);
  const snapshot = structuredClone(budget);

  const action = confirmAction(budget, ALL_CARDS_ALICE, "Fouille", "alice");
  const move = confirmMove(budget);
  const refused = confirmAction(budget, emptyRoleCards(), "Fouille", "alice");

  expect(action.ok).toBe(true);
  expect(move.ok).toBe(true);
  expect(refused.ok).toBe(false);
  expect(budget).toEqual(snapshot);
});
