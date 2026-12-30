import { expect, test } from "bun:test";
import type { ActionFamily, Investigation } from "@enquete/engine";
import { ERROR_MESSAGES, type PublicState, type ServerMessage } from "@enquete/protocol";
import { filterOutboundMessages, publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";

function makeManager(): RoomManager {
  const tokens = { index: 0 };
  return new RoomManager({
    codeGenerator: () => "PUBL1",
    hostTokenGenerator: () => HOST_TOKEN,
    playerTokenGenerator: () => {
      tokens.index += 1;
      return `player-token-${tokens.index}`;
    },
    initialRoleCardHolders: {
      Fouille: "player-1",
      Interrogatoire: "player-2",
      Analyse: null,
      Archives: null,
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
  return { manager, roomCode, investigation: created.room.investigation };
}

function stateOf(messages: readonly ServerMessage[]): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message?.type !== "state") {
    throw new Error("état public absent");
  }
  return message.state;
}

function adjacentNeighbor(investigation: Investigation, locationId: string): string {
  for (const [from, to] of investigation.edges) {
    if (from === locationId && to !== locationId) {
      return to;
    }
    if (to === locationId && from !== locationId) {
      return from;
    }
  }
  throw new Error(`aucun voisin pour ${locationId}`);
}

function pathBetween(investigation: Investigation, from: string, to: string): string[] {
  if (from === to) {
    return [];
  }
  const neighbors = new Map<string, string[]>();
  for (const location of investigation.locations) {
    neighbors.set(location.id, []);
  }
  for (const [fromId, toId] of investigation.edges) {
    if (fromId === toId) {
      continue;
    }
    neighbors.get(fromId)?.push(toId);
    neighbors.get(toId)?.push(fromId);
  }
  const previous = new Map<string, string>([[from, from]]);
  const queue: string[] = [from];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const next of neighbors.get(current) ?? []) {
      if (previous.has(next)) {
        continue;
      }
      previous.set(next, current);
      if (next === to) {
        const path: string[] = [];
        let node = to;
        while (node !== from) {
          path.unshift(node);
          node = previous.get(node) ?? from;
        }
        return path;
      }
      queue.push(next);
    }
  }
  throw new Error(`chemin introuvable de ${from} à ${to}`);
}

function movePlayerTo(
  manager: RoomManager,
  roomCode: string,
  playerId: string,
  investigation: Investigation,
  destinationId: string,
): void {
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const current =
    room.players.find((player) => player.playerId === playerId)?.locationId ??
    investigation.startLocationId;
  const path = pathBetween(investigation, current, destinationId);
  let position = current;
  for (const [index, next] of path.entries()) {
    const result = manager.submitTurn({
      roomCode,
      actionId: `move-${playerId}-${index}-${position}-${next}`,
      turn: { kind: "move", actorId: playerId, destinationId: next },
    });
    if (!result.ok) {
      throw new Error(`déplacement refusé : ${result.code}`);
    }
    position = next;
  }
}

function createReading(
  manager: RoomManager,
  roomCode: string,
  investigation: Investigation,
  actorId: string,
  family: ActionFamily,
  privateText: string,
): void {
  const evidence = investigation.evidence.find(
    (candidate) =>
      candidate.action.family === family &&
      candidate.action.target.type === "poi" &&
      candidate.requires.length === 0,
  );
  if (evidence === undefined) {
    throw new Error(`aucune preuve ${family} sans prérequis`);
  }
  const target = evidence.action.target;
  if (target.type !== "poi") {
    throw new Error(`la preuve ${family} doit viser un POI`);
  }
  movePlayerTo(manager, roomCode, actorId, investigation, evidence.action.locationId);
  const result = manager.submitTurn({
    roomCode,
    actionId: `${family}-${actorId}`,
    turn: {
      kind: "action",
      actorId,
      family,
      target: { type: "poi", poiId: target.poiId },
      publicText: "Fait public issu de l'action.",
      privateText,
      evidenceId: evidence.id,
    },
  });
  if (!result.ok) {
    throw new Error(`action refusée : ${result.code}`);
  }
}

function consumeRemainingTurns(
  manager: RoomManager,
  roomCode: string,
  investigation: Investigation,
  actorId: string,
): void {
  let index = 0;
  while (manager.getRoom(roomCode)?.phase === "investigation") {
    const room = manager.getRoom(roomCode);
    const current =
      room?.players.find((player) => player.playerId === actorId)?.locationId ??
      investigation.startLocationId;
    const destination = adjacentNeighbor(investigation, current);
    const result = manager.submitTurn({
      roomCode,
      actionId: `drain-${index}`,
      turn: { kind: "move", actorId, destinationId: destination },
    });
    if (!result.ok) {
      throw new Error(`déplacement de purge refusé : ${result.code}`);
    }
    index += 1;
  }
}

test("parseClientMessage accepte publish_reading et refuse les identifiants invalides", () => {
  expect(parseClientMessage({ type: "publish_reading", readingId: " reading-1 " })).toEqual({
    type: "publish_reading",
    readingId: "reading-1",
  });
  expect(parseClientMessage({ type: "publish_reading" })).toBeNull();
  expect(parseClientMessage({ type: "publish_reading", readingId: 12 })).toBeNull();
  expect(parseClientMessage({ type: "publish_reading", readingId: "   " })).toBeNull();
});

test("verser une lecture la publie sur l'écran hôte, gratuitement et irréversiblement", () => {
  const { manager, roomCode, investigation } = startedRoom(2);
  createReading(
    manager,
    roomCode,
    investigation,
    "player-1",
    "Fouille",
    "Lecture privée à verser au dossier.",
  );
  const before = manager.getRoom(roomCode);
  if (before === undefined) {
    throw new Error("room introuvable");
  }
  expect(before.readings).toHaveLength(1);
  const lastRound = before.journal[before.journal.length - 1]?.round ?? 1;

  const published = handleClientMessage(
    manager,
    { type: "publish_reading", readingId: "reading-1" },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );
  const state = stateOf(published);
  const fact = state.journal.find((entry) => entry.readingId === "reading-1");
  if (fact === undefined) {
    throw new Error("la lecture versée doit produire un fait public");
  }
  expect(fact).toEqual({
    id: `fact-${before.journal.length + 1}`,
    round: lastRound,
    text: "Lecture privée à verser au dossier.",
    readingId: "reading-1",
  });
  expect(state.frise).toContainEqual({ factId: fact?.id ?? "", round: lastRound });

  // Gratuit : ni manche ni crédit consommés, phase inchangée.
  expect(state.turns).toEqual(publicStateFor(before).turns);
  expect(state.roleCards).toEqual(publicStateFor(before).roleCards);
  expect(state.phase).toBe("investigation");

  // L'hôte reçoit la lecture versée comme fait public, jamais comme lecture privée.
  const after = manager.getRoom(roomCode);
  if (after === undefined) {
    throw new Error("room introuvable");
  }
  const hostMessages = filterOutboundMessages(after, { role: "host" });
  expect(stateOf(hostMessages).journal).toContainEqual(fact);
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
  const otherPlayerMessages = filterOutboundMessages(after, {
    role: "player",
    playerId: "player-2",
  });
  expect(stateOf(otherPlayerMessages).journal).toContainEqual(fact);
  expect(otherPlayerMessages.some((message) => message.type === "private_reading")).toBe(false);

  // Un autre joueur ne peut pas verser la lecture d'autrui.
  const refused = handleClientMessage(
    manager,
    { type: "publish_reading", readingId: "reading-1" },
    { roomCode, viewer: { role: "player", playerId: "player-2" } },
  );
  expect(refused).toEqual([
    {
      type: "error",
      code: "READING_NOT_FOUND",
      message: ERROR_MESSAGES.READING_NOT_FOUND,
    },
  ]);

  // L'hôte n'a aucun pouvoir d'action.
  expect(
    handleClientMessage(
      manager,
      { type: "publish_reading", readingId: "reading-1" },
      { roomCode, viewer: { role: "host" } },
    ),
  ).toEqual([
    {
      type: "error",
      code: "NOT_PLAYER",
      message: ERROR_MESSAGES.NOT_PLAYER,
    },
  ]);

  // Irréversible et idempotent : un second versement ne duplique rien et le fait demeure.
  const republished = stateOf(
    handleClientMessage(
      manager,
      { type: "publish_reading", readingId: "reading-1" },
      { roomCode, viewer: { role: "player", playerId: "player-1" } },
    ),
  );
  expect(republished.journal.filter((entry) => entry.readingId === "reading-1")).toHaveLength(1);
  expect(republished.journal.length).toBe(after.journal.length);
});

test("verser une lecture est refusé après le début de la révélation", () => {
  const { manager, roomCode, investigation } = startedRoom(2);
  createReading(
    manager,
    roomCode,
    investigation,
    "player-1",
    "Fouille",
    "Lecture versée trop tard.",
  );
  consumeRemainingTurns(manager, roomCode, investigation, "player-1");
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  expect(room.phase).toBe("reveal");
  const journalBefore = room.journal;

  const refused = handleClientMessage(
    manager,
    { type: "publish_reading", readingId: "reading-1" },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );
  expect(refused).toEqual([
    {
      type: "error",
      code: "PHASE_CLOSED",
      message: ERROR_MESSAGES.PHASE_CLOSED,
    },
  ]);
  expect(manager.getRoom(roomCode)?.journal).toEqual(journalBefore);
});
