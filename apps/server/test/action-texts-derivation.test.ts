import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { Evidence, Investigation } from "@enquete/engine";
import { handleClientMessage, parseClientMessage, RoomManager } from "../src/index";

const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";
const PLAYER_ID = "player-1";

function pathBetween(investigation: Investigation, from: string, to: string): string[] {
  if (from === to) {
    return [];
  }
  const neighbors = new Map<string, string[]>();
  for (const location of investigation.locations) {
    neighbors.set(location.id, []);
  }
  for (const [first, second] of investigation.edges) {
    if (first === second) {
      continue;
    }
    neighbors.get(first)?.push(second);
    neighbors.get(second)?.push(first);
  }
  const previous = new Map<string, string>([[from, from]]);
  const queue = [from];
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
  throw new Error(`chemin introuvable de ${from} vers ${to}`);
}

function prerequisiteEvidence(investigation: Investigation, evidence: Evidence): Evidence[] {
  const ordered: Evidence[] = [];
  const visit = (id: string): void => {
    const candidate = investigation.evidence.find((item) => item.id === id);
    if (candidate === undefined) {
      throw new Error(`prérequis ${id} introuvable`);
    }
    for (const requiredId of candidate.requires) {
      visit(requiredId);
    }
    if (!ordered.some((item) => item.id === candidate.id)) {
      ordered.push(candidate);
    }
  };
  for (const requiredId of evidence.requires) {
    visit(requiredId);
  }
  return ordered;
}

function startedRoom() {
  const manager = new RoomManager({
    codeGenerator: () => "DERIV",
    hostTokenGenerator: () => "host-token",
    playerTokenGenerator: () => "player-token",
    initialRoleCardHolders: {
      Fouille: PLAYER_ID,
      Interrogatoire: PLAYER_ID,
      Analyse: PLAYER_ID,
      Archives: PLAYER_ID,
    },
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
  const started = manager.startGame({ roomCode, hostToken: "host-token" });
  if (!started.ok) {
    throw new Error(`lancement refusé : ${started.code}`);
  }
  return { manager, roomCode, investigation: created.room.investigation };
}

function movePlayerTo(
  manager: RoomManager,
  roomCode: string,
  investigation: Investigation,
  destinationId: string,
): void {
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const current =
    room.players.find((player) => player.playerId === PLAYER_ID)?.locationId ??
    investigation.startLocationId;
  const movesUsed = room.movesUsed;
  for (const [index, destination] of pathBetween(investigation, current, destinationId).entries()) {
    const moved = manager.submitTurn({
      roomCode,
      actionId: `move-${movesUsed + index}-${destination}`,
      turn: { kind: "move", actorId: PLAYER_ID, destinationId: destination },
    });
    if (!moved.ok) {
      throw new Error(`déplacement refusé : ${moved.code}`);
    }
  }
}

function submitAction(
  manager: RoomManager,
  roomCode: string,
  evidence: Evidence,
  actionId: string,
  arbitraryPublic: string,
  arbitraryPrivate: string,
): void {
  const target = evidence.action.target;
  const raw = {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: evidence.action.family,
      ...(target.type === "poi"
        ? { target: { type: "poi", poiId: target.poiId } }
        : target.type === "analysis"
          ? { target: { type: "analysis", itemId: target.itemId } }
          : {}),
      evidenceId: evidence.id,
      publicText: arbitraryPublic,
      privateText: arbitraryPrivate,
    },
  };
  const parsed = parseClientMessage(raw);
  if (parsed === null) {
    throw new Error("le submit doit être accepté par le parseur");
  }
  if (parsed.type !== "submit" || parsed.turn.kind !== "action") {
    throw new Error("le message parsé doit être une action");
  }
  expect("publicText" in parsed.turn).toBe(false);
  expect("privateText" in parsed.turn).toBe(false);

  const messages = handleClientMessage(manager, parsed, {
    roomCode,
    viewer: { role: "player", playerId: PLAYER_ID },
  });
  expect(messages.some((message) => message.type === "error")).toBe(false);
}

test("un submit avec des textes client arbitraires produit des textes dérivés du pack pour POI, analyse et archives", () => {
  const { manager, roomCode, investigation } = startedRoom();
  const pack = getTheme(THEME_ID);
  const cases: readonly { readonly family: "Fouille" | "Analyse" | "Archives" }[] = [
    { family: "Fouille" },
    { family: "Analyse" },
    { family: "Archives" },
  ];
  const selected = cases.map(({ family }) => {
    const evidence = investigation.evidence.find((candidate) => {
      if (candidate.action.family !== family) {
        return false;
      }
      if (family === "Analyse") {
        return candidate.action.target.type === "analysis";
      }
      return candidate.action.target.type === "poi" && candidate.requires.length === 0;
    });
    if (evidence === undefined) {
      throw new Error(`une preuve ${family} doit exister`);
    }
    return { family, evidence };
  });

  for (const { family, evidence } of selected) {
    for (const required of prerequisiteEvidence(investigation, evidence)) {
      movePlayerTo(manager, roomCode, investigation, required.action.locationId);
      submitAction(
        manager,
        roomCode,
        required,
        `prereq-${evidence.id}-${required.id}`,
        `TEXTE-CLIENT-PUBLIC-${required.id}`,
        `TEXTE-CLIENT-PRIVE-${required.id}`,
      );
    }

    movePlayerTo(manager, roomCode, investigation, evidence.action.locationId);
    const before = manager.getRoom(roomCode);
    if (before === undefined) {
      throw new Error("room introuvable");
    }
    const journalIndex = before.journal.length;
    const readingIndex = before.readings.length;
    const arbitraryPublic = `TEXTE-CLIENT-PUBLIC-${family}`;
    const arbitraryPrivate = `TEXTE-CLIENT-PRIVE-${family}`;

    submitAction(
      manager,
      roomCode,
      evidence,
      `action-${family}`,
      arbitraryPublic,
      arbitraryPrivate,
    );

    const after = manager.getRoom(roomCode);
    if (after === undefined) {
      throw new Error("room introuvable");
    }
    const fact = after.journal[journalIndex];
    const reading = after.readings[readingIndex];
    if (fact === undefined || reading === undefined) {
      throw new Error(`l'action ${family} doit produire un fait public et une lecture privée`);
    }
    expect(fact.text).not.toBe(arbitraryPublic);
    expect(reading.text).not.toBe(arbitraryPrivate);
    expect(reading.text).not.toMatch(/\{[^}]+\}/);

    const target = evidence.action.target;
    if (target.type === "poi") {
      const foundText = pack.narration.pois[target.poiId]?.foundText;
      if (foundText === undefined) {
        throw new Error(`le pack doit fournir foundText pour ${target.poiId}`);
      }
      expect(fact.text).toBe(evidence.text);
      expect(reading.text).toBe(foundText);
    } else if (target.type === "analysis") {
      const locationName =
        pack.locations.find((location) => location.id === evidence.action.locationId)?.name ??
        evidence.action.locationId;
      expect(fact.text).toBe(
        `Analyse — ${locationName} : une pièce est examinée au créneau ${evidence.slot}.`,
      );
      expect(reading.text).toBe(evidence.text);
    }
    expect(JSON.stringify(after.journal)).not.toContain(arbitraryPublic);
    expect(JSON.stringify(after.readings)).not.toContain(arbitraryPrivate);
  }
});
