import {
  type ActionFamily,
  areAdjacent,
  type Evidence,
  type Investigation,
  TOTAL_TURNS,
} from "@enquete/engine";
import {
  ERROR_MESSAGES,
  type NotebookAnnotation,
  type Phase,
  type PrivateReading,
  type PublicFact,
  type PublicFriseEntry,
  type QuestionFamily,
  type RevealAccusation,
  type SubmittedActionTarget,
} from "@enquete/protocol";
import { resolveInterrogation } from "./interrogation";
import { resolveRoleAction } from "./role-action";
import { findSecretDiscovery } from "./secret-discovery";
import { applySubmission, type SubmissionOutcome } from "./state-machine";
import {
  confirmAction,
  confirmMove,
  confirmPass,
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

export type AccusationRecord = RevealAccusation;

/** Construit une entrée par joueur : verrou si déposé, abstention sinon. */
export function buildAccusationRecords(
  players: readonly string[],
  locks: Readonly<Record<string, AccusationLock>>,
): readonly AccusationRecord[] {
  return players.map((playerId): AccusationRecord => {
    const lock = locks[playerId];
    if (lock === undefined) {
      return { playerId, status: "abstention" };
    }
    return {
      playerId,
      status: "locked",
      suspectId: lock.suspectId,
      mobileId: lock.mobileId,
    };
  });
}

/** Un verrou est exact lorsqu'il désigne à la fois le coupable et le mobile réels. */
export function isAccusationCorrect(investigation: Investigation, lock: AccusationLock): boolean {
  return lock.suspectId === investigation.culpritId && lock.mobileId === investigation.mobileId;
}

/** La partie est résolue dès qu'au moins un joueur verrouillé nomme le couple exact. */
export function isResolutionResolved(
  investigation: Investigation,
  accusations: readonly AccusationRecord[],
): boolean {
  return accusations.some(
    (accusation) =>
      accusation.status === "locked" &&
      isAccusationCorrect(investigation, {
        suspectId: accusation.suspectId,
        mobileId: accusation.mobileId,
      }),
  );
}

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
  readonly heldEvidenceIds: Readonly<Record<string, readonly string[]>>;
  readonly questionsBySuspect: Readonly<Record<string, number>>;
}

export type RoundTurn =
  | {
      readonly kind: "action";
      readonly actorId: string;
      readonly family: ActionFamily;
      readonly target?: SubmittedActionTarget;
      readonly evidenceId?: string;
    }
  | {
      readonly kind: "move";
      readonly actorId: string;
      readonly destinationId: string;
      readonly publicText?: string;
    }
  | {
      readonly kind: "pass";
      readonly actorId: string;
    };

export type RoundErrorCode =
  | "PHASE_CLOSED"
  | "EVIDENCE_UNVERIFIABLE"
  | "NOT_ADJACENT"
  | "UNKNOWN_TARGET"
  | "TARGET_NOT_HERE"
  | "TARGET_LOCKED"
  | "WRONG_ACTION_FAMILY"
  | "SUSPECT_PATIENCE_EXHAUSTED"
  | TurnBudgetErrorCode;

export type RoundResult = SubmissionOutcome<RoundState, RoundErrorCode>;

interface ResolvedInterrogation {
  readonly suspectId: string;
  readonly question: QuestionFamily;
  readonly aboutSuspectId?: string;
}

interface ResolvedActionTarget {
  readonly locationId: string;
  readonly evidence: Evidence | undefined;
  readonly interrogation?: ResolvedInterrogation;
}

type TargetResolution =
  | { readonly ok: true; readonly resolved: ResolvedActionTarget }
  | { readonly ok: false; readonly code: "UNKNOWN_TARGET" };

function matchesEvidenceTarget(target: SubmittedActionTarget, evidence: Evidence): boolean {
  const evidenceTarget = evidence.action.target;
  switch (target.type) {
    case "poi":
      return evidenceTarget.type === "poi" && evidenceTarget.poiId === target.poiId;
    case "suspect":
      return (
        evidenceTarget.type === "suspect" &&
        evidenceTarget.suspectId === target.suspectId &&
        target.question === "confronte_a_piece"
      );
    case "analysis":
      return evidenceTarget.type === "analysis" && evidenceTarget.itemId === target.itemId;
  }
}

function deriveSubmittedTarget(evidence: Evidence): SubmittedActionTarget {
  const evidenceTarget = evidence.action.target;
  switch (evidenceTarget.type) {
    case "poi":
      return { type: "poi", poiId: evidenceTarget.poiId };
    case "suspect":
      return {
        type: "suspect",
        suspectId: evidenceTarget.suspectId,
        question: "confronte_a_piece",
      };
    case "analysis":
      return { type: "analysis", itemId: evidenceTarget.itemId };
  }
}

function resolveActionTarget(
  investigation: Investigation,
  target: SubmittedActionTarget | undefined,
  evidenceId: string | undefined,
): TargetResolution {
  const providedEvidence =
    evidenceId === undefined
      ? undefined
      : investigation.evidence.find((evidence) => evidence.id === evidenceId);
  if (evidenceId !== undefined && providedEvidence === undefined) {
    return { ok: false, code: "UNKNOWN_TARGET" };
  }

  if (target === undefined) {
    if (providedEvidence === undefined) {
      return { ok: false, code: "UNKNOWN_TARGET" };
    }
    return resolveActionTarget(investigation, deriveSubmittedTarget(providedEvidence), evidenceId);
  }

  switch (target.type) {
    case "poi": {
      if (providedEvidence !== undefined && !matchesEvidenceTarget(target, providedEvidence)) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      const location = investigation.locations.find((candidate) =>
        candidate.pois.some((poi) => poi.id === target.poiId),
      );
      if (location === undefined) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      const evidence =
        providedEvidence ??
        investigation.evidence.find(
          (candidate) =>
            candidate.action.target.type === "poi" &&
            candidate.action.target.poiId === target.poiId,
        );
      return {
        ok: true,
        resolved: { locationId: location.id, evidence },
      };
    }
    case "suspect": {
      const suspect = investigation.suspects.find((candidate) => candidate.id === target.suspectId);
      if (suspect === undefined) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      if (target.aboutSuspectId !== undefined) {
        if (target.question !== "qui_avez_vous_vu" && target.question !== "parlez_moi_de_x") {
          return { ok: false, code: "UNKNOWN_TARGET" };
        }
        const about = investigation.suspects.find(
          (candidate) => candidate.id === target.aboutSuspectId,
        );
        if (about === undefined || about.id === suspect.id) {
          return { ok: false, code: "UNKNOWN_TARGET" };
        }
      }
      if (target.question === "parlez_moi_de_x" && target.aboutSuspectId === undefined) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      let resolvedEvidence: Evidence | undefined;
      if (providedEvidence !== undefined) {
        if (target.question !== "confronte_a_piece") {
          return { ok: false, code: "UNKNOWN_TARGET" };
        }
        if (providedEvidence.action.target.type === "suspect") {
          if (providedEvidence.action.target.suspectId !== suspect.id) {
            return { ok: false, code: "UNKNOWN_TARGET" };
          }
          resolvedEvidence = providedEvidence;
        } else {
          const confrontation = investigation.evidence.find(
            (candidate) =>
              candidate.action.family === "Interrogatoire" &&
              candidate.action.target.type === "suspect" &&
              candidate.action.target.suspectId === suspect.id &&
              candidate.requires.includes(providedEvidence.id),
          );
          if (confrontation === undefined) {
            return { ok: false, code: "UNKNOWN_TARGET" };
          }
          resolvedEvidence = confrontation;
        }
      }
      return {
        ok: true,
        resolved: {
          locationId: suspect.initialLocationId,
          evidence: resolvedEvidence,
          interrogation: {
            suspectId: target.suspectId,
            question: target.question,
            ...(target.aboutSuspectId === undefined
              ? {}
              : { aboutSuspectId: target.aboutSuspectId }),
          },
        },
      };
    }
    case "analysis": {
      if (providedEvidence !== undefined && !matchesEvidenceTarget(target, providedEvidence)) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      const analyzed = investigation.evidence.find((candidate) => candidate.id === target.itemId);
      if (analyzed === undefined) {
        return { ok: false, code: "UNKNOWN_TARGET" };
      }
      const evidence =
        providedEvidence ??
        investigation.evidence.find(
          (candidate) =>
            candidate.action.target.type === "analysis" &&
            candidate.action.target.itemId === target.itemId,
        );
      return {
        ok: true,
        resolved: { locationId: analyzed.action.locationId, evidence },
      };
    }
  }
}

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

  let actionEvidence: Evidence | undefined;
  let interrogation: ResolvedInterrogation | undefined;
  if (turn.kind === "action") {
    if (turn.target === undefined && turn.evidenceId === undefined) {
      return { ok: false, code: "UNKNOWN_TARGET", state };
    }
    if (investigation === undefined) {
      return { ok: false, code: "EVIDENCE_UNVERIFIABLE", state };
    }
    const resolution = resolveActionTarget(investigation, turn.target, turn.evidenceId);
    if (!resolution.ok) {
      return { ok: false, code: resolution.code, state };
    }
    actionEvidence = resolution.resolved.evidence;
    interrogation = resolution.resolved.interrogation;
    if (actionEvidence !== undefined && actionEvidence.action.family !== turn.family) {
      return { ok: false, code: "WRONG_ACTION_FAMILY", state };
    }
    if (interrogation !== undefined && turn.family !== "Interrogatoire") {
      return { ok: false, code: "WRONG_ACTION_FAMILY", state };
    }
    const actorLocation = state.positions[turn.actorId] ?? investigation.startLocationId;
    if (actorLocation !== resolution.resolved.locationId) {
      return { ok: false, code: "TARGET_NOT_HERE", state };
    }
    if (
      interrogation?.question === "confronte_a_piece" &&
      (actionEvidence === undefined || actionEvidence.requires.length === 0)
    ) {
      return { ok: false, code: "TARGET_LOCKED", state };
    }
    if (actionEvidence !== undefined && actionEvidence.requires.length > 0) {
      // Les pièces et lectures privées restent au joueur qui les a obtenues : le verrou
      // ne se déverrouille que pour l'acteur qui détient tous les prérequis.
      const held = state.heldEvidenceIds[turn.actorId] ?? [];
      if (actionEvidence.requires.some((requiredId) => !held.includes(requiredId))) {
        return { ok: false, code: "TARGET_LOCKED", state };
      }
    }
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
      : turn.kind === "move"
        ? confirmMove(state.budget)
        : confirmPass(state.budget);

  if (!budgetResult.ok) {
    return { ok: false, code: budgetResult.code, state };
  }

  if (
    turn.kind === "action" &&
    interrogation !== undefined &&
    investigation !== undefined &&
    (state.questionsBySuspect[interrogation.suspectId] ?? 0) >=
      investigation.budget.questionsPerSuspect
  ) {
    return { ok: false, code: "SUSPECT_PATIENCE_EXHAUSTED", state };
  }

  const evidence = actionEvidence;
  const interrogationOutcome =
    turn.kind === "action" && interrogation !== undefined && investigation !== undefined
      ? resolveInterrogation({
          investigation,
          suspectId: interrogation.suspectId,
          question: interrogation.question,
          ...(interrogation.aboutSuspectId === undefined
            ? {}
            : { aboutSuspectId: interrogation.aboutSuspectId }),
          ...(actionEvidence === undefined ? {} : { evidence: actionEvidence }),
        })
      : null;
  const actionTexts =
    turn.kind === "action" && investigation !== undefined
      ? (interrogationOutcome ??
        resolveRoleAction({
          investigation,
          family: turn.family,
          ...(turn.target === undefined ? {} : { target: turn.target }),
          ...(actionEvidence === undefined ? {} : { evidence: actionEvidence }),
        }))
      : null;
  const pendingMoveText = turn.kind === "move" ? (turn.publicText ?? generatedMoveText) : null;
  const factText =
    turn.kind === "action"
      ? (actionTexts?.publicFactText ?? "Action effectuée.")
      : turn.kind === "move"
        ? (pendingMoveText ?? turn.destinationId)
        : "Manche passée.";
  const contradictionSuspectId =
    interrogationOutcome?.contradiction === true && interrogation !== undefined
      ? interrogation.suspectId
      : evidence?.role === "contradiction"
        ? evidence.subjectSuspectId
        : undefined;
  const factId = `fact-${state.journal.length + 1}`;
  const fact: PublicFact = {
    id: factId,
    round,
    text: factText,
    ...(contradictionSuspectId === undefined
      ? {}
      : { kind: "contradiction" as const, suspectId: contradictionSuspectId }),
  };
  const friseEntry: PublicFriseEntry = {
    factId: fact.id,
    round,
  };
  let journal: readonly PublicFact[] = [...state.journal, fact];
  let frise: readonly PublicFriseEntry[] = [...state.frise, friseEntry];
  let notebook: readonly NotebookAnnotation[] = [...state.notebook];

  if (turn.kind === "action" && evidence !== undefined && investigation !== undefined) {
    const discovery = findSecretDiscovery({
      investigation,
      evidenceId: evidence.id,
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
        suspectId: discovery.suspectId,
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
            round,
            text: actionTexts?.privateReadingText ?? "Action effectuée.",
          },
        ]
      : [...state.readings];

  const nextBudget = budgetResult.budget;
  const revealForced = isAccusationForced(nextBudget);
  const accusations: readonly AccusationRecord[] = revealForced
    ? buildAccusationRecords(state.players, state.locks)
    : state.accusations;

  const positions: Readonly<Record<string, string>> =
    turn.kind === "move"
      ? { ...state.positions, [turn.actorId]: turn.destinationId }
      : state.positions;

  let heldEvidenceIds = state.heldEvidenceIds;
  if (turn.kind === "action" && evidence !== undefined) {
    const held = state.heldEvidenceIds[turn.actorId] ?? [];
    if (!held.includes(evidence.id)) {
      heldEvidenceIds = {
        ...state.heldEvidenceIds,
        [turn.actorId]: [...held, evidence.id],
      };
    }
  }

  const questionsBySuspect =
    turn.kind === "action" && interrogation !== undefined
      ? {
          ...state.questionsBySuspect,
          [interrogation.suspectId]: (state.questionsBySuspect[interrogation.suspectId] ?? 0) + 1,
        }
      : state.questionsBySuspect;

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
      heldEvidenceIds,
      questionsBySuspect,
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
