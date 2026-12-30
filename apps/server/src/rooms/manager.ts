import { getTheme, themes } from "@enquete/content";
import {
  generateInvestigation,
  type Investigation,
  NoValidInvestigationError,
  type ThemePack,
  TOTAL_TURNS,
} from "@enquete/engine";
import {
  ACCUSATION_COUNTDOWN_SECONDS,
  type AccusationCountdown,
  type ActionFamily,
  type ConvocationResponse,
  ERROR_MESSAGES,
  type ErrorMessage,
  type PublicConvocation,
  type PublicFact,
  type PublicFriseEntry,
  type ThemeSummary,
} from "@enquete/protocol";
import {
  type ConvocationResult,
  proposeConvocation,
  respondConvocation,
} from "../machine/convocation";
import {
  type AccusationLock,
  type AccusationRecord,
  buildAccusationRecords,
  isAccusationCorrect,
  type RoundErrorCode,
  type RoundState,
  type RoundTurn,
  submitRoundTurn,
} from "../machine/round-resolution";
import {
  type DropRoleCardResult,
  dropRoleCard as dropRoleCardHolders,
  emptyRoleCards,
  type RoleCardHolders,
  takeRoleCard as takeRoleCardHolders,
} from "../machine/turn-budget";
import type { RoomPrivacyState } from "../privacy/filter";
import { generateHostToken, generatePlayerToken, generateRoomCode, generateSeed } from "./session";

export const ROOM_CODE_MAX_ATTEMPTS = 100;
export const MAX_PLAYERS = 4;
export const ROOM_NOT_FOUND_MESSAGE = ERROR_MESSAGES.ROOM_NOT_FOUND;
export const INVALID_HOST_TOKEN_MESSAGE = ERROR_MESSAGES.INVALID_HOST_TOKEN;
export const INVALID_PLAYER_TOKEN_MESSAGE = ERROR_MESSAGES.INVALID_PLAYER_TOKEN;
export const NOT_HOST_MESSAGE = ERROR_MESSAGES.NOT_HOST;
export const NOT_ENOUGH_PLAYERS_MESSAGE = ERROR_MESSAGES.NOT_ENOUGH_PLAYERS;
export const ROOM_FULL_MESSAGE = ERROR_MESSAGES.ROOM_FULL;
export const PHASE_CLOSED_MESSAGE = ERROR_MESSAGES.PHASE_CLOSED;

export interface PlayerSeat {
  readonly playerId: string;
  readonly playerToken: string;
  readonly connected: boolean;
  readonly locationId: string;
}

export interface Room extends RoomPrivacyState {
  readonly hostToken: string;
  readonly accusationCountdown: AccusationCountdown | null;
  readonly players: readonly PlayerSeat[];
  readonly roleCardHolders: RoleCardHolders;
  readonly turnsRemaining: number;
  readonly creditsRemaining: Readonly<Record<ActionFamily, number>>;
  readonly movesUsed: number;
  readonly locks: Readonly<Record<string, AccusationLock>>;
  readonly accusations: readonly AccusationRecord[];
  readonly playerPaths: Readonly<Record<string, readonly string[]>>;
  readonly processedActionIds: readonly string[];
  readonly heldEvidenceIds: Readonly<Record<string, readonly string[]>>;
  readonly questionsBySuspect: Readonly<Record<string, number>>;
  readonly publishedReadingIds: readonly string[];
  readonly discoveredPoiIds: readonly string[];
  readonly convocation: PublicConvocation | null;
}

export interface RoomManagerOptions {
  readonly codeGenerator?: () => string;
  readonly hostTokenGenerator?: () => string;
  readonly playerTokenGenerator?: () => string;
  readonly seedGenerator?: () => string;
  readonly generate?: (seed: string, pack: ThemePack) => Investigation;
  readonly initialRoleCardHolders?: RoleCardHolders;
  readonly now?: () => number;
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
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

export type SubmitTurnResult =
  | { readonly ok: true; readonly room: Room; readonly state: RoundState }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | RoundErrorCode;
      readonly message?: ErrorMessage;
    };

export type PublishReadingResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "PHASE_CLOSED" | "READING_NOT_FOUND";
      readonly message: string;
    };

export type RoleCardUpdateResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "PHASE_CLOSED" | "NOT_PLAYER" | "ROLE_CARD_NOT_HELD";
      readonly message: string;
    };

export type ConvocationUpdateResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code: "ROOM_NOT_FOUND" | "PHASE_CLOSED" | "NOT_PLAYER" | "NO_CONVOCATION";
      readonly message: string;
    };

export type LockAccusationResult =
  | { readonly ok: true; readonly room: Room }
  | {
      readonly ok: false;
      readonly code:
        | "ROOM_NOT_FOUND"
        | "PHASE_CLOSED"
        | "NOT_PLAYER"
        | "UNKNOWN_TARGET"
        | "ACCUSATION_ALREADY_LOCKED";
      readonly message: string;
    };

function countConnected(players: readonly PlayerSeat[]): number {
  return players.filter((player) => player.connected).length;
}

function discoveredPoiIdForTurn(investigation: Investigation, turn: RoundTurn): string | null {
  if (turn.kind !== "action") {
    return null;
  }
  if (turn.target?.type === "poi") {
    return turn.target.poiId;
  }
  if (turn.target === undefined && turn.evidenceId !== undefined) {
    const evidence = investigation.evidence.find((candidate) => candidate.id === turn.evidenceId);
    if (evidence?.action.target.type === "poi") {
      return evidence.action.target.poiId;
    }
  }
  return null;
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

function defaultClearTimer(handle: unknown): void {
  if (handle !== undefined && handle !== null) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly timers = new Map<string, unknown>();
  private readonly codeGenerator: () => string;
  private readonly hostTokenGenerator: () => string;
  private readonly playerTokenGenerator: () => string;
  private readonly seedGenerator: () => string;
  private readonly generate: (seed: string, pack: ThemePack) => Investigation;
  private readonly initialRoleCardHolders: RoleCardHolders;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private roomUpdateListener: ((roomCode: string) => void) | null = null;

  constructor(options: RoomManagerOptions = {}) {
    this.codeGenerator = options.codeGenerator ?? generateRoomCode;
    this.hostTokenGenerator = options.hostTokenGenerator ?? generateHostToken;
    this.playerTokenGenerator = options.playerTokenGenerator ?? generatePlayerToken;
    this.seedGenerator = options.seedGenerator ?? generateSeed;
    this.generate = options.generate ?? generateInvestigation;
    this.initialRoleCardHolders = options.initialRoleCardHolders ?? emptyRoleCards();
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.clearTimer = options.clearTimer ?? defaultClearTimer;
  }

  setRoomUpdateListener(listener: (roomCode: string) => void): void {
    this.roomUpdateListener = listener;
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
          message: ERROR_MESSAGES.NO_VALID_INVESTIGATION,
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
        message: ERROR_MESSAGES.ROOM_CODE_EXHAUSTED,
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
      roleCardHolders: { ...this.initialRoleCardHolders },
      turnsRemaining: investigation.budget.totalTurns,
      creditsRemaining: { ...investigation.budget.credits },
      movesUsed: 0,
      locks: {},
      accusations: [],
      playerPaths: {},
      processedActionIds: [],
      heldEvidenceIds: {},
      questionsBySuspect: {},
      publishedReadingIds: [],
      discoveredPoiIds: [],
      convocation: null,
      accusationCountdown: null,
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
    const next = this.startAccusationCountdownIfReady(updated);
    this.rooms.set(next.roomCode, next);
    return { ok: true, room: next, player };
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
      playerPaths: {
        ...room.playerPaths,
        [player.playerId]: [room.investigation.startLocationId],
      },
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
    const next = this.startAccusationCountdownIfReady(updated);
    this.rooms.set(next.roomCode, next);
    return next;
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

  private updateRoleCard(
    input: {
      readonly roomCode: string;
      readonly playerId: string;
      readonly family: ActionFamily;
    },
    update: (holders: RoleCardHolders) => DropRoleCardResult,
  ): RoleCardUpdateResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (!room.players.some((player) => player.playerId === input.playerId)) {
      return { ok: false, code: "NOT_PLAYER", message: ERROR_MESSAGES.NOT_PLAYER };
    }
    if (room.phase === "reveal") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    const result = update(room.roleCardHolders);
    if (!result.ok) {
      return { ok: false, code: result.code, message: ERROR_MESSAGES[result.code] };
    }
    const updated: Room = { ...room, roleCardHolders: result.cardHolders };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated };
  }

  takeRoleCard(input: {
    readonly roomCode: string;
    readonly playerId: string;
    readonly family: ActionFamily;
  }): RoleCardUpdateResult {
    return this.updateRoleCard(input, (holders) => ({
      ok: true,
      cardHolders: takeRoleCardHolders(holders, input.family, input.playerId),
    }));
  }

  dropRoleCard(input: {
    readonly roomCode: string;
    readonly playerId: string;
    readonly family: ActionFamily;
  }): RoleCardUpdateResult {
    return this.updateRoleCard(input, (holders) =>
      dropRoleCardHolders(holders, input.family, input.playerId),
    );
  }

  private updateConvocation(
    input: { readonly roomCode: string; readonly playerId: string },
    update: (room: Room, playerIds: readonly string[]) => ConvocationResult,
  ): ConvocationUpdateResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (!room.players.some((player) => player.playerId === input.playerId)) {
      return { ok: false, code: "NOT_PLAYER", message: ERROR_MESSAGES.NOT_PLAYER };
    }
    if (room.phase !== "investigation") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    const playerIds = room.players.map((player) => player.playerId);
    const result = update(room, playerIds);
    if (!result.ok) {
      return { ok: false, code: result.code, message: ERROR_MESSAGES[result.code] };
    }
    const updated: Room = { ...room, convocation: result.convocation };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated };
  }

  proposeConvocation(input: {
    readonly roomCode: string;
    readonly playerId: string;
  }): ConvocationUpdateResult {
    return this.updateConvocation(input, (room, playerIds) => ({
      ok: true,
      convocation: proposeConvocation(room.convocation, input.playerId, playerIds),
    }));
  }

  respondConvocation(input: {
    readonly roomCode: string;
    readonly playerId: string;
    readonly response: ConvocationResponse;
  }): ConvocationUpdateResult {
    return this.updateConvocation(input, (room, playerIds) =>
      respondConvocation(room.convocation, input.playerId, input.response, playerIds),
    );
  }

  lockAccusation(input: {
    readonly roomCode: string;
    readonly playerId: string;
    readonly suspectId: string;
    readonly mobileId: string;
  }): LockAccusationResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (!room.players.some((player) => player.playerId === input.playerId)) {
      return { ok: false, code: "NOT_PLAYER", message: ERROR_MESSAGES.NOT_PLAYER };
    }
    if (room.phase !== "investigation") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    const suspectExists = room.investigation.suspects.some(
      (suspect) => suspect.id === input.suspectId,
    );
    const mobileExists = room.investigation.mobiles.some((mobile) => mobile.id === input.mobileId);
    if (!suspectExists || !mobileExists) {
      return { ok: false, code: "UNKNOWN_TARGET", message: ERROR_MESSAGES.UNKNOWN_TARGET };
    }
    const existing = room.locks[input.playerId];
    if (existing !== undefined) {
      if (existing.suspectId === input.suspectId && existing.mobileId === input.mobileId) {
        return { ok: true, room };
      }
      return {
        ok: false,
        code: "ACCUSATION_ALREADY_LOCKED",
        message: ERROR_MESSAGES.ACCUSATION_ALREADY_LOCKED,
      };
    }
    const lock: AccusationLock = { suspectId: input.suspectId, mobileId: input.mobileId };
    const locks: Readonly<Record<string, AccusationLock>> = {
      ...room.locks,
      [input.playerId]: lock,
    };
    const resolved = isAccusationCorrect(room.investigation, lock);
    if (resolved) {
      this.cancelCountdown(room.roomCode);
      const updated: Room = {
        ...room,
        locks,
        phase: "reveal",
        accusations: buildAccusationRecords(
          room.players.map((player) => player.playerId),
          locks,
        ),
        accusationCountdown: null,
      };
      this.rooms.set(updated.roomCode, updated);
      return { ok: true, room: updated };
    }
    const locked: Room = { ...room, locks };
    const updated = this.startAccusationCountdownIfReady(locked);
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated };
  }

  private startAccusationCountdownIfReady(room: Room): Room {
    if (room.phase !== "investigation" || room.accusationCountdown !== null) {
      return room;
    }
    const connectedPlayers = room.players.filter((player) => player.connected);
    if (
      connectedPlayers.length === 0 ||
      !connectedPlayers.every((player) => room.locks[player.playerId] !== undefined)
    ) {
      return room;
    }
    const updated: Room = {
      ...room,
      accusationCountdown: {
        endsAt: this.now() + ACCUSATION_COUNTDOWN_SECONDS * 1000,
        durationSeconds: ACCUSATION_COUNTDOWN_SECONDS,
      },
    };
    this.rooms.set(updated.roomCode, updated);
    this.armCountdownTimer(updated.roomCode);
    return updated;
  }

  private cancelCountdown(roomCode: string): void {
    const handle = this.timers.get(roomCode);
    if (handle !== undefined) {
      this.clearTimer(handle);
      this.timers.delete(roomCode);
    }
  }

  private armCountdownTimer(roomCode: string): void {
    this.cancelCountdown(roomCode);
    const handle = this.setTimer(() => {
      this.expireCountdown(roomCode);
    }, ACCUSATION_COUNTDOWN_SECONDS * 1000);
    this.timers.set(roomCode, handle);
  }

  private expireCountdown(roomCode: string): void {
    this.timers.delete(roomCode);
    const room = this.rooms.get(roomCode);
    if (room === undefined || room.phase !== "investigation" || room.accusationCountdown === null) {
      return;
    }
    const updated: Room = {
      ...room,
      phase: "reveal",
      accusations: buildAccusationRecords(
        room.players.map((player) => player.playerId),
        room.locks,
      ),
      accusationCountdown: null,
    };
    this.rooms.set(roomCode, updated);
    this.roomUpdateListener?.(roomCode);
  }

  publishReading(input: {
    readonly roomCode: string;
    readonly playerId: string;
    readonly readingId: string;
  }): PublishReadingResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE };
    }
    if (room.phase === "reveal") {
      return { ok: false, code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE };
    }
    const reading = room.readings.find(
      (candidate) => candidate.id === input.readingId && candidate.actorId === input.playerId,
    );
    if (reading === undefined) {
      return { ok: false, code: "READING_NOT_FOUND", message: ERROR_MESSAGES.READING_NOT_FOUND };
    }
    if (room.publishedReadingIds.includes(reading.id)) {
      return { ok: true, room };
    }
    const round = Math.max(1, TOTAL_TURNS - room.turnsRemaining);
    const fact: PublicFact = {
      id: `fact-${room.journal.length + 1}`,
      round,
      text: reading.text,
      readingId: reading.id,
    };
    const friseEntry: PublicFriseEntry = { factId: fact.id, round };
    const updated: Room = {
      ...room,
      journal: [...room.journal, fact],
      frise: [...room.frise, friseEntry],
      publishedReadingIds: [...room.publishedReadingIds, reading.id],
    };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated };
  }

  submitTurn(input: {
    readonly roomCode: string;
    readonly actionId: string;
    readonly turn: RoundTurn;
  }): SubmitTurnResult {
    const room = this.getRoom(input.roomCode);
    if (room === undefined) {
      return {
        ok: false,
        code: "ROOM_NOT_FOUND",
        message: { type: "error", code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE },
      };
    }
    const positions: Record<string, string> = {};
    for (const player of room.players) {
      positions[player.playerId] = player.locationId;
    }
    const round: RoundState = {
      phase: room.phase,
      budget: {
        turnsRemaining: room.turnsRemaining,
        movesUsed: room.movesUsed,
        creditsRemaining: room.creditsRemaining,
      },
      cardHolders: room.roleCardHolders,
      players: room.players.map((player) => player.playerId),
      positions,
      locks: room.locks,
      journal: room.journal,
      frise: room.frise,
      notebook: room.notebook,
      readings: room.readings,
      accusations: room.accusations,
      processedActionIds: room.processedActionIds,
      heldEvidenceIds: room.heldEvidenceIds,
      questionsBySuspect: room.questionsBySuspect,
    };
    const result = submitRoundTurn(round, input.actionId, input.turn, room.investigation);
    if (!result.ok) {
      return result.message === undefined
        ? { ok: false, code: result.code }
        : { ok: false, code: result.code, message: result.message };
    }
    const next = result.state;
    const discoveredPoiId = discoveredPoiIdForTurn(room.investigation, input.turn);
    const discoveredPoiIds =
      discoveredPoiId === null || room.discoveredPoiIds.includes(discoveredPoiId)
        ? room.discoveredPoiIds
        : [...room.discoveredPoiIds, discoveredPoiId];
    const nextPosition = next.positions[input.turn.actorId];
    const moveApplied =
      input.turn.kind === "move" &&
      nextPosition !== undefined &&
      next.processedActionIds.length > room.processedActionIds.length;
    const players: readonly PlayerSeat[] = moveApplied
      ? room.players.map((player) =>
          player.playerId === input.turn.actorId ? { ...player, locationId: nextPosition } : player,
        )
      : room.players;
    const playerPaths: Readonly<Record<string, readonly string[]>> = moveApplied
      ? {
          ...room.playerPaths,
          [input.turn.actorId]: [
            ...(room.playerPaths[input.turn.actorId] ?? [room.investigation.startLocationId]),
            nextPosition,
          ],
        }
      : room.playerPaths;
    if (next.phase === "reveal") {
      this.cancelCountdown(room.roomCode);
    }
    const updated: Room = {
      ...room,
      phase: next.phase,
      accusationCountdown: next.phase === "reveal" ? null : room.accusationCountdown,
      players,
      playerPaths,
      turnsRemaining: next.budget.turnsRemaining,
      movesUsed: next.budget.movesUsed,
      creditsRemaining: next.budget.creditsRemaining,
      roleCardHolders: next.cardHolders,
      locks: next.locks,
      journal: next.journal,
      frise: next.frise,
      notebook: next.notebook,
      readings: next.readings,
      accusations: next.accusations,
      processedActionIds: next.processedActionIds,
      heldEvidenceIds: next.heldEvidenceIds,
      questionsBySuspect: next.questionsBySuspect,
      publishedReadingIds: room.publishedReadingIds,
      discoveredPoiIds,
    };
    this.rooms.set(updated.roomCode, updated);
    return { ok: true, room: updated, state: next };
  }
}
