import { expect, test } from "bun:test";
import type { SubmitMessage } from "@enquete/protocol";
import { applySubmission, type PhaseState } from "../src/machine/state-machine";

const SUBMISSION: SubmitMessage = { type: "submit", actionId: "action-1" };

test("en phase reveal, applySubmission refuse la soumission sans appeler apply", () => {
  const state: PhaseState & { readonly marker: string } = Object.freeze({
    phase: "reveal",
    marker: "unchanged",
  });
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, (current) => {
    applyCalls += 1;
    return current;
  });

  expect(outcome.ok).toBe(false);
  if (outcome.ok) {
    throw new Error("une soumission en phase reveal doit être refusée");
  }
  expect(outcome.code).toBe("PHASE_CLOSED");
  expect(outcome.message).toEqual({ type: "error", code: "PHASE_CLOSED" });
  expect(outcome.state).toBe(state);
  expect(outcome.state).toEqual(snapshot);
  expect(applyCalls).toBe(0);
});

for (const phase of ["lobby", "investigation"] as const) {
  test(`en phase ${phase}, applySubmission exécute apply et renvoie le nouvel état`, () => {
    const state = { phase, marker: "initial" };
    let applyCalls = 0;

    const outcome = applySubmission(state, SUBMISSION, (current, submission) => {
      applyCalls += 1;
      expect(current).toBe(state);
      expect(submission).toBe(SUBMISSION);
      return { ...current, marker: "updated" };
    });

    expect(applyCalls).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      throw new Error("une soumission hors phase reveal doit être acceptée");
    }
    expect(outcome.state).toEqual({ phase, marker: "updated" });
  });
}
