import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation, TOTAL_TURNS } from "@enquete/engine";
import type {
  RevealAccusation,
  RevealMessage,
  RevealPayload,
  ServerMessage,
  Viewer,
} from "@enquete/protocol";
import { filterOutboundMessages, type RoomPrivacyState, revealFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage } from "../src/rooms/messages";

const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";
const investigation = structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));

const WRONG_SUSPECT_ID = investigation.suspects.find(
  (suspect) => suspect.id !== investigation.culpritId,
)?.id;
const WRONG_MOBILE_ID = investigation.mobiles.find(
  (mobile) => mobile.id !== investigation.mobileId,
)?.id;
if (WRONG_SUSPECT_ID === undefined || WRONG_MOBILE_ID === undefined) {
  throw new Error("l'enquête de test doit fournir un suspect et un mobile erronés");
}

const HOST: Viewer = { role: "host" };

function makeRoom(overrides: Partial<RoomPrivacyState> = {}): RoomPrivacyState {
  return {
    roomCode: "ROOM-REVEAL",
    phase: "reveal",
    investigation,
    readings: [],
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 2,
    players: [
      { playerId: "player-a", connected: true, locationId: investigation.startLocationId },
      { playerId: "player-b", connected: true, locationId: investigation.startLocationId },
    ],
    ...overrides,
  };
}

function revealMessageFor(messages: readonly ServerMessage[]): RevealPayload {
  const message = messages.find(
    (candidate): candidate is RevealMessage => candidate.type === "reveal",
  );
  if (message === undefined) {
    throw new Error("message reveal attendu");
  }
  return message.reveal;
}

function startRoom() {
  const manager = new RoomManager();
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  const roomCode = created.room.roomCode;
  const first = manager.joinRoom({ roomCode });
  const second = manager.joinRoom({ roomCode });
  if (!first.ok || !second.ok) {
    throw new Error("les joueurs de test doivent rejoindre la partie");
  }
  const started = manager.startGame({ roomCode, hostToken: created.room.hostToken });
  if (!started.ok) {
    throw new Error("la partie de test doit démarrer");
  }
  return { manager, roomCode, hostToken: created.room.hostToken };
}

test("à la révélation, le payload expose le coupable, la timeline réelle et les preuves décisives", () => {
  const reveal = revealFor(
    makeRoom({
      playerPaths: {
        "player-a": [investigation.startLocationId],
        "player-b": [investigation.startLocationId],
      },
    }),
  );

  expect(reveal).toMatchObject({
    culpritId: investigation.culpritId,
    mobileId: investigation.mobileId,
    method: investigation.method,
    crimeLocationId: investigation.crime.locationId,
  });

  const culprit = investigation.suspects.find((suspect) => suspect.id === investigation.culpritId);
  if (culprit === undefined) {
    throw new Error("le coupable de l'enquête doit être un suspect");
  }
  expect(culprit.actualTimeline).not.toEqual(culprit.declaredAlibi);
  expect(reveal.timeline.map((entry) => entry.suspectId)).toEqual(
    investigation.suspects.map((suspect) => suspect.id),
  );
  expect(reveal.timeline.find((entry) => entry.suspectId === culprit.id)).toEqual({
    suspectId: culprit.id,
    locations: culprit.actualTimeline,
  });

  const expectedDecisiveIds = investigation.evidence
    .filter(
      (evidence) =>
        evidence.eliminates.suspects.length > 0 || evidence.eliminates.mobiles.length > 0,
    )
    .map((evidence) => evidence.id);
  expect(reveal.decisiveEvidence.map((evidence) => evidence.id)).toEqual(expectedDecisiveIds);
  expect(reveal.decisiveEvidence.length).toBeGreaterThan(0);
  expect(reveal.decisiveEvidence.some((evidence) => evidence.role === "secret_proof")).toBe(true);
  expect(reveal.decisiveEvidence.some((evidence) => evidence.role === "mobile_proof")).toBe(true);
  for (const evidence of reveal.decisiveEvidence) {
    const source = investigation.evidence.find((candidate) => candidate.id === evidence.id);
    if (source === undefined) {
      throw new Error("la preuve décisive doit exister dans l'investigation");
    }
    expect(evidence.text).toBe(source.text);
    expect(evidence.suspectId).toBe(source.subjectSuspectId);
    expect(evidence.role).toBe(source.role);
  }
});

test("le chemin de chaque joueur suit les lieux visités et la révélation hôte expose accusations et score", () => {
  const { manager, roomCode, hostToken } = startRoom();
  const neighbour = investigation.edges
    .flatMap(([from, to]) =>
      from === investigation.startLocationId
        ? [to]
        : to === investigation.startLocationId
          ? [from]
          : [],
    )
    .at(0);
  if (neighbour === undefined) {
    throw new Error("le lieu de départ doit avoir un voisin");
  }

  const locked = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: investigation.culpritId,
    mobileId: investigation.mobileId,
  });
  if (!locked.ok) {
    throw new Error("le verrou exact doit être accepté");
  }
  const wrongLock = manager.lockAccusation({
    roomCode,
    playerId: "player-2",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  if (!wrongLock.ok) {
    throw new Error("le verrou erroné doit être accepté");
  }

  const outbound = manager.submitTurn({
    roomCode,
    actionId: "move-1",
    turn: { kind: "move", actorId: "player-1", destinationId: neighbour },
  });
  expect(outbound.ok).toBe(true);
  const replay = manager.submitTurn({
    roomCode,
    actionId: "move-1",
    turn: { kind: "move", actorId: "player-1", destinationId: neighbour },
  });
  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu du déplacement doit être idempotent");
  }
  expect(replay.room.playerPaths["player-1"]).toEqual([investigation.startLocationId, neighbour]);
  expect(replay.room.turnsRemaining).toBe(TOTAL_TURNS - 1);

  const back = manager.submitTurn({
    roomCode,
    actionId: "move-2",
    turn: { kind: "move", actorId: "player-1", destinationId: investigation.startLocationId },
  });
  expect(back.ok).toBe(true);

  for (let index = 3; index <= TOTAL_TURNS; index += 1) {
    const result = manager.submitTurn({
      roomCode,
      actionId: `pass-${index}`,
      turn: { kind: "pass", actorId: "player-2" },
    });
    if (!result.ok) {
      throw new Error("passer la manche doit être accepté");
    }
  }

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie révélée doit exister");
  }
  expect(room.phase).toBe("reveal");

  const hostMessages = filterOutboundMessages(room, HOST);
  const reveal = revealMessageFor(hostMessages);
  expect(reveal.playerPaths).toEqual([
    {
      playerId: "player-1",
      locations: [investigation.startLocationId, neighbour, investigation.startLocationId],
    },
    { playerId: "player-2", locations: [investigation.startLocationId] },
  ]);
  const expectedAccusations: readonly RevealAccusation[] = [
    {
      playerId: "player-1",
      status: "locked",
      suspectId: investigation.culpritId,
      mobileId: investigation.mobileId,
    },
    {
      playerId: "player-2",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
  ];
  expect(reveal.accusations).toEqual(expectedAccusations);
  expect(reveal).toMatchObject({ resolved: true, turnsRemaining: 0, totalTurns: TOTAL_TURNS });
  expect(reveal.timeline).toHaveLength(investigation.suspects.length);
  expect(reveal.decisiveEvidence.length).toBeGreaterThan(0);

  const resumed = handleClientMessage(manager, {
    type: "resume_host",
    roomCode,
    hostToken,
  });
  const resumedReveal = revealMessageFor(resumed);
  expect(resumedReveal).toEqual(reveal);
});

test("avant la révélation, les preuves décisives et les chemins des joueurs ne sortent jamais", () => {
  const decisiveText = investigation.evidence.find(
    (evidence) => evidence.eliminates.suspects.length > 0 || evidence.eliminates.mobiles.length > 0,
  )?.text;
  if (decisiveText === undefined) {
    throw new Error("l'enquête de test doit contenir une preuve décisive");
  }
  const room = makeRoom({
    phase: "investigation",
    playerPaths: {
      "player-a": [investigation.startLocationId, "salon-canari"],
    },
  });

  for (const viewer of [HOST, { role: "player", playerId: "player-a" } as const]) {
    const messages = filterOutboundMessages(room, viewer);
    expect(messages.some((message) => message.type === "reveal")).toBe(false);
    const serialized = JSON.stringify(messages);
    expect(serialized).not.toContain("decisiveEvidence");
    expect(serialized).not.toContain("playerPaths");
    expect(serialized).not.toContain(decisiveText);
    expect(serialized).not.toContain("salon-canari");
  }
});
