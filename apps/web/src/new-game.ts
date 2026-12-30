import { type CreateRoomMessage, ERROR_MESSAGES, type ErrorCode } from "@enquete/protocol";

export function buildCreateRoomMessage(themeId: string, seedInput: string): CreateRoomMessage {
  const seed = seedInput.trim();
  if (seed === "") {
    return { type: "create_room", themeId };
  }
  return { type: "create_room", themeId, seed };
}

export function errorText(code: ErrorCode, message?: string | undefined): string {
  if (message !== undefined && message !== "") {
    return message;
  }
  return ERROR_MESSAGES[code];
}
