import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import {
  type ActionFamily,
  type Evidence,
  generateInvestigation,
  type Investigation,
} from "@enquete/engine";
import { ERROR_MESSAGES, SECRET_REVEALED, type ServerMessage } from "@enquete/protocol";
import { handleClientMessage, RoomManager } from "../src/index";
import {
  type RoundErrorCode,
  type RoundState,
  type RoundTurn,
  type resolveRoundTurn,
  submitRoundTurn,
} from "../src/machine/round-resolution";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages, type RoomPrivacyState } from "../src/privacy/filter";

const SEED = "mendarium-confidentialite";
const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

type RoleFamily = "Fouille" | "Analyse" | "Archives";

interface FamilyCase {
  readonly family: RoleFamily;
  readonly wrongFamily: ActionFamily;
  readonly select: (investigation: Investigation) => Evidence | undefined;
}

const CASES: readonly FamilyCase[] = [
  {
    family: "Fouille",
    wrongFamily: "Analyse",
    select: (investigation) =>
      investigation.evidence.find(
        (evidence) =>
          evidence.action.family === "Fouille" &&
          evidence.action.target.type === "poi" &&
          evidence.requires.length === 0,
      ),
  },
  {
    family: "Analyse",
    wrongFamily: "Archives",
    select: (investigation) =>
      investigation.evidence.find(
        (evidence) =>
          evidence.role === "analysis" &&
          evidence.action.family === "Analyse" &&
          evidence.secretOf !== null,
      ),
  },
  {
    family: "Archives",
    wrongFamily: "Fouille",
    select: (investigation) =>
      investigation.evidence.find(
        (evidence) =>
          evidence.action.family === "Archives" &&
          evidence.action.target.type === "poi" &&
          evidence.requires.length === 0,
      ),
  },
];

function makeInvestigation() {
  return structuredClone(generateInvestigation(SEED, getTheme("mendarium-manoir")));
}

function requireEvidence(investigation: Investigation, testCase: FamilyCase): Evidence {
  const evidence = testCase.select(investigation);
  if (evidence === undefined) {
    throw new Error(`une preuve ${testCase.family} doit exister`);
  }
  return evidence;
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

function stateFor(evidence: Evidence): RoundState {
  return makeState({
    positions: { alice: evidence.action.locationId, bob: "salon" },
    heldEvidenceIds: { alice: [...evidence.requires] },
  });
}

function actionTurn(
  evidence: Evidence,
  family: ActionFamily = evidence.action.family,
  actorId = "alice",
): RoundTurn {
  const target = evidence.action.target;
  if (target.type === "suspect") {
    throw new Error("les preuves de rôle de test ne visent pas un suspect");
  }
  return {
    kind: "action",
    actorId,
    family,
    target:
      target.type === "poi"
        ? { type: "poi", poiId: target.poiId }
        : { type: "analysis", itemId: target.itemId },
    evidenceId: evidence.id,
  };
}

function expectedTexts(
  evidence: Evidence,
  family: RoleFamily,
): { readonly publicFactText: string; readonly privateReadingText: string } {
  const pack = getTheme("mendarium-manoir");
  if (family === "Analyse") {
    const locationName =
      pack.locations.find((location) => location.id === evidence.action.locationId)?.name ??
      evidence.action.locationId;
    return {
      publicFactText: `Analyse — ${locationName} : une pièce est examinée au créneau ${evidence.slot}.`,
      privateReadingText: evidence.text,
    };
  }
  const target = evidence.action.target;
  if (target.type !== "poi") {
    throw new Error("une preuve de rôle POI doit viser un POI");
  }
  const foundText = pack.narration.pois[target.poiId]?.foundText;
  if (foundText === undefined) {
    throw new Error(`le pack doit fournir foundText pour ${target.poiId}`);
  }
  return { publicFactText: evidence.text, privateReadingText: foundText };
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

function roomFor(investigation: Investigation, state: RoundState): RoomPrivacyState {
  return {
    roomCode: "ROOM-ROLES",
    phase: state.phase,
    investigation,
    readings: state.readings,
    journal: state.journal,
    frise: state.frise,
    notebook: state.notebook,
    connectedPlayers: 0,
  };
}

test("chaque rôle exige sa carte et consomme exactement 1 crédit de sa famille", () => {
  const investigation = makeInvestigation();

  for (const testCase of CASES) {
    const evidence = requireEvidence(investigation, testCase);
    const base = stateFor(evidence);
    const turn = actionTurn(evidence);

    const withoutCard = makeState({
      ...base,
      cardHolders: { ...CARD_HOLDERS, [testCase.family]: "bob" },
    });
    const cardSnapshot = structuredClone(withoutCard);
    const refusedCard = submitRoundTurn(withoutCard, "no-card", turn, investigation);
    expectRefused(refusedCard, "ROLE_CARD_NOT_HELD");
    expect(refusedCard.state).toEqual(cardSnapshot);
    expect(refusedCard.state.processedActionIds).toEqual([]);

    const withoutCredit = makeState({
      ...base,
      budget: {
        ...initialTurnBudget(),
        creditsRemaining: {
          ...initialTurnBudget().creditsRemaining,
          [testCase.family]: 0,
        },
      },
    });
    const creditSnapshot = structuredClone(withoutCredit);
    const refusedCredit = submitRoundTurn(withoutCredit, "no-credit", turn, investigation);
    expectRefused(refusedCredit, "OUT_OF_CREDITS");
    expect(refusedCredit.state).toEqual(creditSnapshot);
    expect(refusedCredit.state.processedActionIds).toEqual([]);

    const accepted = submitRoundTurn(base, "action-1", turn, investigation);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) {
      throw new Error(`l'action ${testCase.family} doit être acceptée`);
    }
    const next = accepted.state;
    expect(next.budget.turnsRemaining).toBe(19);
    expect(next.budget.creditsRemaining[testCase.family]).toBe(
      base.budget.creditsRemaining[testCase.family] - 1,
    );
    for (const other of ["Fouille", "Interrogatoire", "Analyse", "Archives"] as const) {
      if (other !== testCase.family) {
        expect(next.budget.creditsRemaining[other]).toBe(base.budget.creditsRemaining[other]);
      }
    }
    expect(next.heldEvidenceIds.alice).toContain(evidence.id);
    const expected = expectedTexts(evidence, testCase.family);
    expect(next.journal[0]).toEqual({
      id: "fact-1",
      round: 1,
      text: expected.publicFactText,
      ...(evidence.role === "contradiction"
        ? { kind: "contradiction" as const, suspectId: evidence.subjectSuspectId }
        : {}),
    });
    expect(next.frise).toContainEqual({ factId: "fact-1", round: 1 });
    expect(next.readings).toEqual([
      { id: "reading-1", actorId: "alice", round: 1, text: expected.privateReadingText },
    ]);
  }
});

test("chaque rôle produit un fait public dans journal et frise et une lecture privée réservée à l'acteur", () => {
  const investigation = makeInvestigation();

  for (const testCase of CASES) {
    const evidence = requireEvidence(investigation, testCase);
    const accepted = submitRoundTurn(
      stateFor(evidence),
      "action-1",
      actionTurn(evidence),
      investigation,
    );
    if (!accepted.ok) {
      throw new Error(`l'action ${testCase.family} doit être acceptée : ${accepted.code}`);
    }
    const room = roomFor(investigation, accepted.state);
    const expected = expectedTexts(evidence, testCase.family);

    const hostMessages: ServerMessage[] = filterOutboundMessages(room, { role: "host" });
    const hostState = hostMessages.find((message) => message.type === "state");
    if (hostState?.type !== "state") {
      throw new Error("l'hôte doit recevoir l'état public");
    }
    expect(hostState.state.journal[0]?.text).toBe(expected.publicFactText);
    expect(hostState.state.frise).toContainEqual({ factId: "fact-1", round: 1 });
    expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
    expect(JSON.stringify(hostMessages)).not.toContain(expected.privateReadingText);

    const bobMessages = filterOutboundMessages(room, { role: "player", playerId: "bob" });
    expect(bobMessages.some((message) => message.type === "private_reading")).toBe(false);
    expect(JSON.stringify(bobMessages)).not.toContain(expected.privateReadingText);

    const aliceMessages = filterOutboundMessages(room, { role: "player", playerId: "alice" });
    expect(aliceMessages).toContainEqual({
      type: "private_reading",
      reading: {
        id: "reading-1",
        actorId: "alice",
        round: 1,
        text: expected.privateReadingText,
      },
    });
  }
});

test("une famille différente de la preuve résolue est refusée WRONG_ACTION_FAMILY sans mutation", () => {
  const investigation = makeInvestigation();

  for (const testCase of CASES) {
    const evidence = requireEvidence(investigation, testCase);
    const state = stateFor(evidence);
    const snapshot = structuredClone(state);
    const result = submitRoundTurn(
      state,
      "wrong-family",
      actionTurn(evidence, testCase.wrongFamily),
      investigation,
    );

    expectRefused(result, "WRONG_ACTION_FAMILY");
    expect(result.state).toEqual(snapshot);
    expect(result.state.budget).toEqual(snapshot.budget);
    expect(result.state.budget.turnsRemaining).toBe(20);
    expect(result.state.budget.creditsRemaining).toEqual(snapshot.budget.creditsRemaining);
    expect(result.state.journal).toEqual([]);
    expect(result.state.frise).toEqual([]);
    expect(result.state.readings).toEqual([]);
    expect(result.state.notebook).toEqual([]);
    expect(result.state.heldEvidenceIds).toEqual(snapshot.heldEvidenceIds);
    expect(result.state.processedActionIds).toEqual([]);
    expect(state).toEqual(snapshot);
  }
});

test("manager : une famille incohérente renvoie WRONG_ACTION_FAMILY avec le message français", () => {
  const manager = new RoomManager({
    codeGenerator: () => "ROLE1",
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
  const fouilleCase = CASES.find((testCase) => testCase.family === "Fouille");
  if (fouilleCase === undefined) {
    throw new Error("le cas Fouille doit être défini");
  }
  const evidence = requireEvidence(investigation, fouilleCase);
  const target = evidence.action.target;
  if (target.type !== "poi") {
    throw new Error("la preuve Fouille de test doit viser un POI");
  }
  const before = structuredClone(manager.getRoom(roomCode));

  const messages = handleClientMessage(
    manager,
    {
      type: "submit",
      actionId: "wrong-family",
      turn: {
        kind: "action",
        family: "Analyse",
        target: { type: "poi", poiId: target.poiId },
        evidenceId: evidence.id,
      },
    },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );

  expect(messages).toEqual([
    {
      type: "error",
      code: "WRONG_ACTION_FAMILY",
      message: ERROR_MESSAGES.WRONG_ACTION_FAMILY,
    },
  ]);
  expect(ERROR_MESSAGES.WRONG_ACTION_FAMILY.length).toBeGreaterThan(0);
  expect(manager.getRoom(roomCode)).toEqual(before);
});

test("analyser une pièce prouvant un secret émet secret_revealed et publie le fait avec annotation", () => {
  const investigation = makeInvestigation();
  const analysisCase = CASES.find((testCase) => testCase.family === "Analyse");
  if (analysisCase === undefined) {
    throw new Error("le cas Analyse doit être défini");
  }
  const evidence = requireEvidence(investigation, analysisCase);
  if (evidence.role !== "analysis" || evidence.secretOf === null) {
    throw new Error("la preuve d'analyse doit porter un secret");
  }
  const innocent = investigation.suspects.find((suspect) => suspect.id === evidence.secretOf);
  if (innocent === undefined || innocent.secret.isCrime) {
    throw new Error("le secret analysé doit appartenir à un innocent");
  }

  const accepted = submitRoundTurn(
    stateFor(evidence),
    "analyse-secret",
    actionTurn(evidence),
    investigation,
  );
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error(`l'analyse doit être acceptée : ${accepted.code}`);
  }
  const next = accepted.state;
  const annotationText = `Secret découvert : ${innocent.secret.label}`;
  const expectedAnalysis = expectedTexts(evidence, "Analyse");

  expect(next.journal).toEqual([
    { id: "fact-1", round: 1, text: expectedAnalysis.publicFactText },
    {
      id: "fact-2",
      round: 1,
      text: innocent.secret.revealText,
      kind: "secret",
      suspectId: innocent.id,
    },
  ]);
  expect(next.frise).toEqual([
    { factId: "fact-1", round: 1 },
    { factId: "fact-2", round: 1 },
  ]);
  expect(next.notebook).toEqual([
    {
      suspectId: innocent.id,
      secretId: innocent.secret.id,
      factId: "fact-2",
      round: 1,
      text: annotationText,
    },
  ]);

  const room = roomFor(investigation, next);
  for (const viewer of [
    { role: "host" },
    { role: "player", playerId: "alice" },
    { role: "player", playerId: "bob" },
  ] as const) {
    const messages = filterOutboundMessages(room, viewer);
    const stateMessage = messages.find((message) => message.type === "state");
    if (stateMessage?.type !== "state") {
      throw new Error("l'état public doit être envoyé");
    }
    expect(stateMessage.state.journal).toContainEqual({
      id: "fact-2",
      round: 1,
      text: innocent.secret.revealText,
      kind: "secret",
      suspectId: innocent.id,
    });
    expect(stateMessage.state.frise).toContainEqual({ factId: "fact-2", round: 1 });
    expect(messages).toContainEqual({
      type: SECRET_REVEALED,
      suspectId: innocent.id,
      secretId: innocent.secret.id,
      factId: "fact-2",
      annotation: annotationText,
    });
  }

  const aliceMessages = filterOutboundMessages(room, { role: "player", playerId: "alice" });
  expect(aliceMessages).toContainEqual({
    type: "private_reading",
    reading: {
      id: "reading-1",
      actorId: "alice",
      round: 1,
      text: expectedAnalysis.privateReadingText,
    },
  });
  const bobMessages = filterOutboundMessages(room, { role: "player", playerId: "bob" });
  expect(bobMessages.some((message) => message.type === "private_reading")).toBe(false);
  const hostMessages = filterOutboundMessages(room, { role: "host" });
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
});
