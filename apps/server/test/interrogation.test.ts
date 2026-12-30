import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import {
  generateInvestigation,
  type Investigation,
  type InvestigationSuspect,
} from "@enquete/engine";
import { ERROR_MESSAGES, QUESTION_FAMILIES } from "@enquete/protocol";
import {
  type RoundErrorCode,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
  submitRoundTurn,
} from "../src/machine/round-resolution";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { parseClientMessage } from "../src/rooms/messages";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const CARD_HOLDERS = {
  Fouille: "alice",
  Interrogatoire: "alice",
  Analyse: "alice",
  Archives: "alice",
} as const;

function makeInvestigation(): Investigation {
  return structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
}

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

function actionTurn(overrides: Partial<Extract<RoundTurn, { kind: "action" }>> = {}): RoundTurn {
  return {
    kind: "action",
    actorId: "alice",
    family: "Interrogatoire",
    target: { type: "suspect", suspectId: "inconnu", question: "ou_etiez_vous" },
    publicText: "Texte public fourni par le client.",
    privateText: "Texte privé fourni par le client.",
    ...overrides,
  };
}

function mismatchSlot(suspect: InvestigationSuspect): number {
  const length = Math.max(suspect.declaredAlibi.length, suspect.actualTimeline.length);
  for (let slot = 0; slot < length; slot += 1) {
    if (suspect.declaredAlibi[slot] !== suspect.actualTimeline[slot]) {
      return slot;
    }
  }
  return 0;
}

function sharedDeclaredSlot(asked: InvestigationSuspect, seen: InvestigationSuspect): number {
  const length = Math.max(asked.declaredAlibi.length, seen.declaredAlibi.length);
  for (let slot = 0; slot < length; slot += 1) {
    const location = asked.declaredAlibi[slot];
    if (location !== undefined && location === seen.declaredAlibi[slot]) {
      return slot;
    }
  }
  return 0;
}

function nonStartDeclaredSlot(suspect: InvestigationSuspect, startLocationId: string): number {
  for (let slot = 0; slot < suspect.declaredAlibi.length; slot += 1) {
    const location = suspect.declaredAlibi[slot];
    if (location !== undefined && location !== startLocationId) {
      return slot;
    }
  }
  return 0;
}

function hasAlibiMismatch(suspect: InvestigationSuspect): boolean {
  const length = Math.max(suspect.declaredAlibi.length, suspect.actualTimeline.length);
  for (let slot = 0; slot < length; slot += 1) {
    if (suspect.declaredAlibi[slot] !== suspect.actualTimeline[slot]) {
      return true;
    }
  }
  return false;
}

function expectedShortEvidenceLabel(investigation: Investigation, evidenceId: string): string {
  const evidence = investigation.evidence.find((candidate) => candidate.id === evidenceId);
  if (evidence === undefined) {
    throw new Error("la pièce requise doit exister");
  }
  const target = evidence.action.target;
  if (target.type === "poi") {
    const poiName = investigation.locations
      .flatMap((location) => location.pois)
      .find((poi) => poi.id === target.poiId)?.name;
    if (poiName !== undefined) {
      return poiName;
    }
  }
  switch (evidence.kind) {
    case "PRESENCE":
      return "un relevé de présence";
    case "ABSENCE":
      return "un relevé d'absence";
    case "TESTIMONY":
      return "un témoignage";
    case "DOCUMENT":
      return "un document";
    case "TRACE_OBJECT":
      return "une trace matérielle";
  }
}

function locationName(investigation: Investigation, locationId: string): string {
  const pack = getTheme(investigation.themeId);
  return pack.locations.find((location) => location.id === locationId)?.name ?? locationId;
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

test("Où étiez-vous ? produit une contradiction et la lecture du modèle sans révéler la chronologie réelle", () => {
  const investigation = makeInvestigation();
  const suspect = investigation.suspects.find(hasAlibiMismatch);
  if (suspect === undefined) {
    throw new Error("un suspect avec un alibi contradictoire doit exister");
  }
  const state = makeState({
    positions: { alice: suspect.initialLocationId, bob: investigation.startLocationId },
  });
  const turn = actionTurn({
    target: { type: "suspect", suspectId: suspect.id, question: "ou_etiez_vous" },
  });

  const result = submitRoundTurn(state, "ou-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la question d'alibi doit être acceptée");
  }
  const next = result.state;
  expect(next.journal).toHaveLength(1);
  expect(next.journal[0]?.id).toBe("fact-1");
  expect(next.journal[0]?.kind).toBe("contradiction");
  expect(next.journal[0]?.text).toMatch(
    new RegExp(
      `^Contradiction : l'alibi déclaré de ${suspect.name} ne tient pas au créneau \\d+\\.$`,
    ),
  );
  expect(next.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.id).toBe("reading-1");
  expect(next.readings[0]?.actorId).toBe("alice");
  expect(next.readings[0]?.text.length).toBeGreaterThan(0);
  expect(next.readings[0]?.text).not.toBe("Texte privé fourni par le client.");
  expect(next.readings[0]?.text).not.toContain("{");
  expect(next.notebook).toEqual([]);
  expect(next.heldEvidenceIds.alice).toBeUndefined();
  expect(next.questionsBySuspect[suspect.id]).toBe(1);

  const slot = mismatchSlot(suspect);
  const actualLocationId = suspect.actualTimeline[slot];
  if (actualLocationId !== undefined) {
    const serialized = JSON.stringify([next.journal, next.readings]);
    expect(serialized).not.toContain(actualLocationId);
    expect(serialized).not.toContain(locationName(investigation, actualLocationId));
  }
});

test("Qui avez-vous vu ? alimente la frise avec un témoignage situé sans contradiction ni secret", () => {
  const investigation = makeInvestigation();
  const asked = investigation.suspects[0];
  const seen = investigation.suspects.find((suspect) => suspect.id !== asked?.id);
  if (asked === undefined || seen === undefined) {
    throw new Error("au moins deux suspects doivent exister");
  }
  const slot = sharedDeclaredSlot(asked, seen);
  const seenLocationId =
    asked.declaredAlibi[slot] ?? seen.declaredAlibi[slot] ?? investigation.startLocationId;
  const expectedLocationName = locationName(investigation, seenLocationId);
  const state = makeState({
    positions: { alice: asked.initialLocationId, bob: investigation.startLocationId },
  });
  const turn = actionTurn({
    target: {
      type: "suspect",
      suspectId: asked.id,
      question: "qui_avez_vous_vu",
      aboutSuspectId: seen.id,
    },
  });

  const result = submitRoundTurn(state, "vu-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la question de témoignage doit être acceptée");
  }
  const next = result.state;
  expect(next.journal).toHaveLength(1);
  expect(next.journal[0]?.kind).toBeUndefined();
  expect(next.journal[0]?.text).toBe(
    `${asked.name} affirme avoir vu ${seen.name} à ${expectedLocationName} au créneau ${slot}.`,
  );
  expect(next.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.text).toContain(seen.name);
  expect(next.notebook).toEqual([]);
  expect(next.heldEvidenceIds.alice).toBeUndefined();
  expect(next.journal.some((fact) => fact.kind === "contradiction" || fact.kind === "secret")).toBe(
    false,
  );
});

test("Parlez-moi de X fournit une lecture guidée sans preuve, contradiction ni secret", () => {
  const investigation = makeInvestigation();
  const asked = investigation.suspects[0];
  const about = investigation.suspects.find((suspect) => suspect.id !== asked?.id);
  if (asked === undefined || about === undefined) {
    throw new Error("au moins deux suspects doivent exister");
  }
  const slot = nonStartDeclaredSlot(about, investigation.startLocationId);
  const state = makeState({
    positions: { alice: asked.initialLocationId, bob: investigation.startLocationId },
  });
  const turn = actionTurn({
    target: {
      type: "suspect",
      suspectId: asked.id,
      question: "parlez_moi_de_x",
      aboutSuspectId: about.id,
    },
  });

  const result = submitRoundTurn(state, "parle-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la question sur un tiers doit être acceptée");
  }
  const next = result.state;
  expect(next.journal).toHaveLength(1);
  expect(next.journal[0]?.kind).toBeUndefined();
  expect(next.journal[0]?.text).toBe(
    `${asked.name} évoque ${about.name} au créneau ${slot} sans élément matériel.`,
  );
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.text).toContain(about.name);
  expect(next.readings[0]?.text).not.toContain("{");
  expect(next.notebook).toEqual([]);
  expect(next.heldEvidenceIds.alice).toBeUndefined();
  expect(next.journal.some((fact) => fact.kind === "contradiction" || fact.kind === "secret")).toBe(
    false,
  );
});

test("Qui avez-vous vu et Parlez-moi de X ignorent actualTimeline", () => {
  const investigation = makeInvestigation();
  const mutated = structuredClone(investigation);
  for (const suspect of mutated.suspects) {
    const original = suspect.actualTimeline[0];
    const alternative = investigation.locations.find((location) => location.id !== original);
    if (alternative !== undefined) {
      suspect.actualTimeline = [alternative.id, ...suspect.actualTimeline.slice(1)];
    }
  }
  const asked = investigation.suspects[0];
  const seen = investigation.suspects.find((suspect) => suspect.id !== asked?.id);
  if (asked === undefined || seen === undefined) {
    throw new Error("au moins deux suspects doivent exister");
  }

  const run = (source: Investigation, question: "qui_avez_vous_vu" | "parlez_moi_de_x") => {
    const state = makeState({
      positions: { alice: asked.initialLocationId, bob: source.startLocationId },
    });
    return submitRoundTurn(
      state,
      `${question}-1`,
      actionTurn({
        target: {
          type: "suspect",
          suspectId: asked.id,
          question,
          aboutSuspectId: seen.id,
        },
      }),
      source,
    );
  };

  for (const question of ["qui_avez_vous_vu", "parlez_moi_de_x"] as const) {
    const baseline = run(investigation, question);
    const changed = run(mutated, question);
    expect(baseline.ok).toBe(true);
    expect(changed.ok).toBe(true);
    if (!baseline.ok || !changed.ok) {
      throw new Error("les questions doivent être acceptées");
    }
    expect(changed.state.journal[0]?.text).toBe(baseline.state.journal[0]?.text);
    expect(changed.state.readings[0]?.text).toBe(baseline.state.readings[0]?.text);
  }
});

test("Confronté à une pièce reste verrouillé sans la pièce requise puis révèle le secret innocent", () => {
  const investigation = makeInvestigation();
  const confrontation = investigation.evidence.find(
    (evidence) =>
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.secretOf !== null &&
      evidence.secretOf !== investigation.culpritId &&
      evidence.requires.length > 0,
  );
  if (confrontation === undefined || confrontation.action.target.type !== "suspect") {
    throw new Error("une confrontation de secret innocent verrouillée doit exister");
  }
  const secretOf = confrontation.secretOf;
  if (secretOf === null) {
    throw new Error("la confrontation doit révéler le secret d'un suspect");
  }
  const suspectId = confrontation.action.target.suspectId;
  const confronted = investigation.suspects.find((suspect) => suspect.id === suspectId);
  if (confronted === undefined) {
    throw new Error("le suspect confronté doit exister");
  }
  const required = investigation.evidence.find((candidate) =>
    confrontation.requires.includes(candidate.id),
  );
  if (required === undefined) {
    throw new Error("la pièce requise doit exister");
  }
  const base = makeState({
    positions: { alice: confrontation.action.locationId, bob: investigation.startLocationId },
  });
  const snapshot = structuredClone(base);

  const withoutEvidence = actionTurn({
    target: { type: "suspect", suspectId, question: "confronte_a_piece" },
  });
  const refusedNoPiece = resolveRoundTurn(base, withoutEvidence, investigation);
  expectRefused(refusedNoPiece, "TARGET_LOCKED");
  expect(refusedNoPiece.state).toEqual(snapshot);

  const withEvidence = actionTurn({
    target: { type: "suspect", suspectId, question: "confronte_a_piece" },
    evidenceId: confrontation.id,
  });
  const refusedLocked = resolveRoundTurn(base, withEvidence, investigation);
  expectRefused(refusedLocked, "TARGET_LOCKED");
  expect(refusedLocked.state).toEqual(snapshot);

  const unlocked = makeState({
    positions: { alice: confrontation.action.locationId, bob: investigation.startLocationId },
    heldEvidenceIds: { alice: confrontation.requires },
  });
  const accepted = submitRoundTurn(unlocked, "confront-1", withEvidence, investigation);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("la confrontation avec la pièce requise doit être acceptée");
  }
  const next = accepted.state;
  expect(next.journal).toHaveLength(2);
  expect(next.journal[0]?.id).toBe("fact-1");
  expect(next.journal[0]?.kind).toBeUndefined();
  expect(next.journal[0]?.text).toBe(
    `Confrontation avec ${confronted.name} : une pièce contredit sa version.`,
  );
  expect(next.journal[1]?.id).toBe("fact-2");
  expect(next.journal[1]?.kind).toBe("secret");
  const secretOwner = investigation.suspects.find((suspect) => suspect.id === secretOf);
  expect(next.journal[1]?.text).toBe(secretOwner?.secret.revealText);
  expect(next.frise).toHaveLength(2);
  expect(next.notebook).toHaveLength(1);
  expect(next.notebook[0]?.suspectId).toBe(secretOf);
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.text).toContain(expectedShortEvidenceLabel(investigation, required.id));
  expect(next.readings[0]?.text).not.toContain(required.text);
  expect(next.readings[0]?.text).not.toContain("{");
  const confrontTemplate =
    getTheme(investigation.themeId).narration.suspects[confronted.id]?.answerTemplates
      ?.confronte_a_piece ?? "";
  if (confrontTemplate.includes("{lieu}")) {
    expect(next.readings[0]?.text).toContain(
      locationName(investigation, required.action.locationId),
    );
  }
  if (confrontTemplate.includes("{creneau}")) {
    expect(next.readings[0]?.text).toContain(String(required.slot));
  }
  expect(next.heldEvidenceIds.alice).toContain(confrontation.id);
});

test("une confrontation accepte directement la pièce contredite détenue", () => {
  const investigation = makeInvestigation();
  const confrontation = investigation.evidence.find(
    (evidence) =>
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.secretOf !== null &&
      evidence.secretOf !== investigation.culpritId &&
      evidence.requires.length > 0,
  );
  if (confrontation === undefined || confrontation.action.target.type !== "suspect") {
    throw new Error("une confrontation de secret innocent verrouillée doit exister");
  }
  const suspectId = confrontation.action.target.suspectId;
  const confronted = investigation.suspects.find((suspect) => suspect.id === suspectId);
  const required = investigation.evidence.find((candidate) =>
    confrontation.requires.includes(candidate.id),
  );
  if (confronted === undefined || required === undefined) {
    throw new Error("le suspect et la pièce requise doivent exister");
  }
  const turn = actionTurn({
    target: { type: "suspect", suspectId, question: "confronte_a_piece" },
    evidenceId: required.id,
  });
  const base = makeState({
    positions: { alice: confronted.initialLocationId, bob: investigation.startLocationId },
  });

  const refused = resolveRoundTurn(base, turn, investigation);
  expectRefused(refused, "TARGET_LOCKED");
  expect(refused.state).toEqual(base);

  const held = makeState({
    positions: { alice: confronted.initialLocationId, bob: investigation.startLocationId },
    heldEvidenceIds: { alice: confrontation.requires },
  });
  const accepted = submitRoundTurn(held, "piece-confront-1", turn, investigation);
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("la confrontation avec la pièce contredite doit être acceptée");
  }
  const next = accepted.state;
  expect(next.journal[0]?.text).toBe(
    `Confrontation avec ${confronted.name} : une pièce contredit sa version.`,
  );
  expect(next.journal[1]?.kind).toBe("secret");
  expect(next.notebook).toHaveLength(1);
  expect(next.questionsBySuspect[suspectId]).toBe(1);
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.text).toContain(expectedShortEvidenceLabel(investigation, required.id));
  expect(next.readings[0]?.text).not.toContain(required.text);
});

test("une confrontation par evidenceId seul produit un fait et une lecture dérivés du serveur", () => {
  const investigation = makeInvestigation();
  const confrontation = investigation.evidence.find(
    (evidence) =>
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.secretOf !== null &&
      evidence.secretOf !== investigation.culpritId &&
      evidence.requires.length > 0,
  );
  if (confrontation === undefined || confrontation.action.target.type !== "suspect") {
    throw new Error("une confrontation de secret innocent verrouillée doit exister");
  }
  const suspectId = confrontation.action.target.suspectId;
  const confronted = investigation.suspects.find((suspect) => suspect.id === suspectId);
  const required = investigation.evidence.find((candidate) =>
    confrontation.requires.includes(candidate.id),
  );
  if (confronted === undefined || required === undefined) {
    throw new Error("le suspect et la pièce requise doivent exister");
  }
  const state = makeState({
    positions: { alice: confrontation.action.locationId, bob: investigation.startLocationId },
    heldEvidenceIds: { alice: confrontation.requires },
  });
  const turn: Extract<RoundTurn, { kind: "action" }> = {
    kind: "action",
    actorId: "alice",
    family: "Interrogatoire",
    publicText: "Texte public client.",
    privateText: "Texte privé client.",
    evidenceId: confrontation.id,
  };

  const result = submitRoundTurn(state, "legacy-confront-1", turn, investigation);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la confrontation par evidenceId doit être acceptée");
  }
  const next = result.state;
  expect(next.journal[0]?.text).toBe(
    `Confrontation avec ${confronted.name} : une pièce contredit sa version.`,
  );
  expect(next.journal[0]?.text).not.toBe(turn.publicText);
  expect(next.journal[1]?.kind).toBe("secret");
  expect(next.readings).toHaveLength(1);
  expect(next.readings[0]?.text).not.toBe(turn.privateText);
  expect(next.readings[0]?.text).toContain(expectedShortEvidenceLabel(investigation, required.id));
  expect(next.readings[0]?.text).not.toContain(required.text);
  expect(next.questionsBySuspect[suspectId]).toBe(1);
  expect(next.notebook).toHaveLength(1);
});

test("Où étiez-vous ? contredit aussi un innocent sans jamais désigner de coupable", () => {
  const investigation = makeInvestigation();
  const culprit = investigation.suspects.find((suspect) => suspect.id === investigation.culpritId);
  const innocent = investigation.suspects.find(
    (suspect) => suspect.id !== investigation.culpritId && hasAlibiMismatch(suspect),
  );
  if (culprit === undefined || innocent === undefined) {
    throw new Error("le coupable et un innocent contradictoire doivent exister");
  }
  expect(hasAlibiMismatch(culprit)).toBe(true);

  for (const suspect of [culprit, innocent]) {
    const state = makeState({
      positions: { alice: suspect.initialLocationId, bob: investigation.startLocationId },
    });
    const result = resolveRoundTurn(
      state,
      actionTurn({
        target: { type: "suspect", suspectId: suspect.id, question: "ou_etiez_vous" },
      }),
      investigation,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("la question d'alibi doit être acceptée pour ce suspect");
    }
    expect(result.state.journal[0]?.kind).toBe("contradiction");
    expect(result.state.journal[0]?.text.startsWith("Contradiction :")).toBe(true);
    const serialized = JSON.stringify([result.state.journal, result.state.readings]);
    expect(serialized).not.toMatch(/innocent|blanchi|coupable/i);
  }
});

test("un suspect ne répond pas plus de deux fois, tous joueurs confondus", () => {
  const investigation = makeInvestigation();
  const asked = investigation.suspects[0];
  const other = investigation.suspects.find((suspect) => suspect.id !== asked?.id);
  if (asked === undefined || other === undefined) {
    throw new Error("au moins deux suspects doivent exister");
  }
  const initialPublic = publicStateFor({
    roomCode: "ROOM-QUESTIONS",
    phase: "investigation",
    investigation,
    readings: [],
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 2,
    questionsBySuspect: {},
  });
  expect(initialPublic.suspects.every((suspect) => suspect.questionsRemaining === 2)).toBe(true);

  const base = makeState({
    positions: {
      alice: asked.initialLocationId,
      bob: asked.initialLocationId,
    },
  });
  const first = submitRoundTurn(
    base,
    "alice-1",
    actionTurn({
      target: { type: "suspect", suspectId: asked.id, question: "ou_etiez_vous" },
    }),
    investigation,
  );
  expect(first.ok).toBe(true);
  if (!first.ok) {
    throw new Error("la première question doit être acceptée");
  }
  const afterOnePublic = publicStateFor({
    roomCode: "ROOM-QUESTIONS",
    phase: first.state.phase,
    investigation,
    readings: first.state.readings,
    journal: first.state.journal,
    frise: first.state.frise,
    notebook: first.state.notebook,
    connectedPlayers: 2,
    questionsBySuspect: first.state.questionsBySuspect,
  });
  expect(
    afterOnePublic.suspects.find((suspect) => suspect.id === asked.id)?.questionsRemaining,
  ).toBe(1);

  const second = submitRoundTurn(
    first.state,
    "alice-2",
    actionTurn({
      target: {
        type: "suspect",
        suspectId: asked.id,
        question: "parlez_moi_de_x",
        aboutSuspectId: other.id,
      },
    }),
    investigation,
  );
  expect(second.ok).toBe(true);
  if (!second.ok) {
    throw new Error("la deuxième question doit être acceptée");
  }
  const afterTwo = second.state;
  expect(afterTwo.questionsBySuspect[asked.id]).toBe(2);
  const afterTwoPublic = publicStateFor({
    roomCode: "ROOM-QUESTIONS",
    phase: afterTwo.phase,
    investigation,
    readings: afterTwo.readings,
    journal: afterTwo.journal,
    frise: afterTwo.frise,
    notebook: afterTwo.notebook,
    connectedPlayers: 2,
    questionsBySuspect: afterTwo.questionsBySuspect,
  });
  expect(
    afterTwoPublic.suspects.find((suspect) => suspect.id === asked.id)?.questionsRemaining,
  ).toBe(0);

  const forBob = {
    ...afterTwo,
    cardHolders: { ...afterTwo.cardHolders, Interrogatoire: "bob" },
    positions: { ...afterTwo.positions, bob: asked.initialLocationId },
  };
  const snapshot = structuredClone(forBob);
  const third = submitRoundTurn(
    forBob,
    "bob-1",
    actionTurn({
      actorId: "bob",
      target: { type: "suspect", suspectId: asked.id, question: "ou_etiez_vous" },
    }),
    investigation,
  );
  expectRefused(third, "SUSPECT_PATIENCE_EXHAUSTED");
  expect(third.state).toEqual(snapshot);
  expect(third.state.budget).toEqual(snapshot.budget);
  expect(third.state.journal).toEqual(snapshot.journal);
  expect(third.state.readings).toEqual(snapshot.readings);
  expect(third.state.processedActionIds).toEqual(snapshot.processedActionIds);
  expect(third.state.questionsBySuspect).toEqual(snapshot.questionsBySuspect);
  expect(forBob).toEqual(snapshot);

  const otherAvailable = submitRoundTurn(
    {
      ...forBob,
      positions: { ...forBob.positions, bob: other.initialLocationId },
    },
    "bob-2",
    actionTurn({
      actorId: "bob",
      target: {
        type: "suspect",
        suspectId: other.id,
        question: "parlez_moi_de_x",
        aboutSuspectId: asked.id,
      },
    }),
    investigation,
  );
  expect(otherAvailable.ok).toBe(true);
  if (otherAvailable.ok) {
    expect(otherAvailable.state.questionsBySuspect[other.id]).toBe(1);
  }
});

test("capacité totale de 8 questions pour 5 crédits Interrogatoire via le gestionnaire", () => {
  const pack = getTheme(THEME_ID);
  const manager = new RoomManager({
    codeGenerator: () => "INT001",
    hostTokenGenerator: () => "host-token",
    initialRoleCardHolders: {
      Fouille: null,
      Interrogatoire: "player-1",
      Analyse: null,
      Archives: null,
    },
    generate: (_seed, themePack) => {
      const investigation = structuredClone(generateInvestigation(SEED, themePack));
      return {
        ...investigation,
        suspects: investigation.suspects.map((suspect) => ({
          ...suspect,
          initialLocationId: investigation.startLocationId,
        })),
      };
    },
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  expect(pack.themeId).toBe(THEME_ID);
  const roomCode = created.room.roomCode;
  const initialPublic = publicStateFor(created.room);
  expect(initialPublic.suspects).toHaveLength(4);
  expect(initialPublic.suspects.every((suspect) => suspect.questionsRemaining === 2)).toBe(true);
  expect(initialPublic.suspects.reduce((sum, suspect) => sum + suspect.questionsRemaining, 0)).toBe(
    8,
  );
  expect(
    initialPublic.roleCards.find((card) => card.family === "Interrogatoire")?.creditsRemaining,
  ).toBe(5);

  manager.joinRoom({ roomCode });
  manager.joinRoom({ roomCode });
  const started = manager.startGame({ roomCode, hostToken: "host-token" });
  expect(started.ok).toBe(true);
  if (!started.ok) {
    throw new Error("la partie doit démarrer");
  }
  const suspectIds = started.room.investigation.suspects.map((suspect) => suspect.id);
  const questionPlan = [suspectIds[0], suspectIds[0], suspectIds[1], suspectIds[1], suspectIds[2]];
  for (const [index, suspectId] of questionPlan.entries()) {
    if (suspectId === undefined) {
      throw new Error("le plan de questions doit viser des suspects existants");
    }
    const aboutSuspectId = suspectIds.find((candidate) => candidate !== suspectId);
    if (aboutSuspectId === undefined) {
      throw new Error("un autre suspect doit exister");
    }
    const result = manager.submitTurn({
      roomCode,
      actionId: `question-${index}`,
      turn: actionTurn({
        actorId: "player-1",
        target: {
          type: "suspect",
          suspectId,
          question: "parlez_moi_de_x",
          aboutSuspectId,
        },
      }),
    });
    expect(result.ok).toBe(true);
  }
  const afterFive = manager.getRoom(roomCode);
  if (afterFive === undefined) {
    throw new Error("la room doit exister");
  }
  expect(afterFive.questionsBySuspect[suspectIds[0] ?? ""]).toBe(2);
  expect(afterFive.questionsBySuspect[suspectIds[1] ?? ""]).toBe(2);
  expect(afterFive.questionsBySuspect[suspectIds[2] ?? ""]).toBe(1);
  expect(afterFive.questionsBySuspect[suspectIds[3] ?? ""]).toBeUndefined();
  expect(Object.values(afterFive.questionsBySuspect).every((count) => count <= 2)).toBe(true);
  expect(afterFive.creditsRemaining.Interrogatoire).toBe(0);

  const sixth = manager.submitTurn({
    roomCode,
    actionId: "question-5",
    turn: actionTurn({
      actorId: "player-1",
      target: {
        type: "suspect",
        suspectId: suspectIds[3] ?? "",
        question: "parlez_moi_de_x",
        aboutSuspectId: suspectIds[0] ?? "",
      },
    }),
  });
  expect(sixth.ok).toBe(false);
  if (!sixth.ok) {
    expect(sixth.code).toBe("OUT_OF_CREDITS");
  }
  const unchangedRoom = manager.getRoom(roomCode);
  expect(unchangedRoom?.questionsBySuspect).toEqual(afterFive.questionsBySuspect);
});

test("parseClientMessage accepte les quatre familles et rejette les questions invalides", () => {
  const submit = (target: unknown) => ({
    type: "submit",
    actionId: "parse-1",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target,
      publicText: "Texte public.",
      privateText: "Texte privé.",
    },
  });

  for (const question of QUESTION_FAMILIES) {
    const supportsAbout = question === "qui_avez_vous_vu" || question === "parlez_moi_de_x";
    const rawTarget = supportsAbout
      ? {
          type: "suspect",
          suspectId: " amelie ",
          question,
          aboutSuspectId: " basile ",
        }
      : { type: "suspect", suspectId: " amelie ", question };
    const parsed = parseClientMessage(submit(rawTarget));
    expect(parsed).not.toBeNull();
    if (parsed === null || parsed.type !== "submit" || parsed.turn.kind !== "action") {
      throw new Error("le message d'interrogation doit être accepté");
    }
    expect(parsed.turn.target).toEqual(
      supportsAbout
        ? { type: "suspect", suspectId: "amelie", question, aboutSuspectId: "basile" }
        : { type: "suspect", suspectId: "amelie", question },
    );
  }

  const invalidTargets: readonly unknown[] = [
    { type: "suspect", suspectId: "amelie" },
    { type: "suspect", suspectId: "amelie", question: "pourquoi" },
    { type: "suspect", suspectId: "amelie", question: "parlez_moi_de_x" },
    { type: "suspect", suspectId: "amelie", question: "ou_etiez_vous", aboutSuspectId: "   " },
    { type: "suspect", suspectId: "amelie", question: "ou_etiez_vous", aboutSuspectId: "basile" },
    {
      type: "suspect",
      suspectId: "amelie",
      question: "confronte_a_piece",
      aboutSuspectId: "basile",
    },
    { type: "suspect", suspectId: "   ", question: "ou_etiez_vous" },
    { type: "suspect", suspectId: "amelie", question: 42 },
  ];
  for (const target of invalidTargets) {
    expect(parseClientMessage(submit(target))).toBeNull();
  }

  const quiWithoutAbout = parseClientMessage(
    submit({ type: "suspect", suspectId: "amelie", question: "qui_avez_vous_vu" }),
  );
  expect(quiWithoutAbout).not.toBeNull();
});

test("une famille non-Interrogatoire ou un aboutSuspectId inconnu sont refusés sans mutation", () => {
  const investigation = makeInvestigation();
  const asked = investigation.suspects[0];
  if (asked === undefined) {
    throw new Error("un suspect doit exister");
  }
  const state = makeState({
    positions: { alice: asked.initialLocationId, bob: investigation.startLocationId },
  });
  const snapshot = structuredClone(state);

  const wrongFamily = resolveRoundTurn(
    state,
    actionTurn({
      family: "Fouille",
      target: { type: "suspect", suspectId: asked.id, question: "ou_etiez_vous" },
    }),
    investigation,
  );
  expectRefused(wrongFamily, "WRONG_ACTION_FAMILY");
  expect(wrongFamily.state).toEqual(snapshot);

  const unknownAbout = resolveRoundTurn(
    state,
    actionTurn({
      target: {
        type: "suspect",
        suspectId: asked.id,
        question: "parlez_moi_de_x",
        aboutSuspectId: "suspect-inconnu",
      },
    }),
    investigation,
  );
  expectRefused(unknownAbout, "UNKNOWN_TARGET");
  expect(unknownAbout.state).toEqual(snapshot);

  const missingAbout = resolveRoundTurn(
    state,
    actionTurn({
      target: { type: "suspect", suspectId: asked.id, question: "parlez_moi_de_x" },
    }),
    investigation,
  );
  expectRefused(missingAbout, "UNKNOWN_TARGET");
  expect(missingAbout.state).toEqual(snapshot);

  const selfAbout = resolveRoundTurn(
    state,
    actionTurn({
      target: {
        type: "suspect",
        suspectId: asked.id,
        question: "qui_avez_vous_vu",
        aboutSuspectId: asked.id,
      },
    }),
    investigation,
  );
  expectRefused(selfAbout, "UNKNOWN_TARGET");
  expect(selfAbout.state).toEqual(snapshot);
});

test("les messages d'erreur de patience sont définis", () => {
  expect(ERROR_MESSAGES.SUSPECT_PATIENCE_EXHAUSTED).toBe("Ce suspect n'accepte plus de questions.");
});
