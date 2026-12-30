import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { type ActionFamily, generateInvestigation } from "@enquete/engine";
import { SECRET_REVEALED, type ServerMessage, type Viewer } from "@enquete/protocol";
import { type RoundState, type RoundTurn, resolveRoundTurn } from "../src/machine/round-resolution";
import { findSecretDiscovery } from "../src/machine/secret-discovery";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages, type RoomPrivacyState } from "../src/privacy/filter";

const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

const REQUIRED_PIECES = [
  ...new Set(
    generateInvestigation("objective-facts", getTheme("mendarium-manoir")).evidence.flatMap(
      (evidence) => evidence.requires,
    ),
  ),
];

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
    heldEvidenceIds: { alice: REQUIRED_PIECES },
    questionsBySuspect: {},
  };
  return { ...base, ...overrides };
}

function actionTurn(evidenceId: string, family: ActionFamily = "Interrogatoire"): RoundTurn {
  return {
    kind: "action",
    actorId: "alice",
    family,
    publicText: `Alice tente une action (${family}).`,
    privateText: "Indice privé.",
    evidenceId,
  };
}

function makeInvestigation(seed = "objective-facts") {
  return structuredClone(generateInvestigation(seed, getTheme("mendarium-manoir")));
}

function requireFind<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw new Error(message);
  }
  return value;
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, keys);
    }
    return keys;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

test("une preuve secret_proof révèle le secret d'un innocent par un fait public et annote le carnet", () => {
  const investigation = makeInvestigation();
  const secretProof = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "secret_proof" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "au moins une preuve secret_proof doit viser un innocent",
  );
  const innocent = requireFind(
    investigation.suspects.find((suspect) => suspect.id === secretProof.secretOf),
    "le suspect visé par la preuve doit exister",
  );
  const secretProofTarget = secretProof.action.target;
  if (secretProofTarget.type !== "suspect") {
    throw new Error("la preuve secret_proof doit viser un suspect");
  }
  const confronted = requireFind(
    investigation.suspects.find((suspect) => suspect.id === secretProofTarget.suspectId),
    "le suspect confronté doit exister",
  );
  const state = makeState();
  const snapshot = structuredClone(state);

  const result = resolveRoundTurn(state, actionTurn(secretProof.id), investigation);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action doit être acceptée");
  }
  const next = result.state;

  expect(next.journal).toEqual([
    {
      id: "fact-1",
      round: 1,
      text: `Confrontation avec ${confronted.name} : une pièce contredit sa version.`,
    },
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
      text: `Secret découvert : ${innocent.secret.label}`,
    },
  ]);
  expect(next.notebook[0]?.text).toContain(innocent.secret.label);

  expect(state).toEqual(snapshot);
  expect(next).not.toBe(state);
  expect(next.journal).not.toBe(state.journal);
  expect(next.frise).not.toBe(state.frise);
  expect(next.notebook).not.toBe(state.notebook);
});

test("une preuve d'analyse (action.family Analyse) révèle le secret de l'innocent ciblé", () => {
  const investigation = makeInvestigation();
  const analysis = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "analysis" &&
        evidence.action.family === "Analyse" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "une preuve d'analyse doit viser un innocent",
  );
  const innocent = requireFind(
    investigation.suspects.find((suspect) => suspect.id === analysis.secretOf),
    "le suspect analysé doit exister",
  );

  const result = resolveRoundTurn(makeState(), actionTurn(analysis.id, "Analyse"), investigation);

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action d'analyse doit être acceptée");
  }
  expect(result.state.notebook).toHaveLength(1);
  expect(result.state.notebook[0]).toEqual({
    suspectId: innocent.id,
    secretId: innocent.secret.id,
    factId: "fact-2",
    round: 1,
    text: `Secret découvert : ${innocent.secret.label}`,
  });
  expect(result.state.journal[1]).toEqual({
    id: "fact-2",
    round: 1,
    text: innocent.secret.revealText,
    kind: "secret",
    suspectId: innocent.id,
  });
});

test("une preuve de contradiction ne déclenche pas de découverte de secret", () => {
  const investigation = makeInvestigation();
  const contradiction = requireFind(
    investigation.evidence.find(
      (evidence) => evidence.role === "contradiction" && evidence.secretOf !== null,
    ),
    "une preuve de contradiction doit viser un suspect",
  );
  const state = makeState({
    positions: { alice: contradiction.action.locationId, bob: "salon" },
  });

  const discovery = findSecretDiscovery({
    investigation,
    evidenceId: contradiction.id,
    existingAnnotations: [],
    family: "Archives",
  });
  const result = resolveRoundTurn(state, actionTurn(contradiction.id, "Archives"), investigation);

  expect(discovery).toBeNull();
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action doit être acceptée");
  }
  expect(result.state.notebook).toEqual([]);
  expect(result.state.journal).toHaveLength(1);
  expect(result.state.journal[0]).toEqual({
    id: "fact-1",
    round: 1,
    text: "Alice tente une action (Archives).",
    kind: "contradiction",
    suspectId: contradiction.subjectSuspectId,
  });
  expect(result.state.frise).toHaveLength(1);
});

test("une preuve secret_proof jouée avec une famille différente ne révèle pas de secret", () => {
  const investigation = makeInvestigation();
  const secretProof = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "secret_proof" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "au moins une preuve secret_proof doit viser un innocent",
  );
  const state = makeState();

  expect(
    findSecretDiscovery({
      investigation,
      evidenceId: secretProof.id,
      existingAnnotations: [],
      family: "Fouille",
    }),
  ).toBeNull();

  const result = resolveRoundTurn(state, actionTurn(secretProof.id, "Fouille"), investigation);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("une famille différente doit être refusée");
  }
  expect(result.code).toBe("WRONG_ACTION_FAMILY");
  expect(result.state).toEqual(state);
  expect(result.state.notebook).toEqual([]);
  expect(result.state.journal).toEqual([]);
});

test("une preuve d'analyse jouée avec la famille Interrogatoire ne révèle pas de secret", () => {
  const investigation = makeInvestigation();
  const analysis = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "analysis" &&
        evidence.action.family === "Analyse" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "une preuve d'analyse doit viser un innocent",
  );
  const state = makeState();

  expect(
    findSecretDiscovery({
      investigation,
      evidenceId: analysis.id,
      existingAnnotations: [],
      family: "Interrogatoire",
    }),
  ).toBeNull();

  const result = resolveRoundTurn(state, actionTurn(analysis.id, "Interrogatoire"), investigation);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("une famille différente doit être refusée");
  }
  expect(result.code).toBe("WRONG_ACTION_FAMILY");
  expect(result.state).toEqual(state);
  expect(result.state.notebook).toEqual([]);
  expect(result.state.journal).toEqual([]);
});

test("une preuve fournie sans investigation est refusée avant toute mutation", () => {
  const investigation = makeInvestigation();
  const secretProof = requireFind(
    investigation.evidence.find((evidence) => evidence.role === "secret_proof"),
    "une preuve secret_proof doit exister",
  );
  const state = makeState();
  const snapshot = structuredClone(state);

  const result = resolveRoundTurn(state, actionTurn(secretProof.id));

  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("l'action doit être refusée");
  }
  expect(result.code).toBe("EVIDENCE_UNVERIFIABLE");
  expect(result.state).toBe(state);
  expect(state).toEqual(snapshot);
});

test("le secret criminel du coupable n'est jamais révélé par découverte", () => {
  const investigation = makeInvestigation();
  const culprit = requireFind(
    investigation.suspects.find((suspect) => suspect.secret.isCrime),
    "le thème doit fournir un coupable",
  );
  const secretProof = requireFind(
    investigation.evidence.find((evidence) => evidence.role === "secret_proof"),
    "une preuve secret_proof doit exister",
  );
  const forged = structuredClone(investigation);
  const forgedEvidence = requireFind(
    forged.evidence.find((evidence) => evidence.id === secretProof.id),
    "la preuve clonée doit exister",
  );
  forgedEvidence.secretOf = culprit.id;
  forgedEvidence.subjectSuspectId = culprit.id;

  expect(
    findSecretDiscovery({
      investigation: forged,
      evidenceId: forgedEvidence.id,
      existingAnnotations: [],
      family: "Interrogatoire",
    }),
  ).toBeNull();

  const result = resolveRoundTurn(makeState(), actionTurn(forgedEvidence.id), forged);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("l'action doit être acceptée");
  }
  expect(result.state.notebook).toEqual([]);
  expect(result.state.journal).toHaveLength(1);
  expect(JSON.stringify(result.state.journal)).not.toContain(culprit.secret.revealText);
});

test("une découverte déjà annotée n'ajoute ni second fait ni seconde annotation", () => {
  const investigation = makeInvestigation();
  const firstProof = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "secret_proof" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "une preuve secret_proof doit viser un innocent",
  );
  const secondProof = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "secret_proof" &&
        evidence.id !== firstProof.id &&
        evidence.secretOf === firstProof.secretOf,
    ),
    "une seconde preuve secret_proof pour le même suspect doit exister",
  );
  expect(secondProof.id).not.toBe(firstProof.id);
  const innocent = requireFind(
    investigation.suspects.find((suspect) => suspect.id === firstProof.secretOf),
    "le suspect visé doit exister",
  );

  const first = resolveRoundTurn(makeState(), actionTurn(firstProof.id), investigation);
  expect(first.ok).toBe(true);
  if (!first.ok) {
    throw new Error("la première action doit être acceptée");
  }
  const afterFirst = first.state;
  expect(afterFirst.notebook).toHaveLength(1);

  expect(
    findSecretDiscovery({
      investigation,
      evidenceId: requireFind(
        secondProof,
        "une seconde preuve secret_proof pour le même suspect doit exister",
      ).id,
      existingAnnotations: afterFirst.notebook,
      family: "Interrogatoire",
    }),
  ).toBeNull();

  const second = resolveRoundTurn(
    afterFirst,
    actionTurn(
      requireFind(secondProof, "une seconde preuve secret_proof pour le même suspect doit exister")
        .id,
    ),
    investigation,
  );
  expect(second.ok).toBe(true);
  if (!second.ok) {
    throw new Error("la seconde action doit être acceptée");
  }
  expect(second.state.notebook).toEqual(afterFirst.notebook);
  expect(second.state.notebook).toHaveLength(1);
  expect(second.state.notebook[0]?.suspectId).toBe(innocent.id);
  expect(second.state.journal.filter((fact) => fact.kind === "secret")).toHaveLength(1);
  expect(second.state.journal).toHaveLength(3);
});

test("le filtre expose le carnet et un message secret_revealed objectif sans verdict ni fuite", () => {
  const investigation = makeInvestigation();
  const secretProof = requireFind(
    investigation.evidence.find(
      (evidence) =>
        evidence.role === "secret_proof" &&
        evidence.secretOf !== null &&
        investigation.suspects.some(
          (suspect) => suspect.id === evidence.secretOf && !suspect.secret.isCrime,
        ),
    ),
    "une preuve secret_proof doit viser un innocent",
  );
  const innocent = requireFind(
    investigation.suspects.find((suspect) => suspect.id === secretProof.secretOf),
    "le suspect visé doit exister",
  );
  const resolved = resolveRoundTurn(makeState(), actionTurn(secretProof.id), investigation);
  if (!resolved.ok) {
    throw new Error("l'action doit être acceptée");
  }
  const final = resolved.state;
  const room: RoomPrivacyState = {
    roomCode: "ROOM-OBJECTIF",
    phase: final.phase,
    investigation,
    readings: final.readings,
    journal: final.journal,
    frise: final.frise,
    notebook: final.notebook,
    connectedPlayers: 0,
  };

  const viewers: readonly Viewer[] = [
    { role: "host" },
    { role: "player", playerId: "alice" },
    { role: "player", playerId: "bob" },
  ];
  const forbiddenKeys = new Set([
    "innocent",
    "cleared",
    "blanchi",
    "verdict",
    "badge",
    "status",
    "isCrime",
    "revealText",
    "secret",
  ]);

  for (const viewer of viewers) {
    const messages = filterOutboundMessages(room, viewer);
    const expectedTypes: ServerMessage["type"][] =
      viewer.role === "player" && viewer.playerId === "alice"
        ? ["state", SECRET_REVEALED, "private_reading"]
        : ["state", SECRET_REVEALED];
    expect(messages.map((message) => message.type)).toEqual(expectedTypes);

    const stateMessage = messages.find((message) => message.type === "state");
    if (stateMessage?.type !== "state") {
      throw new Error("l'état public doit être envoyé");
    }
    expect(stateMessage.state.notebook).toEqual(final.notebook);

    expect(messages).toContainEqual({
      type: SECRET_REVEALED,
      suspectId: innocent.id,
      secretId: innocent.secret.id,
      factId: "fact-2",
      annotation: `Secret découvert : ${innocent.secret.label}`,
    });

    for (const key of collectKeys(messages)) {
      expect(forbiddenKeys.has(key)).toBe(false);
    }

    const serialized = JSON.stringify(messages).toLowerCase();
    expect(serialized).not.toContain("blanchi");
    expect(serialized).not.toContain("innocent");
    expect(serialized).not.toContain("cleared");
  }

  const hostMessages = filterOutboundMessages(room, { role: "host" });
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
});
