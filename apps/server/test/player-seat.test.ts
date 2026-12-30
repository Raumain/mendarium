import { expect, test } from "bun:test";
import {
  INVALID_PLAYER_TOKEN_MESSAGE,
  MAX_PLAYERS,
  PHASE_CLOSED_MESSAGE,
  ROOM_FULL_MESSAGE,
  ROOM_NOT_FOUND_MESSAGE,
  RoomManager,
} from "../src/rooms/manager";
import { handleClientMessage, parseClientMessage } from "../src/rooms/messages";

const HOST_TOKEN = "host-token-secret";

function makeManager(): RoomManager {
  let playerCounter = 0;
  return new RoomManager({
    codeGenerator: () => "ROOM1",
    hostTokenGenerator: () => HOST_TOKEN,
    playerTokenGenerator: () => {
      playerCounter += 1;
      return `player-token-secret-${playerCounter}`;
    },
    seedGenerator: () => "mendarium-confidentialite",
  });
}

function createRoom(manager: RoomManager): string {
  const created = manager.createRoom({ themeId: "mendarium-manoir" });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  return created.room.roomCode;
}

test("un code inconnu ne crée aucune salle et renvoie ROOM_NOT_FOUND", () => {
  const manager = makeManager();
  expect(ROOM_NOT_FOUND_MESSAGE).toBe("Partie introuvable — vérifie le code");
  const outbound = handleClientMessage(manager, { type: "join_room", roomCode: "NOPE1" });
  expect(outbound).toEqual([
    { type: "error", code: "ROOM_NOT_FOUND", message: "Partie introuvable — vérifie le code" },
  ]);
  expect(manager.getRoom("NOPE1")).toBeUndefined();
});

test("parseClientMessage accepte resume_player valide et rejette les malformés", () => {
  expect(
    parseClientMessage({ type: "resume_player", roomCode: "ABCDE", playerToken: "jeton" }),
  ).toEqual({ type: "resume_player", roomCode: "ABCDE", playerToken: "jeton" });

  const invalid: readonly unknown[] = [
    { type: "resume_player" },
    { type: "resume_player", roomCode: "ABCDE" },
    { type: "resume_player", playerToken: "jeton" },
    { type: "resume_player", roomCode: 42, playerToken: "jeton" },
    { type: "resume_player", roomCode: "ABCDE", playerToken: 42 },
    { type: "resume_player", roomCode: null, playerToken: "jeton" },
    { type: "resume_player", roomCode: "ABCDE", playerToken: ["jeton"] },
  ];
  for (const raw of invalid) {
    expect(parseClientMessage(raw)).toBeNull();
  }
});

test("la phase lobby accepte 4 sièges puis refuse le 5e avec ROOM_FULL sans mutation", () => {
  const manager = makeManager();
  const roomCode = createRoom(manager);
  expect(MAX_PLAYERS).toBe(4);
  for (let index = 1; index <= MAX_PLAYERS; index += 1) {
    const joined = manager.joinRoom({ roomCode });
    expect(joined.ok).toBe(true);
    expect(manager.getRoom(roomCode)?.connectedPlayers).toBe(index);
  }

  const before = manager.getRoom(roomCode);
  expect(before?.players).toHaveLength(MAX_PLAYERS);
  const full = handleClientMessage(manager, { type: "join_room", roomCode });
  expect(full).toEqual([{ type: "error", code: "ROOM_FULL", message: ROOM_FULL_MESSAGE }]);
  expect(manager.getRoom(roomCode)).toBe(before);
  expect(manager.getRoom(roomCode)?.players).toHaveLength(MAX_PLAYERS);
});

test("resumePlayer réactive un siège existant en lobby et refuse les jetons invalides", () => {
  const manager = makeManager();
  const roomCode = createRoom(manager);
  const first = manager.joinRoom({ roomCode });
  const second = manager.joinRoom({ roomCode });
  if (!first.ok || !second.ok) {
    throw new Error("les joueurs de test doivent rejoindre la partie");
  }
  manager.disconnectPlayer({ roomCode, playerId: first.player.playerId });
  expect(manager.getRoom(roomCode)?.connectedPlayers).toBe(1);

  const missingRoom = manager.resumePlayer({
    roomCode: "NOPE1",
    playerToken: first.player.playerToken,
  });
  expect(missingRoom.ok).toBe(false);
  if (!missingRoom.ok) {
    expect(missingRoom.code).toBe("ROOM_NOT_FOUND");
    expect(missingRoom.message).toBe(ROOM_NOT_FOUND_MESSAGE);
  }

  for (const playerToken of ["", "bad-token", "player-token-secret-99"]) {
    const before = manager.getRoom(roomCode);
    const refused = manager.resumePlayer({ roomCode, playerToken });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.code).toBe("INVALID_PLAYER_TOKEN");
      expect(refused.message).toBe(INVALID_PLAYER_TOKEN_MESSAGE);
    }
    expect(manager.getRoom(roomCode)).toBe(before);
  }

  const resumed = manager.resumePlayer({
    roomCode,
    playerToken: first.player.playerToken,
  });
  expect(resumed.ok).toBe(true);
  if (resumed.ok) {
    expect(resumed.player.playerId).toBe(first.player.playerId);
    expect(resumed.player.connected).toBe(true);
    expect(resumed.room.players).toHaveLength(2);
    expect(resumed.room.connectedPlayers).toBe(2);
    expect(resumed.room.players.map((player) => player.playerId)).toEqual(["player-1", "player-2"]);
  }
  expect(manager.getRoom(roomCode)?.connectedPlayers).toBe(2);
});

test("après lancement, resume_player ne reprend qu'un siège existant et join_room est fermé", () => {
  const manager = makeManager();
  const roomCode = createRoom(manager);
  const joins = [1, 2, 3].map(() => manager.joinRoom({ roomCode }));
  const first = joins[0];
  if (first === undefined || !first.ok) {
    throw new Error("le premier joueur doit rejoindre la partie");
  }
  for (const joined of joins) {
    if (!joined.ok) {
      throw new Error("les joueurs de test doivent rejoindre la partie");
    }
  }

  manager.disconnectPlayer({ roomCode, playerId: first.player.playerId });
  const started = manager.startGame({ roomCode, hostToken: HOST_TOKEN });
  expect(started.ok).toBe(true);
  expect(manager.getRoom(roomCode)?.phase).toBe("investigation");

  const lateJoin = handleClientMessage(manager, { type: "join_room", roomCode });
  expect(lateJoin).toEqual([
    { type: "error", code: "PHASE_CLOSED", message: PHASE_CLOSED_MESSAGE },
  ]);

  const beforeUnknown = manager.getRoom(roomCode);
  const unknownToken = handleClientMessage(manager, {
    type: "resume_player",
    roomCode,
    playerToken: "player-token-secret-99",
  });
  expect(unknownToken).toEqual([
    {
      type: "error",
      code: "INVALID_PLAYER_TOKEN",
      message: INVALID_PLAYER_TOKEN_MESSAGE,
    },
  ]);
  expect(manager.getRoom(roomCode)).toBe(beforeUnknown);
  expect(manager.getRoom(roomCode)?.players).toHaveLength(3);

  const outbound = handleClientMessage(manager, {
    type: "resume_player",
    roomCode: " room1 ",
    playerToken: first.player.playerToken,
  });
  expect(outbound[0]).toEqual({
    type: "player_resumed",
    roomCode,
    playerId: "player-1",
  });
  const stateMessage = outbound.find((message) => message.type === "state");
  if (stateMessage?.type !== "state") {
    throw new Error("un message state est attendu après player_resumed");
  }
  expect(stateMessage.state.phase).toBe("investigation");
  expect(stateMessage.state.connectedPlayers).toBe(3);

  const room = manager.getRoom(roomCode);
  expect(room?.players).toHaveLength(3);
  expect(room?.players.find((player) => player.playerId === "player-1")?.connected).toBe(true);

  const serialized = JSON.stringify(outbound);
  expect(serialized).not.toContain(first.player.playerToken);
  expect(serialized).not.toContain("playerToken");
});
