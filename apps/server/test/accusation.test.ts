import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import { ERROR_MESSAGES, type RevealAccusation, type Viewer } from "@enquete/protocol";
import {
  type AccusationLock,
  buildAccusationRecords,
  isAccusationCorrect,
  isResolutionResolved,
  type RoundState,
  type RoundTurn,
  resolveRoundTurn,
} from "../src/machine/round-resolution";
import { initialTurnBudget, isAccusationForced } from "../src/machine/turn-budget";
import {
  filterOutboundMessages,
  publicStateFor,
  type RoomPrivacyState,
  revealFor,
} from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";

const investigation = structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
const VALID_SUSPECT_ID = investigation.culpritId;
const VALID_MOBILE_ID = investigation.mobileId;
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
const PLAYER_A: Viewer = { role: "player", playerId: "player-a" };
const PLAYER_B: Viewer = { role: "player", playerId: "player-b" };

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
  return { manager, roomCode, hostToken: created.room.hostToken, room: started.room };
}

function makeRoundState(overrides: Partial<RoundState> = {}): RoundState {
  const base: RoundState = {
    phase: "investigation",
    budget: initialTurnBudget(),
    cardHolders: { Fouille: "alice", Interrogatoire: "alice", Analyse: "alice", Archives: "alice" },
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

function makePrivacyRoom(overrides: Partial<RoomPrivacyState> = {}): RoomPrivacyState {
  return {
    roomCode: "ROOM-LOCK",
    phase: "investigation",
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

test("parseClientMessage accepte lock_accusation en trimmant et refuse les champs invalides", () => {
  expect(
    parseClientMessage({
      type: "lock_accusation",
      suspectId: " suspect-1 ",
      mobileId: " mobile-1 ",
    }),
  ).toEqual({ type: "lock_accusation", suspectId: "suspect-1", mobileId: "mobile-1" });

  const invalid: readonly unknown[] = [
    { type: "lock_accusation", suspectId: "", mobileId: "mobile-1" },
    { type: "lock_accusation", suspectId: "   ", mobileId: "mobile-1" },
    { type: "lock_accusation", suspectId: "suspect-1", mobileId: "" },
    { type: "lock_accusation", suspectId: "suspect-1", mobileId: "  " },
    { type: "lock_accusation", suspectId: "suspect-1" },
    { type: "lock_accusation", mobileId: "mobile-1" },
    { type: "lock_accusation", suspectId: 1, mobileId: "mobile-1" },
    { type: "lock_accusation", suspectId: "suspect-1", mobileId: null },
    { type: "lock_accusation", suspectId: null, mobileId: null },
  ];
  for (const raw of invalid) {
    expect(parseClientMessage(raw)).toBeNull();
  }
});

test("verrouiller un couple incorrect en investigation ne consomme ni manche ni crédit et reste privé", () => {
  const { manager, roomCode, room } = startRoom();
  const before = structuredClone(room);

  const result = handleClientMessage(
    manager,
    {
      type: "lock_accusation",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );

  expect(result.map((message) => message.type)).toEqual(["state", "accusation_locked"]);
  expect(result).toContainEqual({
    type: "accusation_locked",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(room).toEqual(before);
  expect(room.locks).toEqual({});

  const updated = manager.getRoom(roomCode);
  if (updated === undefined) {
    throw new Error("la partie mise à jour doit exister");
  }
  expect(updated.phase).toBe("investigation");
  expect(updated.accusations).toEqual([]);
  expect(updated.locks).toEqual({
    "player-1": { suspectId: WRONG_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  });
  expect(updated.turnsRemaining).toBe(before.turnsRemaining);
  expect(updated.movesUsed).toBe(before.movesUsed);
  expect(updated.creditsRemaining).toEqual(before.creditsRemaining);
  expect(updated.journal).toEqual(before.journal);
  expect(updated.frise).toEqual(before.frise);
  expect(updated.readings).toEqual(before.readings);
  expect(updated.notebook).toEqual(before.notebook);
  expect(updated.processedActionIds).toEqual(before.processedActionIds);
  expect(updated.accusations).toEqual([]);

  const publicState = publicStateFor(updated);
  expect(Object.keys(publicState)).not.toContain("locks");
  expect(Object.keys(publicState)).not.toContain("accusations");
  expect(JSON.stringify(publicState)).not.toContain("locks");
});

test("reverrouiller le même couple est idempotent et un second choix est refusé sans mutation", () => {
  const { manager, roomCode } = startRoom();
  const first = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  if (!first.ok) {
    throw new Error("le premier verrou doit être accepté");
  }
  const snapshot = structuredClone(first.room);

  const replay = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu identique doit être accepté");
  }
  expect(replay.room).toEqual(snapshot);
  expect(replay.room.turnsRemaining).toBe(snapshot.turnsRemaining);
  expect(replay.room.creditsRemaining).toEqual(snapshot.creditsRemaining);

  const conflict = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: VALID_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(conflict.ok).toBe(false);
  if (conflict.ok) {
    throw new Error("un second choix différent doit être refusé");
  }
  expect(conflict.code).toBe("ACCUSATION_ALREADY_LOCKED");
  expect(conflict.message).toBe(ERROR_MESSAGES.ACCUSATION_ALREADY_LOCKED);
  expect(manager.getRoom(roomCode)).toEqual(snapshot);
  expect(snapshot.phase).toBe("investigation");
  expect(snapshot.locks).toEqual({
    "player-1": { suspectId: WRONG_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  });
});

test("verrouiller le couple exact passe la partie en reveal et expose les accusations résolues", () => {
  const { manager, roomCode, room } = startRoom();
  const before = structuredClone(room);

  const result = handleClientMessage(
    manager,
    {
      type: "lock_accusation",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );

  expect(result.map((message) => message.type)).toEqual(["state", "accusation_locked", "reveal"]);
  const revealMessage = result.find((message) => message.type === "reveal");
  if (revealMessage?.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(revealMessage.reveal.resolved).toBe(true);
  expect(revealMessage.reveal.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { playerId: "player-2", status: "abstention" },
  ]);

  const updated = manager.getRoom(roomCode);
  if (updated === undefined) {
    throw new Error("la partie mise à jour doit exister");
  }
  expect(updated.phase).toBe("reveal");
  expect(updated.locks).toEqual({
    "player-1": { suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  });
  expect(updated.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { playerId: "player-2", status: "abstention" },
  ]);
  expect(updated.turnsRemaining).toBe(before.turnsRemaining);
  expect(updated.journal).toEqual(before.journal);
  expect(revealFor(updated)).toMatchObject({
    resolved: true,
    accusations: updated.accusations,
    turnsRemaining: before.turnsRemaining,
  });
});

test("un verrou incorrect ne déclenche pas la révélation et ne diffuse pas le verrou aux autres", () => {
  const { manager, roomCode, room } = startRoom();
  const before = structuredClone(room);

  const result = handleClientMessage(
    manager,
    {
      type: "lock_accusation",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );

  expect(result.some((message) => message.type === "reveal")).toBe(false);
  const updated = manager.getRoom(roomCode);
  if (updated === undefined) {
    throw new Error("la partie mise à jour doit exister");
  }
  expect(updated.phase).toBe("investigation");
  expect(updated.accusations).toEqual([]);
  expect(updated.turnsRemaining).toBe(before.turnsRemaining);
  for (const viewer of [HOST, { role: "player", playerId: "player-2" }] as const) {
    const outbound = filterOutboundMessages(updated, viewer);
    expect(outbound.some((message) => message.type === "reveal")).toBe(false);
    expect(outbound.some((message) => message.type === "accusation_locked")).toBe(false);
    const stateMessage = outbound.find((message) => message.type === "state");
    if (stateMessage?.type !== "state") {
      throw new Error("message state attendu");
    }
    expect(Object.keys(stateMessage.state)).not.toContain("locks");
    expect(Object.keys(stateMessage.state)).not.toContain("accusations");
  }
});

test("un suspect ou mobile inconnu, un joueur inconnu et l'hôte sont refusés sans mutation", () => {
  const { manager, roomCode, room } = startRoom();
  const snapshot = structuredClone(room);

  const unknownSuspect = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: "suspect-inconnu",
    mobileId: VALID_MOBILE_ID,
  });
  expect(unknownSuspect.ok).toBe(false);
  if (unknownSuspect.ok) {
    throw new Error("un suspect inconnu doit être refusé");
  }
  expect(unknownSuspect.code).toBe("UNKNOWN_TARGET");

  const unknownMobile = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: VALID_SUSPECT_ID,
    mobileId: "mobile-inconnu",
  });
  expect(unknownMobile.ok).toBe(false);
  if (unknownMobile.ok) {
    throw new Error("un mobile inconnu doit être refusé");
  }
  expect(unknownMobile.code).toBe("UNKNOWN_TARGET");

  const unknownPlayer = manager.lockAccusation({
    roomCode,
    playerId: "player-inconnu",
    suspectId: VALID_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(unknownPlayer.ok).toBe(false);
  if (unknownPlayer.ok) {
    throw new Error("un joueur inconnu doit être refusé");
  }
  expect(unknownPlayer.code).toBe("NOT_PLAYER");

  const hostAttempt = manager.lockAccusation({
    roomCode,
    playerId: "hote",
    suspectId: VALID_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(hostAttempt.ok).toBe(false);
  if (hostAttempt.ok) {
    throw new Error("l'hôte doit être refusé");
  }
  expect(hostAttempt.code).toBe("NOT_PLAYER");

  expect(manager.getRoom(roomCode)).toEqual(snapshot);
  expect(snapshot.locks).toEqual({});

  const hostMessages = handleClientMessage(
    manager,
    { type: "lock_accusation", suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
    { roomCode, viewer: HOST },
  );
  expect(hostMessages).toEqual([
    { type: "error", code: "NOT_PLAYER", message: ERROR_MESSAGES.NOT_PLAYER },
  ]);
  expect(manager.getRoom(roomCode)).toEqual(snapshot);
});

test("le verrou est refusé PHASE_CLOSED en lobby et en révélation sans mutation", () => {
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
  const lobbyRoom = manager.getRoom(roomCode);
  const lobbySnapshot = structuredClone(lobbyRoom);

  const lobbyAttempt = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: VALID_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(lobbyAttempt.ok).toBe(false);
  if (lobbyAttempt.ok) {
    throw new Error("le lobby doit refuser le verrou");
  }
  expect(lobbyAttempt.code).toBe("PHASE_CLOSED");
  expect(manager.getRoom(roomCode)).toEqual(lobbySnapshot);

  const started = manager.startGame({ roomCode, hostToken: created.room.hostToken });
  if (!started.ok) {
    throw new Error("la partie de test doit démarrer");
  }
  for (let index = 1; index <= 20; index += 1) {
    const result = manager.submitTurn({
      roomCode,
      actionId: `pass-${index}`,
      turn: { kind: "pass", actorId: "player-1" },
    });
    if (!result.ok) {
      throw new Error("passer la manche doit être accepté");
    }
  }
  const revealedRoom = manager.getRoom(roomCode);
  if (revealedRoom === undefined) {
    throw new Error("la partie révélée doit exister");
  }
  expect(revealedRoom.phase).toBe("reveal");
  const revealSnapshot = structuredClone(revealedRoom);

  const revealAttempt = manager.lockAccusation({
    roomCode,
    playerId: "player-1",
    suspectId: VALID_SUSPECT_ID,
    mobileId: VALID_MOBILE_ID,
  });
  expect(revealAttempt.ok).toBe(false);
  if (revealAttempt.ok) {
    throw new Error("la révélation doit refuser le verrou");
  }
  expect(revealAttempt.code).toBe("PHASE_CLOSED");
  expect(manager.getRoom(roomCode)).toEqual(revealSnapshot);
  expect(revealSnapshot.locks).toEqual({});
});

test("avant la révélation, le verrou n'est envoyé qu'à son auteur et absent de l'état public", () => {
  const room = makePrivacyRoom({
    locks: { "player-a": { suspectId: "suspect-canary", mobileId: "mobile-canary" } },
  });

  const hostMessages = filterOutboundMessages(room, HOST);
  expect(hostMessages.some((message) => message.type === "accusation_locked")).toBe(false);
  expect(JSON.stringify(hostMessages)).not.toContain("suspect-canary");
  expect(JSON.stringify(hostMessages)).not.toContain("mobile-canary");

  const playerAMessages = filterOutboundMessages(room, PLAYER_A);
  expect(playerAMessages).toContainEqual({
    type: "accusation_locked",
    suspectId: "suspect-canary",
    mobileId: "mobile-canary",
  });

  const playerBMessages = filterOutboundMessages(room, PLAYER_B);
  expect(playerBMessages.some((message) => message.type === "accusation_locked")).toBe(false);
  expect(JSON.stringify(playerBMessages)).not.toContain("suspect-canary");
  expect(JSON.stringify(playerBMessages)).not.toContain("mobile-canary");

  for (const viewer of [HOST, PLAYER_A, PLAYER_B]) {
    const stateMessage = filterOutboundMessages(room, viewer).find(
      (message) => message.type === "state",
    );
    if (stateMessage?.type !== "state") {
      throw new Error("message state attendu");
    }
    expect(Object.keys(stateMessage.state)).not.toContain("locks");
    expect(Object.keys(stateMessage.state)).not.toContain("accusations");
  }
});

test("à la révélation, le payload expose accusations et résolution", () => {
  const accusations: readonly RevealAccusation[] = [
    {
      playerId: "player-a",
      status: "locked",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { playerId: "player-b", status: "abstention" },
  ];
  const room = makePrivacyRoom({ phase: "reveal", accusations });
  const revealMessage = filterOutboundMessages(room, HOST).find(
    (message) => message.type === "reveal",
  );
  if (revealMessage?.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(revealMessage.reveal.accusations).toEqual(accusations);
  expect(revealMessage.reveal.resolved).toBe(true);
  expect(revealFor(room)).toEqual(revealMessage.reveal);
});

test("un seul verrou exact suffit à résoudre la partie, les autres joueurs peuvent s'abstenir", () => {
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  };
  const state = makeRoundState({
    players: ["alice", "bob", "charlie"],
    locks,
    budget: { ...initialTurnBudget(), turnsRemaining: 1 },
  });

  const result = resolveRoundTurn(state, { kind: "pass", actorId: "bob" }, investigation);
  if (!result.ok) {
    throw new Error("le passage de la dernière manche doit être accepté");
  }
  const next = result.state;
  expect(next.phase).toBe("reveal");
  expect(next.accusations).toEqual([
    {
      playerId: "alice",
      status: "locked",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { playerId: "bob", status: "abstention" },
    { playerId: "charlie", status: "abstention" },
  ]);
  expect(isResolutionResolved(investigation, next.accusations)).toBe(true);
  expect(
    revealFor(
      makePrivacyRoom({
        phase: "reveal",
        accusations: next.accusations,
      }),
    ),
  ).toMatchObject({ resolved: true, accusations: next.accusations });
});

test("un verrou erroné, un mauvais mobile ou des abstentions laissent la partie non résolue", () => {
  const exactLock = { suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID };
  expect(isAccusationCorrect(investigation, exactLock)).toBe(true);
  expect(
    isAccusationCorrect(investigation, {
      suspectId: VALID_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    }),
  ).toBe(false);

  const wrongSuspect = buildAccusationRecords(["alice"], {
    alice: { suspectId: WRONG_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  });
  expect(isResolutionResolved(investigation, wrongSuspect)).toBe(false);

  const wrongMobile = buildAccusationRecords(["alice"], {
    alice: { suspectId: VALID_SUSPECT_ID, mobileId: WRONG_MOBILE_ID },
  });
  expect(isResolutionResolved(investigation, wrongMobile)).toBe(false);

  const abstentions = buildAccusationRecords(["alice", "bob"], {});
  expect(abstentions).toEqual([
    { playerId: "alice", status: "abstention" },
    { playerId: "bob", status: "abstention" },
  ]);
  expect(isResolutionResolved(investigation, abstentions)).toBe(false);

  const mixed = buildAccusationRecords(["alice", "bob"], {
    alice: { suspectId: WRONG_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
    bob: { suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  });
  expect(isResolutionResolved(investigation, mixed)).toBe(true);
});

test("l'épuisement des crédits ne force pas la révélation et le verrou reste conservé", () => {
  const creditsRemaining = { Fouille: 0, Interrogatoire: 0, Analyse: 0, Archives: 0 };
  const locks: Readonly<Record<string, AccusationLock>> = {
    alice: { suspectId: VALID_SUSPECT_ID, mobileId: VALID_MOBILE_ID },
  };
  const state = makeRoundState({
    budget: { ...initialTurnBudget(), turnsRemaining: 5, creditsRemaining },
    locks,
  });
  expect(isAccusationForced(state.budget)).toBe(false);

  const passed = resolveRoundTurn(state, { kind: "pass", actorId: "bob" }, investigation);
  if (!passed.ok) {
    throw new Error("passer la manche sans crédit doit être accepté");
  }
  expect(passed.state.phase).toBe("investigation");
  expect(passed.state.budget.turnsRemaining).toBe(4);
  expect(passed.state.budget.creditsRemaining).toEqual(creditsRemaining);
  expect(isAccusationForced(passed.state.budget)).toBe(false);
  expect(passed.state.accusations).toEqual([]);
  expect(passed.state.locks).toEqual(locks);
  expect(buildAccusationRecords(passed.state.players, passed.state.locks)).toEqual([
    {
      playerId: "alice",
      status: "locked",
      suspectId: VALID_SUSPECT_ID,
      mobileId: VALID_MOBILE_ID,
    },
    { playerId: "bob", status: "abstention" },
  ]);

  const movedState = makeRoundState({
    positions: { alice: "salon", bob: "salon" },
    budget: { ...initialTurnBudget(), turnsRemaining: 5, creditsRemaining },
  });
  const moved = resolveRoundTurn(
    movedState,
    { kind: "move", actorId: "alice", destinationId: "cuisine" },
    investigation,
  );
  if (!moved.ok) {
    throw new Error("se déplacer sans crédit doit être accepté");
  }
  expect(moved.state.phase).toBe("investigation");
  expect(moved.state.budget.turnsRemaining).toBe(4);
  expect(moved.state.accusations).toEqual([]);
  expect(isAccusationForced(moved.state.budget)).toBe(false);

  const actionTurn: RoundTurn = {
    kind: "action",
    actorId: "alice",
    family: "Fouille",
    target: { type: "poi", poiId: "salon-bougie" },
  };
  const refused = resolveRoundTurn(state, actionTurn, investigation);
  expect(refused.ok).toBe(false);
  if (refused.ok) {
    throw new Error("une action sans crédit doit être refusée");
  }
  expect(refused.code).toBe("OUT_OF_CREDITS");
  expect(state.phase).toBe("investigation");
  expect(state.accusations).toEqual([]);
});
