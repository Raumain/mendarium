import { ERROR_MESSAGES, type ErrorCode, type ErrorMessage, type Phase } from "@enquete/protocol";

export interface PhaseState {
  readonly phase: Phase;
}

export interface SubmissionState extends PhaseState {
  readonly processedActionIds: readonly string[];
}

export type SubmissionOutcome<S, C extends string = ErrorCode> =
  | { readonly ok: true; readonly state: S }
  | {
      readonly ok: false;
      readonly code: C;
      readonly message?: ErrorMessage;
      readonly state: S;
    };

export function submissionKey(actorId: string, actionId: string): string {
  return `${actorId}\u0000${actionId}`;
}

function isSubmissionClosed(phase: Phase): boolean {
  return phase === "reveal";
}

export function applySubmission<S extends SubmissionState, C extends string = ErrorCode>(
  state: S,
  actionId: string,
  actorId: string,
  apply: (state: S, actionId: string) => SubmissionOutcome<S, C>,
): SubmissionOutcome<S, C | "PHASE_CLOSED"> {
  if (isSubmissionClosed(state.phase)) {
    return {
      ok: false,
      code: "PHASE_CLOSED",
      message: { type: "error", code: "PHASE_CLOSED", message: ERROR_MESSAGES.PHASE_CLOSED },
      state,
    };
  }

  const key = submissionKey(actorId, actionId);
  if (state.processedActionIds.includes(key)) {
    return { ok: true, state };
  }

  const outcome = apply(state, actionId);
  if (!outcome.ok) {
    return outcome;
  }

  return {
    ok: true,
    state: {
      ...outcome.state,
      processedActionIds: [...state.processedActionIds, key],
    },
  };
}
