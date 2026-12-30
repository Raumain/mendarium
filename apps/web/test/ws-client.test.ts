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
