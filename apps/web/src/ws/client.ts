import {
  type ClientMessage,
  ERROR_MESSAGES,
  type ErrorCode,
  type ServerMessage,
} from "@enquete/protocol";

const ERROR_CODES: ReadonlySet<string> = new Set(Object.keys(ERROR_MESSAGES));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && ERROR_CODES.has(value);
}

function isAccusationCountdown(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  return (
    isRecord(value) &&
    typeof value.endsAt === "number" &&
    Number.isFinite(value.endsAt) &&
    typeof value.durationSeconds === "number" &&
    Number.isFinite(value.durationSeconds) &&
    value.durationSeconds > 0
  );
}

function isServerMessage(value: unknown): value is ServerMessage {
  if (!isRecord(value) || typeof value.type !== "string") {
    return false;
  }
  switch (value.type) {
    case "state":
      return (
        isRecord(value.state) &&
        typeof value.state.roomCode === "string" &&
        isAccusationCountdown(value.state.accusationCountdown)
      );
    case "private_reading":
      return (
        isRecord(value.reading) &&
        typeof value.reading.id === "string" &&
        typeof value.reading.actorId === "string" &&
        typeof value.reading.text === "string"
      );
    case "secret_revealed":
      return (
        typeof value.suspectId === "string" &&
        typeof value.secretId === "string" &&
        typeof value.factId === "string" &&
        typeof value.annotation === "string"
      );
    case "reveal":
      return (
        isRecord(value.reveal) &&
        typeof value.reveal.culpritId === "string" &&
        typeof value.reveal.resolved === "boolean" &&
        typeof value.reveal.turnsRemaining === "number" &&
        Number.isInteger(value.reveal.turnsRemaining) &&
        value.reveal.turnsRemaining >= 0 &&
        typeof value.reveal.totalTurns === "number" &&
        Number.isInteger(value.reveal.totalTurns) &&
        value.reveal.totalTurns > 0 &&
        Array.isArray(value.reveal.decisiveEvidence) &&
        value.reveal.decisiveEvidence.every(
          (evidence) =>
            isRecord(evidence) &&
            typeof evidence.id === "string" &&
            typeof evidence.role === "string" &&
            typeof evidence.suspectId === "string" &&
            typeof evidence.text === "string",
        ) &&
        Array.isArray(value.reveal.playerPaths) &&
        value.reveal.playerPaths.every(
          (path) =>
            isRecord(path) &&
            typeof path.playerId === "string" &&
            Array.isArray(path.locations) &&
            path.locations.every((locationId) => typeof locationId === "string"),
        )
      );
    case "error":
      return (
        isErrorCode(value.code) &&
        (value.message === undefined || typeof value.message === "string")
      );
    case "themes":
      return (
        Array.isArray(value.themes) &&
        value.themes.every(
          (theme) =>
            isRecord(theme) &&
            typeof theme.themeId === "string" &&
            typeof theme.title === "string" &&
            typeof theme.subtitle === "string",
        )
      );
    case "room_created":
      return typeof value.roomCode === "string" && typeof value.hostToken === "string";
    case "player_joined":
      return (
        typeof value.roomCode === "string" &&
        typeof value.playerId === "string" &&
        typeof value.playerToken === "string"
      );
    case "player_resumed":
      return typeof value.roomCode === "string" && typeof value.playerId === "string";
    case "accusation_locked":
      return typeof value.suspectId === "string" && typeof value.mobileId === "string";
    default:
      return false;
  }
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== "string") {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (isServerMessage(parsed)) {
    return parsed;
  }
  return null;
}

function wsUrl(location: { readonly protocol: string; readonly host: string }): string {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}/ws`;
}

interface WsConnectionOptions {
  readonly onMessage: (message: ServerMessage) => void;
  readonly onOpen?: (() => void) | undefined;
  readonly onConnectionError?: (() => void) | undefined;
  readonly onClose?: (() => void) | undefined;
  readonly url?: string | undefined;
}

export interface WsConnection {
  readonly send: (message: ClientMessage) => void;
  readonly close: () => void;
}

export function connectWs(options: WsConnectionOptions): WsConnection {
  const socket = new WebSocket(options.url ?? wsUrl(window.location));
  let closed = false;
  let failureNotified = false;

  socket.addEventListener("open", () => {
    if (!closed) {
      options.onOpen?.();
    }
  });
  socket.addEventListener("message", (event) => {
    if (closed) {
      return;
    }
    const message = parseServerMessage(event.data);
    if (message !== null) {
      options.onMessage(message);
    }
  });
  socket.addEventListener("error", () => {
    if (closed || failureNotified) {
      return;
    }
    failureNotified = true;
    options.onConnectionError?.();
  });
  socket.addEventListener("close", () => {
    if (closed || failureNotified) {
      return;
    }
    failureNotified = true;
    options.onClose?.();
  });

  return {
    send(message) {
      if (!closed && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    },
    close() {
      closed = true;
      socket.close();
    },
  };
}
