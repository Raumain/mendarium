import { expect, test } from "bun:test";
import type { PublicState } from "@enquete/protocol";
import { proposeConvocation, respondConvocation } from "../src/machine/convocation";
import { publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";
const HOST_TOKEN = "host-token";

function makeManager(): RoomManager {
  const tokens = { index: 0 };
  return new RoomManager({
    codeGenerator: () => "CONV1",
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
  return { manager, roomCode };
}

function stateOf(messages: ReturnType<typeof handleClientMessage>): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message?.type !== "state") {
    throw new Error("état public absent");
  }
  return message.state;
}

test("proposer convoquer tout le monde ne consomme ni crédit ni manche", () => {
  const { manager, roomCode } = startedRoom(2);
  const before = manager.getRoom(roomCode);
  if (before === undefined) {
    throw new Error("room introuvable");
  }
  const snapshot = structuredClone(before);

  const result = manager.proposeConvocation({ roomCode, playerId: "player-1" });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("la proposition doit être acceptée");
  }
  expect(result.room.convocation).toEqual({
    proposerId: "player-1",
    acceptedPlayerIds: ["player-1"],
    unanimous: false,
  });
  expect(result.room.turnsRemaining).toBe(before.turnsRemaining);
  expect(result.room.creditsRemaining).toEqual(before.creditsRemaining);
  expect(result.room.movesUsed).toBe(before.movesUsed);
  expect(result.room.phase).toBe("investigation");
  expect(publicStateFor(result.room).convocation).toEqual(result.room.convocation);
  expect(before).toEqual(snapshot);
});

test("l'unanimité est requise et un refus efface la proposition sans bloquer", () => {
  const { manager, roomCode } = startedRoom(2);
  const before = manager.getRoom(roomCode);
  if (before === undefined) {
    throw new Error("room introuvable");
  }

  expect(manager.proposeConvocation({ roomCode, playerId: "player-1" }).ok).toBe(true);
  const refused = manager.respondConvocation({
    roomCode,
    playerId: "player-2",
    response: "refuse",
  });
  expect(refused.ok).toBe(true);
  if (!refused.ok) {
    throw new Error("le refus doit être accepté");
  }
  expect(refused.room.convocation).toBeNull();
  expect(refused.room.turnsRemaining).toBe(before.turnsRemaining);
  expect(refused.room.creditsRemaining).toEqual(before.creditsRemaining);

  expect(manager.proposeConvocation({ roomCode, playerId: "player-1" }).ok).toBe(true);
  const accepted = manager.respondConvocation({
    roomCode,
    playerId: "player-2",
    response: "accept",
  });
  expect(accepted.ok).toBe(true);
  if (!accepted.ok) {
    throw new Error("l'acceptation doit être acceptée");
  }
  expect(accepted.room.convocation).toEqual({
    proposerId: "player-1",
    acceptedPlayerIds: ["player-1", "player-2"],
    unanimous: true,
  });
  expect(accepted.room.turnsRemaining).toBe(before.turnsRemaining);
  expect(accepted.room.creditsRemaining).toEqual(before.creditsRemaining);
});

test("la proposition est rejouable immédiatement sans délai ni limite", () => {
  const { manager, roomCode } = startedRoom(2);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const proposerId = attempt % 2 === 0 ? "player-1" : "player-2";
    const responderId = attempt % 2 === 0 ? "player-2" : "player-1";
    const proposed = manager.proposeConvocation({ roomCode, playerId: proposerId });
    expect(proposed.ok).toBe(true);
    const refused = manager.respondConvocation({
      roomCode,
      playerId: responderId,
      response: "refuse",
    });
    expect(refused.ok).toBe(true);
    if (refused.ok) {
      expect(refused.room.convocation).toBeNull();
    }
  }

  expect(manager.proposeConvocation({ roomCode, playerId: "player-1" }).ok).toBe(true);
  const accepted = manager.respondConvocation({
    roomCode,
    playerId: "player-2",
    response: "accept",
  });
  expect(accepted.ok).toBe(true);
  if (accepted.ok) {
    expect(accepted.room.convocation?.unanimous).toBe(true);
  }
});

test("la convocation exige une phase investigation, un joueur du siège et une proposition en cours", () => {
  const manager = makeManager();
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  expect(manager.joinRoom({ roomCode }).ok).toBe(true);
  expect(manager.joinRoom({ roomCode }).ok).toBe(true);

  const inLobby = manager.proposeConvocation({ roomCode, playerId: "player-1" });
  expect(inLobby.ok).toBe(false);
  if (!inLobby.ok) {
    expect(inLobby.code).toBe("PHASE_CLOSED");
  }

  expect(manager.startGame({ roomCode, hostToken: HOST_TOKEN }).ok).toBe(true);
  const unknownPlayer = manager.proposeConvocation({ roomCode, playerId: "inconnu" });
  expect(unknownPlayer.ok).toBe(false);
  if (!unknownPlayer.ok) {
    expect(unknownPlayer.code).toBe("NOT_PLAYER");
  }

  const noProposal = manager.respondConvocation({
    roomCode,
    playerId: "player-1",
    response: "accept",
  });
  expect(noProposal.ok).toBe(false);
  if (!noProposal.ok) {
    expect(noProposal.code).toBe("NO_CONVOCATION");
  }
});

test("proposeConvocation et respondConvocation sont purs et idempotents", () => {
  const players = ["alice", "bob"];
  const proposed = proposeConvocation(null, "alice", players);
  expect(proposed).toEqual({
    proposerId: "alice",
    acceptedPlayerIds: ["alice"],
    unanimous: false,
  });
  expect(proposeConvocation(proposed, "alice", players)).toBe(proposed);

  const accepted = respondConvocation(proposed, "bob", "accept", players);
  if (!accepted.ok) {
    throw new Error("l'acceptation doit réussir");
  }
  expect(accepted.convocation?.unanimous).toBe(true);
  expect(respondConvocation(accepted.convocation, "alice", "refuse", players)).toEqual({
    ok: true,
    convocation: accepted.convocation,
  });
  expect(respondConvocation(null, "alice", "accept", players)).toEqual({
    ok: false,
    code: "NO_CONVOCATION",
  });
});

test("les messages de convocation sont parsés et réservés aux joueurs", () => {
  expect(parseClientMessage({ type: "propose_convocation" })).toEqual({
    type: "propose_convocation",
  });
  expect(parseClientMessage({ type: "respond_convocation", response: "accept" })).toEqual({
    type: "respond_convocation",
    response: "accept",
  });
  expect(parseClientMessage({ type: "respond_convocation", response: "peut-être" })).toBeNull();

  const { manager, roomCode } = startedRoom(2);
  const hostMessages = handleClientMessage(
    manager,
    { type: "propose_convocation" },
    { roomCode, viewer: { role: "host" } },
  );
  expect(hostMessages[0]).toEqual({
    type: "error",
    code: "NOT_PLAYER",
    message: "Seul un joueur peut agir.",
  });

  const playerMessages = handleClientMessage(
    manager,
    { type: "propose_convocation" },
    { roomCode, viewer: { role: "player", playerId: "player-1" } },
  );
  expect(stateOf(playerMessages).convocation?.proposerId).toBe("player-1");
  expect(stateOf(playerMessages).turns.remaining).toBe(20);
});
