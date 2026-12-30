import type { ErrorCode, ErrorMessage, Phase, SubmitMessage } from "@enquete/protocol";

export interface PhaseState {
  readonly phase: Phase;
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

export function applySubmission<S extends PhaseState>(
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

  return { ok: true, state: apply(state, submission) };
}
