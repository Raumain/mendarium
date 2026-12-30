import { expect, test } from "bun:test";
import { buildStartGameMessage, canStartGame, MIN_CONNECTED_PLAYERS } from "../src/lobby";

test("canStartGame autorise le lancement en lobby dès 2 joueurs connectés", () => {
  expect(MIN_CONNECTED_PLAYERS).toBe(2);
  expect(canStartGame({ phase: "lobby", connectedPlayers: 2 })).toBe(true);
  expect(canStartGame({ phase: "lobby", connectedPlayers: 4 })).toBe(true);
  expect(canStartGame({ phase: "lobby", connectedPlayers: 1 })).toBe(false);
  expect(canStartGame({ phase: "lobby", connectedPlayers: 0 })).toBe(false);
});

test("canStartGame refuse le lancement hors lobby", () => {
  expect(canStartGame({ phase: "investigation", connectedPlayers: 2 })).toBe(false);
  expect(canStartGame({ phase: "reveal", connectedPlayers: 2 })).toBe(false);
});

test("buildStartGameMessage construit le message start_game", () => {
  expect(buildStartGameMessage("ABCDE", "host-secret")).toEqual({
    type: "start_game",
    roomCode: "ABCDE",
    hostToken: "host-secret",
  });
});
