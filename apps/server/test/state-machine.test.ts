import { expect, test } from "bun:test";
import type { SubmitMessage } from "@enquete/protocol";
import { applySubmission, type SubmissionState } from "../src/machine/state-machine";

const SUBMISSION: SubmitMessage = { type: "submit", actionId: "action-1" };

test("en phase reveal, applySubmission refuse la soumission sans appeler apply", () => {
  const state: SubmissionState & { readonly marker: string } = Object.freeze({
    phase: "reveal",
    marker: "unchanged",
    processedActionIds: [],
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
    const state: SubmissionState & { readonly marker: string } = {
      phase,
      marker: "initial",
      processedActionIds: [],
    };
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
    expect(outcome.state).toEqual({
      phase,
      marker: "updated",
      processedActionIds: ["action-1"],
    });
  });
}

test("une première soumission engage l'action et enregistre son actionId", () => {
  const state: SubmissionState & { readonly marker: string } = {
    phase: "investigation",
    marker: "initial",
    processedActionIds: [],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, (current) => {
    applyCalls += 1;
    expect(current).toBe(state);
    return { ...current, marker: "updated" };
  });

  expect(applyCalls).toBe(1);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("une première soumission en investigation doit être acceptée");
  }
  expect(outcome.state).toEqual({
    phase: "investigation",
    marker: "updated",
    processedActionIds: ["action-1"],
  });
  expect(state).toEqual(snapshot);
});

test("le rejeu d'un actionId déjà traité est idempotent et n'appelle pas apply", () => {
  const state: SubmissionState = {
    phase: "investigation",
    processedActionIds: ["action-1"],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, (current) => {
    applyCalls += 1;
    return current;
  });

  expect(applyCalls).toBe(0);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("le rejeu d'un actionId déjà traité doit être accepté sans effet");
  }
  expect(outcome.state).toBe(state);
  expect(outcome.state.processedActionIds).toEqual(["action-1"]);
  expect(state).toEqual(snapshot);
});

test("deux actionId différents appellent apply deux fois et sont tous enregistrés", () => {
  const state: SubmissionState & { readonly log: readonly string[] } = {
    phase: "investigation",
    processedActionIds: [],
    log: [],
  };
  const secondSubmission: SubmitMessage = { type: "submit", actionId: "action-2" };
  let applyCalls = 0;

  const apply = (current: typeof state, submission: SubmitMessage): typeof state => {
    applyCalls += 1;
    return { ...current, log: [...current.log, submission.actionId] };
  };

  const firstOutcome = applySubmission(state, SUBMISSION, apply);
  if (!firstOutcome.ok) {
    throw new Error("la première soumission doit être acceptée");
  }
  const secondOutcome = applySubmission(firstOutcome.state, secondSubmission, apply);
  if (!secondOutcome.ok) {
    throw new Error("la seconde soumission doit être acceptée");
  }

  expect(applyCalls).toBe(2);
  expect(secondOutcome.state.processedActionIds).toEqual(["action-1", "action-2"]);
  expect(secondOutcome.state.log).toEqual(["action-1", "action-2"]);
});

test("le rejeu d'un actionId déjà traité en phase reveal est refusé sans mutation", () => {
  const state: SubmissionState = {
    phase: "reveal",
    processedActionIds: ["action-1"],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, (current) => {
    applyCalls += 1;
    return current;
  });

  expect(applyCalls).toBe(0);
  expect(outcome.ok).toBe(false);
  if (outcome.ok) {
    throw new Error("une soumission en phase reveal doit être refusée");
  }
  expect(outcome.code).toBe("PHASE_CLOSED");
  expect(outcome.message).toEqual({ type: "error", code: "PHASE_CLOSED" });
  expect(outcome.state).toBe(state);
  expect(state).toEqual(snapshot);
});
