import {
  ACTION_FAMILIES,
  type ActionFamily,
  type ClientMessage,
  type CreateRoomMessage,
  type JoinRoomMessage,
  type ListThemesMessage,
  type PlayerJoinedMessage,
  type PlayerResumedMessage,
  type ResumeHostMessage,
  type ResumePlayerMessage,
  type RoomCreatedMessage,
  type ServerMessage,
  type StartGameMessage,
  type SubmitMessage,
  type SubmittedTurn,
  type ThemesMessage,
  type Viewer,
} from "@enquete/protocol";
import type { RoundErrorCode, RoundTurn } from "../machine/round-resolution";
import { filterOutboundMessages } from "../privacy/filter";
import type { RoomManager } from "./manager";

export interface ClientContext {
  readonly roomCode: string;
  readonly viewer: Viewer;
}

const SUBMIT_ERROR_MESSAGES: Readonly<Record<"ROOM_NOT_FOUND" | RoundErrorCode, string>> = {
  ROOM_NOT_FOUND: "Partie introuvable — vérifie le code",
  PHASE_CLOSED: "La partie est close.",
  NO_TURNS_REMAINING: "Plus aucune manche disponible.",
  OUT_OF_CREDITS: "Plus aucun crédit disponible pour ce rôle.",
  ROLE_CARD_NOT_HELD: "La carte de rôle correspondante n'est pas détenue.",
  EVIDENCE_UNVERIFIABLE: "La preuve liée à cette action est invérifiable.",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isActionFamily(value: unknown): value is ActionFamily {
  return typeof value === "string" && (ACTION_FAMILIES as readonly string[]).includes(value);
}

function parseSubmittedTurn(raw: unknown): SubmittedTurn | null {
  if (!isRecord(raw) || !isString(raw.kind)) {
    return null;
  }
  switch (raw.kind) {
    case "move": {
      if (!isString(raw.publicText)) {
        return null;
      }
      const publicText = raw.publicText.trim();
      if (publicText === "") {
        return null;
      }
      return { kind: "move", publicText };
    }
    case "action": {
      if (!isActionFamily(raw.family) || !isString(raw.publicText) || !isString(raw.privateText)) {
        return null;
      }
      const publicText = raw.publicText.trim();
      const privateText = raw.privateText.trim();
      if (publicText === "" || privateText === "") {
        return null;
      }
      if (raw.evidenceId === undefined) {
        return { kind: "action", family: raw.family, publicText, privateText };
      }
      if (!isString(raw.evidenceId)) {
        return null;
      }
      return {
        kind: "action",
        family: raw.family,
        publicText,
        privateText,
        evidenceId: raw.evidenceId,
      };
    }
    default:
      return null;
  }
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw) || !isString(raw.type)) {
    return null;
  }
  switch (raw.type) {
    case "list_themes": {
      const message: ListThemesMessage = { type: "list_themes" };
      return message;
    }
    case "create_room": {
      if (!isString(raw.themeId)) {
        return null;
      }
      if (raw.seed === undefined) {
        const message: CreateRoomMessage = { type: "create_room", themeId: raw.themeId };
        return message;
      }
      if (!isString(raw.seed)) {
        return null;
      }
      const message: CreateRoomMessage = {
        type: "create_room",
        themeId: raw.themeId,
        seed: raw.seed,
      };
      return message;
    }
    case "resume_host": {
      if (!isString(raw.roomCode) || !isString(raw.hostToken)) {
        return null;
      }
      const message: ResumeHostMessage = {
        type: "resume_host",
        roomCode: raw.roomCode,
        hostToken: raw.hostToken,
      };
      return message;
    }
    case "join_room": {
      if (!isString(raw.roomCode)) {
        return null;
      }
      const message: JoinRoomMessage = { type: "join_room", roomCode: raw.roomCode };
      return message;
    }
    case "resume_player": {
      if (!isString(raw.roomCode) || !isString(raw.playerToken)) {
        return null;
      }
      const message: ResumePlayerMessage = {
        type: "resume_player",
        roomCode: raw.roomCode,
        playerToken: raw.playerToken,
      };
      return message;
    }
    case "start_game": {
      if (!isString(raw.roomCode) || !isString(raw.hostToken)) {
        return null;
      }
      const message: StartGameMessage = {
        type: "start_game",
        roomCode: raw.roomCode,
        hostToken: raw.hostToken,
      };
      return message;
    }
    case "submit": {
      if (!isString(raw.actionId)) {
        return null;
      }
      const turn = parseSubmittedTurn(raw.turn);
      if (turn === null) {
        return null;
      }
      const message: SubmitMessage = { type: "submit", actionId: raw.actionId, turn };
      return message;
    }
    default:
      return null;
  }
}

export function handleClientMessage(
  manager: RoomManager,
  message: ClientMessage,
  context?: ClientContext,
): ServerMessage[] {
  switch (message.type) {
    case "list_themes": {
      const themesMessage: ThemesMessage = {
        type: "themes",
        themes: manager.listThemeSummaries(),
      };
      return [themesMessage];
    }
    case "create_room": {
      const input: { themeId: string; seed?: string } =
        message.seed === undefined
          ? { themeId: message.themeId }
          : { themeId: message.themeId, seed: message.seed };
      const result = manager.createRoom(input);
      if (!result.ok) {
        return [{ type: "error", code: result.code, message: result.message }];
      }
      const created: RoomCreatedMessage = {
        type: "room_created",
        roomCode: result.room.roomCode,
        hostToken: result.room.hostToken,
      };
      return [created, ...filterOutboundMessages(result.room, { role: "host" })];
    }
    case "resume_host": {
      const result = manager.resumeHost({
        roomCode: message.roomCode,
        hostToken: message.hostToken,
      });
      if (!result.ok) {
        return [{ type: "error", code: result.code, message: result.message }];
      }
      return filterOutboundMessages(result.room, { role: "host" });
    }
    case "join_room": {
      const result = manager.joinRoom({ roomCode: message.roomCode });
      if (!result.ok) {
        return [{ type: "error", code: result.code, message: result.message }];
      }
      const joined: PlayerJoinedMessage = {
        type: "player_joined",
        roomCode: result.room.roomCode,
        playerId: result.player.playerId,
        playerToken: result.player.playerToken,
      };
      return [
        joined,
        ...filterOutboundMessages(result.room, {
          role: "player",
          playerId: result.player.playerId,
        }),
      ];
    }
    case "resume_player": {
      const result = manager.resumePlayer({
        roomCode: message.roomCode,
        playerToken: message.playerToken,
      });
      if (!result.ok) {
        return [{ type: "error", code: result.code, message: result.message }];
      }
      const resumed: PlayerResumedMessage = {
        type: "player_resumed",
        roomCode: result.room.roomCode,
        playerId: result.player.playerId,
      };
      return [
        resumed,
        ...filterOutboundMessages(result.room, {
          role: "player",
          playerId: result.player.playerId,
        }),
      ];
    }
    case "start_game": {
      const result = manager.startGame({
        roomCode: message.roomCode,
        hostToken: message.hostToken,
      });
      if (!result.ok) {
        return [{ type: "error", code: result.code, message: result.message }];
      }
      return filterOutboundMessages(result.room, { role: "host" });
    }
    case "submit": {
      if (context === undefined || context.viewer.role !== "player") {
        return [{ type: "error", code: "NOT_PLAYER", message: "Seul un joueur peut agir." }];
      }
      const viewer = context.viewer;
      const turn: RoundTurn =
        message.turn.kind === "action"
          ? {
              kind: "action",
              actorId: viewer.playerId,
              family: message.turn.family,
              publicText: message.turn.publicText,
              privateText: message.turn.privateText,
              ...(message.turn.evidenceId === undefined
                ? {}
                : { evidenceId: message.turn.evidenceId }),
            }
          : {
              kind: "move",
              actorId: viewer.playerId,
              publicText: message.turn.publicText,
            };
      const result = manager.submitTurn({
        roomCode: context.roomCode,
        submission: message,
        turn,
      });
      if (!result.ok) {
        if (result.message !== undefined) {
          return [result.message];
        }
        return [
          {
            type: "error",
            code: result.code,
            message: SUBMIT_ERROR_MESSAGES[result.code],
          },
        ];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
}
