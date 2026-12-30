import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { type Evidence, generateInvestigation, type Investigation } from "@enquete/engine";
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
    questionsBySuspect: {},
  };
  return {
    ...base,
    ...overrides,
    positions: {
      alice: "salon",
      bob: "salon",
      ...(overrides.positions ?? {}),
    },
  };
}

function requireEvidence(
  investigation: Investigation,
  predicate: (evidence: Evidence) => boolean,
  message: string,
): Evidence {
  const evidence = investigation.evidence.find(predicate);
  if (evidence === undefined) {
    throw new Error(message);
  }
  return evidence;
}

function otherLocation(investigation: Investigation, excludedId: string): string {
  const location = investigation.locations.find((candidate) => candidate.id !== excludedId);
  if (location === undefined) {
    throw new Error("un autre lieu doit exister");
  }
  return location.id;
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
  const start = investigation.startLocationId;
  const target = requireEvidence(
    investigation,
    (evidence) =>
      evidence.action.target.type === "poi" &&
      evidence.action.locationId !== start &&
      evidence.requires.length === 0,
    "une preuve de POI hors du départ doit exister",
  );
  if (target.action.target.type !== "poi") {
    throw new Error("la preuve de test doit viser un POI");
  }
  const state = makeState({ positions: { alice: start, bob: start } });
  const snapshot = structuredClone(state);
  const turn = actionTurn({
    family: target.action.family,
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

  const moved = makeState({
    positions: { alice: target.action.locationId, bob: start },
  });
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
  const start = investigation.startLocationId;
  const target = requireEvidence(
    investigation,
    (evidence) => evidence.action.locationId !== start && evidence.requires.length === 0,
    "une preuve hors du départ doit exister",
  );
  const state = makeState({ positions: { alice: start, bob: start } });
  const turn: RoundTurn = {
    kind: "action",
    actorId: "alice",
    family: target.action.family,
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
  const start = investigation.startLocationId;
  const away = culprit.initialLocationId === start ? otherLocation(investigation, start) : start;

  const state = makeState({ positions: { alice: away, bob: start } });
  const turn = actionTurn({
    family: "Interrogatoire",
    target: { type: "suspect", suspectId: culprit.id, question: "ou_etiez_vous" },
  });

  const refused = resolveRoundTurn(state, turn, investigation);
  expectRefused(refused, "TARGET_NOT_HERE");

  const atCulprit = makeState({
    positions: { alice: culprit.initialLocationId, bob: start },
  });
  const accepted = resolveRoundTurn(atCulprit, turn, investigation);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("le suspect doit être ciblable depuis son lieu");
  }

  const edge = investigation.edges[0];
  if (edge === undefined) {
    throw new Error("une arête doit exister");
  }
  const [first, second] = edge;
  const destination = first === start ? second : first;
  const moved = resolveRoundTurn(
    makeState({ positions: { alice: start, bob: start } }),
    { kind: "move", actorId: "alice", destinationId: destination },
    investigation,
  );
  expect(moved.ok).toBe(true);
  if (!moved.ok) {
    throw new Error("le déplacement adjacent doit être accepté");
  }
  expect(moved.state.positions.alice).toBe(destination);
  const afterMoveCulprit = investigation.suspects.find((suspect) => suspect.id === culprit.id);
  expect(afterMoveCulprit?.initialLocationId).toBe(culprit.initialLocationId);
  expect(moved.state.positions[culprit.id]).toBeUndefined();
});

test("une confrontation ne vise un suspect que dans son lieu", () => {
  const investigation = makeInvestigation();
  const confrontation = requireEvidence(
    investigation,
    (evidence) => evidence.role === "secret_proof" && evidence.action.target.type === "suspect",
    "une preuve de confrontation doit viser un suspect",
  );
  if (confrontation.action.target.type !== "suspect") {
    throw new Error("la preuve de confrontation doit viser un suspect");
  }
  const locationId = confrontation.action.locationId;
  const turn = actionTurn({
    family: "Interrogatoire",
    target: {
      type: "suspect",
      suspectId: confrontation.action.target.suspectId,
      question: "confronte_a_piece",
    },
    evidenceId: confrontation.id,
  });
  const held = { alice: confrontation.requires };

  const away = resolveRoundTurn(
    makeState({
      positions: { alice: otherLocation(investigation, locationId), bob: "salon" },
      heldEvidenceIds: held,
    }),
    turn,
    investigation,
  );
  expectRefused(away, "TARGET_NOT_HERE");

  const present = resolveRoundTurn(
    makeState({
      positions: { alice: locationId, bob: "salon" },
      heldEvidenceIds: held,
    }),
    turn,
    investigation,
  );
  expect(present.ok).toBe(true);
});

test("un POI verrouillé exige la pièce détenue par l'acteur, obtenue à un autre point d'intérêt", () => {
  const investigation = makeInvestigation();
  const locked = requireEvidence(
    investigation,
    (evidence) =>
      evidence.action.target.type === "poi" &&
      evidence.requires.length > 0 &&
      evidence.requires.every((requiredId) => {
        const required = investigation.evidence.find((item) => item.id === requiredId);
        return required !== undefined && required.requires.length === 0;
      }),
    "un POI verrouillé par une pièce sans prérequis doit exister",
  );
  if (locked.action.target.type !== "poi") {
    throw new Error("la preuve verrouillée doit viser un POI");
  }
  const requiredId = locked.requires[0];
  if (requiredId === undefined) {
    throw new Error("le verrou doit avoir un prérequis");
  }
  const key = investigation.evidence.find((evidence) => evidence.id === requiredId);
  if (key === undefined || key.action.target.type !== "poi") {
    throw new Error("la pièce prérequise doit viser un POI");
  }
  expect(locked.action.target.poiId).not.toBe(key.action.target.poiId);

  const base = makeState({
    positions: { alice: locked.action.locationId, bob: investigation.startLocationId },
  });
  const snapshot = structuredClone(base);
  const lockedTurn = actionTurn({
    family: locked.action.family,
    target: { type: "poi", poiId: locked.action.target.poiId },
    evidenceId: locked.id,
  });

  const refused = submitRoundTurn(base, "locked-1", lockedTurn, investigation);
  expectRefused(refused, "TARGET_LOCKED");
  expect(refused.state).toEqual(snapshot);
  expect(refused.state.processedActionIds).toEqual([]);

  const keyTurn = actionTurn({
    family: key.action.family,
    target: { type: "poi", poiId: key.action.target.poiId },
    evidenceId: key.id,
  });
  const opened = submitRoundTurn(
    makeState({
      positions: { alice: key.action.locationId, bob: investigation.startLocationId },
    }),
    "key-1",
    keyTurn,
    investigation,
  );
  expect(opened.ok).toBe(true);
  if (!opened.ok) {
    throw new Error("la découverte de la pièce doit être acceptée");
  }
  expect(opened.state.heldEvidenceIds.alice).toEqual([key.id]);
  expect(opened.state.journal).toHaveLength(1);

  const bobLocked = submitRoundTurn(
    {
      ...opened.state,
      positions: { ...opened.state.positions, bob: locked.action.locationId },
    },
    "bob-locked-1",
    actionTurn({
      actorId: "bob",
      family: locked.action.family,
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
    investigation,
  );
  expectRefused(bobLocked, "TARGET_LOCKED");

  const afterKey = submitRoundTurn(
    {
      ...opened.state,
      positions: { ...opened.state.positions, alice: locked.action.locationId },
    },
    "locked-1",
    lockedTurn,
    investigation,
  );
  expect(afterKey.ok).toBe(true);
  if (!afterKey.ok) {
    throw new Error("le POI doit être déverrouillé par la pièce détenue");
  }
  expect(afterKey.state.heldEvidenceIds.alice).toEqual([key.id, locked.id]);
  expect(afterKey.state.journal).toHaveLength(2);
  expect(afterKey.state.budget.turnsRemaining).toBe(18);
});

test("les verrous s'appliquent aussi aux analyses et aux confrontations", () => {
  const investigation = makeInvestigation();
  const analysis = requireEvidence(
    investigation,
    (evidence) => evidence.action.target.type === "analysis" && evidence.requires.length > 0,
    "une preuve d'analyse verrouillée doit exister",
  );
  const analysisTarget = analysis.action.target;
  if (analysisTarget.type !== "analysis") {
    throw new Error("la preuve d'analyse doit cibler une pièce");
  }
  const analysisTurn = actionTurn({
    family: analysis.action.family,
    target: { type: "analysis", itemId: analysisTarget.itemId },
    evidenceId: analysis.id,
  });
  const analysisState = makeState({
    positions: { alice: analysis.action.locationId, bob: investigation.startLocationId },
  });
  expectRefused(resolveRoundTurn(analysisState, analysisTurn, investigation), "TARGET_LOCKED");
  const analysisUnlocked = resolveRoundTurn(
    {
      ...analysisState,
      heldEvidenceIds: { alice: analysis.requires },
    },
    analysisTurn,
    investigation,
  );
  expect(analysisUnlocked.ok).toBe(true);

  const confrontation = requireEvidence(
    investigation,
    (evidence) =>
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.requires.length > 0,
    "une confrontation verrouillée doit exister",
  );
  if (confrontation.action.target.type !== "suspect") {
    throw new Error("la confrontation doit viser un suspect");
  }
  const confrontationTurn = actionTurn({
    family: "Interrogatoire",
    target: {
      type: "suspect",
      suspectId: confrontation.action.target.suspectId,
      question: "confronte_a_piece",
    },
    evidenceId: confrontation.id,
  });
  const confrontationState = makeState({
    positions: { alice: confrontation.action.locationId, bob: investigation.startLocationId },
  });
  expectRefused(
    resolveRoundTurn(confrontationState, confrontationTurn, investigation),
    "TARGET_LOCKED",
  );

  const confrontationUnlocked = resolveRoundTurn(
    {
      ...confrontationState,
      heldEvidenceIds: { alice: confrontation.requires },
    },
    confrontationTurn,
    investigation,
  );
  expect(confrontationUnlocked.ok).toBe(true);
});

test("une cible inconnue est refusée UNKNOWN_TARGET sans mutation", () => {
  const investigation = makeInvestigation();
  const state = makeState();
  const snapshot = structuredClone(state);
  const invalidTurns: readonly RoundTurn[] = [
    actionTurn({ target: { type: "poi", poiId: "poi-inconnu" } }),
    actionTurn({
      target: { type: "suspect", suspectId: "suspect-inconnu", question: "ou_etiez_vous" },
    }),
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
  const start = investigation.startLocationId;
  const target = requireEvidence(
    investigation,
    (evidence) =>
      evidence.action.target.type === "poi" &&
      evidence.action.locationId === start &&
      evidence.requires.length === 0,
    "une preuve de POI accessible au départ doit exister",
  );
  if (target.action.target.type !== "poi") {
    throw new Error("la preuve doit viser un POI");
  }
  const state = makeState();
  const turn = actionTurn({
    family: target.action.family,
    target: { type: "poi", poiId: target.action.target.poiId },
    evidenceId: target.id,
  });
  const result = submitRoundTurn(state, "action-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action sur une cible présente doit être acceptée");
  }
  expect(result.state.readings).toHaveLength(1);
  expect(result.state.journal).toHaveLength(1);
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
  const start = investigation.startLocationId;
  const key = requireEvidence(
    investigation,
    (evidence) =>
      evidence.action.target.type === "poi" &&
      evidence.action.locationId === start &&
      evidence.requires.length === 0,
    "une pièce de départ doit exister",
  );
  const locked = requireEvidence(
    investigation,
    (evidence) =>
      evidence.action.target.type === "poi" &&
      evidence.requires.includes(key.id) &&
      evidence.action.locationId === start,
    "un POI verrouillé par la pièce de départ doit exister",
  );
  if (key.action.target.type !== "poi" || locked.action.target.type !== "poi") {
    throw new Error("les preuves de verrou doivent viser des POI");
  }

  const refused = manager.submitTurn({
    roomCode,
    actionId: "locked-1",
    turn: actionTurn({
      actorId: "player-1",
      family: locked.action.family,
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
  });
  expect(refused.ok).toBe(false);
  if (!refused.ok) {
    expect(refused.code).toBe("TARGET_LOCKED");
  }

  const opened = manager.submitTurn({
    roomCode,
    actionId: "key-1",
    turn: actionTurn({
      actorId: "player-1",
      family: key.action.family,
      target: { type: "poi", poiId: key.action.target.poiId },
      evidenceId: key.id,
    }),
  });
  expect(opened.ok).toBe(true);
  if (opened.ok) {
    expect(opened.room.heldEvidenceIds["player-1"]).toEqual([key.id]);
  }

  const unlocked = manager.submitTurn({
    roomCode,
    actionId: "locked-1",
    turn: actionTurn({
      actorId: "player-1",
      family: locked.action.family,
      target: { type: "poi", poiId: locked.action.target.poiId },
      evidenceId: locked.id,
    }),
  });
  expect(unlocked.ok).toBe(true);
  if (unlocked.ok) {
    expect(unlocked.room.heldEvidenceIds["player-1"]).toEqual([key.id, locked.id]);
  }
});

test("les messages d'erreur de ciblage sont définis", () => {
  expect(ERROR_MESSAGES.TARGET_NOT_HERE.length).toBeGreaterThan(0);
  expect(ERROR_MESSAGES.TARGET_LOCKED.length).toBeGreaterThan(0);
  expect(ERROR_MESSAGES.UNKNOWN_TARGET.length).toBeGreaterThan(0);
});
