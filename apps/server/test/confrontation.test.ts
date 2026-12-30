import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import {
  type Evidence,
  generateInvestigation,
  type Investigation,
  type InvestigationSuspect,
} from "@enquete/engine";
import {
  SECRET_REVEALED,
  type SecretRevealedMessage,
  type ServerMessage,
  type Viewer,
} from "@enquete/protocol";
import {
  type RoundErrorCode,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
} from "../src/machine/round-resolution";
import { findSecretDiscovery } from "../src/machine/secret-discovery";
import { initialTurnBudget } from "../src/machine/turn-budget";
import { filterOutboundMessages } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";
const PRIVATE_SENTINEL = "SECRET-PRIVE-JOUEUR-1";
const HOST: Viewer = { role: "host" };
const PLAYER_ONE: Viewer = { role: "player", playerId: "player-1" };
const PLAYER_TWO: Viewer = { role: "player", playerId: "player-2" };

function makeInvestigation(): Investigation {
  return structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
}

function makeState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: {
      Fouille: "alice",
      Interrogatoire: "alice",
      Analyse: "alice",
      Archives: "alice",
    },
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

interface InnocentConfrontation {
  readonly confrontation: Evidence;
  readonly innocent: InvestigationSuspect;
  readonly required: Evidence;
}

function findInnocentConfrontation(investigation: Investigation): InnocentConfrontation {
  const confrontation = investigation.evidence.find(
    (evidence) =>
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.action.target.question === "confront" &&
      evidence.secretOf !== null &&
      evidence.secretOf !== investigation.culpritId &&
      evidence.action.target.suspectId === evidence.secretOf &&
      evidence.requires.some((requiredId) => {
        const required = investigation.evidence.find((candidate) => candidate.id === requiredId);
        return (
          required !== undefined &&
          required.requires.length === 0 &&
          required.action.target.type === "poi"
        );
      }),
  );
  if (confrontation === undefined || confrontation.action.target.type !== "suspect") {
    throw new Error("une confrontation innocente avec une pièce POI directe doit exister");
  }
  const confrontedSuspectId = confrontation.action.target.suspectId;
  const innocent = investigation.suspects.find((suspect) => suspect.id === confrontedSuspectId);
  if (innocent === undefined) {
    throw new Error("le suspect confronté doit exister");
  }
  const required = investigation.evidence.find(
    (candidate) =>
      confrontation.requires.includes(candidate.id) &&
      candidate.requires.length === 0 &&
      candidate.action.target.type === "poi",
  );
  if (required === undefined) {
    throw new Error("la pièce POI requise doit exister");
  }
  return { confrontation, innocent, required };
}

function shortestPath(investigation: Investigation, from: string, to: string): string[] {
  if (from === to) {
    return [];
  }
  const adjacency = new Map<string, string[]>();
  for (const [first, second] of investigation.edges) {
    adjacency.set(first, [...(adjacency.get(first) ?? []), second]);
    adjacency.set(second, [...(adjacency.get(second) ?? []), first]);
  }
  const previous = new Map<string, string>();
  const queue = [from];
  previous.set(from, from);
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const next of adjacency.get(current) ?? []) {
      if (previous.has(next)) {
        continue;
      }
      previous.set(next, current);
      if (next === to) {
        const path: string[] = [];
        let node = to;
        while (node !== from) {
          path.unshift(node);
          const predecessor = previous.get(node);
          if (predecessor === undefined) {
            throw new Error("le chemin adjacent doit être reconstruit");
          }
          node = predecessor;
        }
        return path;
      }
      queue.push(next);
    }
  }
  throw new Error(`aucun chemin adjacent entre ${from} et ${to}`);
}

function moveAlong(
  manager: RoomManager,
  roomCode: string,
  actorId: string,
  investigation: Investigation,
  from: string,
  to: string,
  label: string,
): void {
  for (const [index, destinationId] of shortestPath(investigation, from, to).entries()) {
    const result = manager.submitTurn({
      roomCode,
      actionId: `${label}-move-${index}`,
      turn: { kind: "move", actorId, destinationId },
    });
    if (!result.ok) {
      throw new Error(`le déplacement vers ${destinationId} doit être accepté (${result.code})`);
    }
  }
}

function secretMessagesOf(messages: readonly ServerMessage[]): SecretRevealedMessage[] {
  return messages.filter(
    (message): message is SecretRevealedMessage => message.type === SECRET_REVEALED,
  );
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

function confrontationTurn(actorId: string, suspectId: string, evidenceId?: string): RoundTurn {
  return {
    kind: "action",
    actorId,
    family: "Interrogatoire",
    target: { type: "suspect", suspectId, question: "confronte_a_piece" },
    publicText: "Texte public client.",
    privateText: "Texte privé client.",
    ...(evidenceId === undefined ? {} : { evidenceId }),
  };
}

test("confronter un suspect innocent à une pièce détenue révèle son secret comme fait public", () => {
  const manager = new RoomManager({
    codeGenerator: () => "CONF01",
    hostTokenGenerator: () => HOST_TOKEN,
    initialRoleCardHolders: {
      Fouille: "player-1",
      Interrogatoire: "player-1",
      Analyse: "player-1",
      Archives: "player-1",
    },
    generate: (seed, themePack) => structuredClone(generateInvestigation(seed, themePack)),
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  manager.joinRoom({ roomCode });
  manager.joinRoom({ roomCode });
  const started = manager.startGame({ roomCode, hostToken: HOST_TOKEN });
  if (!started.ok) {
    throw new Error("la partie doit démarrer");
  }
  const investigation = started.room.investigation;
  const { confrontation, innocent, required } = findInnocentConfrontation(investigation);
  if (required.action.target.type !== "poi") {
    throw new Error("la pièce requise doit cibler un POI");
  }
  const requiredPoiId = required.action.target.poiId;
  const poiLocation = investigation.locations.find((location) =>
    location.pois.some((poi) => poi.id === requiredPoiId),
  );
  if (poiLocation === undefined) {
    throw new Error("l'emplacement de la pièce requise doit exister");
  }

  moveAlong(
    manager,
    roomCode,
    "player-1",
    investigation,
    investigation.startLocationId,
    poiLocation.id,
    "aller",
  );
  const obtain = manager.submitTurn({
    roomCode,
    actionId: "obtenir-piece",
    turn: {
      kind: "action",
      actorId: "player-1",
      family: required.action.family,
      evidenceId: required.id,
      publicText: "Fouille de la pièce.",
      privateText: PRIVATE_SENTINEL,
    },
  });
  if (!obtain.ok) {
    throw new Error(`l'action doit être acceptée (${obtain.code})`);
  }
  moveAlong(
    manager,
    roomCode,
    "player-1",
    investigation,
    poiLocation.id,
    innocent.initialLocationId,
    "retour",
  );

  const confront = manager.submitTurn({
    roomCode,
    actionId: "confrontation-1",
    turn: {
      kind: "action",
      actorId: "player-1",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId: innocent.id, question: "confronte_a_piece" },
      evidenceId: required.id,
      publicText: "Texte public client.",
      privateText: "Texte privé client.",
    },
  });
  if (!confront.ok) {
    throw new Error(`la confrontation doit être acceptée (${confront.code})`);
  }

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la room doit exister");
  }

  const confrontationFact = room.journal.at(-2);
  const secretFact = room.journal.at(-1);
  expect(confrontationFact?.text).toBe(
    `Confrontation avec ${innocent.name} : une pièce contredit sa version.`,
  );
  expect(secretFact?.kind).toBe("secret");
  expect(secretFact?.text).toBe(innocent.secret.revealText);
  expect(secretFact?.text).not.toMatch(/\{[^}]+\}/);
  const friseFactIds = room.frise.map((entry) => entry.factId);
  expect(confrontationFact).toBeDefined();
  expect(secretFact).toBeDefined();
  if (confrontationFact === undefined || secretFact === undefined) {
    throw new Error("les faits de confrontation et de secret doivent exister");
  }
  expect(friseFactIds).toContain(confrontationFact.id);
  expect(friseFactIds).toContain(secretFact.id);

  expect(room.notebook).toHaveLength(1);
  const annotation = room.notebook[0];
  expect(annotation?.suspectId).toBe(innocent.id);
  expect(annotation?.secretId).toBe(innocent.secret.id);
  expect(annotation?.factId).toBe(secretFact?.id);
  expect(annotation?.text).toBe(`Secret découvert : ${innocent.secret.label}`);

  const held = room.heldEvidenceIds["player-1"] ?? [];
  expect(held).toContain(required.id);
  expect(held).toContain(confrontation.id);

  const hostMessages = filterOutboundMessages(room, HOST);
  const playerOneMessages = filterOutboundMessages(room, PLAYER_ONE);
  const playerTwoMessages = filterOutboundMessages(room, PLAYER_TWO);
  for (const messages of [hostMessages, playerOneMessages, playerTwoMessages]) {
    const revealed = secretMessagesOf(messages);
    expect(revealed).toHaveLength(1);
    expect(revealed[0]?.suspectId).toBe(innocent.id);
    expect(revealed[0]?.secretId).toBe(innocent.secret.id);
    expect(revealed[0]?.factId).toBe(secretFact?.id);
    expect(revealed[0]?.annotation).toBe(`Secret découvert : ${innocent.secret.label}`);
  }

  const publicPayload = JSON.stringify([
    room.journal,
    room.notebook,
    secretMessagesOf(hostMessages),
  ]);
  expect(publicPayload).not.toMatch(/innocent|blanchi|coupable|verdict/i);

  expect(JSON.stringify(playerOneMessages)).toContain(PRIVATE_SENTINEL);
  expect(JSON.stringify(hostMessages)).not.toContain(PRIVATE_SENTINEL);
  expect(JSON.stringify(playerTwoMessages)).not.toContain(PRIVATE_SENTINEL);
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
  expect(playerTwoMessages.some((message) => message.type === "private_reading")).toBe(false);
});

test("une confrontation sans pièce contredite détenue est refusée sans mutation", () => {
  const investigation = makeInvestigation();
  const { innocent, required } = findInnocentConfrontation(investigation);
  const base = makeState({
    positions: { alice: innocent.initialLocationId, bob: innocent.initialLocationId },
    heldEvidenceIds: { alice: [required.id] },
  });
  const snapshot = structuredClone(base);

  const withoutPiece = resolveRoundTurn(
    base,
    confrontationTurn("alice", innocent.id),
    investigation,
  );
  expectRefused(withoutPiece, "TARGET_LOCKED");
  expect(withoutPiece.state).toEqual(snapshot);

  const otherPlayer = resolveRoundTurn(
    base,
    confrontationTurn("bob", innocent.id, required.id),
    investigation,
  );
  expectRefused(otherPlayer, "TARGET_LOCKED");
  expect(otherPlayer.state).toEqual(snapshot);

  const forgedInvestigation = makeInvestigation();
  const forged = findInnocentConfrontation(forgedInvestigation).confrontation;
  forged.requires = [];
  const forgedState = makeState({
    positions: { alice: innocent.initialLocationId, bob: innocent.initialLocationId },
    heldEvidenceIds: { alice: [forged.id] },
  });
  const forgedSnapshot = structuredClone(forgedState);
  const forgedResult = resolveRoundTurn(
    forgedState,
    confrontationTurn("alice", innocent.id, forged.id),
    forgedInvestigation,
  );
  expectRefused(forgedResult, "TARGET_LOCKED");
  expect(forgedResult.state).toEqual(forgedSnapshot);
});

test("une confrontation n'établit que le secret du suspect confronté", () => {
  const investigation = makeInvestigation();
  const { confrontation, innocent } = findInnocentConfrontation(investigation);
  const otherInnocent = investigation.suspects.find(
    (suspect) =>
      suspect.id !== innocent.id &&
      suspect.id !== investigation.culpritId &&
      !suspect.secret.isCrime,
  );
  if (otherInnocent === undefined) {
    throw new Error("un autre suspect innocent doit exister");
  }

  const mutated = structuredClone(investigation);
  const mutatedConfrontation = mutated.evidence.find(
    (evidence) => evidence.id === confrontation.id,
  );
  if (mutatedConfrontation === undefined) {
    throw new Error("la confrontation doit exister");
  }
  mutatedConfrontation.secretOf = otherInnocent.id;

  expect(
    findSecretDiscovery({
      investigation: mutated,
      evidenceId: confrontation.id,
      existingAnnotations: [],
      family: "Interrogatoire",
    }),
  ).toBeNull();

  const state = makeState({
    positions: { alice: innocent.initialLocationId, bob: mutated.startLocationId },
    heldEvidenceIds: { alice: confrontation.requires },
  });
  const result = resolveRoundTurn(
    state,
    confrontationTurn("alice", innocent.id, confrontation.id),
    mutated,
  );
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la confrontation doit être acceptée");
  }
  expect(result.state.journal).toHaveLength(1);
  expect(result.state.journal[0]?.text).toBe(
    `Confrontation avec ${innocent.name} : une pièce contredit sa version.`,
  );
  expect(result.state.journal.some((fact) => fact.kind === "secret")).toBe(false);
  expect(result.state.frise).toHaveLength(1);
  expect(result.state.notebook).toEqual([]);
});
