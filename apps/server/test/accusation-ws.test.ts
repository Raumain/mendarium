import { afterAll, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import { createApp } from "../src/ws";

const WAIT_TIMEOUT_MS = 2000;
const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";

const investigation = structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
const EXACT_SUSPECT_ID = investigation.culpritId;
const EXACT_MOBILE_ID = investigation.mobileId;
const WRONG_SUSPECT_ID = investigation.suspects.find(
  (suspect) => suspect.id !== investigation.culpritId,
)?.id;
const WRONG_MOBILE_ID = investigation.mobiles.find(
  (mobile) => mobile.id !== investigation.mobileId,
)?.id;
if (WRONG_SUSPECT_ID === undefined || WRONG_MOBILE_ID === undefined) {
  throw new Error("l'enquête de test doit fournir un suspect et un mobile erronés");
}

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
  all(): readonly ServerMessage[];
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
    all() {
      return messages;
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

function expectState(message: ServerMessage) {
  if (message.type !== "state") {
    throw new Error("message state attendu");
  }
  return message.state;
}

test("verrouiller son accusation envoie un feedback privé et diffuse l'état sans fuite", async () => {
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
  const started = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "investigation",
      "hôte voit investigation",
    ),
  );
  await player1.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player1 voit investigation",
  );
  await player2.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player2 voit investigation",
  );

  const suspectId = WRONG_SUSPECT_ID;
  const mobileId = WRONG_MOBILE_ID;
  if (
    !started.suspects.some((suspect) => suspect.id === suspectId) ||
    !started.mobiles.some((mobile) => mobile.id === mobileId)
  ) {
    throw new Error("l'état public doit exposer le suspect et le mobile erronés");
  }

  player1.send({ type: "lock_accusation", suspectId, mobileId });

  const visibleToPlayers = expectState(
    await player1.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.phase === "investigation" &&
        message.state.connectedPlayers === 2,
      "player1 reçoit l'état",
    ),
  );
  expect(visibleToPlayers.turns).toEqual(started.turns);
  expect(visibleToPlayers.roleCards).toEqual(started.roleCards);
  const lockedMessage = await player1.waitFor(
    (message) => message.type === "accusation_locked",
    "player1 reçoit accusation_locked",
  );
  expect(lockedMessage).toEqual({ type: "accusation_locked", suspectId, mobileId });

  await host.waitFor(
    (message) =>
      message.type === "state" &&
      message.state.phase === "investigation" &&
      message.state.connectedPlayers === 2,
    "hôte voit l'état après verrou",
  );
  await player2.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "player2 voit l'état après verrou",
  );
  await Bun.sleep(50);

  for (const client of [host, player2]) {
    const received = client.all();
    expect(received.some((message) => message.type === "accusation_locked")).toBe(false);
    expect(received.some((message) => message.type === "reveal")).toBe(false);
    expect(JSON.stringify(received)).not.toContain("accusation_locked");
    for (const message of received) {
      if (message.type === "state") {
        expect(Object.keys(message.state)).not.toContain("locks");
        expect(Object.keys(message.state)).not.toContain("accusations");
        expect(message.state.turns).toEqual(started.turns);
        expect(message.state.roleCards).toEqual(started.roleCards);
      }
    }
  }

  host.send({ type: "lock_accusation", suspectId, mobileId });
  const hostError = await host.waitFor((message) => message.type === "error", "hôte refusé");
  if (hostError.type !== "error") {
    throw new Error("message error attendu");
  }
  expect(hostError.code).toBe("NOT_PLAYER");

  const otherSuspectId = started.suspects.find((suspect) => suspect.id !== suspectId)?.id;
  if (otherSuspectId === undefined) {
    throw new Error("un autre suspect est attendu pour un second choix");
  }
  player1.send({ type: "lock_accusation", suspectId: otherSuspectId, mobileId });
  const conflict = await player1.waitFor(
    (message) => message.type === "error",
    "player1 second choix refusé",
  );
  if (conflict.type !== "error") {
    throw new Error("message error attendu");
  }
  expect(conflict.code).toBe("ACCUSATION_ALREADY_LOCKED");
  expect(conflict.message).toBe("Votre accusation est déjà verrouillée.");

  player1.close();
  player2.close();
  host.close();
});

test("verrouiller le couple exact diffuse reveal à l'hôte et l'état aux joueurs", async () => {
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
  await player2.waitFor(
    (message) => message.type === "state" && message.state.phase === "investigation",
    "player2 voit investigation",
  );

  player1.send({
    type: "lock_accusation",
    suspectId: EXACT_SUSPECT_ID,
    mobileId: EXACT_MOBILE_ID,
  });

  const playerState = expectState(
    await player1.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "player1 reçoit l'état reveal",
    ),
  );
  const player1Locked = await player1.waitFor(
    (message) => message.type === "accusation_locked",
    "player1 reçoit accusation_locked",
  );
  expect(player1Locked).toEqual({
    type: "accusation_locked",
    suspectId: EXACT_SUSPECT_ID,
    mobileId: EXACT_MOBILE_ID,
  });
  const player1Reveal = await player1.waitFor(
    (message) => message.type === "reveal",
    "player1 reçoit reveal",
  );
  if (player1Reveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(player1Reveal.reveal.resolved).toBe(true);
  expect(player1Reveal.reveal.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: EXACT_SUSPECT_ID,
      mobileId: EXACT_MOBILE_ID,
    },
    { playerId: "player-2", status: "abstention" },
  ]);

  const hostState = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "hôte reçoit l'état reveal",
    ),
  );
  const hostReveal = await host.waitFor(
    (message) => message.type === "reveal",
    "hôte reçoit reveal",
  );
  if (hostReveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(hostReveal.reveal.resolved).toBe(true);
  expect(hostReveal.reveal.accusations).toEqual(player1Reveal.reveal.accusations);

  const player2State = expectState(
    await player2.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "player2 reçoit l'état reveal",
    ),
  );
  const player2Reveal = await player2.waitFor(
    (message) => message.type === "reveal",
    "player2 reçoit reveal",
  );
  if (player2Reveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(player2Reveal.reveal.resolved).toBe(true);
  expect(player2Reveal.reveal.accusations).toEqual(player1Reveal.reveal.accusations);

  for (const state of [playerState, hostState, player2State]) {
    expect(state.phase).toBe("reveal");
    expect(Object.keys(state)).not.toContain("locks");
    expect(Object.keys(state)).not.toContain("accusations");
  }
  expect(player2.all().some((message) => message.type === "accusation_locked")).toBe(false);

  player1.close();
  player2.close();
  host.close();
});
