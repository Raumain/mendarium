import type { ResumeHostMessage } from "@enquete/protocol";

const HOST_TOKEN_KEY = "enquete.hostToken";
const HOST_ROOM_CODE_KEY = "enquete.hostRoomCode";
const PLAYER_TOKEN_KEY = "enquete.playerToken";
const PLAYER_ROOM_CODE_KEY = "enquete.playerRoomCode";
const PLAYER_ID_KEY = "enquete.playerId";

export interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface HostSession {
  readonly roomCode: string;
  readonly hostToken: string;
}

export interface PlayerSession {
  readonly roomCode: string;
  readonly playerToken: string;
  readonly playerId?: string;
}

export type HostEntry =
  | { readonly mode: "room"; readonly roomCode: string }
  | {
      readonly mode: "new-game";
      readonly resume: { readonly roomCode: string } | null;
    };

export function normalizeRoomCode(roomCode: string): string {
  return roomCode.trim().toUpperCase();
}

export function saveHostSession(storage: Storage, session: HostSession): void {
  storage.setItem(HOST_ROOM_CODE_KEY, normalizeRoomCode(session.roomCode));
  storage.setItem(HOST_TOKEN_KEY, session.hostToken);
}

export function loadHostSession(storage: Storage): HostSession | null {
  const storedRoomCode = storage.getItem(HOST_ROOM_CODE_KEY);
  const hostToken = storage.getItem(HOST_TOKEN_KEY);
  if (storedRoomCode === null || hostToken === null) {
    return null;
  }
  const roomCode = normalizeRoomCode(storedRoomCode);
  if (roomCode === "" || hostToken === "") {
    return null;
  }
  return { roomCode, hostToken };
}

export function clearHostSession(storage: Storage): void {
  storage.removeItem(HOST_ROOM_CODE_KEY);
  storage.removeItem(HOST_TOKEN_KEY);
}

export function buildResumeHostMessage(session: HostSession): ResumeHostMessage {
  return {
    type: "resume_host",
    roomCode: normalizeRoomCode(session.roomCode),
    hostToken: session.hostToken,
  };
}

export function savePlayerSession(storage: Storage, session: PlayerSession): void {
  storage.setItem(PLAYER_ROOM_CODE_KEY, normalizeRoomCode(session.roomCode));
  storage.setItem(PLAYER_TOKEN_KEY, session.playerToken);
  if (session.playerId === undefined || session.playerId === "") {
    storage.removeItem(PLAYER_ID_KEY);
  } else {
    storage.setItem(PLAYER_ID_KEY, session.playerId);
  }
}

export function loadPlayerSession(storage: Storage): PlayerSession | null {
  const storedRoomCode = storage.getItem(PLAYER_ROOM_CODE_KEY);
  const playerToken = storage.getItem(PLAYER_TOKEN_KEY);
  if (storedRoomCode === null || playerToken === null) {
    return null;
  }
  const roomCode = normalizeRoomCode(storedRoomCode);
  if (roomCode === "" || playerToken === "") {
    return null;
  }
  const playerId = storage.getItem(PLAYER_ID_KEY);
  if (playerId === null || playerId === "") {
    return { roomCode, playerToken };
  }
  return { roomCode, playerToken, playerId };
}

export function clearPlayerSession(storage: Storage): void {
  storage.removeItem(PLAYER_ROOM_CODE_KEY);
  storage.removeItem(PLAYER_TOKEN_KEY);
  storage.removeItem(PLAYER_ID_KEY);
}

export function resolveHostEntry(input: {
  readonly urlCode?: string | undefined;
  readonly storage: Storage;
}): HostEntry {
  const requestedCode = input.urlCode === undefined ? "" : normalizeRoomCode(input.urlCode);
  if (requestedCode !== "") {
    return { mode: "room", roomCode: requestedCode };
  }
  const session = loadHostSession(input.storage);
  if (session === null) {
    return { mode: "new-game", resume: null };
  }
  return { mode: "new-game", resume: { roomCode: session.roomCode } };
}
