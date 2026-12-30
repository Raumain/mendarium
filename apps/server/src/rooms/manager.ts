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
import { generateHostToken, generateRoomCode, generateSeed } from "./session";

export const ROOM_CODE_MAX_ATTEMPTS = 100;
export const ROOM_NOT_FOUND_MESSAGE = "Partie introuvable — vérifie le code";
export const INVALID_HOST_TOKEN_MESSAGE = "Jeton de session hôte invalide";

export interface Room extends RoomPrivacyState {
  readonly hostToken: string;
}

export interface RoomManagerOptions {
  readonly codeGenerator?: () => string;
  readonly hostTokenGenerator?: () => string;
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
  private readonly seedGenerator: () => string;
  private readonly generate: (seed: string, pack: ThemePack) => Investigation;

  constructor(options: RoomManagerOptions = {}) {
    this.codeGenerator = options.codeGenerator ?? generateRoomCode;
    this.hostTokenGenerator = options.hostTokenGenerator ?? generateHostToken;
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
      hostToken: this.hostTokenGenerator(),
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
}
