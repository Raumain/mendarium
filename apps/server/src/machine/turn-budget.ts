import { type ActionFamily, CREDITS, MOVEMENT_MARGIN_TURNS, TOTAL_TURNS } from "@enquete/engine";

export interface TurnBudget {
  readonly turnsRemaining: number;
  readonly movesUsed: number;
  readonly creditsRemaining: Readonly<Record<ActionFamily, number>>;
}

/** Détenteur de chaque carte de rôle ; `null` signifie que la carte est en réserve. */
export type RoleCardHolders = Readonly<Record<ActionFamily, string | null>>;

export type TurnBudgetErrorCode = "NO_TURNS_REMAINING" | "OUT_OF_CREDITS" | "ROLE_CARD_NOT_HELD";

export type TurnBudgetResult =
  | { readonly ok: true; readonly budget: TurnBudget }
  | { readonly ok: false; readonly code: TurnBudgetErrorCode; readonly budget: TurnBudget };

export function initialTurnBudget(): TurnBudget {
  return {
    turnsRemaining: TOTAL_TURNS,
    movesUsed: 0,
    creditsRemaining: { ...CREDITS },
  };
}

export function emptyRoleCards(): RoleCardHolders {
  return { Fouille: null, Interrogatoire: null, Analyse: null, Archives: null };
}

/**
 * Prend une carte de rôle pour un joueur. Les cartes appartiennent au groupe :
 * un joueur peut en tenir plusieurs et reprendre une carte déjà tenue par un autre.
 */
export function takeRoleCard(
  cardHolders: RoleCardHolders,
  family: ActionFamily,
  playerId: string,
): RoleCardHolders {
  if (cardHolders[family] === playerId) {
    return cardHolders;
  }
  return { ...cardHolders, [family]: playerId };
}

export type DropRoleCardResult =
  | { readonly ok: true; readonly cardHolders: RoleCardHolders }
  | { readonly ok: false; readonly code: "ROLE_CARD_NOT_HELD" };

/** Dépose une carte de rôle en réserve ; un dépôt d'une carte déjà en réserve est idempotent. */
export function dropRoleCard(
  cardHolders: RoleCardHolders,
  family: ActionFamily,
  playerId: string,
): DropRoleCardResult {
  const holder = cardHolders[family];
  if (holder === null) {
    return { ok: true, cardHolders };
  }
  if (holder !== playerId) {
    return { ok: false, code: "ROLE_CARD_NOT_HELD" };
  }
  return { ok: true, cardHolders: { ...cardHolders, [family]: null } };
}

/**
 * Nombre maximal d'actions encore finançables selon les déplacements déjà effectués.
 * Les `MOVEMENT_MARGIN_TURNS` premiers déplacements ne réduisent pas ce maximum.
 */
export function maxActionsForMoves(movesUsed: number): number {
  return Math.max(0, TOTAL_TURNS - Math.max(movesUsed, MOVEMENT_MARGIN_TURNS));
}

/** Confirme une action : consomme une manche et un crédit de la seule famille concernée. */
export function confirmAction(
  budget: TurnBudget,
  cardHolders: RoleCardHolders,
  family: ActionFamily,
  confirmerId: string,
): TurnBudgetResult {
  if (budget.turnsRemaining <= 0) {
    return { ok: false, code: "NO_TURNS_REMAINING", budget };
  }

  const creditsLeft = budget.creditsRemaining[family];
  if (creditsLeft <= 0) {
    return { ok: false, code: "OUT_OF_CREDITS", budget };
  }

  if (cardHolders[family] !== confirmerId) {
    return { ok: false, code: "ROLE_CARD_NOT_HELD", budget };
  }

  return {
    ok: true,
    budget: {
      ...budget,
      turnsRemaining: budget.turnsRemaining - 1,
      creditsRemaining: {
        ...budget.creditsRemaining,
        [family]: creditsLeft - 1,
      },
    },
  };
}

/** Confirme un déplacement : consomme une manche, aucun crédit, avance le compteur de déplacements. */
export function confirmMove(budget: TurnBudget): TurnBudgetResult {
  if (budget.turnsRemaining <= 0) {
    return { ok: false, code: "NO_TURNS_REMAINING", budget };
  }

  return {
    ok: true,
    budget: {
      ...budget,
      turnsRemaining: budget.turnsRemaining - 1,
      movesUsed: budget.movesUsed + 1,
      creditsRemaining: { ...budget.creditsRemaining },
    },
  };
}

/**
 * Confirme « passer la manche » : consomme une manche, aucun crédit et aucun déplacement.
 * Disponible à tout joueur, sans carte de rôle ni crédit restant.
 */
export function confirmPass(budget: TurnBudget): TurnBudgetResult {
  if (budget.turnsRemaining <= 0) {
    return { ok: false, code: "NO_TURNS_REMAINING", budget };
  }

  return {
    ok: true,
    budget: {
      ...budget,
      turnsRemaining: budget.turnsRemaining - 1,
      creditsRemaining: { ...budget.creditsRemaining },
    },
  };
}

/** L'accusation n'est forcée que par l'épuisement des manches, jamais par celui des crédits. */
export function isAccusationForced(budget: TurnBudget): boolean {
  return budget.turnsRemaining === 0;
}
