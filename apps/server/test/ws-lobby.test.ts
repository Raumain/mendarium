import { afterAll, expect, test } from "bun:test";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { createApp } from "../src/ws";

const WAIT_TIMEOUT_MS = 2000;
const HOST_SEED = "mendarium-confidentialite";
const THEME_ID = "mendarium-manoir";

const app = createApp();
app.listen(0);
const port = app.server?.port;
if (port === undefined) {
  throw new Error("le serveur de test doit écouter sur un port");
}

const openSockets: WebSocket[] = [];

interface WsClient {
  readonly socket: WebSocket;
  readonly messages: readonly ServerMessage[];
  send(message: ClientMessage): void;
  waitFor(predicate: (message: ServerMessage) => boolean, label: string): Promise<ServerMessage>;
  close(): void;
}

async function connect(): Promise<WsClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  openSockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("connexion WebSocket échouée")), {
      once: true,
    });
  });

  const messages: ServerMessage[] = [];
  let cursor = 0;
  socket.addEventListener("message", (event) => {
    messages.push(JSON.parse(String(event.data)) as ServerMessage);
  });

  return {
    socket,
    messages,
    send(message) {
      socket.send(JSON.stringify(message));
    },
    async waitFor(predicate, label) {
      const deadline = Date.now() + WAIT_TIMEOUT_MS;
      for (;;) {
        while (cursor < messages.length) {
          const candidate = messages[cursor];
          cursor += 1;
          if (candidate !== undefined && predicate(candidate)) {
            return candidate;
          }
        }
        if (Date.now() >= deadline) {
          throw new Error(`message WebSocket attendu non reçu: ${label}`);
        }
        await Bun.sleep(5);
      }
    },
    close() {
      socket.close();
    },
  };
}

function expectType<T extends ServerMessage["type"]>(
  message: ServerMessage | undefined,
  type: T,
): Extract<ServerMessage, { type: T }> {
  if (message?.type !== type) {
    throw new Error(`message ${type} attendu`);
  }
  return message as Extract<ServerMessage, { type: T }>;
}

async function createRoom(host: WsClient): Promise<{ roomCode: string; hostToken: string }> {
  host.send({ type: "create_room", themeId: THEME_ID, seed: HOST_SEED });
  const created = expectType(
    await host.waitFor((message) => message.type === "room_created", "room_created"),
    "room_created",
  );
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.phase === "lobby" &&
      message.state.connectedPlayers === 0,
    "état lobby initial",
  );
  return { roomCode: created.roomCode, hostToken: created.hostToken };
}

afterAll(async () => {
  for (const socket of openSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
  await app.stop();
});

test("cycle de vie WebSocket: présence, déconnexion, hôte et lancement", async () => {
  const host = await connect();
  const player1 = await connect();
  const player2 = await connect();

  const { roomCode, hostToken } = await createRoom(host);

  player1.send({ type: "join_room", roomCode });
  const joined1 = expectType(
    await player1.waitFor((message) => message.type === "player_joined", "player1 player_joined"),
    "player_joined",
  );
  await player1.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "player1 état 1",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur",
  );

  player2.send({ type: "join_room", roomCode });
  const joined2 = expectType(
    await player2.waitFor((message) => message.type === "player_joined", "player2 player_joined"),
    "player_joined",
  );
  await player2.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "player2 état 2",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs",
  );

  // Un joueur ne peut pas lancer la partie sans le jeton hôte.
  player1.send({ type: "start_game", roomCode, hostToken: "" });
  const notHost = expectType(
    await player1.waitFor((message) => message.type === "error", "player1 NOT_HOST"),
    "error",
  );
  expect(notHost.code).toBe("NOT_HOST");

  player1.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit la déconnexion",
  );

  host.send({ type: "start_game", roomCode, hostToken });
  const notEnough = expectType(
    await host.waitFor((message) => message.type === "error", "hôte NOT_ENOUGH_PLAYERS"),
    "error",
  );
  expect(notEnough.code).toBe("NOT_ENOUGH_PLAYERS");

  const player3 = await connect();
  player3.send({ type: "join_room", roomCode });
  expectType(
    await player3.waitFor((message) => message.type === "player_joined", "player3 player_joined"),
    "player_joined",
  );
  const lobbyAfterJoin = expectType(
    await player3.waitFor(
      (message) => message.type === "state" && message.state.connectedPlayers === 2,
      "player3 état 2",
    ),
    "state",
  );
  expect(lobbyAfterJoin.state.phase).toBe("lobby");
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs après reconnexion",
  );

  host.send({ type: "start_game", roomCode, hostToken });
  const started = expectType(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "investigation",
      "hôte état investigation",
    ),
    "state",
  );
  expect(started.state.connectedPlayers).toBe(2);
  await player2.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player2 état investigation",
  );
  await player3.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player3 état investigation",
  );

  const hostPayload = JSON.stringify(host.messages);
  for (const token of [joined1.playerToken, joined2.playerToken]) {
    expect(hostPayload).not.toContain(token);
  }
  expect(hostPayload).not.toContain("playerToken");
});

test("join_room répété sur une même socket renvoie l'état frais après libération de l'ancien siège", async () => {
  const host = await connect();
  const player = await connect();
  const { roomCode } = await createRoom(host);

  player.send({ type: "join_room", roomCode });
  const firstJoin = expectType(
    await player.waitFor((message) => message.type === "player_joined", "premier player_joined"),
    "player_joined",
  );
  await player.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "premier état 1",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur",
  );

  player.send({ type: "join_room", roomCode });
  expectType(
    await player.waitFor((message) => message.type === "player_joined", "second player_joined"),
    "player_joined",
  );
  // Le message d'état direct (comptage temporaire à 2) est suivi de l'état frais à 1
  // après que bindSocket a libéré l'ancien siège.
  await player.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "état frais à 1 après double join",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur après double join",
  );

  const hostPayload = JSON.stringify(host.messages);
  expect(hostPayload).not.toContain(firstJoin.playerToken);
});

test("resume_player restaure un siège après déconnexion sans exposer de jeton à l'hôte", async () => {
  const host = await connect();
  const player = await connect();
  const { roomCode } = await createRoom(host);

  player.send({ type: "join_room", roomCode });
  const joined = expectType(
    await player.waitFor((message) => message.type === "player_joined", "player_joined"),
    "player_joined",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur",
  );
  player.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 0,
    "hôte voit la déconnexion",
  );

  const resumedClient = await connect();
  resumedClient.send({ type: "resume_player", roomCode, playerToken: "jeton-inconnu" });
  const invalid = expectType(
    await resumedClient.waitFor(
      (message) => message.type === "error",
      "erreur jeton joueur invalide",
    ),
    "error",
  );
  expect(invalid.code).toBe("INVALID_PLAYER_TOKEN");

  resumedClient.send({
    type: "resume_player",
    roomCode,
    playerToken: joined.playerToken,
  });
  const resumed = expectType(
    await resumedClient.waitFor((message) => message.type === "player_resumed", "player_resumed"),
    "player_resumed",
  );
  expect(resumed.roomCode).toBe(roomCode);
  expect(resumed.playerId).toBe(joined.playerId);
  await resumedClient.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "joueur état 1 après reprise",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur repris",
  );

  const hostPayload = JSON.stringify(host.messages);
  expect(hostPayload).not.toContain(joined.playerToken);
  expect(hostPayload).not.toContain("playerToken");
});

test("reprise pendant que l'ancien socket est ouvert: éviction sans déconnexion du siège", async () => {
  const host = await connect();
  const oldPlayer = await connect();
  const newPlayer = await connect();
  const { roomCode } = await createRoom(host);

  oldPlayer.send({ type: "join_room", roomCode });
  const joined = expectType(
    await oldPlayer.waitFor((message) => message.type === "player_joined", "player_joined"),
    "player_joined",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur",
  );
  const hostMessageStart = host.messages.length;

  newPlayer.send({
    type: "resume_player",
    roomCode,
    playerToken: joined.playerToken,
  });
  const resumed = expectType(
    await newPlayer.waitFor((message) => message.type === "player_resumed", "player_resumed"),
    "player_resumed",
  );
  expect(resumed.playerId).toBe(joined.playerId);
  await newPlayer.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "nouveau socket état 1",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit toujours 1 joueur après reprise",
  );

  oldPlayer.close();
  await new Promise<void>((resolve) => {
    oldPlayer.socket.addEventListener("close", () => resolve(), { once: true });
  });
  await Bun.sleep(50);

  const hostStatesAfterJoin = host.messages
    .slice(hostMessageStart)
    .filter(
      (message): message is Extract<ServerMessage, { type: "state" }> => message.type === "state",
    );
  expect(hostStatesAfterJoin.every((message) => message.state.connectedPlayers >= 1)).toBe(true);

  const extraPlayer = await connect();
  extraPlayer.send({ type: "join_room", roomCode });
  expectType(
    await extraPlayer.waitFor((message) => message.type === "player_joined", "extra player_joined"),
    "player_joined",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs: le siège repris n'a pas été déconnecté",
  );
});

test("reprendre un siège dans une room ne touche pas le siège homonyme d'une autre room", async () => {
  const hostA = await connect();
  const hostB = await connect();
  const playerA = await connect();
  const playerB = await connect();
  const roomA = await createRoom(hostA);
  const roomB = await createRoom(hostB);
  expect(roomA.roomCode).not.toBe(roomB.roomCode);

  playerA.send({ type: "join_room", roomCode: roomA.roomCode });
  const joinedA = expectType(
    await playerA.waitFor((message) => message.type === "player_joined", "A player_joined"),
    "player_joined",
  );
  expect(joinedA.playerId).toBe("player-1");
  await hostA.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte A voit 1 joueur",
  );

  playerB.send({ type: "join_room", roomCode: roomB.roomCode });
  const joinedB = expectType(
    await playerB.waitFor((message) => message.type === "player_joined", "B player_joined"),
    "player_joined",
  );
  expect(joinedB.playerId).toBe("player-1");
  await hostB.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte B voit 1 joueur",
  );
  const hostBMessageStart = hostB.messages.length;

  const resumedClient = await connect();
  resumedClient.send({
    type: "resume_player",
    roomCode: roomA.roomCode,
    playerToken: joinedA.playerToken,
  });
  expectType(
    await resumedClient.waitFor((message) => message.type === "player_resumed", "player_resumed A"),
    "player_resumed",
  );
  await hostA.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte A voit 1 joueur repris",
  );

  playerA.close();
  await new Promise<void>((resolve) => {
    playerA.socket.addEventListener("close", () => resolve(), { once: true });
  });
  await Bun.sleep(50);

  const hostBStatesAfterResume = hostB.messages
    .slice(hostBMessageStart)
    .filter(
      (message): message is Extract<ServerMessage, { type: "state" }> => message.type === "state",
    );
  expect(hostBStatesAfterResume.every((message) => message.state.connectedPlayers === 1)).toBe(
    true,
  );

  const extraPlayerB = await connect();
  extraPlayerB.send({ type: "join_room", roomCode: roomB.roomCode });
  const joinedB2 = expectType(
    await extraPlayerB.waitFor((message) => message.type === "player_joined", "B2 player_joined"),
    "player_joined",
  );
  expect(joinedB2.playerId).toBe("player-2");
  await hostB.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte B voit 2 joueurs",
  );
  await playerB.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "playerB reçoit toujours l'état de roomB",
  );
});

test("un resume_player malformé sur la socket renvoie INVALID_MESSAGE", async () => {
  const client = await connect();
  client.socket.send(JSON.stringify({ type: "resume_player", roomCode: "ABCDE" }));
  const missingToken = expectType(
    await client.waitFor((message) => message.type === "error", "erreur jeton manquant"),
    "error",
  );
  expect(missingToken.code).toBe("INVALID_MESSAGE");

  client.socket.send(JSON.stringify({ type: "resume_player", roomCode: "ABCDE", playerToken: 42 }));
  const badToken = expectType(
    await client.waitFor((message) => message.type === "error", "erreur jeton non chaîne"),
    "error",
  );
  expect(badToken.code).toBe("INVALID_MESSAGE");
});
