import type { PublicState, StartGameMessage } from "@enquete/protocol";

export const MIN_CONNECTED_PLAYERS = 2;

export function canStartGame(state: Pick<PublicState, "phase" | "connectedPlayers">): boolean {
  return state.phase === "lobby" && state.connectedPlayers >= MIN_CONNECTED_PLAYERS;
}

export function buildStartGameMessage(roomCode: string, hostToken: string): StartGameMessage {
  return { type: "start_game", roomCode, hostToken };
}
