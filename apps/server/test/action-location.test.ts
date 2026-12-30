import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import { ERROR_MESSAGES, type ServerMessage } from "@enquete/protocol";
import {
  type RoundErrorCode,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
  submitRoundTurn,
} from "../src/machine/round-resolution";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";

const SEED = "mendarium-confidentialite";
const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

function makeInvestigation() {
  return structuredClone(generateInvestigation(SEED, getTheme("mendarium-manoir")));
}

function makeState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: { ...CARD_HOLDERS },
    players: ["alice", "bob"],
    positions: { alice: "salon", bob: "salon" },
    locks: {},
    journal: [],
    frise: [],
    notebook: [],
    readings: [],
    accusations: [],
    processedActionIds: [],
    heldEvidenceIds: {},
  };
  return { ...base, ...overrides };
}

function actionTurn(overrides: Partial<Extract<RoundTurn, { kind: "action" }>> = {}): RoundTurn {
  return {
    kind: "action",
    actorId: "alice",
    family: "Fouille",
    target: { type: "poi", poiId: "salon-bougie" },
    publicText: "Alice agit.",
    privateText: "Lecture privée d'Alice.",
    ...overrides,
  };
}

function expectRefused(
  result: ReturnType<typeof resolveRoundTurn>,
  code: RoundErrorCode,
): asserts result is Extract<ReturnType<typeof resolveRoundTurn>, { ok: false }> {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error(`l'action devait être refusée (${code})`);
  }
  expect(result.code).toBe(code);
}

test("une action dont la cible n'est pas dans le lieu de l'avatar est refusée TARGET_NOT_HERE", () => {
  const investigation = makeInvestigation();
  const target = investigation.evidence.find((evidence) => evidence.id === "a-contra-i2");
  if (target === undefined || target.action.target.type !== "poi") {
    throw new Error("la preuve de test doit viser un POI");
  }
  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const snapshot = structuredClone(state);
  const turn = actionTurn({
    family: "Archives",
    target: { type: "poi", poiId: target.action.target.poiId },
    evidenceId: target.id,
  });

  const refused = submitRoundTurn(state, "action-1", turn, investigation);

  expectRefused(refused, "TARGET_NOT_HERE");
  expect(refused.state).toEqual(snapshot);
  expect(refused.state.processedActionIds).toEqual([]);
  expect(refused.state.journal).toEqual([]);
  expect(refused.state.readings).toEqual([]);
  expect(state).toEqual(snapshot);

  const moved = makeState({ positions: { alice: target.action.locationId, bob: "salon" } });
  const accepted = submitRoundTurn(moved, "action-1", turn, investigation);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("l'action doit être acceptée dans le lieu de la cible");
  }
  expect(accepted.state.journal).toHaveLength(1);
  expect(accepted.state.budget.turnsRemaining).toBe(19);
  expect(accepted.state.heldEvidenceIds.alice).toEqual([target.id]);
});

test("une action identifiée seulement par son evidenceId valide le lieu de sa cible", () => {
  const investigation = makeInvestigation();
  const target = investigation.evidence.find((evidence) => evidence.id === "a-contra-i2");
  if (target === undefined) {
    throw new Error("la preuve de test doit exister");
  }
  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const turn: RoundTurn = {
    kind: "action",
    actorId: "alice",
    family: "Archives",
    publicText: "Alice consulte les archives.",
    privateText: "Lecture privée d'Alice.",
    evidenceId: target.id,
  };

  const result = resolveRoundTurn(state, turn, investigation);
  expectRefused(result, "TARGET_NOT_HERE");
  expect(result.state).toEqual(state);
});

test("un suspect hors du lieu de l'avatar est introuvable et demeure à sa position fixe", () => {
  const investigation = makeInvestigation();
  const culprit = investigation.suspects.find((suspect) => suspect.id === investigation.culpritId);
  if (culprit === undefined) {
    throw new Error("le coupable doit exister");
  }
  expect(culprit.initialLocationId).toBe("cave");

  const state = makeState({ positions: { alice: "salon", bob: "salon" } });
  const turn = actionTurn({
    family: "Interrogatoire",
    target: { type: "suspect", suspectId: culprit.id },
  });

  const refused = resolveRoundTurn(state, turn, investigation);
  expectRefused(refused, "TARGET_NOT_HERE");

  const atCulprit = makeState({ positions: { alice: "cave", bob: "salon" } });
  const accepted = resolveRoundTurn(atCulprit, turn, investigation);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("le suspect doit être ciblable depuis son lieu");
  }

  const moved = resolveRoundTurn(
    makeState({ positions: { alice: "salon", bob: "salon" } }),
    { kind: "move", actorId: "alice", destinationId: "cuisine" },
    investigation,
  );
  expect(moved.ok).toBe(true);
  if (!moved.ok) {
    throw new Error("le déplacement adjacent doit être accepté");
  }
  const afterMoveCulprit = investigation.suspects.find((suspect) => suspect.id === culprit.id);
  expect(afterMoveCulprit?.initialLocationId).toBe("cave");
  expect(moved.state.positions[culprit.id]).toBeUndefined();
});

test("une confrontation ne vise un suspect que dans son lieu", () => {
  const investigation = makeInvestigation();
  const confrontation = investigation.evidence.find((evidence) => evidence.id === "a-secret-i1");
  if (
    confrontation === undefined ||
    confrontation.action.target.type !== "suspect" ||
    confrontation.action.locationId !== "salon"
  ) {
    throw new Error("la preuve de confrontation de test doit viser un suspect au salon");
  }
  const turn = actionTurn({
    family: "Interrogatoire",
    target: { type: "suspect", suspectId: confrontation.action.target.suspectId },
    evidenceId: confrontation.id,
  });

  const away = resolveRoundTurn(
    makeState({ positions: { alice: "bibliotheque", bob: "salon" } }),
    turn,
    investigation,
  );
  expectRefused(away, "TARGET_NOT_HERE");

  const present = resolveRoundTurn(
    makeState({ positions: { alice: "salon", bob: "salon" } }),
    turn,
    investigation,
  );
  expect(present.ok).toBe(true);
});

test("un POI verrouillé exige la pièce détenue par l'acteur, obtenue à un autre point d'intérêt", () => {
  const investigation = makeInvestigation();
  const locked = investigation.evidence.find((evidence) => evidence.id === "a-raw");
  const key = investigation.evidence.find((evidence) => evidence.id === "a-key");
  if (
    locked === undefined ||
    locked.action.target.type !== "poi" ||
    key === undefined ||
    key.action.target.type !== "poi"
  ) {
    throw new Error("l'enquête de test doit contenir le verrou a-key/a-raw");
  }
  expect(locked.requires).toEqual(["a-key"]);
  expect(locked.action.target.poiId).not.toBe(key.action.target.poiId);

  const base = makeState({ positions: { alice: "salon", bob: "salon" } });
  const snapshot = structuredClone(base);
  const lockedTurn = actionTurn({
    family: "Fouille",
    target: { type: "poi", poiId: locked.action.target.poiId },
    evidenceId: locked.id,
  });

  const refused = submitRoundTurn(base, "locked-1", lockedTurn, investigation);
  expectRefused(refused, "POI_LOCKED");
  expect(refused.state).toEqual(snapshot);
  expect(refused.state.processedActionIds).toEqual([]);

  const keyTurn = actionTurn({
    family: "Fouille",
    target: { type: "poi", poiId: key.action.target.poiId },
    evidenceId: key.id,
  });
  const opened = submitRoundTurn(base, "key-1", keyTurn, investigation);
  expect(opened.ok).toBe(true);
  if (!opened.ok) {
    throw new Error("la découverte de la pièce doit être acceptée");
  }
  expect(opened.state.heldEvidenceIds.alice).toEqual(["a-key"]);
  expect(opened.state.journal).toHaveLength(1);

  const bobLocked = submitRoundTurn(
    opened.state,
    "bob-locked-1",
    actionTurn({
      actorId: "bob",
      family: "Fouille",
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
    investigation,
  );
  expectRefused(bobLocked, "POI_LOCKED");

  const afterKey = submitRoundTurn(opened.state, "locked-1", lockedTurn, investigation);
  expect(afterKey.ok).toBe(true);
  if (!afterKey.ok) {
    throw new Error("le POI doit être déverrouillé par la pièce détenue");
  }
  expect(afterKey.state.heldEvidenceIds.alice).toEqual(["a-key", "a-raw"]);
  expect(afterKey.state.journal).toHaveLength(2);
  expect(afterKey.state.budget.turnsRemaining).toBe(18);
});

test("une cible inconnue est refusée UNKNOWN_TARGET sans mutation", () => {
  const investigation = makeInvestigation();
  const state = makeState();
  const snapshot = structuredClone(state);
  const invalidTurns: readonly RoundTurn[] = [
    actionTurn({ target: { type: "poi", poiId: "poi-inconnu" } }),
    actionTurn({ target: { type: "suspect", suspectId: "suspect-inconnu" } }),
    actionTurn({ target: { type: "analysis", itemId: "preuve-inconnue" } }),
    actionTurn({ evidenceId: "preuve-inconnue" }),
    {
      kind: "action",
      actorId: "alice",
      family: "Fouille",
      publicText: "Alice agit sans cible.",
      privateText: "Lecture privée d'Alice.",
    },
  ];

  for (const turn of invalidTurns) {
    const result = resolveRoundTurn(state, turn, investigation);
    expectRefused(result, "UNKNOWN_TARGET");
    expect(result.state).toEqual(snapshot);
  }
});

test("une action visant une cible valide transmet la lecture privée et le fait public", () => {
  const investigation = makeInvestigation();
  const key = investigation.evidence.find((evidence) => evidence.id === "a-key");
  if (key === undefined || key.action.target.type !== "poi") {
    throw new Error("la preuve a-key doit exister");
  }
  const state = makeState();
  const turn = actionTurn({
    family: "Fouille",
    target: { type: "poi", poiId: key.action.target.poiId },
    evidenceId: key.id,
  });
  const result = submitRoundTurn(state, "action-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action sur une cible présente doit être acceptée");
  }
  const hostMessages: ServerMessage[] = filterOutboundMessages(
    {
      roomCode: "ROOM-LOCATION",
      phase: result.state.phase,
      investigation,
      readings: result.state.readings,
      journal: result.state.journal,
      frise: result.state.frise,
      notebook: result.state.notebook,
      connectedPlayers: 0,
    },
    { role: "host" },
  );
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
});

test("le gestionnaire de room conserve les pièces détenues et applique les verrous", () => {
  const manager = new RoomManager({
    codeGenerator: () => "LOC01",
    hostTokenGenerator: () => "host-token",
    initialRoleCardHolders: {
      Fouille: "player-1",
      Interrogatoire: "player-1",
      Analyse: "player-1",
      Archives: "player-1",
    },
  });
  const created = manager.createRoom({ themeId: "mendarium-manoir", seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  manager.joinRoom({ roomCode });
  manager.joinRoom({ roomCode });
  const started = manager.startGame({ roomCode, hostToken: "host-token" });
  expect(started.ok).toBe(true);
  const investigation = created.room.investigation;
  const key = investigation.evidence.find((evidence) => evidence.id === "a-key");
  const locked = investigation.evidence.find((evidence) => evidence.id === "a-raw");
  if (
    key === undefined ||
    key.action.target.type !== "poi" ||
    locked === undefined ||
    locked.action.target.type !== "poi"
  ) {
    throw new Error("les preuves de verrou doivent exister");
  }

  const refused = manager.submitTurn({
    roomCode,
    actionId: "locked-1",
    turn: actionTurn({
      actorId: "player-1",
      family: "Fouille",
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
  });
  expect(refused.ok).toBe(false);
  if (!refused.ok) {
    expect(refused.code).toBe("POI_LOCKED");
  }

  const opened = manager.submitTurn({
    roomCode,
    actionId: "key-1",
    turn: actionTurn({
      actorId: "player-1",
      family: "Fouille",
      target: { type: "poi", poiId: key.action.target.poiId },
      evidenceId: key.id,
    }),
  });
  expect(opened.ok).toBe(true);
  if (opened.ok) {
    expect(opened.room.heldEvidenceIds["player-1"]).toEqual(["a-key"]);
  }

  const unlocked = manager.submitTurn({
    roomCode,
    actionId: "locked-1",
    turn: actionTurn({
      actorId: "player-1",
      family: "Fouille",
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
  });
  expect(unlocked.ok).toBe(true);
  if (unlocked.ok) {
    expect(unlocked.room.heldEvidenceIds["player-1"]).toEqual(["a-key", "a-raw"]);
  }
});

test("les messages d'erreur de ciblage sont définis", () => {
  expect(ERROR_MESSAGES.TARGET_NOT_HERE.length).toBeGreaterThan(0);
  expect(ERROR_MESSAGES.POI_LOCKED.length).toBeGreaterThan(0);
  expect(ERROR_MESSAGES.UNKNOWN_TARGET.length).toBeGreaterThan(0);
});
