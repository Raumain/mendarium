import {
  ACTION_FAMILIES,
  type ActionFamily,
  type ClientMessage,
  type CreateRoomMessage,
  type DropRoleCardMessage,
  ERROR_MESSAGES,
  type ErrorCode,
  type ErrorMessage,
  type JoinRoomMessage,
  type ListThemesMessage,
  type LockAccusationMessage,
  type PlayerJoinedMessage,
  type PlayerResumedMessage,
  type ProposeConvocationMessage,
  type PublishReadingMessage,
  QUESTION_FAMILIES,
  type QuestionFamily,
  type RespondConvocationMessage,
  type ResumeHostMessage,
  type ResumePlayerMessage,
  type RoomCreatedMessage,
  type ServerMessage,
  type StartGameMessage,
  type SubmitMessage,
  type SubmittedActionTarget,
  type SubmittedTurn,
  type TakeRoleCardMessage,
  type ThemesMessage,
  type Viewer,
} from "@enquete/protocol";
import type { RoundTurn } from "../machine/round-resolution";
import { filterOutboundMessages } from "../privacy/filter";
import type { RoomManager } from "./manager";

export interface ClientContext {
  readonly roomCode: string;
  readonly viewer: Viewer;
}

const MAX_TURN_TEXT_LENGTH = 240;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function normalizeTurnText(value: string): string | null {
  if (hasControlCharacter(value)) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_TURN_TEXT_LENGTH) {
    return null;
  }
  return trimmed;
}

function errorWithText(code: ErrorCode, message?: string): ErrorMessage {
  return {
    type: "error",
    code,
    message: message !== undefined && message !== "" ? message : ERROR_MESSAGES[code],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isActionFamily(value: unknown): value is ActionFamily {
  return typeof value === "string" && (ACTION_FAMILIES as readonly string[]).includes(value);
}

function isQuestionFamily(value: unknown): value is QuestionFamily {
  return typeof value === "string" && (QUESTION_FAMILIES as readonly string[]).includes(value);
}

function parseActionTarget(raw: unknown): SubmittedActionTarget | null {
  if (!isRecord(raw) || !isString(raw.type)) {
    return null;
  }
  switch (raw.type) {
    case "poi": {
      if (!isString(raw.poiId)) {
        return null;
      }
      const poiId = raw.poiId.trim();
      return poiId === "" ? null : { type: "poi", poiId };
    }
    case "suspect": {
      if (!isString(raw.suspectId) || !isQuestionFamily(raw.question)) {
        return null;
      }
      const suspectId = raw.suspectId.trim();
      if (suspectId === "") {
        return null;
      }
      if (raw.question === "parlez_moi_de_x" && raw.aboutSuspectId === undefined) {
        return null;
      }
      let aboutSuspectId: string | undefined;
      if (raw.aboutSuspectId !== undefined) {
        if (raw.question !== "qui_avez_vous_vu" && raw.question !== "parlez_moi_de_x") {
          return null;
        }
        if (!isString(raw.aboutSuspectId)) {
          return null;
        }
        const trimmed = raw.aboutSuspectId.trim();
        if (trimmed === "") {
          return null;
        }
        aboutSuspectId = trimmed;
      }
      return {
        type: "suspect",
        suspectId,
        question: raw.question,
        ...(aboutSuspectId === undefined ? {} : { aboutSuspectId }),
      };
    }
    case "analysis": {
      if (!isString(raw.itemId)) {
        return null;
      }
      const itemId = raw.itemId.trim();
      return itemId === "" ? null : { type: "analysis", itemId };
    }
    default:
      return null;
  }
}

function parseSubmittedTurn(raw: unknown): SubmittedTurn | null {
  if (!isRecord(raw) || !isString(raw.kind)) {
    return null;
  }
  switch (raw.kind) {
    case "move": {
      if (!isString(raw.destinationId)) {
        return null;
      }
      const destinationId = raw.destinationId.trim();
      if (destinationId === "") {
        return null;
      }
      if (raw.publicText === undefined) {
        return { kind: "move", destinationId };
      }
      if (!isString(raw.publicText)) {
        return null;
      }
      const publicText = normalizeTurnText(raw.publicText);
      if (publicText === null) {
        return null;
      }
      return { kind: "move", destinationId, publicText };
    }
    case "pass": {
      return { kind: "pass" };
    }
    case "action": {
      if (!isActionFamily(raw.family) || !isString(raw.publicText) || !isString(raw.privateText)) {
        return null;
      }
      const publicText = normalizeTurnText(raw.publicText);
      const privateText = normalizeTurnText(raw.privateText);
      if (publicText === null || privateText === null) {
        return null;
      }
      let target: SubmittedActionTarget | undefined;
      if (raw.target !== undefined) {
        const parsedTarget = parseActionTarget(raw.target);
        if (parsedTarget === null) {
          return null;
        }
        target = parsedTarget;
      }
      let evidenceId: string | undefined;
      if (raw.evidenceId !== undefined) {
        if (!isString(raw.evidenceId)) {
          return null;
        }
        const trimmedEvidenceId = raw.evidenceId.trim();
        if (trimmedEvidenceId === "") {
          return null;
        }
        evidenceId = trimmedEvidenceId;
      }
      if (target === undefined && evidenceId === undefined) {
        return null;
      }
      return {
        kind: "action",
        family: raw.family,
        ...(target === undefined ? {} : { target }),
        publicText,
        privateText,
        ...(evidenceId === undefined ? {} : { evidenceId }),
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
    case "take_role_card": {
      if (!isActionFamily(raw.family)) {
        return null;
      }
      const message: TakeRoleCardMessage = { type: "take_role_card", family: raw.family };
      return message;
    }
    case "drop_role_card": {
      if (!isActionFamily(raw.family)) {
        return null;
      }
      const message: DropRoleCardMessage = { type: "drop_role_card", family: raw.family };
      return message;
    }
    case "publish_reading": {
      if (!isString(raw.readingId)) {
        return null;
      }
      const readingId = raw.readingId.trim();
      if (readingId === "") {
        return null;
      }
      const message: PublishReadingMessage = { type: "publish_reading", readingId };
      return message;
    }
    case "propose_convocation": {
      const message: ProposeConvocationMessage = { type: "propose_convocation" };
      return message;
    }
    case "respond_convocation": {
      if (raw.response !== "accept" && raw.response !== "refuse") {
        return null;
      }
      const message: RespondConvocationMessage = {
        type: "respond_convocation",
        response: raw.response,
      };
      return message;
    }
    case "lock_accusation": {
      if (!isString(raw.suspectId) || !isString(raw.mobileId)) {
        return null;
      }
      const suspectId = raw.suspectId.trim();
      const mobileId = raw.mobileId.trim();
      if (suspectId === "" || mobileId === "") {
        return null;
      }
      const message: LockAccusationMessage = {
        type: "lock_accusation",
        suspectId,
        mobileId,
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
        return [errorWithText(result.code, result.message)];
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
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, { role: "host" });
    }
    case "join_room": {
      const result = manager.joinRoom({ roomCode: message.roomCode });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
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
        return [errorWithText(result.code, result.message)];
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
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, { role: "host" });
    }
    case "take_role_card": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.takeRoleCard({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
        family: message.family,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "drop_role_card": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.dropRoleCard({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
        family: message.family,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "publish_reading": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.publishReading({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
        readingId: message.readingId,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "propose_convocation": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.proposeConvocation({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "respond_convocation": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.respondConvocation({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
        response: message.response,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "lock_accusation": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const result = manager.lockAccusation({
        roomCode: context.roomCode,
        playerId: viewer.playerId,
        suspectId: message.suspectId,
        mobileId: message.mobileId,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    case "submit": {
      if (context === undefined || context.viewer.role !== "player") {
        return [errorWithText("NOT_PLAYER")];
      }
      const viewer = context.viewer;
      const turn: RoundTurn =
        message.turn.kind === "action"
          ? {
              kind: "action",
              actorId: viewer.playerId,
              family: message.turn.family,
              ...(message.turn.target === undefined ? {} : { target: message.turn.target }),
              publicText: message.turn.publicText,
              privateText: message.turn.privateText,
              ...(message.turn.evidenceId === undefined
                ? {}
                : { evidenceId: message.turn.evidenceId }),
            }
          : message.turn.kind === "move"
            ? {
                kind: "move",
                actorId: viewer.playerId,
                destinationId: message.turn.destinationId,
                ...(message.turn.publicText === undefined
                  ? {}
                  : { publicText: message.turn.publicText }),
              }
            : { kind: "pass", actorId: viewer.playerId };
      const result = manager.submitTurn({
        roomCode: context.roomCode,
        actionId: message.actionId,
        turn,
      });
      if (!result.ok) {
        return [errorWithText(result.code, result.message?.message)];
      }
      return filterOutboundMessages(result.room, viewer);
    }
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
}
