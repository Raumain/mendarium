import type { ErrorCode, ErrorMessage, Phase, SubmitMessage } from "@enquete/protocol";

export interface PhaseState {
  readonly phase: Phase;
}

export interface SubmissionState extends PhaseState {
  readonly processedActionIds: readonly string[];
}

export type SubmissionOutcome<S> =
  | { readonly ok: true; readonly state: S }
  | {
      readonly ok: false;
      readonly code: ErrorCode;
      readonly message: ErrorMessage;
      readonly state: S;
    };

export function isSubmissionClosed(phase: Phase): boolean {
  return phase === "reveal";
}

export function applySubmission<S extends SubmissionState>(
  state: S,
  submission: SubmitMessage,
  apply: (state: S, submission: SubmitMessage) => S,
): SubmissionOutcome<S> {
  if (isSubmissionClosed(state.phase)) {
    return {
      ok: false,
      code: "PHASE_CLOSED",
      message: { type: "error", code: "PHASE_CLOSED" },
      state,
    };
  }

  if (state.processedActionIds.includes(submission.actionId)) {
    return { ok: true, state };
  }

  const applied = apply(state, submission);
  return {
    ok: true,
    state: {
      ...applied,
      processedActionIds: [...state.processedActionIds, submission.actionId],
    },
  };
}
