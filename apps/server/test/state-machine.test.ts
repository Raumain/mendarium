import { expect, test } from "bun:test";
import type { SubmitMessage } from "@enquete/protocol";
import {
  applySubmission,
  type SubmissionOutcome,
  type SubmissionState,
  submissionKey,
} from "../src/machine/state-machine";

const SUBMISSION: SubmitMessage = {
  type: "submit",
  actionId: "action-1",
  turn: { kind: "move", publicText: "Alice se déplace." },
};

type MarkerState = SubmissionState & { readonly marker: string };

test("en phase reveal, applySubmission refuse la soumission sans appeler apply", () => {
  const state: MarkerState = Object.freeze({
    phase: "reveal",
    marker: "unchanged",
    processedActionIds: [],
  });
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, "alice", (current) => {
    applyCalls += 1;
    return { ok: true, state: current };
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
    const state: MarkerState = {
      phase,
      marker: "initial",
      processedActionIds: [],
    };
    let applyCalls = 0;

    const outcome = applySubmission(state, SUBMISSION, "alice", (current, submission) => {
      applyCalls += 1;
      expect(current).toBe(state);
      expect(submission).toBe(SUBMISSION);
      return { ok: true, state: { ...current, marker: "updated" } };
    });

    expect(applyCalls).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      throw new Error("une soumission hors phase reveal doit être acceptée");
    }
    expect(outcome.state).toEqual({
      phase,
      marker: "updated",
      processedActionIds: [submissionKey("alice", "action-1")],
    });
  });
}

test("une première soumission engage l'action et enregistre son actionId scopé", () => {
  const state: MarkerState = {
    phase: "investigation",
    marker: "initial",
    processedActionIds: [],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, "alice", (current) => {
    applyCalls += 1;
    expect(current).toBe(state);
    return { ok: true, state: { ...current, marker: "updated" } };
  });

  expect(applyCalls).toBe(1);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("une première soumission en investigation doit être acceptée");
  }
  expect(outcome.state).toEqual({
    phase: "investigation",
    marker: "updated",
    processedActionIds: [submissionKey("alice", "action-1")],
  });
  expect(state).toEqual(snapshot);
});

test("le rejeu d'un actionId déjà traité est idempotent et n'appelle pas apply", () => {
  const state: SubmissionState = {
    phase: "investigation",
    processedActionIds: [submissionKey("alice", "action-1")],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, "alice", (current) => {
    applyCalls += 1;
    return { ok: true, state: current };
  });

  expect(applyCalls).toBe(0);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("le rejeu d'un actionId déjà traité doit être accepté sans effet");
  }
  expect(outcome.state).toBe(state);
  expect(outcome.state.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
  expect(state).toEqual(snapshot);
});

test("deux actionId différents appellent apply deux fois et sont tous enregistrés", () => {
  const state: SubmissionState & { readonly log: readonly string[] } = {
    phase: "investigation",
    processedActionIds: [],
    log: [],
  };
  const secondSubmission: SubmitMessage = {
    type: "submit",
    actionId: "action-2",
    turn: { kind: "move", publicText: "Bob se déplace." },
  };
  let applyCalls = 0;

  const apply = (
    current: typeof state,
    submission: SubmitMessage,
  ): SubmissionOutcome<typeof state> => {
    applyCalls += 1;
    return { ok: true, state: { ...current, log: [...current.log, submission.actionId] } };
  };

  const firstOutcome = applySubmission(state, SUBMISSION, "alice", apply);
  if (!firstOutcome.ok) {
    throw new Error("la première soumission doit être acceptée");
  }
  const secondOutcome = applySubmission(firstOutcome.state, secondSubmission, "alice", apply);
  if (!secondOutcome.ok) {
    throw new Error("la seconde soumission doit être acceptée");
  }

  expect(applyCalls).toBe(2);
  expect(secondOutcome.state.processedActionIds).toEqual([
    submissionKey("alice", "action-1"),
    submissionKey("alice", "action-2"),
  ]);
  expect(secondOutcome.state.log).toEqual(["action-1", "action-2"]);
});

test("le rejeu d'un actionId déjà traité en phase reveal est refusé sans mutation", () => {
  const state: SubmissionState = {
    phase: "reveal",
    processedActionIds: [submissionKey("alice", "action-1")],
  };
  const snapshot = structuredClone(state);
  let applyCalls = 0;

  const outcome = applySubmission(state, SUBMISSION, "alice", (current) => {
    applyCalls += 1;
    return { ok: true, state: current };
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

test("un refus métier n'est pas enregistré et la même actionId est réessayable", () => {
  const state: SubmissionState = {
    phase: "investigation",
    processedActionIds: [],
  };
  const snapshot = structuredClone(state);

  const refused = applySubmission(
    state,
    SUBMISSION,
    "alice",
    (current): SubmissionOutcome<SubmissionState, "ROLE_CARD_NOT_HELD"> => ({
      ok: false,
      code: "ROLE_CARD_NOT_HELD",
      state: current,
    }),
  );

  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("le refus métier doit être propagé");
  }
  expect(refused.code).toBe("ROLE_CARD_NOT_HELD");
  expect(refused.state).toBe(state);
  expect(refused.state.processedActionIds).toEqual([]);
  expect(state).toEqual(snapshot);

  let applyCalls = 0;
  const accepted = applySubmission(refused.state, SUBMISSION, "alice", (current) => {
    applyCalls += 1;
    return { ok: true, state: current };
  });

  expect(applyCalls).toBe(1);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("la même actionId réessayée après correction doit être acceptée");
  }
  expect(accepted.state.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
});

test("deux acteurs avec le même actionId sont deux soumissions distinctes", () => {
  const state: SubmissionState & { readonly actors: readonly string[] } = {
    phase: "investigation",
    processedActionIds: [],
    actors: [],
  };
  let applyCalls = 0;

  const apply = (actorId: string, current: typeof state): SubmissionOutcome<typeof state> => {
    applyCalls += 1;
    return { ok: true, state: { ...current, actors: [...current.actors, actorId] } };
  };

  const aliceOutcome = applySubmission(state, SUBMISSION, "alice", (current) =>
    apply("alice", current),
  );
  if (!aliceOutcome.ok) {
    throw new Error("la soumission d'Alice doit être acceptée");
  }
  const bobOutcome = applySubmission(aliceOutcome.state, SUBMISSION, "bob", (current) =>
    apply("bob", current),
  );
  if (!bobOutcome.ok) {
    throw new Error("la soumission de Bob doit être acceptée");
  }

  expect(applyCalls).toBe(2);
  expect(bobOutcome.state.actors).toEqual(["alice", "bob"]);
  expect(bobOutcome.state.processedActionIds).toEqual([
    submissionKey("alice", "action-1"),
    submissionKey("bob", "action-1"),
  ]);

  let replayCalls = 0;
  const aliceReplay = applySubmission(bobOutcome.state, SUBMISSION, "alice", (current) => {
    replayCalls += 1;
    return { ok: true, state: current };
  });
  expect(replayCalls).toBe(0);
  expect(aliceReplay.ok).toBe(true);
  if (!aliceReplay.ok) {
    throw new Error("le rejeu d'Alice doit être idempotent");
  }
  expect(aliceReplay.state).toBe(bobOutcome.state);
});
