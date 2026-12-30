import { afterAll, expect, test } from "bun:test";
import type { ClientMessage, ServerMessage } from "@enquete/protocol";
import {
  filterOutboundMessages,
  handleClientMessage,
  RoomManager,
  type RoomManagerOptions,
} from "../src/index";
import { createApp } from "../src/ws";

const THEME_ID = "mendarium-manoir";
const VALID_SEED = "mendarium-confidentialite";
const TOKEN = "a".repeat(64);
const WAIT_TIMEOUT_MS = 2000;

function holdersFor(playerId: string): NonNullable<RoomManagerOptions["initialRoleCardHolders"]> {
  return {
    Fouille: playerId,
    Interrogatoire: playerId,
    Analyse: playerId,
    Archives: playerId,
  };
}

function startRoom(
  initialRoleCardHolders: NonNullable<RoomManagerOptions["initialRoleCardHolders"]>,
) {
  const manager = new RoomManager({
    codeGenerator: () => "ABCDE",
    hostTokenGenerator: () => TOKEN,
    initialRoleCardHolders,
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code} (${created.message})`);
  }
  const roomCode = created.room.roomCode;
  expect(manager.joinRoom({ roomCode }).ok).toBe(true);
  expect(manager.joinRoom({ roomCode }).ok).toBe(true);
  const started = manager.startGame({ roomCode, hostToken: TOKEN });
  if (!started.ok) {
    throw new Error(`lancement refusé : ${started.code} (${started.message})`);
  }
  return { manager, roomCode };
}

const ACTION_TURN = {
  kind: "action",
  family: "Fouille",
  publicText: "Le joueur 1 fouille le bureau.",
  privateText: "Indice privé du joueur 1.",
} as const;

test("une action acceptée ajoute un fait public et une entrée de frise visibles par l'hôte", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const submission = { type: "submit", actionId: "action-1", turn: ACTION_TURN } as const;

  const result = manager.submitTurn({
    roomCode,
    submission,
    turn: { ...ACTION_TURN, actorId: "player-1" },
  });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`l'action doit être acceptée : ${result.code}`);
  }
  expect(result.room.journal).toEqual([{ id: "fact-1", round: 1, text: ACTION_TURN.publicText }]);
  expect(result.room.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(result.room.turnsRemaining).toBe(19);
  expect(result.room.creditsRemaining.Fouille).toBe(3);
  expect(manager.getRoom(roomCode)).toBe(result.room);

  const hostMessages = filterOutboundMessages(result.room, { role: "host" });
  expect(hostMessages[0]?.type).toBe("state");
  const stateMessage = hostMessages[0];
  if (stateMessage?.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  expect(stateMessage.state.journal).toEqual([
    { id: "fact-1", round: 1, text: ACTION_TURN.publicText },
  ]);
  expect(stateMessage.state.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(stateMessage.state.turns.remaining).toBe(19);
  expect(JSON.stringify(hostMessages)).not.toContain(ACTION_TURN.privateText);
});

test("le rejeu de la même soumission ne duplique ni le journal ni la frise", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const submission = { type: "submit", actionId: "action-1", turn: ACTION_TURN } as const;
  const turn = { ...ACTION_TURN, actorId: "player-1" } as const;

  const first = manager.submitTurn({ roomCode, submission, turn });
  expect(first.ok).toBe(true);
  const replay = manager.submitTurn({ roomCode, submission, turn });
  expect(replay.ok).toBe(true);
  if (!replay.ok) {
    throw new Error("le rejeu doit être accepté sans effet");
  }
  expect(replay.room.journal).toHaveLength(1);
  expect(replay.room.frise).toHaveLength(1);
  expect(replay.room.turnsRemaining).toBe(19);
  expect(replay.room.creditsRemaining.Fouille).toBe(3);
  expect(replay.room.readings).toHaveLength(1);
});

test("une action refusée laisse le journal, la frise et le budget intacts", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const messages = handleClientMessage(
    manager,
    {
      type: "submit",
      actionId: "action-refusee",
      turn: {
        kind: "action",
        family: "Analyse",
        publicText: "Le joueur 2 tente une analyse.",
        privateText: "Lecture privée.",
      },
    },
    { roomCode, viewer: { role: "player", playerId: "player-2" } },
  );

  expect(messages).toEqual([
    {
      type: "error",
      code: "ROLE_CARD_NOT_HELD",
      message: "La carte de rôle correspondante n'est pas détenue.",
    },
  ]);
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  expect(room.journal).toEqual([]);
  expect(room.frise).toEqual([]);
  expect(room.turnsRemaining).toBe(20);
  expect(room.creditsRemaining).toEqual({
    Fouille: 4,
    Interrogatoire: 5,
    Analyse: 3,
    Archives: 3,
  });
  expect(room.readings).toEqual([]);
});

test("une preuve révélant un secret ajoute un fait secret et une entrée de frise", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  const candidate = room.investigation.evidence.find((evidence) => {
    if (evidence.secretOf === null) {
      return false;
    }
    const suspect = room.investigation.suspects.find((item) => item.id === evidence.secretOf);
    if (suspect === undefined || suspect.secret.isCrime) {
      return false;
    }
    if (
      evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.action.target.question === "confront"
    ) {
      return true;
    }
    return evidence.role === "analysis" && evidence.action.family === "Analyse";
  });
  if (candidate === undefined) {
    throw new Error("l'enquête de test doit contenir une preuve de secret");
  }
  const turn = {
    kind: "action",
    actorId: "player-1",
    family: candidate.action.family,
    publicText: "Une preuve est examinée.",
    privateText: "Lecture privée de la preuve.",
    evidenceId: candidate.id,
  } as const;
  const submission = {
    type: "submit",
    actionId: "action-secret",
    turn: {
      kind: "action",
      family: candidate.action.family,
      publicText: turn.publicText,
      privateText: turn.privateText,
      evidenceId: candidate.id,
    },
  } as const;

  const result = manager.submitTurn({ roomCode, submission, turn });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`l'action doit être acceptée : ${result.code}`);
  }
  expect(result.room.journal).toHaveLength(2);
  expect(result.room.journal[0]).toEqual({
    id: "fact-1",
    round: 1,
    text: turn.publicText,
  });
  expect(result.room.journal[1]?.kind).toBe("secret");
  expect(result.room.frise).toEqual([
    { factId: "fact-1", round: 1 },
    { factId: "fact-2", round: 1 },
  ]);
  expect(result.room.notebook).toHaveLength(1);
  const hostState = filterOutboundMessages(result.room, { role: "host" })[0];
  if (hostState?.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  expect(hostState.state.journal).toHaveLength(2);
  expect(hostState.state.frise).toHaveLength(2);
});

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

afterAll(async () => {
  for (const socket of openSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
  await app.stop();
});

test("un submit WebSocket diffuse le journal et la frise à l'hôte et aux autres joueurs", async () => {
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
  expectType(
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

  host.send({ type: "start_game", roomCode, hostToken });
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

  const publicText = "Le joueur 1 se rend au salon.";
  player1.send({
    type: "submit",
    actionId: "move-1",
    turn: { kind: "move", publicText },
  });

  const expectedJournal = [{ id: "fact-1", round: 1, text: publicText }];
  const expectedFrise = [{ factId: "fact-1", round: 1 }];

  const hostState = expectType(
    await host.waitFor(
      (message) =>
        message.type === "state" && message.state.journal.some((fact) => fact.text === publicText),
      "hôte reçoit le fait public",
    ),
    "state",
  );
  expect(hostState.state.journal).toEqual(expectedJournal);
  expect(hostState.state.frise).toEqual(expectedFrise);
  expect(hostState.state.turns.remaining).toBe(19);

  const player2State = expectType(
    await player2.waitFor(
      (message) =>
        message.type === "state" && message.state.journal.some((fact) => fact.text === publicText),
      "player2 reçoit le fait public",
    ),
    "state",
  );
  expect(player2State.state.journal).toEqual(expectedJournal);
  expect(player2State.state.frise).toEqual(expectedFrise);

  const player1State = expectType(
    await player1.waitFor(
      (message) =>
        message.type === "state" && message.state.journal.some((fact) => fact.text === publicText),
      "player1 reçoit son propre fait public",
    ),
    "state",
  );
  expect(player1State.state.frise).toEqual(expectedFrise);

  host.send({
    type: "submit",
    actionId: "host-move",
    turn: { kind: "move", publicText: "L'hôte tente d'agir." },
  });
  const notPlayer = expectType(
    await host.waitFor((message) => message.type === "error", "hôte NOT_PLAYER"),
    "error",
  );
  expect(notPlayer.code).toBe("NOT_PLAYER");
});
