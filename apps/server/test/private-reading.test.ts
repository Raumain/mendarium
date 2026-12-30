import { afterAll, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { RoomManager } from "../src/index";
import { createApp } from "../src/ws";

const THEME_ID = "mendarium-manoir";
const VALID_SEED = "mendarium-confidentialite";
const WAIT_TIMEOUT_MS = 2000;
const PACK = getTheme(THEME_ID);
const SALON_POI_ID = "salon-bougie";
const SALON_POI_NAME =
  PACK.locations.flatMap((location) => location.pois).find((poi) => poi.id === SALON_POI_ID)
    ?.name ?? SALON_POI_ID;
const EXPECTED_FOUILLE_PUBLIC = `Fouille — ${SALON_POI_NAME} : aucun élément matériel relevé.`;
const EXPECTED_FOUILLE_PRIVATE = PACK.narration.pois[SALON_POI_ID]?.foundText ?? "";
if (EXPECTED_FOUILLE_PRIVATE === "") {
  throw new Error("le pack doit fournir foundText pour salon-bougie");
}

const wsManager = new RoomManager({
  initialRoleCardHolders: {
    Fouille: "player-1",
    Interrogatoire: "player-2",
    Analyse: null,
    Archives: null,
  },
});
const app = createApp({ manager: wsManager });
app.listen(0);
const port = app.server?.port;
if (port === undefined) {
  throw new Error("le serveur de test doit écouter sur un port");
}

const openSockets: WebSocket[] = [];

interface WsClient {
  readonly socket: WebSocket;
  readonly messages: readonly ServerMessage[];
  send(message: ClientMessage | object): void;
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

async function openInvestigationRoom(): Promise<{
  host: WsClient;
  player1: WsClient;
  player2: WsClient;
  roomCode: string;
  player1Token: string;
}> {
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
  expectType(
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

  host.send({ type: "start_game", roomCode, hostToken: created.hostToken });
  await host.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "hôte état investigation",
  );
  await player1.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player1 état investigation",
  );
  await player2.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player2 état investigation",
  );

  return { host, player1, player2, roomCode, player1Token: joined1.playerToken };
}

afterAll(async () => {
  for (const socket of openSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
  await app.stop();
});

test("chaque action envoie une lecture privée à son seul acteur et la rejoue à sa reconnexion", async () => {
  const { host, player1, player2, roomCode, player1Token } = await openInvestigationRoom();
  const room = wsManager.getRoom(roomCode);
  const interrogated = room?.investigation.suspects.find(
    (suspect) => suspect.initialLocationId === room.investigation.startLocationId,
  );
  if (interrogated === undefined) {
    throw new Error("un suspect doit être présent au lieu de départ");
  }

  const player1Public = "Le joueur 1 fouille le bureau.";
  const player1Private = "Lecture privée du joueur 1.";
  const interrogationClientText = "Texte client ignoré pour l'interrogation.";

  player1.send({
    type: "submit",
    actionId: "action-player-1",
    turn: {
      kind: "action",
      family: "Fouille",
      target: { type: "poi", poiId: SALON_POI_ID },
      publicText: player1Public,
      privateText: player1Private,
    },
  });

  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.journal.some((fact) => fact.text === EXPECTED_FOUILLE_PUBLIC),
    "hôte reçoit l'action du joueur 1",
  );
  await player2.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.journal.some((fact) => fact.text === EXPECTED_FOUILLE_PUBLIC),
    "player2 reçoit l'action du joueur 1",
  );
  const player1Reading = expectType(
    await player1.waitFor(
      (message) => message.type === "private_reading",
      "player1 private_reading",
    ),
    "private_reading",
  );
  expect(player1Reading.reading).toEqual({
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: EXPECTED_FOUILLE_PRIVATE,
  });
  expect(JSON.stringify(host.messages)).not.toContain(player1Public);
  expect(JSON.stringify(host.messages)).not.toContain(EXPECTED_FOUILLE_PRIVATE);

  player2.send({
    type: "submit",
    actionId: "action-player-2",
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId: interrogated.id, question: "ou_etiez_vous" },
      publicText: interrogationClientText,
      privateText: interrogationClientText,
    },
  });

  const hostInterrogationState = await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.journal.length >= 2 &&
      message.state.journal.some((fact) => fact.id === "fact-2"),
    "hôte reçoit le fait d'interrogation",
  );
  if (hostInterrogationState.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  const interrogationFact = hostInterrogationState.state.journal.find(
    (fact) => fact.id === "fact-2",
  );
  expect(interrogationFact?.text).toMatch(
    /^(Contradiction : l'alibi déclaré de |L'alibi déclaré de )/,
  );
  expect(JSON.stringify(hostInterrogationState)).not.toContain(interrogationClientText);

  await player1.waitFor(
    (message) =>
      message.type === "state" && message.state.journal.some((fact) => fact.id === "fact-2"),
    "player1 reçoit le fait d'interrogation",
  );
  const player2Reading = expectType(
    await player2.waitFor(
      (message) => message.type === "private_reading" && message.reading.id === "reading-2",
      "player2 private_reading",
    ),
    "private_reading",
  );
  expect(player2Reading.reading.id).toBe("reading-2");
  expect(player2Reading.reading.actorId).toBe("player-2");
  expect(player2Reading.reading.text.length).toBeGreaterThan(0);
  expect(player2Reading.reading.text).not.toBe(interrogationClientText);

  const player1Readings = player1.messages.filter((message) => message.type === "private_reading");
  expect(player1Readings).toEqual([player1Reading]);
  expect(JSON.stringify(player1.messages)).not.toContain(player2Reading.reading.text);

  const player2Readings = player2.messages.filter((message) => message.type === "private_reading");
  expect(player2Readings).toEqual([player2Reading]);
  expect(JSON.stringify(player2.messages)).not.toContain(EXPECTED_FOUILLE_PRIVATE);

  expect(host.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(host.messages)).not.toContain(EXPECTED_FOUILLE_PRIVATE);
  expect(JSON.stringify(host.messages)).not.toContain(player2Reading.reading.text);

  player1.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 1,
    "hôte voit la déconnexion de player1",
  );

  const reconnected = await connect();
  reconnected.send({ type: "resume_player", roomCode, playerToken: player1Token });
  expectType(
    await reconnected.waitFor(
      (message) => message.type === "player_resumed",
      "player1 player_resumed",
    ),
    "player_resumed",
  );
  await reconnected.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player1 état rejoué",
  );
  const replayedReading = expectType(
    await reconnected.waitFor(
      (message) => message.type === "private_reading",
      "player1 lecture rejouée",
    ),
    "private_reading",
  );
  expect(replayedReading.reading).toEqual({
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: EXPECTED_FOUILLE_PRIVATE,
  });
  expect(reconnected.messages.filter((message) => message.type === "private_reading")).toHaveLength(
    1,
  );
  expect(JSON.stringify(reconnected.messages)).not.toContain(player2Reading.reading.text);

  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit le retour de player1",
  );
  expect(host.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(host.messages)).not.toContain(EXPECTED_FOUILLE_PRIVATE);
  expect(JSON.stringify(host.messages)).not.toContain(player2Reading.reading.text);
});
