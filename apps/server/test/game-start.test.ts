import { expect, test } from "bun:test";
import type {
  ClientMessage,
  PublicState,
  ServerMessage,
  StartGameMessage,
  Viewer,
} from "@enquete/protocol";
import { filterOutboundMessages } from "../src/privacy/filter";
import {
  type JoinRoomResult,
  MAX_PLAYERS,
  NOT_ENOUGH_PLAYERS_MESSAGE,
  NOT_HOST_MESSAGE,
  PHASE_CLOSED_MESSAGE,
  ROOM_FULL_MESSAGE,
  ROOM_NOT_FOUND_MESSAGE,
  RoomManager,
  type StartGameResult,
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

function createRoomWithPlayers(playerCount: number): {
  readonly manager: RoomManager;
  readonly roomCode: string;
} {
  const manager = makeManager();
  const created = manager.createRoom({ themeId: "mendarium-manoir" });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  for (let index = 0; index < playerCount; index += 1) {
    const joined = manager.joinRoom({ roomCode: created.room.roomCode });
    if (!joined.ok) {
      throw new Error("le joueur de test doit rejoindre la partie");
    }
  }
  return { manager, roomCode: created.room.roomCode };
}

function requireOkJoin(result: JoinRoomResult, message: string) {
  if (!result.ok) {
    throw new Error(message);
  }
  return result;
}

function requireOkStart(result: StartGameResult, message: string) {
  if (!result.ok) {
    throw new Error(message);
  }
  return result;
}

type StartGameErrorCode = "ROOM_NOT_FOUND" | "NOT_HOST" | "PHASE_CLOSED" | "NOT_ENOUGH_PLAYERS";

function requireErrorStart(result: StartGameResult, code: StartGameErrorCode) {
  if (result.ok) {
    throw new Error("le lancement doit être refusé");
  }
  expect(result.code).toBe(code);
  return result;
}

function stateOf(messages: readonly ServerMessage[]): PublicState {
  const stateMessage = messages.find((message) => message.type === "state");
  if (stateMessage?.type !== "state") {
    throw new Error("un message state est attendu");
  }
  return stateMessage.state;
}

test("joinRoom crée des sièges connectés et refuse les cas invalides", () => {
  const manager = makeManager();
  const missing = manager.joinRoom({ roomCode: "NOPE1" });
  expect(missing.ok).toBe(false);
  if (!missing.ok) {
    expect(missing.code).toBe("ROOM_NOT_FOUND");
    expect(missing.message).toBe(ROOM_NOT_FOUND_MESSAGE);
  }

  const created = manager.createRoom({ themeId: "mendarium-manoir" });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  const roomCode = created.room.roomCode;
  expect(created.room.players).toEqual([]);
  expect(created.room.connectedPlayers).toBe(0);

  for (let index = 1; index <= MAX_PLAYERS; index += 1) {
    const joined = requireOkJoin(
      manager.joinRoom({ roomCode }),
      "les 4 premiers joueurs doivent pouvoir rejoindre",
    );
    expect(joined.player.playerId).toBe(`player-${index}`);
    expect(joined.player.playerToken).toBe(`player-token-secret-${index}`);
    expect(joined.player.connected).toBe(true);
    expect(joined.room.connectedPlayers).toBe(index);
    expect(manager.getRoom(roomCode)?.connectedPlayers).toBe(index);
  }

  const beforeFull = manager.getRoom(roomCode);
  const full = manager.joinRoom({ roomCode });
  expect(full.ok).toBe(false);
  if (!full.ok) {
    expect(full.code).toBe("ROOM_FULL");
    expect(full.message).toBe(ROOM_FULL_MESSAGE);
  }
  expect(manager.getRoom(roomCode)).toEqual(beforeFull);
  expect(manager.getRoom(roomCode)?.players).toHaveLength(MAX_PLAYERS);

  const { manager: startedManager, roomCode: startedRoomCode } = createRoomWithPlayers(2);
  const started = requireOkStart(
    startedManager.startGame({ roomCode: startedRoomCode, hostToken: HOST_TOKEN }),
    "le lancement doit réussir avec 2 joueurs connectés",
  );
  expect(started.room.phase).toBe("investigation");
  const lateJoin = startedManager.joinRoom({ roomCode: startedRoomCode });
  expect(lateJoin.ok).toBe(false);
  if (!lateJoin.ok) {
    expect(lateJoin.code).toBe("PHASE_CLOSED");
    expect(lateJoin.message).toBe(PHASE_CLOSED_MESSAGE);
  }
});

test("l'état public expose connectedPlayers sans jamais révéler de jeton joueur", () => {
  const { manager, roomCode } = createRoomWithPlayers(2);
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  const tokens = room.players.map((player) => player.playerToken);
  const viewers: readonly Viewer[] = [
    { role: "host" },
    { role: "player", playerId: "player-1" },
    { role: "player", playerId: "player-2" },
  ];

  for (const viewer of viewers) {
    const messages = filterOutboundMessages(room, viewer);
    expect(stateOf(messages).connectedPlayers).toBe(2);
    const serialized = JSON.stringify(messages);
    for (const token of tokens) {
      expect(serialized).not.toContain(token);
    }
    expect(serialized).not.toContain("playerToken");
  }
  expect(stateOf(filterOutboundMessages(room, { role: "host" })).connectedPlayers).toBe(2);

  const joinMessage: ClientMessage = { type: "join_room", roomCode };
  const outbound = handleClientMessage(manager, joinMessage);
  expect(outbound[0]?.type).toBe("player_joined");
  const joined = outbound[0];
  if (joined?.type === "player_joined") {
    expect(joined.roomCode).toBe(roomCode);
    expect(joined.playerId).toBe("player-3");
    expect(joined.playerToken).toBe("player-token-secret-3");
  } else {
    throw new Error("le joueur doit recevoir player_joined");
  }
  const joinerState = stateOf(outbound);
  expect(joinerState.connectedPlayers).toBe(3);
  expect(
    JSON.stringify(outbound.filter((message) => message.type !== "player_joined")),
  ).not.toContain("player-token-secret");
});

test("startGame réussit pour l'hôte dès 2 joueurs connectés et passe en investigation", () => {
  const { manager, roomCode } = createRoomWithPlayers(2);
  const result = requireOkStart(
    manager.startGame({ roomCode, hostToken: HOST_TOKEN }),
    "l'hôte doit pouvoir lancer l'enquête",
  );
  expect(result.room.phase).toBe("investigation");
  expect(result.room.players).toHaveLength(2);
  expect(manager.getRoom(roomCode)?.phase).toBe("investigation");

  const handlerCase = createRoomWithPlayers(2);
  const outbound = handleClientMessage(handlerCase.manager, {
    type: "start_game",
    roomCode: handlerCase.roomCode,
    hostToken: HOST_TOKEN,
  });
  expect(outbound.some((message) => message.type === "error")).toBe(false);
  expect(stateOf(outbound).phase).toBe("investigation");
});

test("startGame refuse avec moins de 2 joueurs connectés et après déconnexion", () => {
  const noPlayers = createRoomWithPlayers(0);
  const refusedZero = requireErrorStart(
    noPlayers.manager.startGame({ roomCode: noPlayers.roomCode, hostToken: HOST_TOKEN }),
    "NOT_ENOUGH_PLAYERS",
  );
  expect(refusedZero.message).toBe(NOT_ENOUGH_PLAYERS_MESSAGE);
  expect(noPlayers.manager.getRoom(noPlayers.roomCode)?.phase).toBe("lobby");

  const onePlayer = createRoomWithPlayers(1);
  requireErrorStart(
    onePlayer.manager.startGame({ roomCode: onePlayer.roomCode, hostToken: HOST_TOKEN }),
    "NOT_ENOUGH_PLAYERS",
  );
  expect(onePlayer.manager.getRoom(onePlayer.roomCode)?.phase).toBe("lobby");

  const twoPlayers = createRoomWithPlayers(2);
  const disconnected = twoPlayers.manager.disconnectPlayer({
    roomCode: twoPlayers.roomCode,
    playerId: "player-1",
  });
  expect(disconnected?.connectedPlayers).toBe(1);
  expect(disconnected?.players.find((player) => player.playerId === "player-1")?.connected).toBe(
    false,
  );
  expect(twoPlayers.manager.getRoom(twoPlayers.roomCode)?.connectedPlayers).toBe(1);

  requireErrorStart(
    twoPlayers.manager.startGame({ roomCode: twoPlayers.roomCode, hostToken: HOST_TOKEN }),
    "NOT_ENOUGH_PLAYERS",
  );
  expect(twoPlayers.manager.getRoom(twoPlayers.roomCode)?.phase).toBe("lobby");

  const again = twoPlayers.manager.disconnectPlayer({
    roomCode: twoPlayers.roomCode,
    playerId: "player-1",
  });
  expect(again?.connectedPlayers).toBe(1);
  expect(
    twoPlayers.manager.disconnectPlayer({
      roomCode: twoPlayers.roomCode,
      playerId: "player-unknown",
    }),
  ).toBeUndefined();
  expect(
    twoPlayers.manager.disconnectPlayer({ roomCode: "NOPE1", playerId: "player-1" }),
  ).toBeUndefined();
});

test("startGame refuse un mauvais jeton ou un joueur, puis refuse un second lancement", () => {
  const { manager, roomCode } = createRoomWithPlayers(2);

  for (const hostToken of ["", "wrong-token", "player-token-secret-1"]) {
    const refused = requireErrorStart(manager.startGame({ roomCode, hostToken }), "NOT_HOST");
    expect(refused.message).toBe(NOT_HOST_MESSAGE);
    expect(manager.getRoom(roomCode)?.phase).toBe("lobby");
  }

  const missing = manager.startGame({ roomCode: "NOPE1", hostToken: HOST_TOKEN });
  expect(missing.ok).toBe(false);
  if (!missing.ok) {
    expect(missing.code).toBe("ROOM_NOT_FOUND");
    expect(missing.message).toBe(ROOM_NOT_FOUND_MESSAGE);
  }

  // Un joueur (sans jeton hôte) ne peut pas lancer la partie.
  const playerAttempt = handleClientMessage(manager, {
    type: "start_game",
    roomCode,
    hostToken: "",
  });
  expect(playerAttempt).toEqual([{ type: "error", code: "NOT_HOST", message: NOT_HOST_MESSAGE }]);
  expect(manager.getRoom(roomCode)?.phase).toBe("lobby");

  requireOkStart(
    manager.startGame({ roomCode, hostToken: HOST_TOKEN }),
    "l'hôte doit lancer la partie",
  );
  const second = requireErrorStart(
    manager.startGame({ roomCode, hostToken: HOST_TOKEN }),
    "PHASE_CLOSED",
  );
  expect(second.message).toBe(PHASE_CLOSED_MESSAGE);
});

test("parseClientMessage accepte join_room et start_game valides et rejette les malformés", () => {
  expect(parseClientMessage({ type: "join_room", roomCode: "ABCDE" })).toEqual({
    type: "join_room",
    roomCode: "ABCDE",
  });
  const start: StartGameMessage = {
    type: "start_game",
    roomCode: "ABCDE",
    hostToken: "secret",
  };
  expect(parseClientMessage({ ...start })).toEqual(start);

  const invalid: readonly unknown[] = [
    { type: "join_room" },
    { type: "join_room", roomCode: 42 },
    { type: "join_room", roomCode: null },
    { type: "join_room", roomCode: ["ABCDE"] },
    { type: "start_game", roomCode: "ABCDE" },
    { type: "start_game", hostToken: "secret" },
    { type: "start_game", roomCode: "ABCDE", hostToken: 42 },
    { type: "start_game", roomCode: 42, hostToken: "secret" },
    { type: "start_game", roomCode: null, hostToken: "secret" },
  ];
  for (const raw of invalid) {
    expect(parseClientMessage(raw)).toBeNull();
  }
});

test("handleClientMessage renvoie error pour join_room et start_game en échec", () => {
  const manager = makeManager();
  expect(handleClientMessage(manager, { type: "join_room", roomCode: "NOPE1" })).toEqual([
    { type: "error", code: "ROOM_NOT_FOUND", message: ROOM_NOT_FOUND_MESSAGE },
  ]);

  const created = manager.createRoom({ themeId: "mendarium-manoir" });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  const roomCode = created.room.roomCode;
  const joined = handleClientMessage(manager, { type: "join_room", roomCode });
  expect(joined[0]?.type).toBe("player_joined");
  expect(stateOf(joined).connectedPlayers).toBe(1);

  expect(
    handleClientMessage(manager, {
      type: "start_game",
      roomCode,
      hostToken: HOST_TOKEN,
    }),
  ).toEqual([{ type: "error", code: "NOT_ENOUGH_PLAYERS", message: NOT_ENOUGH_PLAYERS_MESSAGE }]);

  handleClientMessage(manager, { type: "join_room", roomCode });
  expect(
    handleClientMessage(manager, {
      type: "start_game",
      roomCode,
      hostToken: "wrong-token",
    }),
  ).toEqual([{ type: "error", code: "NOT_HOST", message: NOT_HOST_MESSAGE }]);

  const started = handleClientMessage(manager, {
    type: "start_game",
    roomCode,
    hostToken: HOST_TOKEN,
  });
  expect(stateOf(started).phase).toBe("investigation");
});
