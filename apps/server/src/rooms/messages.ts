import type {
  ClientMessage,
  CreateRoomMessage,
  JoinRoomMessage,
  ListThemesMessage,
  PlayerJoinedMessage,
  PlayerResumedMessage,
  ResumeHostMessage,
  ResumePlayerMessage,
  RoomCreatedMessage,
  ServerMessage,
  StartGameMessage,
  SubmitMessage,
  ThemesMessage,
} from "@enquete/protocol";
import { filterOutboundMessages } from "../privacy/filter";
import type { RoomManager } from "./manager";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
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
      const message: SubmitMessage = { type: "submit", actionId: raw.actionId };
      return message;
    }
    default:
      return null;
  }
}

export function handleClientMessage(manager: RoomManager, message: ClientMessage): ServerMessage[] {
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
    case "submit":
      return [];
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
}
