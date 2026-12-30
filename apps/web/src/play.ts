import type {
  ActionFamily,
  DropRoleCardMessage,
  JoinRoomMessage,
  PrivateReading,
  PublicState,
  PublicTurns,
  PublishReadingMessage,
  ResumePlayerMessage,
  SubmitMessage,
  TakeRoleCardMessage,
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
  readonly turns: PublicTurns;
  readonly credits: readonly {
    readonly family: ActionFamily;
    readonly creditsRemaining: number;
  }[];
}

export interface DestinationView {
  readonly id: string;
  readonly name: string;
}

export function currentPlayerLocation(
  state: PublicState,
  playerId: string | undefined,
): DestinationView | null {
  if (state.phase !== "investigation" || playerId === undefined) {
    return null;
  }
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) {
    return null;
  }
  const location = state.locations.find((candidate) => candidate.id === player.locationId);
  if (location === undefined) {
    return null;
  }
  return { id: location.id, name: location.name };
}

export function adjacentDestinations(
  state: PublicState,
  playerId: string | undefined,
): DestinationView[] {
  if (state.phase !== "investigation" || playerId === undefined) {
    return [];
  }
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) {
    return [];
  }
  const current = player.locationId;
  const neighborIds = new Set<string>();
  for (const [from, to] of state.edges) {
    if (from === to) {
      continue;
    }
    if (from === current) {
      neighborIds.add(to);
    }
    if (to === current) {
      neighborIds.add(from);
    }
  }
  neighborIds.delete(current);
  return state.locations
    .filter((location) => neighborIds.has(location.id))
    .map((location) => ({ id: location.id, name: location.name }));
}

export function buildMoveMessage(
  actionId: string,
  destinationId: string,
  publicText?: string,
): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "move",
      destinationId,
      ...(publicText === undefined ? {} : { publicText }),
    },
  };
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

export interface PhoneRoleCardView {
  readonly family: ActionFamily;
  readonly creditsRemaining: number;
  readonly holderId: string | null;
  readonly holderLabel: string;
  readonly heldByMe: boolean;
}

export function buildPhoneRoleCardViews(
  state: PublicState,
  playerId: string | undefined,
): PhoneRoleCardView[] {
  const labels = new Map(state.players.map((player) => [player.id, player.label]));
  return state.roleCards.map((card) => {
    const holderId = card.holderId;
    const heldByMe = playerId !== undefined && holderId === playerId;
    const holderLabel =
      holderId === null ? "En réserve" : heldByMe ? "Toi" : (labels.get(holderId) ?? holderId);
    return {
      family: card.family,
      creditsRemaining: card.creditsRemaining,
      holderId,
      holderLabel,
      heldByMe,
    };
  });
}

export function buildTakeRoleCardMessage(family: ActionFamily): TakeRoleCardMessage {
  return { type: "take_role_card", family };
}

export function buildDropRoleCardMessage(family: ActionFamily): DropRoleCardMessage {
  return { type: "drop_role_card", family };
}

export function buildPublishReadingMessage(readingId: string): PublishReadingMessage {
  return { type: "publish_reading", readingId };
}

export function isReadingPublished(state: PublicState, readingId: string): boolean {
  return state.journal.some((fact) => fact.readingId === readingId);
}
