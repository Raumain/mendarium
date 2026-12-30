import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation, TOTAL_TURNS } from "@enquete/engine";
import type { RevealAccusation, Viewer } from "@enquete/protocol";
import { filterOutboundMessages, type RoomPrivacyState, revealFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";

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
    roomCode: "ROOM-SCORE",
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

const CORRECT_ACCUSATION: RevealAccusation = {
  playerId: "player-a",
  status: "locked",
  suspectId: investigation.culpritId,
  mobileId: investigation.mobileId,
};

const WRONG_ACCUSATION: RevealAccusation = {
  playerId: "player-a",
  status: "locked",
  suspectId: WRONG_SUSPECT_ID,
  mobileId: WRONG_MOBILE_ID,
};

test("le score coopératif expose la résolution et l'élégance en manches restantes sur 20", () => {
  const fast = revealFor(
    makeRoom({
      turnsRemaining: 11,
      accusations: [CORRECT_ACCUSATION, { playerId: "player-b", status: "abstention" }],
    }),
  );
  const slow = revealFor(
    makeRoom({
      turnsRemaining: 4,
      accusations: [CORRECT_ACCUSATION, { playerId: "player-b", status: "abstention" }],
    }),
  );

  expect(fast).toMatchObject({ resolved: true, turnsRemaining: 11, totalTurns: TOTAL_TURNS });
  expect(slow).toMatchObject({ resolved: true, turnsRemaining: 4, totalTurns: TOTAL_TURNS });
  expect(fast.turnsRemaining).toBeGreaterThan(slow.turnsRemaining);
  expect(fast.totalTurns).toBe(20);
});

test("une partie non résolue garde le score résolu à non et conserve son élégance", () => {
  const reveal = revealFor(
    makeRoom({
      turnsRemaining: 4,
      accusations: [WRONG_ACCUSATION, { playerId: "player-b", status: "abstention" }],
    }),
  );

  expect(reveal).toMatchObject({ resolved: false, turnsRemaining: 4, totalTurns: 20 });
});

test("le score n'ajoute ni point individuel ni classement", () => {
  const reveal = revealFor(makeRoom({ turnsRemaining: 11, accusations: [CORRECT_ACCUSATION] }));
  const keys = Object.keys(reveal);

  expect(keys.filter((key) => /score|rank|point|classement/i.test(key))).toEqual([]);
  for (const accusation of reveal.accusations) {
    expect(Object.keys(accusation).sort()).toEqual(
      accusation.status === "locked"
        ? ["mobileId", "playerId", "status", "suspectId"]
        : ["playerId", "status"],
    );
  }
});

test("avant la révélation, le score coopératif n'est pas envoyé", () => {
  const room = makeRoom({ phase: "investigation", turnsRemaining: 11, accusations: [] });
  const messages = filterOutboundMessages(room, HOST);

  expect(messages.some((message) => message.type === "reveal")).toBe(false);
  expect(JSON.stringify(messages)).not.toContain("resolved");
  expect(JSON.stringify(messages)).not.toContain("turnsRemaining");
});

test("à l'accusation forcée de la 20e manche, le score vaut manches restantes 0 sur 20", () => {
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
  const locked = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: investigation.culpritId,
    mobileId: investigation.mobileId,
  });
  if (!locked.ok) {
    throw new Error("le verrou exact doit être accepté");
  }
  for (let index = 1; index <= TOTAL_TURNS; index += 1) {
    const result = manager.submitTurn({
      roomCode,
      actionId: `pass-${index}`,
      turn: { kind: "pass", actorId: "player-1" },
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

  const revealMessage = filterOutboundMessages(room, HOST).find(
    (message) => message.type === "reveal",
  );
  if (revealMessage?.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(revealMessage.reveal).toMatchObject({
    resolved: true,
    turnsRemaining: 0,
    totalTurns: 20,
  });
});
