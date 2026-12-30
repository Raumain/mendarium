import { expect, test } from "bun:test";
import { ERROR_MESSAGES, type ErrorCode } from "@enquete/protocol";
import { parseServerMessage } from "../src/ws/client";

test("parseServerMessage accepte tous les codes d'erreur du protocole", () => {
  for (const code of Object.keys(ERROR_MESSAGES) as ErrorCode[]) {
    const raw = JSON.stringify({ type: "error", code, message: ERROR_MESSAGES[code] });
    expect(parseServerMessage(raw)).toEqual({
      type: "error",
      code,
      message: ERROR_MESSAGES[code],
    });
  }
});

test("parseServerMessage accepte WRONG_ACTION_FAMILY", () => {
  const raw = JSON.stringify({
    type: "error",
    code: "WRONG_ACTION_FAMILY",
    message: "Action non correspondante",
  });
  expect(parseServerMessage(raw)).toEqual({
    type: "error",
    code: "WRONG_ACTION_FAMILY",
    message: "Action non correspondante",
  });
});

test("parseServerMessage rejette un code d'erreur inconnu", () => {
  const raw = JSON.stringify({ type: "error", code: "NOT_A_CODE" });
  expect(parseServerMessage(raw)).toBeNull();
});

test("parseServerMessage exige un accusationCountdown valide dans un state", () => {
  const withCountdown = parseServerMessage(
    JSON.stringify({
      type: "state",
      state: { roomCode: "ABCDE", accusationCountdown: { endsAt: 61_000, durationSeconds: 60 } },
    }),
  );
  expect(withCountdown?.type).toBe("state");
  if (withCountdown?.type === "state") {
    expect(withCountdown.state.accusationCountdown).toEqual({
      endsAt: 61_000,
      durationSeconds: 60,
    });
  }

  const withNullCountdown = parseServerMessage(
    JSON.stringify({ type: "state", state: { roomCode: "ABCDE", accusationCountdown: null } }),
  );
  expect(withNullCountdown?.type).toBe("state");
  if (withNullCountdown?.type === "state") {
    expect(withNullCountdown.state.accusationCountdown).toBeNull();
  }

  expect(
    parseServerMessage(JSON.stringify({ type: "state", state: { roomCode: "ABCDE" } })),
  ).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({
        type: "state",
        state: { roomCode: "ABCDE", accusationCountdown: { endsAt: 61_000, durationSeconds: 0 } },
      }),
    ),
  ).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({
        type: "state",
        state: { roomCode: "ABCDE", accusationCountdown: { endsAt: "61", durationSeconds: 60 } },
      }),
    ),
  ).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({ type: "state", state: { roomCode: "ABCDE", accusationCountdown: "soon" } }),
    ),
  ).toBeNull();
});

test("parseServerMessage accepte accusation_locked et rejette les champs manquants", () => {
  expect(
    parseServerMessage(
      JSON.stringify({ type: "accusation_locked", suspectId: "suspect-1", mobileId: "mobile-1" }),
    ),
  ).toEqual({ type: "accusation_locked", suspectId: "suspect-1", mobileId: "mobile-1" });
  expect(
    parseServerMessage(JSON.stringify({ type: "accusation_locked", suspectId: "suspect-1" })),
  ).toBeNull();
  expect(
    parseServerMessage(
      JSON.stringify({ type: "accusation_locked", suspectId: "suspect-1", mobileId: 2 }),
    ),
  ).toBeNull();
});
