import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { type Evidence, generateInvestigation, type Investigation } from "@enquete/engine";
import type { PublicState, ServerMessage } from "@enquete/protocol";
import { filterOutboundMessages, publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";

function makeInvestigation(): Investigation {
  return structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
}

function poiLocation(investigation: Investigation, poiId: string): string {
  const location = investigation.locations.find((candidate) =>
    candidate.pois.some((poi) => poi.id === poiId),
  );
  if (location === undefined) {
    throw new Error(`le POI ${poiId} doit avoir un lieu`);
  }
  return location.id;
}

function poiName(investigation: Investigation, poiId: string): string {
  const poi = investigation.locations
    .flatMap((location) => location.pois)
    .find((candidate) => candidate.id === poiId);
  if (poi === undefined) {
    throw new Error(`le POI ${poiId} doit exister`);
  }
  return poi.name;
}

function pathBetween(investigation: Investigation, from: string, to: string): string[] {
  if (from === to) {
    return [];
  }
  const adjacency = new Map<string, string[]>();
  for (const location of investigation.locations) {
    adjacency.set(location.id, []);
  }
  for (const [first, second] of investigation.edges) {
    if (first === second) {
      continue;
    }
    adjacency.get(first)?.push(second);
    adjacency.get(second)?.push(first);
  }
  const previous = new Map<string, string>([[from, from]]);
  const queue = [from];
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
          node = previous.get(node) ?? from;
        }
        return path;
      }
      queue.push(next);
    }
  }
  throw new Error(`chemin introuvable de ${from} vers ${to}`);
}

function stateOf(messages: readonly ServerMessage[]): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message?.type !== "state") {
    throw new Error("état public absent");
  }
  return message.state;
}

function startedRoom() {
  const manager = new RoomManager({
    codeGenerator: () => "PHON1",
    hostTokenGenerator: () => HOST_TOKEN,
    playerTokenGenerator: () => "player-token",
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  for (let index = 0; index < 2; index += 1) {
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

function unlockedPoiEvidence(investigation: Investigation): Evidence {
  const evidence = investigation.evidence.find(
    (candidate) => candidate.action.target.type === "poi" && candidate.requires.length === 0,
  );
  if (evidence === undefined) {
    throw new Error("une preuve de POI sans prérequis doit exister");
  }
  return evidence;
}

test("l'état public du téléphone expose mobiles, verrous et POIs découverts sans fuite", () => {
  const investigation = makeInvestigation();
  const lockedEvidence = investigation.evidence.find(
    (evidence) => evidence.action.target.type === "poi" && evidence.requires.length > 0,
  );
  if (lockedEvidence?.action.target.type !== "poi") {
    throw new Error("une preuve de POI verrouillée doit exister");
  }
  const lockedPoiId = lockedEvidence.action.target.poiId;
  const lockedLocationId = poiLocation(investigation, lockedPoiId);
  const discoveredEvidence = unlockedPoiEvidence(investigation);
  if (discoveredEvidence.action.target.type !== "poi") {
    throw new Error("la preuve découverte doit viser un POI");
  }
  const discoveredPoiId = discoveredEvidence.action.target.poiId;
  const discoveredLocationId = poiLocation(investigation, discoveredPoiId);

  const state = publicStateFor({
    roomCode: "PHON1",
    phase: "investigation",
    investigation,
    readings: [],
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 2,
    discoveredPoiIds: [discoveredPoiId],
  });

  expect(state.mobiles).toEqual(
    investigation.mobiles.map((mobile) => ({ id: mobile.id, label: mobile.label })),
  );
  expect(state.discoveredPois).toEqual([
    {
      id: discoveredPoiId,
      name: poiName(investigation, discoveredPoiId),
      locationId: discoveredLocationId,
    },
  ]);
  expect(state.lockedPois).toContainEqual({
    id: lockedPoiId,
    name: poiName(investigation, lockedPoiId),
    locationId: lockedLocationId,
  });
  expect(state.lockedPois.some((poi) => poi.id === discoveredPoiId)).toBe(false);
  expect(JSON.stringify(state)).not.toContain("requires");
});

test("une action sur un POI le marque comme découvert et transmet la manche de la lecture", () => {
  const { manager, roomCode, investigation } = startedRoom();
  const evidence = unlockedPoiEvidence(investigation);
  if (evidence.action.target.type !== "poi") {
    throw new Error("la preuve doit viser un POI");
  }
  const poiId = evidence.action.target.poiId;
  const locationId = poiLocation(investigation, poiId);
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const path = pathBetween(investigation, investigation.startLocationId, locationId);
  for (const [index, destinationId] of path.entries()) {
    const moved = manager.submitTurn({
      roomCode,
      actionId: `move-${index}`,
      turn: { kind: "move", actorId: "player-1", destinationId },
    });
    if (!moved.ok) {
      throw new Error(`déplacement refusé : ${moved.code}`);
    }
  }
  const card = manager.takeRoleCard({
    roomCode,
    playerId: "player-1",
    family: evidence.action.family,
  });
  if (!card.ok) {
    throw new Error(`carte refusée : ${card.code}`);
  }

  const result = manager.submitTurn({
    roomCode,
    actionId: "fouille-poi",
    turn: {
      kind: "action",
      actorId: "player-1",
      family: evidence.action.family,
      target: { type: "poi", poiId },
      publicText: "Le joueur 1 examine un point d'intérêt.",
      privateText: "Lecture privée de la fouille.",
      evidenceId: evidence.id,
    },
  });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`action refusée : ${result.code}`);
  }
  expect(result.room.discoveredPoiIds).toEqual([poiId]);
  const state = stateOf(filterOutboundMessages(result.room, { role: "host" }));
  expect(state.discoveredPois).toContainEqual({
    id: poiId,
    name: poiName(investigation, poiId),
    locationId,
  });
  expect(state.lockedPois.some((poi) => poi.id === poiId)).toBe(false);

  const playerMessages = filterOutboundMessages(result.room, {
    role: "player",
    playerId: "player-1",
  });
  const readingMessage = playerMessages.find((message) => message.type === "private_reading");
  if (readingMessage?.type !== "private_reading") {
    throw new Error("le joueur doit recevoir sa lecture privée");
  }
  expect(readingMessage.reading.round).toBe(result.room.movesUsed + 1);
});
