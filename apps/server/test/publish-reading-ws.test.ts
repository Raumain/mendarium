import { afterAll, expect, test } from "bun:test";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { RoomManager } from "../src/index";
import { createApp } from "../src/ws";

const THEME_ID = "mendarium-manoir";
const VALID_SEED = "mendarium-confidentialite";
const WAIT_TIMEOUT_MS = 2000;

const manager = new RoomManager({
  initialRoleCardHolders: {
    Fouille: null,
    Interrogatoire: "player-1",
    Analyse: null,
    Archives: null,
  },
});
const app = createApp({ manager });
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

afterAll(async () => {
  for (const socket of openSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
  await app.stop();
});

test("verser une lecture privée la diffuse sur l'hôte et aux joueurs sans consommer de manche", async () => {
  const host = await connect();
  const player1 = await connect();
  const player2 = await connect();

  host.send({ type: "create_room", themeId: THEME_ID, seed: VALID_SEED });
  const created = expectType(
    await host.waitFor((message) => message.type === "room_created", "room_created"),
    "room_created",
  );
  const { roomCode } = created;
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.phase === "lobby" &&
      message.state.connectedPlayers === 0,
    "état lobby initial",
  );

  player1.send({ type: "join_room", roomCode });
  await player1.waitFor((message) => message.type === "player_joined", "player1 join");
  player2.send({ type: "join_room", roomCode });
  await player2.waitFor((message) => message.type === "player_joined", "player2 join");
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs",
  );

  host.send({ type: "start_game", roomCode, hostToken: created.hostToken });
  await player1.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player1 voit investigation",
  );
  await player2.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player2 voit investigation",
  );

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const interrogated = room.investigation.suspects.find(
    (suspect) => suspect.initialLocationId === room.investigation.startLocationId,
  );
  if (interrogated === undefined) {
    throw new Error("un suspect doit être présent au lieu de départ");
  }

  player1.send({
    type: "submit",
    actionId: "action-1",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId: interrogated.id, question: "ou_etiez_vous" },
      publicText: "Le joueur 1 interroge un suspect.",
      privateText: "Texte client ignoré pour l'interrogation.",
    },
  });
  const readingMessage = expectType(
    await player1.waitFor(
      (message) => message.type === "private_reading",
      "player1 private_reading",
    ),
    "private_reading",
  );
  const reading = readingMessage.reading;
  expect(reading.actorId).toBe("player-1");
  expect(JSON.stringify(host.messages)).not.toContain(reading.text);

  const stateBefore = expectType(
    await host.waitFor(
      (message) =>
        message.type === "state" && message.state.journal.length === 1,
      "hôte voit le fait d'action",
    ),
    "state",
  ).state;

  player1.send({ type: "publish_reading", readingId: reading.id });

  const hostPublished = expectType(
    await host.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.journal.some((fact) => fact.readingId === reading.id),
      "hôte voit la lecture versée",
    ),
    "state",
  ).state;
  const publishedFact = hostPublished.journal.find((fact) => fact.readingId === reading.id);
  expect(publishedFact?.text).toBe(reading.text);
  expect(hostPublished.frise.some((entry) => entry.factId === publishedFact?.id)).toBe(true);
  expect(hostPublished.turns).toEqual(stateBefore.turns);
  expect(hostPublished.roleCards).toEqual(stateBefore.roleCards);
  expect(hostPublished.phase).toBe("investigation");

  await player2.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.journal.some((fact) => fact.readingId === reading.id),
    "player2 voit la lecture versée",
  );
  expect(player2.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(host.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(player2.messages)).toContain(reading.text);

  player1.close();
  player2.close();
  host.close();
});
