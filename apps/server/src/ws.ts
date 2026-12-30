import type { ClientMessage, ErrorMessage } from "@enquete/protocol";
import { Elysia } from "elysia";
import { RoomManager } from "./rooms/manager";
import { handleClientMessage, parseClientMessage } from "./rooms/messages";

export function parseRawMessage(raw: unknown): ClientMessage | null {
  if (typeof raw === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    return parseClientMessage(parsed);
  }
  return parseClientMessage(raw);
}

const INVALID_MESSAGE: ErrorMessage = {
  type: "error",
  code: "INVALID_MESSAGE",
  message: "Message invalide",
};

export function createApp(manager: RoomManager = new RoomManager()) {
  return new Elysia()
    .get("/health", () => ({ status: "ok" }))
    .ws("/ws", {
      message(ws, rawMessage) {
        const message = parseRawMessage(rawMessage);
        if (message === null) {
          ws.send(JSON.stringify(INVALID_MESSAGE));
          return;
        }
        for (const outbound of handleClientMessage(manager, message)) {
          ws.send(JSON.stringify(outbound));
        }
      },
    });
}
