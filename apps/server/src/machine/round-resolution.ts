import { type ActionFamily, areAdjacent, type Investigation, TOTAL_TURNS } from "@enquete/engine";
import {
  ERROR_MESSAGES,
  type NotebookAnnotation,
  type Phase,
  type PrivateReading,
  type PublicFact,
  type PublicFriseEntry,
} from "@enquete/protocol";
import { findSecretDiscovery } from "./secret-discovery";
import { applySubmission, type SubmissionOutcome } from "./state-machine";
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
  readonly positions: Readonly<Record<string, string>>;
  readonly locks: Readonly<Record<string, AccusationLock>>;
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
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
      readonly evidenceId?: string;
    }
  | {
      readonly kind: "move";
      readonly actorId: string;
      readonly destinationId: string;
      readonly publicText?: string;
    };

export type RoundErrorCode =
  "PHASE_CLOSED" | "EVIDENCE_UNVERIFIABLE" | "NOT_ADJACENT" | TurnBudgetErrorCode;

export type RoundResult = SubmissionOutcome<RoundState, RoundErrorCode>;

/**
 * Résout un tour de manche : applique le budget, journalise le fait public, ajoute la lecture
 * privée éventuelle, puis force l'accusation lorsque la dernière manche est consommée.
 */
export function resolveRoundTurn(
  state: RoundState,
  turn: RoundTurn,
  investigation?: Investigation,
): RoundResult {
  if (state.phase !== "investigation") {
    return {
      ok: false,
      code: "PHASE_CLOSED",
      message: { type: "error", code: "PHASE_CLOSED", message: ERROR_MESSAGES.PHASE_CLOSED },
      state,
    };
  }

  if (turn.kind === "action" && turn.evidenceId !== undefined && investigation === undefined) {
    return { ok: false, code: "EVIDENCE_UNVERIFIABLE", state };
  }

  let generatedMoveText: string | null = null;
  if (turn.kind === "move") {
    if (investigation === undefined) {
      return { ok: false, code: "NOT_ADJACENT", state };
    }
    const from = state.positions[turn.actorId] ?? investigation.startLocationId;
    if (!areAdjacent(investigation.edges, from, turn.destinationId)) {
      return { ok: false, code: "NOT_ADJACENT", state };
    }
    if (turn.publicText === undefined) {
      const destination = investigation.locations.find((item) => item.id === turn.destinationId);
      generatedMoveText = `Déplacement vers ${destination?.name ?? turn.destinationId}`;
    }
  }

  const round = TOTAL_TURNS - state.budget.turnsRemaining + 1;
  const budgetResult =
    turn.kind === "action"
      ? confirmAction(state.budget, state.cardHolders, turn.family, turn.actorId)
      : confirmMove(state.budget);

  if (!budgetResult.ok) {
    return { ok: false, code: budgetResult.code, state };
  }

  const evidence =
    turn.kind === "action" && turn.evidenceId !== undefined && investigation !== undefined
      ? investigation.evidence.find((item) => item.id === turn.evidenceId)
      : undefined;
  const pendingMoveText = turn.publicText ?? generatedMoveText;
  const factText =
    turn.kind === "action" ? turn.publicText : (pendingMoveText ?? turn.destinationId);
  const factId = `fact-${state.journal.length + 1}`;
  const fact: PublicFact = {
    id: factId,
    round,
    text: factText,
    ...(evidence?.role === "contradiction" ? { kind: "contradiction" as const } : {}),
  };
  const friseEntry: PublicFriseEntry = {
    factId: fact.id,
    round,
  };
  let journal: readonly PublicFact[] = [...state.journal, fact];
  let frise: readonly PublicFriseEntry[] = [...state.frise, friseEntry];
  let notebook: readonly NotebookAnnotation[] = [...state.notebook];

  if (turn.kind === "action" && turn.evidenceId !== undefined && investigation !== undefined) {
    const discovery = findSecretDiscovery({
      investigation,
      evidenceId: turn.evidenceId,
      existingAnnotations: state.notebook,
      family: turn.family,
    });
    if (discovery !== null) {
      const secretFactId = `fact-${journal.length + 1}`;
      const secretFact: PublicFact = {
        id: secretFactId,
        round,
        text: discovery.factText,
        kind: "secret",
      };
      journal = [...journal, secretFact];
      frise = [...frise, { factId: secretFactId, round }];
      notebook = [
        ...notebook,
        {
          suspectId: discovery.suspectId,
          secretId: discovery.secretId,
          factId: secretFactId,
          round,
          text: discovery.annotationText,
        },
      ];
    }
  }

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

  const positions: Readonly<Record<string, string>> =
    turn.kind === "move"
      ? { ...state.positions, [turn.actorId]: turn.destinationId }
      : state.positions;

  return {
    ok: true,
    state: {
      ...state,
      phase: revealForced ? "reveal" : state.phase,
      budget: nextBudget,
      positions,
      journal,
      frise,
      notebook,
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
  actionId: string,
  turn: RoundTurn,
  investigation?: Investigation,
): RoundResult {
  return applySubmission(state, actionId, turn.actorId, (current) =>
    resolveRoundTurn(current, turn, investigation),
  );
}
