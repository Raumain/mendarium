import { afterAll, expect, test } from "bun:test";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { createApp } from "../src/ws";

const WAIT_TIMEOUT_MS = 2000;
const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";

const app = createApp();
app.listen(0);
const port = app.server?.port;
if (port === undefined) {
  throw new Error("le serveur de test doit écouter sur un port");
}

const openSockets: WebSocket[] = [];

interface WsClient {
  readonly socket: WebSocket;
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

afterAll(async () => {
  for (const socket of openSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
  await app.stop();
});

test("prendre ou déposer une carte synchronise l'hôte et les joueurs en temps réel", async () => {
  const host = await connect();
  const player1 = await connect();
  const player2 = await connect();

  host.send({ type: "create_room", themeId: THEME_ID, seed: SEED });
  const created = await host.waitFor((message) => message.type === "room_created", "room_created");
  if (created.type !== "room_created") {
    throw new Error("room_created attendu");
  }
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.phase === "lobby" &&
      message.state.connectedPlayers === 0,
    "état lobby initial",
  );

  player1.send({ type: "join_room", roomCode: created.roomCode });
  await player1.waitFor((message) => message.type === "player_joined", "player1 join");
  player2.send({ type: "join_room", roomCode: created.roomCode });
  await player2.waitFor((message) => message.type === "player_joined", "player2 join");
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs",
  );

  host.send({
    type: "start_game",
    roomCode: created.roomCode,
    hostToken: created.hostToken,
  });
  await host.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "hôte voit investigation",
  );
  await player1.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player1 voit investigation",
  );

  player1.send({ type: "take_role_card", family: "Fouille" });
  const hostAfterTake = await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.roleCards.some(
        (card) => card.family === "Fouille" && card.holderId === "player-1",
      ),
    "hôte voit la carte prise",
  );
  expect(hostAfterTake.type).toBe("state");
  await player2.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.roleCards.some(
        (card) => card.family === "Fouille" && card.holderId === "player-1",
      ),
    "player2 voit la carte prise",
  );

  player1.send({ type: "drop_role_card", family: "Fouille" });
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.roleCards.some((card) => card.family === "Fouille" && card.holderId === null),
    "hôte voit la carte de retour en réserve",
  );

  player1.close();
  player2.close();
  host.close();
});
