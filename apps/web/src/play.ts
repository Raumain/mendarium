import type { JoinRoomMessage, ResumePlayerMessage } from "@enquete/protocol";
import { normalizeRoomCode, type PlayerSession } from "./session";

export function buildJoinRoomMessage(code: string): JoinRoomMessage {
  return { type: "join_room", roomCode: normalizeRoomCode(code) };
}

export function buildResumePlayerMessage(session: PlayerSession): ResumePlayerMessage {
  return {
    type: "resume_player",
    roomCode: normalizeRoomCode(session.roomCode),
    playerToken: session.playerToken,
  };
}

export function canSubmitJoinCode(code: string, connected: boolean, joining: boolean): boolean {
  return connected && !joining && normalizeRoomCode(code) !== "";
}
