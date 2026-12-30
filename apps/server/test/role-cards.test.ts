import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { ActionFamily, Evidence, Investigation } from "@enquete/engine";
import { ERROR_MESSAGES, type PublicState, type ServerMessage } from "@enquete/protocol";
import { dropRoleCard, emptyRoleCards, takeRoleCard } from "../src/machine/turn-budget";
import { filterOutboundMessages, publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";

function makeManager(): RoomManager {
  const tokens = { index: 0 };
  return new RoomManager({
    codeGenerator: () => "CARD1",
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
  return { manager, roomCode, investigation: created.room.investigation };
}

function stateOf(messages: readonly ServerMessage[]): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message?.type !== "state") {
    throw new Error("état public absent");
  }
  return message.state;
}

function evidenceFor(investigation: Investigation, family: ActionFamily): Evidence {
  const evidence = investigation.evidence.find(
    (candidate) =>
      candidate.action.family === family &&
      candidate.action.target.type === "poi" &&
      candidate.requires.length === 0,
  );
  if (evidence === undefined) {
    throw new Error(`aucune preuve ${family} sans prérequis`);
  }
  return evidence;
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
      turn: {
        kind: "move",
        actorId: playerId,
        destinationId: next,
      },
    });
    if (!result.ok) {
      throw new Error(`déplacement refusé : ${result.code}`);
    }
    position = next;
  }
}

test("takeRoleCard et dropRoleCard sont purs, réversibles et sans mutation d'entrée", () => {
  const initial = emptyRoleCards();
  const snapshot = structuredClone(initial);

  const afterTake = takeRoleCard(initial, "Fouille", "alice");
  expect(afterTake.Fouille).toBe("alice");
  expect(initial).toEqual(snapshot);
  expect(afterTake).not.toBe(initial);

  const same = takeRoleCard(afterTake, "Fouille", "alice");
  expect(same).toBe(afterTake);

  const transferred = takeRoleCard(afterTake, "Fouille", "bob");
  expect(transferred.Fouille).toBe("bob");
  expect(afterTake.Fouille).toBe("alice");

  const refusedDrop = dropRoleCard(transferred, "Fouille", "alice");
  expect(refusedDrop.ok).toBe(false);
  if (!refusedDrop.ok) {
    expect(refusedDrop.code).toBe("ROLE_CARD_NOT_HELD");
  }

  const dropped = dropRoleCard(transferred, "Fouille", "bob");
  expect(dropped.ok).toBe(true);
  if (dropped.ok) {
    expect(dropped.cardHolders.Fouille).toBeNull();
    expect(transferred.Fouille).toBe("bob");
  }

  const reserveDrop = dropRoleCard(initial, "Analyse", "alice");
  expect(reserveDrop.ok).toBe(true);
  if (reserveDrop.ok) {
    expect(reserveDrop.cardHolders).toBe(initial);
  }
});

test("les 4 cartes sont en réserve sur l'hôte et un joueur peut en tenir 0 à 4 sans coût", () => {
  const { manager, roomCode } = startedRoom(2);
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const before = structuredClone(room);

  const hostState = publicStateFor(room);
  expect(hostState.roleCards).toEqual([
    { family: "Fouille", holderId: null, creditsRemaining: 4 },
    { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
    { family: "Analyse", holderId: null, creditsRemaining: 3 },
    { family: "Archives", holderId: null, creditsRemaining: 3 },
  ]);

  const families: readonly ActionFamily[] = ["Fouille", "Interrogatoire", "Analyse", "Archives"];
  for (const family of families) {
    const messages = handleClientMessage(
      manager,
      { type: "take_role_card", family },
      { roomCode, viewer: { role: "player", playerId: "player-1" } },
    );
    const state = stateOf(messages);
    expect(state.roleCards.find((card) => card.family === family)?.holderId).toBe("player-1");
    expect(state.turns).toEqual({ total: 20, remaining: 20 });
    expect(state.journal).toEqual([]);
    expect(state.frise).toEqual([]);
  }

  const allHeld = manager.getRoom(roomCode);
  if (allHeld === undefined) {
    throw new Error("room introuvable");
  }
  expect(allHeld.roleCardHolders).toEqual({
    Fouille: "player-1",
    Interrogatoire: "player-1",
    Analyse: "player-1",
    Archives: "player-1",
  });
  expect(publicStateFor(allHeld).roleCards.every((card) => card.holderId === "player-1")).toBe(
    true,
  );

  for (const family of families) {
    const messages = handleClientMessage(
      manager,
      { type: "drop_role_card", family },
      { roomCode, viewer: { role: "player", playerId: "player-1" } },
    );
    const state = stateOf(messages);
    expect(state.roleCards.find((card) => card.family === family)?.holderId).toBeNull();
  }

  const restored = manager.getRoom(roomCode);
  expect(restored).toEqual(before);
});

test("à 2 joueurs les 4 rôles sont distribuables librement et transférables", () => {
  const { manager, roomCode } = startedRoom(2);
  const families: readonly ActionFamily[] = ["Fouille", "Interrogatoire", "Analyse", "Archives"];
  const viewerFor = (playerId: string) => ({
    roomCode,
    viewer: { role: "player" as const, playerId },
  });

  for (const family of families) {
    const state = stateOf(
      handleClientMessage(manager, { type: "take_role_card", family }, viewerFor("player-1")),
    );
    expect(state.roleCards.find((card) => card.family === family)?.holderId).toBe("player-1");
  }

  const transferred = stateOf(
    handleClientMessage(
      manager,
      { type: "take_role_card", family: "Fouille" },
      viewerFor("player-2"),
    ),
  );
  expect(transferred.roleCards.find((card) => card.family === "Fouille")?.holderId).toBe(
    "player-2",
  );

  const refused = handleClientMessage(
    manager,
    { type: "drop_role_card", family: "Fouille" },
    viewerFor("player-1"),
  );
  expect(refused).toEqual([
    {
      type: "error",
      code: "ROLE_CARD_NOT_HELD",
      message: ERROR_MESSAGES.ROLE_CARD_NOT_HELD,
    },
  ]);

  const dropped = stateOf(
    handleClientMessage(
      manager,
      { type: "drop_role_card", family: "Archives" },
      viewerFor("player-1"),
    ),
  );
  expect(dropped.roleCards.find((card) => card.family === "Archives")?.holderId).toBeNull();

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  expect(room.roleCardHolders).toEqual({
    Fouille: "player-2",
    Interrogatoire: "player-1",
    Analyse: "player-1",
    Archives: null,
  });
  expect(room.turnsRemaining).toBe(20);
  expect(room.creditsRemaining).toEqual({
    Fouille: 4,
    Interrogatoire: 5,
    Analyse: 3,
    Archives: 3,
  });
  expect(room.journal).toEqual([]);
  expect(room.frise).toEqual([]);
  expect(room.readings).toEqual([]);
  expect(room.notebook).toEqual([]);
  expect(room.phase).toBe("investigation");
});

test("à 3 joueurs la 4e carte reste en réserve avec ses crédits utilisables", () => {
  const { manager, roomCode, investigation } = startedRoom(3);
  const viewerFor = (playerId: string) => ({
    roomCode,
    viewer: { role: "player" as const, playerId },
  });

  handleClientMessage(
    manager,
    { type: "take_role_card", family: "Fouille" },
    viewerFor("player-1"),
  );
  handleClientMessage(
    manager,
    { type: "take_role_card", family: "Interrogatoire" },
    viewerFor("player-2"),
  );
  handleClientMessage(
    manager,
    { type: "take_role_card", family: "Analyse" },
    viewerFor("player-3"),
  );

  const beforeFourth = manager.getRoom(roomCode);
  if (beforeFourth === undefined) {
    throw new Error("room introuvable");
  }
  expect(beforeFourth.roleCardHolders).toEqual({
    Fouille: "player-1",
    Interrogatoire: "player-2",
    Analyse: "player-3",
    Archives: null,
  });
  const hostMessages = filterOutboundMessages(beforeFourth, { role: "host" });
  const hostState = stateOf(hostMessages);
  expect(hostState.roleCards.find((card) => card.family === "Archives")).toEqual({
    family: "Archives",
    holderId: null,
    creditsRemaining: 3,
  });

  const afterFourth = stateOf(
    handleClientMessage(
      manager,
      { type: "take_role_card", family: "Archives" },
      viewerFor("player-1"),
    ),
  );
  expect(afterFourth.roleCards.find((card) => card.family === "Archives")?.holderId).toBe(
    "player-1",
  );

  const evidence = evidenceFor(investigation, "Archives");
  const target = evidence.action.target;
  if (target.type !== "poi") {
    throw new Error("la preuve Archives doit viser un POI");
  }
  movePlayerTo(manager, roomCode, "player-1", investigation, evidence.action.locationId);
  const action = manager.submitTurn({
    roomCode,
    actionId: "archives-1",
    turn: {
      kind: "action",
      actorId: "player-1",
      family: "Archives",
      target: { type: "poi", poiId: target.poiId },
      evidenceId: evidence.id,
    },
  });
  expect(action.ok).toBe(true);
  if (!action.ok) {
    throw new Error(`action Archives refusée : ${action.code}`);
  }
  expect(action.room.creditsRemaining).toEqual({
    Fouille: 4,
    Interrogatoire: 5,
    Analyse: 3,
    Archives: 2,
  });
  expect(action.room.roleCardHolders).toEqual({
    Fouille: "player-1",
    Interrogatoire: "player-2",
    Analyse: "player-3",
    Archives: "player-1",
  });
});

test("les lectures privées restent au joueur qui les a obtenues quand la carte change de main", () => {
  const { manager, roomCode, investigation } = startedRoom(2);
  const viewerFor = (playerId: string) => ({
    roomCode,
    viewer: { role: "player" as const, playerId },
  });

  handleClientMessage(
    manager,
    { type: "take_role_card", family: "Fouille" },
    viewerFor("player-1"),
  );
  const evidence = evidenceFor(investigation, "Fouille");
  const target = evidence.action.target;
  if (target.type !== "poi") {
    throw new Error("la preuve Fouille doit viser un POI");
  }
  const expectedPrivateReading = getTheme(THEME_ID).narration.pois[target.poiId]?.foundText ?? "";
  if (expectedPrivateReading === "") {
    throw new Error(`le pack doit fournir foundText pour ${target.poiId}`);
  }
  movePlayerTo(manager, roomCode, "player-1", investigation, evidence.action.locationId);
  const action = manager.submitTurn({
    roomCode,
    actionId: "fouille-1",
    turn: {
      kind: "action",
      actorId: "player-1",
      family: "Fouille",
      target: { type: "poi", poiId: target.poiId },
      evidenceId: evidence.id,
    },
  });
  expect(action.ok).toBe(true);
  if (!action.ok) {
    throw new Error(`action Fouille refusée : ${action.code}`);
  }

  handleClientMessage(
    manager,
    { type: "drop_role_card", family: "Fouille" },
    viewerFor("player-1"),
  );
  handleClientMessage(
    manager,
    { type: "take_role_card", family: "Fouille" },
    viewerFor("player-2"),
  );

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  expect(room.roleCardHolders.Fouille).toBe("player-2");
  const expectedRound = action.room.movesUsed + 1;
  expect(room.readings).toEqual([
    {
      id: "reading-1",
      actorId: "player-1",
      round: expectedRound,
      text: expectedPrivateReading,
    },
  ]);
  expect(room.heldEvidenceIds).toEqual({ "player-1": [evidence.id] });
  expect(room.heldEvidenceIds["player-2"]).toBeUndefined();

  const player1Messages = filterOutboundMessages(room, {
    role: "player",
    playerId: "player-1",
  });
  expect(player1Messages).toContainEqual({
    type: "private_reading",
    reading: {
      id: "reading-1",
      actorId: "player-1",
      round: expectedRound,
      text: expectedPrivateReading,
    },
  });

  const player2Messages = filterOutboundMessages(room, {
    role: "player",
    playerId: "player-2",
  });
  expect(player2Messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(player2Messages)).not.toContain(expectedPrivateReading);

  const hostMessages = filterOutboundMessages(room, { role: "host" });
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(hostMessages)).not.toContain(expectedPrivateReading);
});

test("parse et garde-fous des messages de carte de rôle", () => {
  expect(parseClientMessage({ type: "take_role_card", family: "Fouille" })).toEqual({
    type: "take_role_card",
    family: "Fouille",
  });
  expect(parseClientMessage({ type: "drop_role_card", family: "Archives" })).toEqual({
    type: "drop_role_card",
    family: "Archives",
  });
  expect(parseClientMessage({ type: "take_role_card" })).toBeNull();
  expect(parseClientMessage({ type: "take_role_card", family: "Inconnu" })).toBeNull();
  expect(parseClientMessage({ type: "drop_role_card", family: 42 })).toBeNull();

  const { manager, roomCode, investigation } = startedRoom(2);
  expect(handleClientMessage(manager, { type: "take_role_card", family: "Fouille" })).toEqual([
    {
      type: "error",
      code: "NOT_PLAYER",
      message: ERROR_MESSAGES.NOT_PLAYER,
    },
  ]);
  expect(
    handleClientMessage(
      manager,
      { type: "take_role_card", family: "Fouille" },
      { roomCode, viewer: { role: "host" } },
    ),
  ).toEqual([
    {
      type: "error",
      code: "NOT_PLAYER",
      message: ERROR_MESSAGES.NOT_PLAYER,
    },
  ]);

  const start = investigation.startLocationId;
  const neighbor = adjacentNeighbor(investigation, start);
  let current = start;
  for (let index = 0; index < 20; index += 1) {
    const destination = current === start ? neighbor : start;
    manager.submitTurn({
      roomCode,
      actionId: `forced-reveal-${index}`,
      turn: { kind: "move", actorId: "player-1", destinationId: destination },
    });
    current = destination;
  }
  const revealed = manager.getRoom(roomCode);
  expect(revealed?.phase).toBe("reveal");

  expect(
    handleClientMessage(
      manager,
      { type: "take_role_card", family: "Fouille" },
      { roomCode, viewer: { role: "player", playerId: "player-1" } },
    ),
  ).toEqual([
    {
      type: "error",
      code: "PHASE_CLOSED",
      message: ERROR_MESSAGES.PHASE_CLOSED,
    },
  ]);
});
