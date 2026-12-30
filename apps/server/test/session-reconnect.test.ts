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

test("la reprise par jeton restaure avatar, crédits, dossier privé et rattrape le résultat", async () => {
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
  const joined1 = expectType(
    await player1.waitFor((message) => message.type === "player_joined", "player1 join"),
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
  expectType(
    await player2.waitFor((message) => message.type === "player_joined", "player2 join"),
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

  host.send({ type: "start_game", roomCode, hostToken: created.hostToken });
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
    actionId: "action-reconnect-1",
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
  const originalReading = expectType(
    await player1.waitFor(
      (message) => message.type === "private_reading",
      "player1 lecture privée",
    ),
    "private_reading",
  );
  expect(originalReading.reading).toEqual({
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: privateReading,
  });

  player1.send({
    type: "submit",
    actionId: "action-reconnect-2",
    turn: { kind: "move", destinationId },
  });
  await player1.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.players.some(
        (player) => player.id === "player-1" && player.locationId === destinationId,
      ),
    "player1 a déplacé son avatar",
  );

  player1.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit la déconnexion de player1",
  );

  const destinationName =
    investigation.locations.find((location) => location.id === destinationId)?.name ??
    destinationId;
  const offlineMoveFact = `Déplacement vers ${destinationName}`;
  player2.send({
    type: "submit",
    actionId: "action-offline-1",
    turn: { kind: "move", destinationId },
  });
  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.journal.some((fact) => fact.text === offlineMoveFact),
    "hôte reçoit le résultat obtenu pendant la déconnexion de player1",
  );

  const reconnected = await connect();
  reconnected.send({
    type: "resume_player",
    roomCode,
    playerToken: joined1.playerToken,
  });
  const resumed = expectType(
    await reconnected.waitFor((message) => message.type === "player_resumed", "player_resumed"),
    "player_resumed",
  );
  expect(resumed).toEqual({
    type: "player_resumed",
    roomCode,
    playerId: "player-1",
  });

  const replayedStateMessage = expectType(
    await reconnected.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.connectedPlayers === 2 &&
        message.state.journal.some((fact) => fact.text === offlineMoveFact),
      "état complet rejoué",
    ),
    "state",
  );
  const replayedState = replayedStateMessage.state;
  expect(replayedState.phase).toBe("investigation");
  expect(replayedState.players.find((player) => player.id === "player-1")).toEqual({
    id: "player-1",
    label: "Joueur 1",
    connected: true,
    locationId: destinationId,
  });
  expect(replayedState.roleCards.find((card) => card.family === family)).toEqual({
    family,
    holderId: "player-1",
    creditsRemaining: initialCredits - 1,
  });
  expect(replayedState.journal.map((fact) => fact.text)).toContain(publicFact);
  expect(replayedState.frise.length).toBeGreaterThanOrEqual(3);

  const replayedReading = expectType(
    await reconnected.waitFor(
      (message) => message.type === "private_reading",
      "lecture privée rejouée",
    ),
    "private_reading",
  );
  expect(replayedReading.reading).toEqual(originalReading.reading);
  expect(reconnected.messages.filter((message) => message.type === "private_reading")).toHaveLength(
    1,
  );

  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit le retour de player1",
  );
  expect(JSON.stringify(host.messages)).not.toContain(joined1.playerToken);
});
