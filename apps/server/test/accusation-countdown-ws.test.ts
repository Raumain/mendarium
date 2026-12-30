import { afterAll, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import type { ClientMessage, RevealAccusation, ServerMessage } from "@enquete/protocol";
import { RoomManager } from "../src/rooms/manager";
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

const timers: Array<{ readonly callback: () => void; cleared: boolean }> = [];
const manager = new RoomManager({
  now: () => 5_000_000,
  setTimer: (callback) => {
    const timer = { callback, cleared: false };
    timers.push(timer);
    return timer;
  },
  clearTimer: (handle) => {
    if (typeof handle === "object" && handle !== null && "cleared" in handle) {
      (handle as { cleared: boolean }).cleared = true;
    }
  },
});

function expireTimers(): void {
  for (const timer of [...timers]) {
    if (!timer.cleared) {
      timer.callback();
    }
  }
}

const app = createApp({ manager });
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

interface JoinedPlayer {
  readonly client: WsClient;
  readonly playerId: string;
  readonly playerToken: string;
}

async function setupGame(playerCount: number) {
  const host = await connect();
  host.send({ type: "create_room", themeId: THEME_ID, seed: SEED });
  const created = await host.waitFor((message) => message.type === "room_created", "room_created");
  if (created.type !== "room_created") {
    throw new Error("room_created attendu");
  }
  const players: JoinedPlayer[] = [];
  for (let index = 0; index < playerCount; index += 1) {
    const client = await connect();
    client.send({ type: "join_room", roomCode: created.roomCode });
    const joined = await client.waitFor(
      (message) => message.type === "player_joined",
      `joueur ${index + 1} rejoint`,
    );
    if (joined.type !== "player_joined") {
      throw new Error("player_joined attendu");
    }
    players.push({ client, playerId: joined.playerId, playerToken: joined.playerToken });
  }
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === playerCount,
    "hôte voit les joueurs connectés",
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
  for (const player of players) {
    await player.client.waitFor(
      (message) => message.type === "state" && message.state.phase === "investigation",
      `${player.playerId} voit investigation`,
    );
  }
  return { host, roomCode: created.roomCode, players };
}

test("le décompte est diffusé à l'hôte, survit à la reconnexion d'un joueur et expire en reveal", async () => {
  const { host, roomCode, players } = await setupGame(3);
  const first = players[0];
  const second = players[1];
  const third = players[2];
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("trois joueurs de test sont attendus");
  }

  third.client.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit la déconnexion du troisième joueur",
  );

  first.client.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  await first.client.waitFor(
    (message) => message.type === "accusation_locked",
    "premier verrou confirmé",
  );
  second.client.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  await second.client.waitFor(
    (message) => message.type === "accusation_locked",
    "second verrou confirmé",
  );

  const hostCountdownState = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.accusationCountdown !== null,
      "hôte voit le décompte",
    ),
  );
  expect(hostCountdownState.accusationCountdown).toEqual({
    endsAt: 5_000_000 + 60_000,
    durationSeconds: 60,
  });
  expect(Object.keys(hostCountdownState)).not.toContain("locks");
  expect(Object.keys(hostCountdownState)).not.toContain("accusations");
  expect(timers).toHaveLength(1);

  const reconnected = await connect();
  reconnected.send({ type: "resume_player", roomCode, playerToken: third.playerToken });
  await reconnected.waitFor(
    (message) => message.type === "player_resumed" && message.playerId === third.playerId,
    "troisième joueur reconnecté",
  );
  const resumedState = expectState(
    await reconnected.waitFor(
      (message) => message.type === "state" && message.state.accusationCountdown !== null,
      "le joueur reconnecté reçoit le décompte",
    ),
  );
  expect(resumedState.accusationCountdown).toEqual({
    endsAt: 5_000_000 + 60_000,
    durationSeconds: 60,
  });

  reconnected.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  const locked = await reconnected.waitFor(
    (message) => message.type === "accusation_locked",
    "verrou du joueur reconnecté",
  );
  expect(locked).toEqual({
    type: "accusation_locked",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  const afterLock = expectState(
    await host.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.phase === "investigation" &&
        message.state.accusationCountdown !== null,
      "hôte reçoit l'état après verrou du reconnecté",
    ),
  );
  expect(afterLock.accusationCountdown).toEqual({
    endsAt: 5_000_000 + 60_000,
    durationSeconds: 60,
  });
  expect(timers).toHaveLength(1);

  host.all();

  expireTimers();

  const hostRevealState = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "hôte reçoit l'état reveal",
    ),
  );
  expect(hostRevealState.accusationCountdown).toBeNull();
  const hostReveal = await host.waitFor((message) => message.type === "reveal", "hôte reveal");
  if (hostReveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  const expectedAccusations: readonly RevealAccusation[] = [
    {
      playerId: first.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: second.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: third.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
  ];
  expect(hostReveal.reveal.accusations).toEqual(expectedAccusations);
  expect(hostReveal.reveal.resolved).toBe(false);

  for (const client of [first.client, second.client, reconnected]) {
    const revealState = expectState(
      await client.waitFor(
        (message) => message.type === "state" && message.state.phase === "reveal",
        "un joueur reçoit l'état reveal",
      ),
    );
    expect(revealState.accusationCountdown).toBeNull();
    const reveal = await client.waitFor((message) => message.type === "reveal", "reveal joueur");
    if (reveal.type !== "reveal") {
      throw new Error("message reveal attendu");
    }
    expect(reveal.reveal.accusations).toEqual(expectedAccusations);
  }

  host.close();
  first.client.close();
  second.client.close();
  reconnected.close();
});

test("la déconnexion du joueur non verrouillé arme le décompte et l'expiration diffère à l'hôte", async () => {
  timers.length = 0;
  const { host, players } = await setupGame(2);
  const first = players[0];
  const second = players[1];
  if (first === undefined || second === undefined) {
    throw new Error("deux joueurs de test sont attendus");
  }

  first.client.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  await first.client.waitFor(
    (message) => message.type === "accusation_locked",
    "verrou du premier joueur",
  );

  second.client.close();

  const disconnectedState = expectState(
    await host.waitFor(
      (message) =>
        message.type === "state" &&
        message.state.connectedPlayers === 1 &&
        message.state.accusationCountdown !== null,
      "hôte voit le décompte après la déconnexion",
    ),
  );
  expect(disconnectedState.accusationCountdown).toEqual({
    endsAt: 5_000_000 + 60_000,
    durationSeconds: 60,
  });
  expect(Object.keys(disconnectedState)).not.toContain("locks");
  expect(Object.keys(disconnectedState)).not.toContain("accusations");
  expect(timers).toHaveLength(1);

  expireTimers();

  const hostState = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "hôte state reveal",
    ),
  );
  expect(hostState.accusationCountdown).toBeNull();
  const hostReveal = await host.waitFor((message) => message.type === "reveal", "hôte reveal");
  if (hostReveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(hostReveal.reveal.accusations).toEqual([
    {
      playerId: first.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    { playerId: second.playerId, status: "abstention" },
  ]);

  host.close();
  first.client.close();
});

test("l'expiration avec un joueur déconnecté non verrouillé produit une abstention", async () => {
  timers.length = 0;
  const { host, players } = await setupGame(3);
  const first = players[0];
  const second = players[1];
  const third = players[2];
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("trois joueurs de test sont attendus");
  }

  third.client.close();
  await host.waitFor(
    (message) => message.type === "state" && message.state.connectedPlayers === 2,
    "hôte voit la déconnexion du troisième joueur",
  );

  first.client.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  await first.client.waitFor((message) => message.type === "accusation_locked", "verrou 1");
  second.client.send({
    type: "lock_accusation",
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  await second.client.waitFor((message) => message.type === "accusation_locked", "verrou 2");
  await host.waitFor(
    (message) => message.type === "state" && message.state.accusationCountdown !== null,
    "hôte voit le décompte",
  );
  expect(timers).toHaveLength(1);

  expireTimers();

  const hostState = expectState(
    await host.waitFor(
      (message) => message.type === "state" && message.state.phase === "reveal",
      "hôte state reveal",
    ),
  );
  expect(hostState.accusationCountdown).toBeNull();
  const hostReveal = await host.waitFor((message) => message.type === "reveal", "hôte reveal");
  if (hostReveal.type !== "reveal") {
    throw new Error("message reveal attendu");
  }
  expect(hostReveal.reveal.accusations).toEqual([
    {
      playerId: first.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: second.playerId,
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    { playerId: third.playerId, status: "abstention" },
  ]);

  host.close();
  first.client.close();
  second.client.close();
});
