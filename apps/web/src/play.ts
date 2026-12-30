import type {
  ActionFamily,
  JoinRoomMessage,
  PrivateReading,
  PublicState,
  ResumePlayerMessage,
} from "@enquete/protocol";
import { normalizeRoomCode, type PlayerSession } from "./session";

export function addPrivateReading(
  readings: readonly PrivateReading[],
  reading: PrivateReading,
): readonly PrivateReading[] {
  if (readings.some((existing) => existing.id === reading.id)) {
    return readings;
  }
  return [...readings, reading];
}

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

export interface PhoneResourcesView {
  readonly turns: {
    readonly total: number;
    readonly remaining: number;
  };
  readonly credits: readonly {
    readonly family: ActionFamily;
    readonly creditsRemaining: number;
  }[];
}

export function buildPhoneResourcesView(state: PublicState): PhoneResourcesView {
  return {
    turns: {
      total: state.turns.total,
      remaining: state.turns.remaining,
    },
    credits: state.roleCards.map((card) => ({
      family: card.family,
      creditsRemaining: card.creditsRemaining,
    })),
  };
}
