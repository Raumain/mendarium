import { type ActionFamily, TOTAL_TURNS } from "@enquete/engine";
import type {
  Phase,
  PrivateReading,
  PublicFact,
  PublicFriseEntry,
  SubmitMessage,
} from "@enquete/protocol";
import { applySubmission, isSubmissionClosed, type SubmissionOutcome } from "./state-machine";
import {
  confirmAction,
  confirmMove,
  isAccusationForced,
  type RoleCardHolders,
  type TurnBudget,
  type TurnBudgetErrorCode,
} from "./turn-budget";

/** Verrou déposé par un joueur sur un suspect et un mobile. */
export interface AccusationLock {
  readonly suspectId: string;
  readonly mobileId: string;
}

export type AccusationRecord =
  | {
      readonly playerId: string;
      readonly status: "locked";
      readonly suspectId: string;
      readonly mobileId: string;
    }
  | {
      readonly playerId: string;
      readonly status: "abstention";
    };

export interface RoundState {
  readonly phase: Phase;
  readonly budget: TurnBudget;
  readonly cardHolders: RoleCardHolders;
  readonly players: readonly string[];
  readonly locks: Readonly<Record<string, AccusationLock>>;
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly readings: readonly PrivateReading[];
  readonly accusations: readonly AccusationRecord[];
  readonly processedActionIds: readonly string[];
}

export type RoundTurn =
  | {
      readonly kind: "action";
      readonly actorId: string;
      readonly family: ActionFamily;
      readonly publicText: string;
      readonly privateText: string;
    }
  | {
      readonly kind: "move";
      readonly actorId: string;
      readonly publicText: string;
    };

export type RoundErrorCode = "PHASE_CLOSED" | TurnBudgetErrorCode;

export type RoundResult = SubmissionOutcome<RoundState, RoundErrorCode>;

/**
 * Résout un tour de manche : applique le budget, journalise le fait public, ajoute la lecture
 * privée éventuelle, puis force l'accusation lorsque la dernière manche est consommée.
 */
export function resolveRoundTurn(state: RoundState, turn: RoundTurn): RoundResult {
  if (isSubmissionClosed(state.phase)) {
    return {
      ok: false,
      code: "PHASE_CLOSED",
      message: { type: "error", code: "PHASE_CLOSED" },
      state,
    };
  }

  const round = TOTAL_TURNS - state.budget.turnsRemaining + 1;
  const budgetResult =
    turn.kind === "action"
      ? confirmAction(state.budget, state.cardHolders, turn.family, turn.actorId)
      : confirmMove(state.budget);

  if (!budgetResult.ok) {
    return { ok: false, code: budgetResult.code, state };
  }

  const factId = `fact-${state.journal.length + 1}`;
  const fact: PublicFact = {
    id: factId,
    round,
    text: turn.publicText,
  };
  const friseEntry: PublicFriseEntry = {
    factId: fact.id,
    round,
  };
  const journal = [...state.journal, fact];
  const frise = [...state.frise, friseEntry];

  const readings: readonly PrivateReading[] =
    turn.kind === "action"
      ? [
          ...state.readings,
          {
            id: `reading-${state.readings.length + 1}`,
            actorId: turn.actorId,
            text: turn.privateText,
          },
        ]
      : [...state.readings];

  const nextBudget = budgetResult.budget;
  const revealForced = isAccusationForced(nextBudget);
  const accusations: readonly AccusationRecord[] = revealForced
    ? state.players.map((playerId): AccusationRecord => {
        const lock = state.locks[playerId];
        if (lock === undefined) {
          return { playerId, status: "abstention" };
        }
        return {
          playerId,
          status: "locked",
          suspectId: lock.suspectId,
          mobileId: lock.mobileId,
        };
      })
    : state.accusations;

  return {
    ok: true,
    state: {
      ...state,
      phase: revealForced ? "reveal" : state.phase,
      budget: nextBudget,
      journal,
      frise,
      readings,
      accusations,
    },
  };
}

/**
 * Soumet un tour de manche en garantissant l'idempotence par acteur et actionId.
 */
export function submitRoundTurn(
  state: RoundState,
  submission: SubmitMessage,
  turn: RoundTurn,
): RoundResult {
  return applySubmission(state, submission, turn.actorId, (current) =>
    resolveRoundTurn(current, turn),
  );
}
