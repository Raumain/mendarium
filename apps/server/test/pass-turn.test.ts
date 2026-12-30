import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import type { PublicState } from "@enquete/protocol";
import {
  type RoundState,
  resolveRoundTurn,
  submitRoundTurn,
} from "../src/machine/round-resolution";
import {
  confirmPass,
  emptyRoleCards,
  initialTurnBudget,
  type TurnBudget,
} from "../src/machine/turn-budget";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";

const MOVE_INVESTIGATION = structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));

function makeManager(): RoomManager {
  const tokens = { index: 0 };
  return new RoomManager({
    codeGenerator: () => "PASS1",
    hostTokenGenerator: () => HOST_TOKEN,
    playerTokenGenerator: () => {
      tokens.index += 1;
      return `player-token-${tokens.index}`;
    },
  });
}

function startedRoom(playerCount: number) {
  const manager = makeManager();
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  for (let index = 0; index < playerCount; index += 1) {
    const joined = manager.joinRoom({ roomCode });
    if (!joined.ok) {
      throw new Error(`jonction refusée : ${joined.code}`);
    }
  }
  const started = manager.startGame({ roomCode, hostToken: HOST_TOKEN });
  if (!started.ok) {
    throw new Error(`lancement refusé : ${started.code}`);
  }
  return { manager, roomCode };
}

function stateOf(messages: ReturnType<typeof handleClientMessage>): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message?.type !== "state") {
    throw new Error("état public absent");
  }
  return message.state;
}

function makeState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: emptyRoleCards(),
    players: ["alice", "bob"],
    positions: {},
    locks: {},
    journal: [],
    frise: [],
    notebook: [],
    readings: [],
    accusations: [],
    processedActionIds: [],
    heldEvidenceIds: {},
    questionsBySuspect: {},
  };
  return { ...base, ...overrides };
}

test("confirmPass consomme une manche, aucun crédit et aucun déplacement", () => {
  const budget: TurnBudget = initialTurnBudget();

  const result = confirmPass(budget);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("passer la manche doit être accepté");
  }
  expect(result.budget.turnsRemaining).toBe(19);
  expect(result.budget.movesUsed).toBe(0);
  expect(result.budget.creditsRemaining).toEqual(budget.creditsRemaining);

  const exhausted = confirmPass({ ...budget, turnsRemaining: 0 });
  expect(exhausted.ok).toBe(false);
  if (exhausted.ok) {
    throw new Error("passer la manche sans manche doit être refusé");
  }
  expect(exhausted.code).toBe("NO_TURNS_REMAINING");
});

test("passer la manche est gratuit et disponible sans carte de rôle ni crédit restant", () => {
  const state = makeState({
    budget: {
      ...initialTurnBudget(),
      creditsRemaining: { Fouille: 0, Interrogatoire: 0, Analyse: 0, Archives: 0 },
    },
    positions: { alice: "salon", bob: "salon" },
  });

  const result = resolveRoundTurn(state, { kind: "pass", actorId: "bob" }, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("passer la manche doit être accepté sans crédit ni carte");
  }
  const next = result.state;
  expect(next.budget.turnsRemaining).toBe(19);
  expect(next.budget.movesUsed).toBe(0);
  expect(next.budget.creditsRemaining).toEqual({
    Fouille: 0,
    Interrogatoire: 0,
    Analyse: 0,
    Archives: 0,
  });
  expect(next.positions).toEqual({ alice: "salon", bob: "salon" });
  expect(next.journal).toEqual([{ id: "fact-1", round: 1, text: "Manche passée." }]);
  expect(next.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(next.readings).toEqual([]);
  expect(next.phase).toBe("investigation");
});

test("passer la manche en 20e consomme la manche puis force l'accusation avec abstentions", () => {
  const state = makeState({
    budget: { ...initialTurnBudget(), turnsRemaining: 1 },
    locks: { alice: { suspectId: "suspect-1", mobileId: "mobile-1" } },
  });

  const result = resolveRoundTurn(state, { kind: "pass", actorId: "alice" }, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("passer la manche en 20e doit être accepté");
  }
  const next = result.state;
  expect(next.budget.turnsRemaining).toBe(0);
  expect(next.phase).toBe("reveal");
  expect(next.journal).toEqual([{ id: "fact-1", round: 20, text: "Manche passée." }]);
  expect(next.frise).toEqual([{ factId: "fact-1", round: 20 }]);
  expect(next.readings).toEqual([]);
  expect(next.accusations).toEqual([
    {
      playerId: "alice",
      status: "locked",
      suspectId: "suspect-1",
      mobileId: "mobile-1",
    },
    { playerId: "bob", status: "abstention" },
  ]);
});

test("passer la manche est idempotent et refusé hors investigation", () => {
  const state = makeState();
  const turn = { kind: "pass" as const, actorId: "alice" };

  const first = submitRoundTurn(state, "pass-1", turn, MOVE_INVESTIGATION);
  if (!first.ok) {
    throw new Error("le premier passage doit être accepté");
  }
  const afterFirst = first.state;
  const snapshot = structuredClone(afterFirst);

  const replay = submitRoundTurn(afterFirst, "pass-1", turn, MOVE_INVESTIGATION);
  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu doit être idempotent");
  }
  expect(replay.state).toBe(afterFirst);
  expect(replay.state.budget.turnsRemaining).toBe(19);
  expect(replay.state.journal).toHaveLength(1);
  expect(afterFirst).toEqual(snapshot);

  const revealed = makeState({
    phase: "reveal",
    budget: { ...initialTurnBudget(), turnsRemaining: 0 },
  });
  const closed = resolveRoundTurn(revealed, turn, MOVE_INVESTIGATION);
  expect(closed.ok).toBe(false);
  if (closed.ok) {
    throw new Error("passer la manche après la révélation doit être refusé");
  }
  expect(closed.code).toBe("PHASE_CLOSED");
  expect(closed.state).toEqual(revealed);
});

test("le message submit pass est parsé et réservé aux joueurs en investigation", () => {
  expect(
    parseClientMessage({ type: "submit", actionId: "pass-1", turn: { kind: "pass" } }),
  ).toEqual({
    type: "submit",
    actionId: "pass-1",
    turn: { kind: "pass" },
  });

  const { manager, roomCode } = startedRoom(2);
  const lobby = makeManager();
  const created = lobby.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error("création attendue");
  }
  expect(lobby.joinRoom({ roomCode: created.room.roomCode }).ok).toBe(true);
  expect(lobby.joinRoom({ roomCode: created.room.roomCode }).ok).toBe(true);
  const inLobby = handleClientMessage(
    lobby,
    { type: "submit", actionId: "pass-1", turn: { kind: "pass" } },
    { roomCode: created.room.roomCode, viewer: { role: "player", playerId: "player-1" } },
  );
  expect(inLobby[0]).toMatchObject({ type: "error", code: "PHASE_CLOSED" });

  const hostMessages = handleClientMessage(
    manager,
    { type: "submit", actionId: "pass-1", turn: { kind: "pass" } },
    { roomCode, viewer: { role: "host" } },
  );
  expect(hostMessages[0]).toEqual({
    type: "error",
    code: "NOT_PLAYER",
    message: "Seul un joueur peut agir.",
  });

  const playerMessages = handleClientMessage(
    manager,
    { type: "submit", actionId: "pass-1", turn: { kind: "pass" } },
    { roomCode, viewer: { role: "player", playerId: "player-2" } },
  );
  const state = stateOf(playerMessages);
  expect(state.turns.remaining).toBe(19);
  expect(state.journal).toEqual([{ id: "fact-1", round: 1, text: "Manche passée." }]);
  expect(state.roleCards.every((card) => card.holderId === null)).toBe(true);
});
