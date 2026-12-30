import { getTheme, themes } from "@enquete/content";
import {
  generateInvestigation,
  type Investigation,
  NO_VALID_INVESTIGATION_MESSAGE,
  NoValidInvestigationError,
  type ThemePack,
} from "@enquete/engine";
import type { ThemeSummary } from "@enquete/protocol";
import type { RoomPrivacyState } from "../privacy/filter";
import { generateHostToken, generatePlayerToken, generateRoomCode, generateSeed } from "./session";

export const ROOM_CODE_MAX_ATTEMPTS = 100;
export const MAX_PLAYERS = 4;
export const ROOM_NOT_FOUND_MESSAGE = "Partie introuvable — vérifie le code";
export const INVALID_HOST_TOKEN_MESSAGE = "Jeton de session hôte invalide";
export const INVALID_PLAYER_TOKEN_MESSAGE = "Jeton de session joueur invalide";
export const NOT_HOST_MESSAGE = "Seul l'hôte peut lancer l'enquête.";
export const NOT_ENOUGH_PLAYERS_MESSAGE =
  "Il faut au moins 2 joueurs connectés pour lancer l'enquête.";
export const ROOM_FULL_MESSAGE = "La partie est complète (4 joueurs maximum).";
export const PHASE_CLOSED_MESSAGE = "La partie a déjà démarré.";

export interface PlayerSeat {
  readonly playerId: string;
  readonly playerToken: string;
  readonly connected: boolean;
  readonly locationId: string;
}

export interface Room extends RoomPrivacyState {
  readonly hostToken: string;
  readonly players: readonly PlayerSeat[];
}

export interface RoomManagerOptions {
  readonly codeGenerator?: () => string;
  readonly hostTokenGenerator?: () => string;
  readonly playerTokenGenerator?: () => string;
  readonly seedGenerator?: () => string;
  readonly generate?: (seed: string, pack: ThemePack) => Investigation;
}

export type CreateRoomResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "UNKNOWN_THEME" | "NO_VALID_INVESTIGATION" | "ROOM_CODE_EXHAUSTED";
      readonly message: string;
    };

export type ResumeHostResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "INVALID_HOST_TOKEN";
      readonly message: string;
    };

export type JoinRoomResult =
  | { readonly ok: true; readonly room: Room; readonly player: PlayerSeat }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "PHASE_CLOSED" | "ROOM_FULL";
      readonly message: string;
    };

export type ResumePlayerResult =
  | { readonly ok: true; readonly room: Room; readonly player: PlayerSeat }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "INVALID_PLAYER_TOKEN";
      readonly message: string;
    };

export type StartGameResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "NOT_HOST" | "PHASE_CLOSED" | "NOT_ENOUGH_PLAYERS";
      readonly message: string;
    };

function countConnected(players: readonly PlayerSeat[]): number {
  return players.filter((player) => player.connected).length;
}

export function listThemeSummaries(): ThemeSummary[] {
  return themes.map((theme) => ({
    themeId: theme.themeId,
    title: theme.title,
    subtitle: theme.subtitle,
  }));
}

export function normalizeRoomCode(roomCode: string): string {
  return roomCode.trim().toUpperCase();
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly codeGenerator: () => string;
  private readonly hostTokenGenerator: () => string;
  private readonly playerTokenGenerator: () => string;
  private readonly seedGenerator: () => string;
  private readonly generate: (seed: string, pack: ThemePack) => Investigation;

  constructor(options: RoomManagerOptions = {}) {
    this.codeGenerator = options.codeGenerator ?? generateRoomCode;
    this.hostTokenGenerator = options.hostTokenGenerator ?? generateHostToken;
    this.playerTokenGenerator = options.playerTokenGenerator ?? generatePlayerToken;
    this.seedGenerator = options.seedGenerator ?? generateSeed;
    this.generate = options.generate ?? generateInvestigation;
  }

  listThemeSummaries(): ThemeSummary[] {
    return listThemeSummaries();
  }

  createRoom(input: { readonly themeId: string; readonly seed?: string }): CreateRoomResult {
    let pack: ThemePack;
    try {
      pack = getTheme(input.themeId);
    } catch (error) {
      if (error instanceof Error) {
        return { ok: false, code: "UNKNOWN_THEME", message: error.message };
      }
      throw error;
    }

    const seed = input.seed === undefined || input.seed === "" ? this.seedGenerator() : input.seed;
    let investigation: Investigation;
    try {
      investigation = this.generate(seed, pack);
    } catch (error) {
      if (error instanceof NoValidInvestigationError) {
        return {
          ok: false,
          code: "NO_VALID_INVESTIGATION",
          message: NO_VALID_INVESTIGATION_MESSAGE,
        };
      }
      throw error;
    }

    let roomCode: string | null = null;
    for (let attempt = 0; attempt < ROOM_CODE_MAX_ATTEMPTS; attempt += 1) {
      const candidate = normalizeRoomCode(this.codeGenerator());
      if (candidate !== "" && !this.rooms.has(candidate)) {
        roomCode = candidate;
        break;
      }
    }
    if (roomCode === null) {
      return {
        ok: false,
        code: "ROOM_CODE_EXHAUSTED",
        message: "Impossible de générer un code de partie unique, réessayez",
      };
    }

    const room: Room = {
      roomCode,
      phase: "lobby",
      investigation,
      readings: [],
      journal: [],
      frise: [],
      notebook: [],
      connectedPlayers: 0,
      hostToken: this.hostTokenGenerator(),
      players: [],
    };
    this.rooms.set(roomCode, room);
    return { ok: true, room };
  }

  getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(normalizeRoomCode(roomCode));
  }

  resumeHost(input: { readonly roomCode: string; readonly hostToken: string }): ResumeHostResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (input.hostToken === "" || room.hostToken !== input.hostToken) {
      return { ok: false, code: "INVALID_HOST_TOKEN", message: INVALID_HOST_TOKEN_MESSAGE };
    }
    return { ok: true, room };
  }

  resumePlayer(input: {
    readonly roomCode: string;
    readonly playerToken: string;
  }): ResumePlayerResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    const seat =
      input.playerToken === ""
        ? undefined
        : room.players.find((player) => player.playerToken === input.playerToken);
    if (seat === undefined) {
      return { ok: false, code: "INVALID_PLAYER_TOKEN", message: INVALID_PLAYER_TOKEN_MESSAGE };
    }
    const player: PlayerSeat = { ...seat, connected: true };
    const players: readonly PlayerSeat[] = room.players.map((existing) =>
      existing.playerId === player.playerId ? player : existing,
    );
    const updated: Room = {
      ...room,
      players,
      connectedPlayers: countConnected(players),
    };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated, player };
  }

  joinRoom(input: { readonly roomCode: string }): JoinRoomResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (room.phase !== "lobby") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    if (room.players.length >= MAX_PLAYERS) {
      return { ok: false, code: "ROOM_FULL", message: ROOM_FULL_MESSAGE };
    }
    const player: PlayerSeat = {
      playerId: `player-${room.players.length + 1}`,
      playerToken: this.playerTokenGenerator(),
      connected: true,
      locationId: room.investigation.startLocationId,
    };
    const players: readonly PlayerSeat[] = [...room.players, player];
    const updated: Room = {
      ...room,
      players,
      connectedPlayers: countConnected(players),
    };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated, player };
  }

  disconnectPlayer(input: {
    readonly roomCode: string;
    readonly playerId: string;
  }): Room | undefined {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return undefined;
    }
    const index = room.players.findIndex((player) => player.playerId === input.playerId);
    if (index === -1) {
      return undefined;
    }
    const players: readonly PlayerSeat[] = room.players.map((player, playerIndex) =>
      playerIndex === index ? { ...player, connected: false } : player,
    );
    const updated: Room = {
      ...room,
      players,
      connectedPlayers: countConnected(players),
    };
    this.rooms.set(updated.roomCode, updated);
    return updated;
  }

  startGame(input: { readonly roomCode: string; readonly hostToken: string }): StartGameResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (input.hostToken === "" || room.hostToken !== input.hostToken) {
      return { ok: false, code: "NOT_HOST", message: NOT_HOST_MESSAGE };
    }
    if (room.phase !== "lobby") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    if (room.connectedPlayers < 2) {
      return { ok: false, code: "NOT_ENOUGH_PLAYERS", message: NOT_ENOUGH_PLAYERS_MESSAGE };
    }
    const updated: Room = {
      ...room,
      phase: "investigation",
    };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated };
  }
}
