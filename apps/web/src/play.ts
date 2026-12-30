import type { JoinRoomMessage, ResumePlayerMessage } from "@enquete/protocol";
import type { PlayerSession } from "./session";

export function normalizePlayCode(code: string): string {
  return code.trim().toUpperCase();
}

export function buildJoinRoomMessage(code: string): JoinRoomMessage {
  return { type: "join_room", roomCode: normalizePlayCode(code) };
}

export function buildResumePlayerMessage(session: PlayerSession): ResumePlayerMessage {
  return {
    type: "resume_player",
    roomCode: normalizePlayCode(session.roomCode),
    playerToken: session.playerToken,
  };
}
