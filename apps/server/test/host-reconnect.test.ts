import { afterAll, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { RoomManager } from "../src/index";
import { createApp } from "../src/ws";

const THEME_ID = "mendarium-manoir";
const VALID_SEED = "mendarium-confidentialite";
const WAIT_TIMEOUT_MS = 2000;

const manager = new RoomManager();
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

test("l'hôte se reconnecte par le code et le jeton, rattrape l'état complet et n'a aucun pouvoir d'action", async () => {
  const host = await connect();
  const player1 = await connect();
  const player2 = await connect();

  host.send({ type: "create_room", themeId: THEME_ID, seed: VALID_SEED });
  const created = expectType(
    await host.waitFor((message) => message.type === "room_created", "room_created"),
    "room_created",
  );
  const { roomCode, hostToken } = created;
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.phase === "lobby" &&
      message.state.connectedPlayers === 0,
    "état lobby initial",
  );

  player1.send({ type: "join_room", roomCode });
  const joined1 = expectType(
    await player1.waitFor((message) => message.type === "player_joined", "player1 join"),
    "player_joined",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit 1 joueur",
  );
  player2.send({ type: "join_room", roomCode });
  expectType(
    await player2.waitFor((message) => message.type === "player_joined", "player2 join"),
    "player_joined",
  );
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit 2 joueurs",
  );

  host.send({ type: "start_game", roomCode, hostToken });
  await host.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "hôte voit investigation",
  );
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
    throw new Error("la room de test doit exister");
  }
  const { investigation } = room;
  const startLocationId = investigation.startLocationId;
  const evidence = investigation.evidence.find(
    (candidate) =>
      candidate.action.target.type === "poi" &&
      candidate.requires.length === 0 &&
      investigation.locations.some(
        (location) =>
          location.id === candidate.action.locationId &&
          location.id === startLocationId &&
          location.pois.some(
            (poi) =>
              candidate.action.target.type === "poi" && poi.id === candidate.action.target.poiId,
          ),
      ),
  );
  if (evidence === undefined || evidence.action.target.type !== "poi") {
    throw new Error("une preuve de point d'intérêt non verrouillée est attendue au départ");
  }
  const family = evidence.action.family;
  const initialCredits = investigation.budget.credits[family];
  const destinationId = investigation.edges
    .flatMap(([from, to]) =>
      from === startLocationId ? [to] : to === startLocationId ? [from] : [],
    )
    .find((candidate) => candidate !== startLocationId);
  if (destinationId === undefined) {
    throw new Error("un lieu adjacent au départ est attendu");
  }

  player1.send({ type: "take_role_card", family });
  await player1.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.roleCards.some(
        (card) => card.family === family && card.holderId === "player-1",
      ),
    "player1 détient la carte de rôle",
  );

  const publicFact = evidence.text;
  const privateReading =
    getTheme(THEME_ID).narration.pois[evidence.action.target.poiId]?.foundText ?? "";
  if (privateReading === "") {
    throw new Error("le pack doit fournir foundText pour le point d'intérêt");
  }
  player1.send({
    type: "submit",
    actionId: "host-reconnect-action-1",
    turn: {
      kind: "action",
      family,
      target: { type: "poi", poiId: evidence.action.target.poiId },
    },
  });
  await player1.waitFor(
    (message) =>
      message.type === "state" && message.state.journal.some((fact) => fact.text === publicFact),
    "player1 reçoit le fait public de son action",
  );
  await host.waitFor(
    (message) =>
      message.type === "state" && message.state.journal.some((fact) => fact.text === publicFact),
    "hôte reçoit le fait public de l'action",
  );

  // L'hôte se déconnecte puis l'état continue d'évoluer côté serveur.
  host.close();
  await new Promise<void>((resolve) => {
    host.socket.addEventListener("close", () => resolve(), { once: true });
  });

  const destinationName =
    investigation.locations.find((location) => location.id === destinationId)?.name ??
    destinationId;
  const offlineMoveFact = `Déplacement vers ${destinationName}`;
  player2.send({
    type: "submit",
    actionId: "host-reconnect-action-2",
    turn: { kind: "move", destinationId, publicText: offlineMoveFact },
  });
  await player2.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.players.some(
        (player) => player.id === "player-2" && player.locationId === destinationId,
      ),
    "player2 a déplacé son avatar",
  );

  const resumedHost = await connect();
  resumedHost.send({ type: "resume_host", roomCode, hostToken });
  const replayedStateMessage = expectType(
    await resumedHost.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.journal.some((fact) => fact.text === offlineMoveFact),
      "état complet rejoué à l'hôte",
    ),
    "state",
  );
  const replayedState = replayedStateMessage.state;
  expect(replayedState.phase).toBe("investigation");
  expect(replayedState.roomCode).toBe(roomCode);
  expect(replayedState.connectedPlayers).toBe(2);
  expect(replayedState.players.find((player) => player.id === "player-2")).toEqual({
    id: "player-2",
    label: "Joueur 2",
    connected: true,
    locationId: destinationId,
  });
  expect(replayedState.roleCards.find((card) => card.family === family)).toEqual({
    family,
    holderId: "player-1",
    creditsRemaining: initialCredits - 1,
  });
  expect(replayedState.journal.map((fact) => fact.text)).toContain(publicFact);
  expect(replayedState.frise.length).toBeGreaterThanOrEqual(2);
  expect(replayedState.turns.remaining).toBe(18);

  const hostPayload = JSON.stringify(resumedHost.messages);
  expect(resumedHost.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(hostPayload).not.toContain(privateReading);
  expect(hostPayload).not.toContain(joined1.playerToken);

  const roomBeforeHostActions = JSON.stringify(manager.getRoom(roomCode));
  const hostActionMessages: readonly ClientMessage[] = [
    {
      type: "submit",
      actionId: "host-action-1",
      turn: { kind: "move", destinationId },
    },
    { type: "take_role_card", family },
    { type: "drop_role_card", family },
    { type: "publish_reading", readingId: "reading-1" },
  ];
  for (const message of hostActionMessages) {
    resumedHost.send(message);
    const refused = expectType(
      await resumedHost.waitFor((candidate) => candidate.type === "error", "hôte NOT_PLAYER"),
      "error",
    );
    expect(refused.code).toBe("NOT_PLAYER");
  }
  expect(JSON.stringify(manager.getRoom(roomCode))).toBe(roomBeforeHostActions);
});

test("une reprise hôte débranche l'ancienne socket hôte de la même salle", async () => {
  const oldHost = await connect();
  const player = await connect();

  oldHost.send({ type: "create_room", themeId: THEME_ID, seed: VALID_SEED });
  const created = expectType(
    await oldHost.waitFor((message) => message.type === "room_created", "room_created"),
    "room_created",
  );
  await oldHost.waitFor(
    (message) => message.type === "state" && message.state.phase === "lobby",
    "état lobby initial",
  );

  const newHost = await connect();
  newHost.send({
    type: "resume_host",
    roomCode: created.roomCode,
    hostToken: created.hostToken,
  });
  await newHost.waitFor(
    (message) => message.type === "state" && message.state.roomCode === created.roomCode,
    "nouvel hôte rejoint la salle",
  );

  const oldHostMessageCount = oldHost.messages.length;
  player.send({ type: "join_room", roomCode: created.roomCode });
  await newHost.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "nouvel hôte voit le joueur",
  );
  await Bun.sleep(50);
  expect(oldHost.messages.length).toBe(oldHostMessageCount);
});

test("un resume_host invalide rend une erreur explicite sans exposer l'état", async () => {
  const client = await connect();
  client.send({ type: "resume_host", roomCode: "ZZZZZ", hostToken: "jeton" });
  const notFound = expectType(
    await client.waitFor((message) => message.type === "error", "ROOM_NOT_FOUND"),
    "error",
  );
  expect(notFound.code).toBe("ROOM_NOT_FOUND");
  expect(client.messages.some((message) => message.type === "state")).toBe(false);
});
