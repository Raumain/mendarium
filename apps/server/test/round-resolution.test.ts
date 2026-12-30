import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import type { PrivateReading, ServerMessage, Viewer } from "@enquete/protocol";
import {
  type AccusationLock,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
} from "../src/machine/round-resolution";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages } from "../src/privacy/filter";

const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

function makeState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: { ...CARD_HOLDERS },
    players: ["alice", "bob"],
    locks: {},
    journal: [],
    timeline: [],
    readings: [],
    accusations: [],
  };
  return { ...base, ...overrides };
}

function lastRoundBudget(turnsRemaining = 1) {
  return { ...initialTurnBudget(), turnsRemaining };
}

const ACTION_TURN: RoundTurn = {
  kind: "action",
  actorId: "alice",
  family: "Fouille",
  publicText: "Alice fouille le bureau.",
  privateText: "Indice privé d'Alice.",
};

test("la 20e manche résout entièrement l'action puis force l'accusation avec abstention", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: "suspect-1", mobileId: "mobile-1" },
  };
  const state = makeState({ budget: lastRoundBudget(1), locks });

  const result = resolveRoundTurn(state, ACTION_TURN);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  const next = result.state;

  expect(next.phase).toBe("reveal");
  expect(next.budget.turnsRemaining).toBe(0);
  expect(next.budget.creditsRemaining.Fouille).toBe(3);
  expect(next.journal).toEqual([{ id: "fact-1", round: 20, text: "Alice fouille le bureau." }]);
  expect(next.timeline).toEqual([
    { id: "fact-1", round: 20, factId: "fact-1", text: "Alice fouille le bureau." },
  ]);
  expect(next.readings).toEqual([
    { id: "reading-1", actorId: "alice", text: "Indice privé d'Alice." },
  ]);
  expect(next.accusations).toEqual([
    {
      playerId: "alice",
      status: "locked",
      suspectId: "suspect-1",
      mobileId: "mobile-1",
    },
    { playerId: "bob", status: "abstention", failed: true },
  ]);
});

test("la 19e manche laisse la phase en investigation sans fait d'abstention", () => {
  const state = makeState({ budget: lastRoundBudget(2) });

  const result = resolveRoundTurn(state, ACTION_TURN);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 19e manche doit être acceptée");
  }
  const next = result.state;

  expect(next.phase).toBe("investigation");
  expect(next.budget.turnsRemaining).toBe(1);
  expect(next.journal).toEqual([{ id: "fact-1", round: 19, text: "Alice fouille le bureau." }]);
  expect(next.timeline).toHaveLength(1);
  expect(next.readings).toHaveLength(1);
  expect(next.accusations).toEqual([]);
  expect(JSON.stringify(next.journal)).not.toContain("abstention");
});

test("un déplacement en 20e manche consomme la manche et force l'accusation", () => {
  const state = makeState({ budget: lastRoundBudget(1) });
  const move: RoundTurn = {
    kind: "move",
    actorId: "alice",
    publicText: "Alice se rend dans le hall.",
  };

  const result = resolveRoundTurn(state, move);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("le déplacement de la 20e manche doit être accepté");
  }
  const next = result.state;

  expect(next.budget.turnsRemaining).toBe(0);
  expect(next.budget.movesUsed).toBe(1);
  expect(next.journal).toEqual([{ id: "fact-1", round: 20, text: "Alice se rend dans le hall." }]);
  expect(next.timeline).toEqual([
    { id: "fact-1", round: 20, factId: "fact-1", text: "Alice se rend dans le hall." },
  ]);
  expect(next.readings).toEqual([]);
  expect(next.phase).toBe("reveal");
  expect(next.accusations).toEqual([
    { playerId: "alice", status: "abstention", failed: true },
    { playerId: "bob", status: "abstention", failed: true },
  ]);
});

test("une action refusée en 20e manche laisse l'état inchangé et la phase en investigation", () => {
  const withoutCard = makeState({
    budget: lastRoundBudget(1),
    cardHolders: { ...CARD_HOLDERS, Fouille: "bob" },
  });
  const wrongHolder = resolveRoundTurn(withoutCard, ACTION_TURN);

  expect(wrongHolder.ok).toBe(false);
  if (wrongHolder.ok) {
    throw new Error("un joueur sans la carte doit être refusé");
  }
  expect(wrongHolder.code).toBe("ROLE_CARD_NOT_HELD");
  expect(wrongHolder.state).toEqual(withoutCard);
  expect(wrongHolder.state.phase).toBe("investigation");
  expect(wrongHolder.state.journal).toEqual([]);
  expect(wrongHolder.state.budget.turnsRemaining).toBe(1);

  const noCredit = makeState({
    budget: {
      ...lastRoundBudget(1),
      creditsRemaining: { Fouille: 0, Interrogatoire: 5, Analyse: 3, Archives: 3 },
    },
  });
  const exhausted = resolveRoundTurn(noCredit, ACTION_TURN);

  expect(exhausted.ok).toBe(false);
  if (exhausted.ok) {
    throw new Error("un crédit épuisé doit être refusé");
  }
  expect(exhausted.code).toBe("OUT_OF_CREDITS");
  expect(exhausted.state).toEqual(noCredit);
  expect(exhausted.state.journal).toEqual([]);
  expect(exhausted.state.phase).toBe("investigation");
});

test("une soumission après la révélation renvoie PHASE_CLOSED sans mutation", () => {
  const revealed = makeState({ phase: "reveal", budget: lastRoundBudget(0) });
  const snapshot = structuredClone(revealed);

  const result = resolveRoundTurn(revealed, ACTION_TURN);

  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("la phase reveal doit être close");
  }
  expect(result.code).toBe("PHASE_CLOSED");
  expect(result.state).toEqual(snapshot);
  expect(revealed).toEqual(snapshot);
});

test("plusieurs joueurs sans verrou deviennent des abstentions dans l'ordre des joueurs", () => {
  const players = ["charlie", "alice", "bob"];
  const locks: Readonly<Record<string, AccusationLock>> = {
    bob: { suspectId: "suspect-2", mobileId: "mobile-3" },
  };
  const state = makeState({ players, locks, budget: lastRoundBudget(1) });

  const result = resolveRoundTurn(state, ACTION_TURN);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  expect(result.state.accusations).toEqual([
    { playerId: "charlie", status: "abstention", failed: true },
    { playerId: "alice", status: "abstention", failed: true },
    { playerId: "bob", status: "locked", suspectId: "suspect-2", mobileId: "mobile-3" },
  ]);
});

test("le filtre expose journal et timeline sans fuite de lecture privée ni d'accusation", () => {
  const investigation = structuredClone(
    generateInvestigation("mendarium-confidentialite", getTheme("mendarium-manoir")),
  );
  const state = makeState({
    budget: lastRoundBudget(1),
    locks: { alice: { suspectId: "suspect-1", mobileId: "mobile-1" } },
  });
  const resolved = resolveRoundTurn(state, ACTION_TURN);
  if (!resolved.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  const final = resolved.state;

  const room = {
    roomCode: "ROOM-20",
    phase: final.phase,
    investigation,
    readings: final.readings as readonly PrivateReading[],
    journal: final.journal,
    timeline: final.timeline,
  };
  const host: Viewer = { role: "host" };
  const alice: Viewer = { role: "player", playerId: "alice" };
  const bob: Viewer = { role: "player", playerId: "bob" };

  const hostMessages: ServerMessage[] = filterOutboundMessages(room, host);
  expect(hostMessages.map((message) => message.type)).toEqual(["state", "reveal"]);

  const hostState = hostMessages.find((message) => message.type === "state");
  if (hostState?.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  expect(hostState.state.journal).toEqual([
    { id: "fact-1", round: 20, text: "Alice fouille le bureau." },
  ]);
  expect(hostState.state.timeline).toEqual([
    { id: "fact-1", round: 20, factId: "fact-1", text: "Alice fouille le bureau." },
  ]);
  expect(JSON.stringify(hostMessages)).not.toContain("Indice privé d'Alice.");
  expect(JSON.stringify(hostState)).not.toContain("abstention");
  expect(JSON.stringify(hostState)).not.toContain("locks");
  expect(JSON.stringify(hostState)).not.toContain("accusations");

  const aliceMessages = filterOutboundMessages(room, alice);
  expect(aliceMessages).toContainEqual({
    type: "private_reading",
    reading: { id: "reading-1", actorId: "alice", text: "Indice privé d'Alice." },
  });

  const bobMessages = filterOutboundMessages(room, bob);
  expect(bobMessages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(bobMessages)).not.toContain("Indice privé d'Alice.");
});

test("resolveRoundTurn ne mute jamais l'état d'entrée", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: "suspect-1", mobileId: "mobile-1" },
  };
  const state = makeState({
    budget: lastRoundBudget(1),
    locks,
    journal: [{ id: "fact-0", round: 19, text: "Fait précédent." }],
    timeline: [{ id: "fact-0", round: 19, factId: "fact-0", text: "Fait précédent." }],
  });
  const snapshot = structuredClone(state);

  const result = resolveRoundTurn(state, ACTION_TURN);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  expect(state).toEqual(snapshot);
  expect(result.state).not.toBe(state);
  expect(result.state.journal).not.toBe(state.journal);
  expect(result.state.timeline).not.toBe(state.timeline);
  expect(result.state.readings).not.toBe(state.readings);
  expect(result.state.budget).not.toBe(state.budget);
  expect(result.state.journal).toHaveLength(2);
  expect(state.journal).toHaveLength(1);
  expect(result.state.timeline[1]).toEqual({
    id: "fact-2",
    round: 20,
    factId: "fact-2",
    text: "Alice fouille le bureau.",
  });
  expect(result.state.readings[0]).toEqual({
    id: "reading-1",
    actorId: "alice",
    text: "Indice privé d'Alice.",
  });
});
