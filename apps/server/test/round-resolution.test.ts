import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import {
  ERROR_MESSAGES,
  type PrivateReading,
  type ServerMessage,
  type Viewer,
} from "@enquete/protocol";
import {
  type AccusationLock,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
  submitRoundTurn,
} from "../src/machine/round-resolution";
import { submissionKey } from "../src/machine/state-machine";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages } from "../src/privacy/filter";

const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

const MOVE_INVESTIGATION = structuredClone(
  generateInvestigation("mendarium-confidentialite", getTheme("mendarium-manoir")),
);

function makeState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: { ...CARD_HOLDERS },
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

function lastRoundBudget(turnsRemaining = 1) {
  return { ...initialTurnBudget(), turnsRemaining };
}

const ACTION_POI_ID = "salon-bougie";
const ACTION_POI_NAME =
  MOVE_INVESTIGATION.locations
    .flatMap((location) => location.pois)
    .find((poi) => poi.id === ACTION_POI_ID)?.name ?? ACTION_POI_ID;
const ACTION_PUBLIC_TEXT = `Fouille — ${ACTION_POI_NAME} : aucun élément matériel relevé.`;
const ACTION_PRIVATE_TEXT =
  getTheme("mendarium-manoir").narration.pois[ACTION_POI_ID]?.foundText ?? "";
if (ACTION_PRIVATE_TEXT === "") {
  throw new Error("le pack doit fournir foundText pour salon-bougie");
}

const ACTION_TURN: RoundTurn = {
  kind: "action",
  actorId: "alice",
  family: "Fouille",
  target: { type: "poi", poiId: ACTION_POI_ID },
};

test("la 20e manche résout entièrement l'action puis force l'accusation avec abstention", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: "suspect-1", mobileId: "mobile-1" },
  };
  const state = makeState({ budget: lastRoundBudget(1), locks });

  const result = resolveRoundTurn(state, ACTION_TURN, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  const next = result.state;

  expect(next.phase).toBe("reveal");
  expect(next.budget.turnsRemaining).toBe(0);
  expect(next.budget.creditsRemaining.Fouille).toBe(3);
  expect(next.journal).toEqual([{ id: "fact-1", round: 20, text: ACTION_PUBLIC_TEXT }]);
  expect(next.frise).toEqual([{ factId: "fact-1", round: 20 }]);
  expect(next.readings).toEqual([
    { id: "reading-1", actorId: "alice", round: 20, text: ACTION_PRIVATE_TEXT },
  ]);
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

test("la 19e manche laisse la phase en investigation sans fait d'abstention", () => {
  const state = makeState({ budget: lastRoundBudget(2) });

  const result = resolveRoundTurn(state, ACTION_TURN, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 19e manche doit être acceptée");
  }
  const next = result.state;

  expect(next.phase).toBe("investigation");
  expect(next.budget.turnsRemaining).toBe(1);
  expect(next.journal).toEqual([{ id: "fact-1", round: 19, text: ACTION_PUBLIC_TEXT }]);
  expect(next.frise).toHaveLength(1);
  expect(next.readings).toHaveLength(1);
  expect(next.accusations).toEqual([]);
  expect(JSON.stringify(next.journal)).not.toContain("abstention");
});

test("un déplacement en 20e manche consomme la manche et force l'accusation", () => {
  const state = makeState({ budget: lastRoundBudget(1) });
  const move: RoundTurn = {
    kind: "move",
    actorId: "alice",
    destinationId: "bibliotheque",
    publicText: "Alice se rend dans le hall.",
  };

  const result = resolveRoundTurn(state, move, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("le déplacement de la 20e manche doit être accepté");
  }
  const next = result.state;

  expect(next.budget.turnsRemaining).toBe(0);
  expect(next.budget.movesUsed).toBe(1);
  expect(next.positions).toEqual({ alice: "bibliotheque" });
  expect(next.journal).toEqual([{ id: "fact-1", round: 20, text: "Alice se rend dans le hall." }]);
  expect(next.frise).toEqual([{ factId: "fact-1", round: 20 }]);
  expect(next.readings).toEqual([]);
  expect(next.phase).toBe("reveal");
  expect(next.accusations).toEqual([
    { playerId: "alice", status: "abstention" },
    { playerId: "bob", status: "abstention" },
  ]);
});

test("un déplacement adjacent coûte 1 manche, 0 crédit et ne déplace que l'acteur", () => {
  const state = makeState({
    positions: { alice: "salon", bob: "salon" },
  });

  const result = resolveRoundTurn(
    state,
    { kind: "move", actorId: "alice", destinationId: "cuisine" },
    MOVE_INVESTIGATION,
  );

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("le déplacement adjacent doit être accepté");
  }
  const next = result.state;
  expect(next.budget.turnsRemaining).toBe(19);
  expect(next.budget.movesUsed).toBe(1);
  expect(next.budget.creditsRemaining).toEqual(state.budget.creditsRemaining);
  expect(next.positions).toEqual({ alice: "cuisine", bob: "salon" });
  expect(next.journal).toEqual([{ id: "fact-1", round: 1, text: "Déplacement vers Cuisine" }]);
  expect(next.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(next.readings).toEqual([]);
  expect(state.positions).toEqual({ alice: "salon", bob: "salon" });
});

test("un déplacement non adjacent, inconnu ou vers le lieu courant est refusé NOT_ADJACENT sans mutation", () => {
  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const snapshot = structuredClone(state);

  for (const destinationId of ["cave", "jardin", "inconnu", "salon"]) {
    const result = resolveRoundTurn(
      state,
      { kind: "move", actorId: "alice", destinationId },
      MOVE_INVESTIGATION,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error(`le déplacement vers ${destinationId} doit être refusé`);
    }
    expect(result.code).toBe("NOT_ADJACENT");
    expect(result.message).toBeUndefined();
    expect(result.state).toEqual(snapshot);
  }
  expect(state).toEqual(snapshot);

  const withoutInvestigation = resolveRoundTurn(state, {
    kind: "move",
    actorId: "alice",
    destinationId: "cuisine",
  });
  expect(withoutInvestigation.ok).toBe(false);
  if (withoutInvestigation.ok) {
    throw new Error("un déplacement sans investigation doit être refusé");
  }
  expect(withoutInvestigation.code).toBe("NOT_ADJACENT");
  expect(withoutInvestigation.state).toEqual(snapshot);
});

test("un déplacement avec budget épuisé renvoie NO_TURNS_REMAINING sans mutation", () => {
  const state = makeState({
    budget: lastRoundBudget(0),
    positions: { alice: "salon", bob: "salon" },
  });
  const snapshot = structuredClone(state);

  const result = resolveRoundTurn(
    state,
    { kind: "move", actorId: "alice", destinationId: "cuisine" },
    MOVE_INVESTIGATION,
  );

  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("un déplacement sans manche doit être refusé");
  }
  expect(result.code).toBe("NO_TURNS_REMAINING");
  expect(result.state).toEqual(snapshot);
});

test("le rejeu d'un déplacement ne produit ni double déplacement ni double manche", () => {
  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const move: RoundTurn = { kind: "move", actorId: "alice", destinationId: "cuisine" };
  const first = submitRoundTurn(state, "move-1", move, MOVE_INVESTIGATION);
  if (!first.ok) {
    throw new Error("le premier déplacement doit être accepté");
  }
  const afterFirst = first.state;
  const snapshot = structuredClone(afterFirst);

  const replay = submitRoundTurn(afterFirst, "move-1", move, MOVE_INVESTIGATION);

  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu d'un déplacement traité doit être idempotent");
  }
  expect(replay.state).toBe(afterFirst);
  expect(replay.state.budget.turnsRemaining).toBe(19);
  expect(replay.state.budget.movesUsed).toBe(1);
  expect(replay.state.journal).toHaveLength(1);
  expect(replay.state.frise).toHaveLength(1);
  expect(replay.state.positions).toEqual({ alice: "cuisine", bob: "salon" });
  expect(afterFirst).toEqual(snapshot);
});

test("un déplacement refusé n'enregistre pas l'actionId et peut être rejoué une fois corrigé", () => {
  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const refused = submitRoundTurn(
    state,
    "move-1",
    { kind: "move", actorId: "alice", destinationId: "cave" },
    MOVE_INVESTIGATION,
  );
  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("le déplacement non adjacent doit être refusé");
  }
  expect(refused.code).toBe("NOT_ADJACENT");
  expect(refused.state.processedActionIds).toEqual([]);

  const accepted = submitRoundTurn(
    refused.state,
    "move-1",
    { kind: "move", actorId: "alice", destinationId: "cuisine" },
    MOVE_INVESTIGATION,
  );
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("la même actionId corrigée doit être acceptée");
  }
  expect(accepted.state.positions).toEqual({ alice: "cuisine", bob: "salon" });
  expect(accepted.state.budget.turnsRemaining).toBe(19);
});

test("une action refusée en 20e manche laisse l'état inchangé et la phase en investigation", () => {
  const withoutCard = makeState({
    budget: lastRoundBudget(1),
    cardHolders: { ...CARD_HOLDERS, Fouille: "bob" },
  });
  const wrongHolder = resolveRoundTurn(withoutCard, ACTION_TURN, MOVE_INVESTIGATION);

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
  const exhausted = resolveRoundTurn(noCredit, ACTION_TURN, MOVE_INVESTIGATION);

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
  if (result.code !== "PHASE_CLOSED") {
    throw new Error("le code d'erreur doit être PHASE_CLOSED");
  }
  expect(result.message).toEqual({
    type: "error",
    code: "PHASE_CLOSED",
    message: ERROR_MESSAGES.PHASE_CLOSED,
  });
  expect(result.state).toEqual(snapshot);
  expect(revealed).toEqual(snapshot);
});

test("en phase lobby, resolveRoundTurn refuse la soumission PHASE_CLOSED sans mutation", () => {
  const lobby = makeState({ phase: "lobby" });
  const snapshot = structuredClone(lobby);

  const result = resolveRoundTurn(lobby, ACTION_TURN);

  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("la phase lobby ne doit pas accepter de tour");
  }
  expect(result.code).toBe("PHASE_CLOSED");
  if (result.code !== "PHASE_CLOSED") {
    throw new Error("le code d'erreur doit être PHASE_CLOSED");
  }
  expect(result.message).toEqual({
    type: "error",
    code: "PHASE_CLOSED",
    message: ERROR_MESSAGES.PHASE_CLOSED,
  });
  expect(result.state).toBe(lobby);
  expect(result.state).toEqual(snapshot);
  expect(result.state.phase).toBe("lobby");
  expect(result.state.journal).toEqual([]);
  expect(result.state.frise).toEqual([]);
  expect(result.state.budget).toEqual(snapshot.budget);
  expect(lobby).toEqual(snapshot);
});

test("plusieurs joueurs sans verrou deviennent des abstentions dans l'ordre des joueurs", () => {
  const players = ["charlie", "alice", "bob"];
  const locks: Readonly<Record<string, AccusationLock>> = {
    bob: { suspectId: "suspect-2", mobileId: "mobile-3" },
  };
  const state = makeState({ players, locks, budget: lastRoundBudget(1) });

  const result = resolveRoundTurn(state, ACTION_TURN, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  expect(result.state.accusations).toEqual([
    { playerId: "charlie", status: "abstention" },
    { playerId: "alice", status: "abstention" },
    { playerId: "bob", status: "locked", suspectId: "suspect-2", mobileId: "mobile-3" },
  ]);
});

test("le filtre expose journal et frise sans fuite de lecture privée ni d'accusation", () => {
  const investigation = structuredClone(
    generateInvestigation("mendarium-confidentialite", getTheme("mendarium-manoir")),
  );
  const state = makeState({
    budget: lastRoundBudget(1),
    locks: { alice: { suspectId: "suspect-1", mobileId: "mobile-1" } },
  });
  const resolved = resolveRoundTurn(state, ACTION_TURN, MOVE_INVESTIGATION);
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
    frise: final.frise,
    notebook: final.notebook,
    connectedPlayers: 0,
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
  expect(hostState.state.journal).toEqual([{ id: "fact-1", round: 20, text: ACTION_PUBLIC_TEXT }]);
  expect(hostState.state.frise).toEqual([{ factId: "fact-1", round: 20 }]);
  expect(JSON.stringify(hostMessages)).not.toContain(ACTION_PRIVATE_TEXT);
  expect(JSON.stringify(hostState)).not.toContain("abstention");
  expect(JSON.stringify(hostState)).not.toContain("locks");
  expect(JSON.stringify(hostState)).not.toContain("accusations");

  const aliceMessages = filterOutboundMessages(room, alice);
  expect(aliceMessages).toContainEqual({
    type: "private_reading",
    reading: { id: "reading-1", actorId: "alice", round: 20, text: ACTION_PRIVATE_TEXT },
  });

  const bobMessages = filterOutboundMessages(room, bob);
  expect(bobMessages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(bobMessages)).not.toContain(ACTION_PRIVATE_TEXT);
});

test("resolveRoundTurn ne mute jamais l'état d'entrée", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: "suspect-1", mobileId: "mobile-1" },
  };
  const state = makeState({
    budget: lastRoundBudget(1),
    locks,
    journal: [{ id: "fact-0", round: 19, text: "Fait précédent." }],
    frise: [{ factId: "fact-0", round: 19 }],
  });
  const snapshot = structuredClone(state);

  const result = resolveRoundTurn(state, ACTION_TURN, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  expect(state).toEqual(snapshot);
  expect(result.state).not.toBe(state);
  expect(result.state.journal).not.toBe(state.journal);
  expect(result.state.frise).not.toBe(state.frise);
  expect(result.state.readings).not.toBe(state.readings);
  expect(result.state.budget).not.toBe(state.budget);
  expect(result.state.journal).toHaveLength(2);
  expect(state.journal).toHaveLength(1);
  expect(result.state.frise[1]).toEqual({ factId: "fact-2", round: 20 });
  expect(result.state.readings[0]).toEqual({
    id: "reading-1",
    actorId: "alice",
    round: 20,
    text: ACTION_PRIVATE_TEXT,
  });
});

const ACTION_1 = "action-1";

test("submitRoundTurn engage l'action une seule fois et enregistre l'actionId scopé", () => {
  const state = makeState();
  const snapshot = structuredClone(state);

  const result = submitRoundTurn(state, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la première soumission doit être acceptée");
  }
  const next = result.state;
  expect(next.budget.creditsRemaining.Fouille).toBe(state.budget.creditsRemaining.Fouille - 1);
  expect(next.budget.turnsRemaining).toBe(state.budget.turnsRemaining - 1);
  expect(next.journal).toHaveLength(1);
  expect(next.frise).toHaveLength(1);
  expect(next.readings).toEqual([
    { id: "reading-1", actorId: "alice", round: 1, text: ACTION_PRIVATE_TEXT },
  ]);
  expect(next.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
  expect(state).toEqual(snapshot);
});

test("le rejeu de la même soumission ne produit aucun double effet", () => {
  const state = makeState();
  const first = submitRoundTurn(state, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);
  if (!first.ok) {
    throw new Error("la première soumission doit être acceptée");
  }
  const afterFirst = first.state;
  const snapshot = structuredClone(afterFirst);

  const replay = submitRoundTurn(afterFirst, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);

  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu d'une soumission traitée doit être idempotent");
  }
  expect(replay.state).toBe(afterFirst);
  expect(replay.state.budget.creditsRemaining).toEqual(afterFirst.budget.creditsRemaining);
  expect(replay.state.budget.turnsRemaining).toBe(afterFirst.budget.turnsRemaining);
  expect(replay.state.journal).toEqual(afterFirst.journal);
  expect(replay.state.journal).toHaveLength(1);
  expect(replay.state.frise).toEqual(afterFirst.frise);
  expect(replay.state.frise).toHaveLength(1);
  expect(replay.state.readings).toEqual(afterFirst.readings);
  expect(replay.state.readings).toHaveLength(1);
  expect(replay.state.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
  expect(afterFirst).toEqual(snapshot);
});

test("un refus métier ne consomme rien ni n'enregistre l'actionId, puis la même actionId est acceptée après correction", () => {
  const refusedState = makeState({
    cardHolders: { ...CARD_HOLDERS, Fouille: "bob" },
  });
  const snapshot = structuredClone(refusedState);

  const refused = submitRoundTurn(refusedState, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);

  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("un joueur sans la carte doit être refusé");
  }
  expect(refused.code).toBe("ROLE_CARD_NOT_HELD");
  expect(refused.state).toEqual(snapshot);
  expect(refused.state.budget).toEqual(refusedState.budget);
  expect(refused.state.journal).toEqual([]);
  expect(refused.state.frise).toEqual([]);
  expect(refused.state.readings).toEqual([]);
  expect(refused.state.processedActionIds).toEqual([]);

  const corrected = makeState({ cardHolders: { ...CARD_HOLDERS, Fouille: "alice" } });
  const accepted = submitRoundTurn(corrected, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);

  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("la même actionId doit être acceptée une fois la carte détenue");
  }
  expect(accepted.state.budget.creditsRemaining.Fouille).toBe(
    corrected.budget.creditsRemaining.Fouille - 1,
  );
  expect(accepted.state.budget.turnsRemaining).toBe(corrected.budget.turnsRemaining - 1);
  expect(accepted.state.journal).toHaveLength(1);
  expect(accepted.state.frise).toHaveLength(1);
  expect(accepted.state.readings).toHaveLength(1);
  expect(accepted.state.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
});

test("deux acteurs différents avec le même actionId exercent chacun leur action", () => {
  const state = makeState({
    cardHolders: { ...CARD_HOLDERS, Fouille: "alice", Interrogatoire: "bob" },
  });
  const interrogated = MOVE_INVESTIGATION.suspects.find(
    (suspect) => suspect.initialLocationId === MOVE_INVESTIGATION.startLocationId,
  );
  if (interrogated === undefined) {
    throw new Error("un suspect doit être présent au lieu de départ");
  }
  const bobTurn: RoundTurn = {
    kind: "action",
    actorId: "bob",
    family: "Interrogatoire",
    target: { type: "suspect", suspectId: interrogated.id, question: "ou_etiez_vous" },
  };

  const aliceResult = submitRoundTurn(state, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);
  if (!aliceResult.ok) {
    throw new Error("l'action d'Alice doit être acceptée");
  }
  const bobResult = submitRoundTurn(aliceResult.state, ACTION_1, bobTurn, MOVE_INVESTIGATION);

  expect(bobResult.ok).toBe(true);
  if (!bobResult.ok) {
    throw new Error("l'action de Bob doit être acceptée");
  }
  const next = bobResult.state;
  expect(next.journal).toHaveLength(2);
  expect(next.frise).toHaveLength(2);
  expect(next.readings).toHaveLength(2);
  expect(next.budget.turnsRemaining).toBe(state.budget.turnsRemaining - 2);
  expect(next.budget.creditsRemaining.Fouille).toBe(state.budget.creditsRemaining.Fouille - 1);
  expect(next.budget.creditsRemaining.Interrogatoire).toBe(
    state.budget.creditsRemaining.Interrogatoire - 1,
  );
  expect(next.processedActionIds).toEqual([
    submissionKey("alice", "action-1"),
    submissionKey("bob", "action-1"),
  ]);
});

test("une soumission en phase reveal renvoie PHASE_CLOSED sans mutation même avec un actionId déjà traité", () => {
  const revealed = makeState({
    phase: "reveal",
    budget: lastRoundBudget(0),
    processedActionIds: [submissionKey("alice", "action-1")],
  });
  const snapshot = structuredClone(revealed);

  const result = submitRoundTurn(revealed, ACTION_1, ACTION_TURN);

  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("la phase reveal doit être close");
  }
  expect(result.code).toBe("PHASE_CLOSED");
  expect(result.message).toEqual({
    type: "error",
    code: "PHASE_CLOSED",
    message: ERROR_MESSAGES.PHASE_CLOSED,
  });
  expect(result.state).toBe(revealed);
  expect(result.state).toEqual(snapshot);
  expect(revealed).toEqual(snapshot);
});

test("en 20e manche, la révélation forcée n'est déclenchée qu'une fois et le rejeu renvoie PHASE_CLOSED", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: "suspect-1", mobileId: "mobile-1" },
  };
  const state = makeState({ budget: lastRoundBudget(1), locks });

  const first = submitRoundTurn(state, ACTION_1, ACTION_TURN, MOVE_INVESTIGATION);

  expect(first.ok).toBe(true);
  if (!first.ok) {
    throw new Error("l'action de la 20e manche doit être acceptée");
  }
  const revealed = first.state;
  expect(revealed.phase).toBe("reveal");
  expect(revealed.journal).toHaveLength(1);
  expect(revealed.frise).toHaveLength(1);
  expect(revealed.readings).toHaveLength(1);
  expect(revealed.accusations).toEqual([
    {
      playerId: "alice",
      status: "locked",
      suspectId: "suspect-1",
      mobileId: "mobile-1",
    },
    { playerId: "bob", status: "abstention" },
  ]);
  expect(revealed.processedActionIds).toEqual([submissionKey("alice", "action-1")]);
  const snapshot = structuredClone(revealed);

  const replay = submitRoundTurn(revealed, ACTION_1, ACTION_TURN);

  expect(replay.ok).toBe(false);
  if (replay.ok) {
    throw new Error("le rejeu après révélation doit être refusé");
  }
  expect(replay.code).toBe("PHASE_CLOSED");
  expect(replay.message).toEqual({
    type: "error",
    code: "PHASE_CLOSED",
    message: ERROR_MESSAGES.PHASE_CLOSED,
  });
  expect(replay.state).toBe(revealed);
  expect(replay.state).toEqual(snapshot);

  const late = submitRoundTurn(revealed, "action-2", ACTION_TURN);
  expect(late.ok).toBe(false);
  if (late.ok) {
    throw new Error("une nouvelle soumission après révélation doit être refusée");
  }
  expect(late.code).toBe("PHASE_CLOSED");
  expect(late.state).toBe(revealed);
  expect(revealed.journal).toHaveLength(1);
  expect(revealed.accusations).toEqual(snapshot.accusations);
});

test("un déplacement en lobby ou en révélation est refusé PHASE_CLOSED sans mutation", () => {
  const move: RoundTurn = { kind: "move", actorId: "alice", destinationId: "cuisine" };
  for (const phase of ["lobby", "reveal"] as const) {
    const state = makeState({
      phase,
      budget: phase === "reveal" ? lastRoundBudget(0) : initialTurnBudget(),
      positions: { alice: "salon", bob: "salon" },
    });
    const snapshot = structuredClone(state);

    const result = resolveRoundTurn(state, move, MOVE_INVESTIGATION);

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error(`la phase ${phase} ne doit pas accepter de déplacement`);
    }
    expect(result.code).toBe("PHASE_CLOSED");
    if (result.code !== "PHASE_CLOSED") {
      throw new Error("le code d'erreur doit être PHASE_CLOSED");
    }
    expect(result.message).toEqual({
      type: "error",
      code: "PHASE_CLOSED",
      message: ERROR_MESSAGES.PHASE_CLOSED,
    });
    expect(result.state).toBe(state);
    expect(result.state).toEqual(snapshot);
    expect(state.positions).toEqual({ alice: "salon", bob: "salon" });
    expect(state.journal).toEqual([]);
    expect(state.frise).toEqual([]);
    expect(state.budget).toEqual(snapshot.budget);
  }
});
