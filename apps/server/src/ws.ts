import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ClientMessage,
  ERROR_MESSAGES,
  type ErrorMessage,
  type Viewer,
} from "@enquete/protocol";
import { Elysia } from "elysia";
import { filterOutboundMessages, publicStateFor } from "./privacy/filter";
import { RoomManager } from "./rooms/manager";
import { handleClientMessage, parseClientMessage } from "./rooms/messages";

const DEFAULT_WEB_DIST_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));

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
  message: ERROR_MESSAGES.INVALID_MESSAGE,
};

const TEXT_HEADERS = { "content-type": "text/plain; charset=utf-8" } as const;

function textResponse(status: number, text: string): Response {
  return new Response(text, { status, headers: TEXT_HEADERS });
}

function resolveInside(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\u0000")) {
    return null;
  }
  const candidate = resolve(root, decoded.replace(/^\/+/, ""));
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    return null;
  }
  return candidate;
}

function hasFileExtension(pathname: string): boolean {
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return lastSegment.includes(".");
}

async function serveWeb(request: Request, webDistDir: string): Promise<Response> {
  const root = resolve(webDistDir);
  const { pathname } = new URL(request.url);
  const candidate = resolveInside(root, pathname === "/" ? "/index.html" : pathname);
  const indexPath = resolve(root, "index.html");

  if (candidate !== null && candidate !== indexPath) {
    const file = Bun.file(candidate);
    if (await file.exists()) {
      return new Response(file);
    }
  }

  if (!hasFileExtension(pathname) || pathname === "/") {
    const indexFile = Bun.file(indexPath);
    if (await indexFile.exists()) {
      return new Response(indexFile);
    }
    return textResponse(
      503,
      "Interface web non disponible : lancez `bun run build` pour construire apps/web/dist.",
    );
  }

  return textResponse(404, "Ressource introuvable");
}

interface SocketLike {
  readonly id: string;
  readonly send: (data: string) => void;
}

interface SocketBinding {
  readonly roomCode: string;
  readonly viewer: Viewer;
  readonly ws: SocketLike;
}

interface CreateAppOptions {
  readonly manager?: RoomManager;
  readonly webDistDir?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const manager = options.manager ?? new RoomManager();
  const webDistDir = options.webDistDir ?? DEFAULT_WEB_DIST_DIR;
  const bindings = new Map<string, SocketBinding>();

  const broadcastState = (roomCode: string, exceptSocketId?: string): void => {
    const room = manager.getRoom(roomCode);
    if (room === undefined) {
      return;
    }
    for (const [socketId, binding] of bindings) {
      if (binding.roomCode !== roomCode || socketId === exceptSocketId) {
        continue;
      }
      binding.ws.send(
        JSON.stringify({ type: "state", state: publicStateFor(room, binding.viewer) }),
      );
    }
  };

  const broadcastRoomUpdate = (roomCode: string, exceptSocketId?: string): void => {
    const room = manager.getRoom(roomCode);
    if (room === undefined) {
      return;
    }
    for (const [socketId, binding] of bindings) {
      if (binding.roomCode !== roomCode || socketId === exceptSocketId) {
        continue;
      }
      for (const message of filterOutboundMessages(room, binding.viewer)) {
        if (message.type === "private_reading") {
          continue;
        }
        binding.ws.send(JSON.stringify(message));
      }
    }
  };

  manager.setRoomUpdateListener((roomCode) => {
    broadcastRoomUpdate(roomCode);
  });

  const sendState = (ws: SocketLike, roomCode: string, viewer: Viewer): void => {
    const room = manager.getRoom(roomCode);
    if (room === undefined) {
      return;
    }
    ws.send(JSON.stringify({ type: "state", state: publicStateFor(room, viewer) }));
  };

  const bindSocket = (ws: SocketLike, roomCode: string, viewer: Viewer): boolean => {
    let cleanedPreviousPlayer = false;
    const previous = bindings.get(ws.id);
    if (previous !== undefined) {
      bindings.delete(ws.id);
      const samePlayerSeat =
        previous.viewer.role === "player" &&
        viewer.role === "player" &&
        previous.roomCode === roomCode &&
        previous.viewer.playerId === viewer.playerId;
      if (previous.viewer.role === "player" && !samePlayerSeat) {
        cleanedPreviousPlayer = true;
        manager.disconnectPlayer({
          roomCode: previous.roomCode,
          playerId: previous.viewer.playerId,
        });
        broadcastState(previous.roomCode);
      }
    }
    if (viewer.role === "player") {
      for (const [socketId, binding] of bindings) {
        if (
          socketId !== ws.id &&
          binding.roomCode === roomCode &&
          binding.viewer.role === "player" &&
          binding.viewer.playerId === viewer.playerId
        ) {
          // Le nouveau socket porte le siège repris : l'ancien socket est simplement
          // débranché pour que sa fermeture n'entraîne pas la déconnexion du siège.
          bindings.delete(socketId);
        }
      }
    } else {
      for (const [socketId, binding] of bindings) {
        if (socketId !== ws.id && binding.roomCode === roomCode && binding.viewer.role === "host") {
          bindings.delete(socketId);
        }
      }
    }
    bindings.set(ws.id, { roomCode, viewer, ws });
    return cleanedPreviousPlayer;
  };

  return new Elysia()
    .get("/health", () => ({ status: "ok" }))
    .ws("/ws", {
      message(ws, rawMessage) {
        const message = parseRawMessage(rawMessage);
        if (message === null) {
          ws.send(JSON.stringify(INVALID_MESSAGE));
          return;
        }
        const binding = bindings.get(ws.id);
        const context =
          binding === undefined
            ? undefined
            : { roomCode: binding.roomCode, viewer: binding.viewer };
        const outbound = handleClientMessage(manager, message, context);
        for (const outgoing of outbound) {
          ws.send(JSON.stringify(outgoing));
        }

        const created = outbound.find((outgoing) => outgoing.type === "room_created");
        if (created?.type === "room_created") {
          bindSocket(ws, created.roomCode, { role: "host" });
          return;
        }

        const joined = outbound.find((outgoing) => outgoing.type === "player_joined");
        if (joined?.type === "player_joined") {
          const cleanedPreviousPlayer = bindSocket(ws, joined.roomCode, {
            role: "player",
            playerId: joined.playerId,
          });
          broadcastState(joined.roomCode, ws.id);
          if (cleanedPreviousPlayer) {
            sendState(ws, joined.roomCode, { role: "player", playerId: joined.playerId });
          }
          return;
        }

        const resumed = outbound.find((outgoing) => outgoing.type === "player_resumed");
        if (resumed?.type === "player_resumed") {
          const cleanedPreviousPlayer = bindSocket(ws, resumed.roomCode, {
            role: "player",
            playerId: resumed.playerId,
          });
          broadcastState(resumed.roomCode, ws.id);
          if (cleanedPreviousPlayer) {
            sendState(ws, resumed.roomCode, { role: "player", playerId: resumed.playerId });
          }
          return;
        }

        const stateMessage = outbound.find((outgoing) => outgoing.type === "state");
        if (stateMessage?.type === "state") {
          if (message.type === "resume_host") {
            bindSocket(ws, stateMessage.state.roomCode, { role: "host" });
          } else if (message.type === "start_game") {
            broadcastState(stateMessage.state.roomCode, ws.id);
          } else if (message.type === "submit" || message.type === "publish_reading") {
            broadcastRoomUpdate(stateMessage.state.roomCode, ws.id);
          } else if (message.type === "lock_accusation") {
            if (stateMessage.state.phase === "reveal") {
              broadcastRoomUpdate(stateMessage.state.roomCode, ws.id);
            } else {
              broadcastState(stateMessage.state.roomCode, ws.id);
            }
          } else if (
            message.type === "take_role_card" ||
            message.type === "drop_role_card" ||
            message.type === "propose_convocation" ||
            message.type === "respond_convocation"
          ) {
            broadcastState(stateMessage.state.roomCode, ws.id);
          }
        }
      },
      close(ws) {
        const binding = bindings.get(ws.id);
        if (binding === undefined) {
          return;
        }
        bindings.delete(ws.id);
        if (binding.viewer.role === "player") {
          manager.disconnectPlayer({
            roomCode: binding.roomCode,
            playerId: binding.viewer.playerId,
          });
          broadcastState(binding.roomCode);
        }
      },
    })
    .get("/*", ({ request }) => serveWeb(request, webDistDir));
}
