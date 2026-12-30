import { afterAll, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { Investigation } from "@enquete/engine";
import { type ClientMessage, ERROR_MESSAGES, type ServerMessage } from "@enquete/protocol";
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

function findSecretEvidence(investigation: Investigation) {
  return investigation.evidence.find((evidence) => {
    if (evidence.secretOf === null) {
      return false;
    }
    const suspect = investigation.suspects.find((item) => item.id === evidence.secretOf);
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
}

function prerequisiteEvidence(
  investigation: Investigation,
  evidenceId: string,
): Investigation["evidence"] {
  const target = investigation.evidence.find((evidence) => evidence.id === evidenceId);
  if (target === undefined) {
    throw new Error(`preuve ${evidenceId} introuvable`);
  }
  const ordered: Investigation["evidence"] = [];
  const visit = (id: string): void => {
    const evidence = investigation.evidence.find((item) => item.id === id);
    if (evidence === undefined) {
      throw new Error(`prérequis ${id} introuvable`);
    }
    for (const requiredId of evidence.requires) {
      visit(requiredId);
    }
    if (!ordered.some((item) => item.id === evidence.id)) {
      ordered.push(evidence);
    }
  };
  for (const requiredId of target.requires) {
    visit(requiredId);
  }
  return ordered;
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

const PACK = getTheme(THEME_ID);
const ACTION_POI_ID = "salon-bougie";
const ACTION_POI_NAME =
  PACK.locations.flatMap((location) => location.pois).find((poi) => poi.id === ACTION_POI_ID)
    ?.name ?? ACTION_POI_ID;
const ACTION_PUBLIC_TEXT = `Fouille — ${ACTION_POI_NAME} : aucun élément matériel relevé.`;
const ACTION_PRIVATE_TEXT = PACK.narration.pois[ACTION_POI_ID]?.foundText ?? "";
if (ACTION_PRIVATE_TEXT === "") {
  throw new Error("le pack doit fournir foundText pour salon-bougie");
}
const ACTION_TURN = {
  kind: "action",
  family: "Fouille",
  target: { type: "poi", poiId: ACTION_POI_ID },
} as const;

test("une action acceptée ajoute un fait public et une entrée de frise visibles par l'hôte", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));

  const result = manager.submitTurn({
    roomCode,
    actionId: "action-1",
    turn: { ...ACTION_TURN, actorId: "player-1" },
  });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`l'action doit être acceptée : ${result.code}`);
  }
  expect(result.room.journal).toEqual([{ id: "fact-1", round: 1, text: ACTION_PUBLIC_TEXT }]);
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
    { id: "fact-1", round: 1, text: ACTION_PUBLIC_TEXT },
  ]);
  expect(stateMessage.state.frise).toEqual([{ factId: "fact-1", round: 1 }]);
  expect(stateMessage.state.turns.remaining).toBe(19);
  expect(JSON.stringify(hostMessages)).not.toContain(ACTION_PRIVATE_TEXT);
});

test("le rejeu de la même soumission ne duplique ni le journal ni la frise", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const turn = { ...ACTION_TURN, actorId: "player-1" } as const;

  const first = manager.submitTurn({ roomCode, actionId: "action-1", turn });
  expect(first.ok).toBe(true);
  const replay = manager.submitTurn({ roomCode, actionId: "action-1", turn });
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
        family: "Fouille",
        target: { type: "poi", poiId: ACTION_POI_ID },
      },
    },
    { roomCode, viewer: { role: "player", playerId: "player-2" } },
  );

  expect(messages).toEqual([
    {
      type: "error",
      code: "ROLE_CARD_NOT_HELD",
      message: ERROR_MESSAGES.ROLE_CARD_NOT_HELD,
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

test("une soumission en lobby est refusée PHASE_CLOSED sans toucher journal, frise ni budget", () => {
  const manager = new RoomManager({
    codeGenerator: () => "LOBBY",
    hostTokenGenerator: () => TOKEN,
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code} (${created.message})`);
  }
  const roomCode = created.room.roomCode;
  const joined = manager.joinRoom({ roomCode });
  if (!joined.ok) {
    throw new Error(`jonction refusée : ${joined.code} (${joined.message})`);
  }
  const before = manager.getRoom(roomCode);
  if (before === undefined) {
    throw new Error("la partie doit exister");
  }
  const snapshot = structuredClone(before);

  const messages = handleClientMessage(
    manager,
    {
      type: "submit",
      actionId: "move-lobby",
      turn: {
        kind: "move",
        destinationId: "bibliotheque",
        publicText: "Le joueur 1 tente de se déplacer.",
      },
    },
    { roomCode, viewer: { role: "player", playerId: joined.player.playerId } },
  );

  expect(messages).toEqual([
    {
      type: "error",
      code: "PHASE_CLOSED",
      message: ERROR_MESSAGES.PHASE_CLOSED,
    },
  ]);
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  expect(room.phase).toBe("lobby");
  expect(room.journal).toEqual([]);
  expect(room.frise).toEqual([]);
  expect(room.turnsRemaining).toBe(snapshot.turnsRemaining);
  expect(room.creditsRemaining).toEqual(snapshot.creditsRemaining);
  expect(room.readings).toEqual([]);
  expect(room.processedActionIds).toEqual([]);
  expect(room).toEqual(snapshot);
});

test("une preuve révélant un secret ajoute un fait secret et une entrée de frise", () => {
  const { manager, roomCode } = startRoom(holdersFor("player-1"));
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  const candidate = findSecretEvidence(room.investigation);
  if (candidate === undefined) {
    throw new Error("l'enquête de test doit contenir une preuve de secret");
  }
  const prereqs = prerequisiteEvidence(room.investigation, candidate.id);
  let current = room;
  for (const [index, prereq] of prereqs.entries()) {
    const prereqResult = manager.submitTurn({
      roomCode,
      actionId: `prereq-${index}`,
      turn: {
        kind: "action",
        actorId: "player-1",
        family: prereq.action.family,
        evidenceId: prereq.id,
      },
    });
    expect(prereqResult.ok).toBe(true);
    if (!prereqResult.ok) {
      throw new Error(`le prérequis doit être accepté : ${prereqResult.code}`);
    }
    current = prereqResult.room;
  }
  const turn = {
    kind: "action",
    actorId: "player-1",
    family: candidate.action.family,
    evidenceId: candidate.id,
  } as const;
  const target = candidate.action.target;
  const confronted =
    target.type === "suspect"
      ? room.investigation.suspects.find((suspect) => suspect.id === target.suspectId)
      : undefined;
  const analysisLocationName = PACK.locations.find(
    (location) => location.id === candidate.action.locationId,
  )?.name;
  const expectedPublicFact =
    confronted !== undefined
      ? `Confrontation avec ${confronted.name} : une pièce contredit sa version.`
      : candidate.action.family === "Analyse"
        ? `Analyse — ${analysisLocationName ?? candidate.action.locationId} : une pièce est examinée au créneau ${candidate.slot}.`
        : candidate.text;

  const result = manager.submitTurn({ roomCode, actionId: "action-secret", turn });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`l'action doit être acceptée : ${result.code}`);
  }
  const publicFactCount = prereqs.length + 1;
  const totalFactCount = publicFactCount + 1;
  expect(result.room.journal).toHaveLength(totalFactCount);
  expect(result.room.journal[prereqs.length]).toEqual({
    id: `fact-${publicFactCount}`,
    round: publicFactCount,
    text: expectedPublicFact,
  });
  expect(result.room.journal[publicFactCount]?.kind).toBe("secret");
  expect(result.room.frise).toHaveLength(totalFactCount);
  expect(result.room.frise[prereqs.length]).toEqual({
    factId: `fact-${publicFactCount}`,
    round: publicFactCount,
  });
  expect(result.room.notebook).toHaveLength(1);
  expect(current.readings).toHaveLength(prereqs.length);
  const hostState = filterOutboundMessages(result.room, { role: "host" })[0];
  if (hostState?.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  expect(hostState.state.journal).toHaveLength(totalFactCount);
  expect(hostState.state.frise).toHaveLength(totalFactCount);
});

const wsManager = new RoomManager({ initialRoleCardHolders: holdersFor("player-1") });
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

async function openInvestigationRoom(): Promise<{
  host: WsClient;
  player1: WsClient;
  player2: WsClient;
  roomCode: string;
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

  return { host, player1, player2, roomCode };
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
  const { host, player1, player2 } = await openInvestigationRoom();

  const publicText = "Le joueur 1 se rend à la bibliothèque.";
  player1.send({
    type: "submit",
    actionId: "move-1",
    turn: { kind: "move", destinationId: "bibliotheque", publicText },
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
  expect(hostState.state.players.find((player) => player.id === "player-1")?.locationId).toBe(
    "bibliotheque",
  );
  expect(hostState.state.players.find((player) => player.id === "player-2")?.locationId).toBe(
    "salon",
  );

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
  expect(player2State.state.players.find((player) => player.id === "player-1")?.locationId).toBe(
    "bibliotheque",
  );
  expect(player2State.state.players.find((player) => player.id === "player-2")?.locationId).toBe(
    "salon",
  );

  const player1State = expectType(
    await player1.waitFor(
      (message) =>
        message.type === "state" && message.state.journal.some((fact) => fact.text === publicText),
      "player1 reçoit son propre fait public",
    ),
    "state",
  );
  expect(player1State.state.frise).toEqual(expectedFrise);
  expect(player1State.state.players.find((player) => player.id === "player-1")?.locationId).toBe(
    "bibliotheque",
  );
  expect(player1.messages.some((message) => message.type === "private_reading")).toBe(false);
  expect(host.messages.some((message) => message.type === "private_reading")).toBe(false);

  host.send({
    type: "submit",
    actionId: "host-move",
    turn: {
      kind: "move",
      destinationId: "bibliotheque",
      publicText: "L'hôte tente d'agir.",
    },
  });
  const notPlayer = expectType(
    await host.waitFor((message) => message.type === "error", "hôte NOT_PLAYER"),
    "error",
  );
  expect(notPlayer.code).toBe("NOT_PLAYER");
});

test("un submit WebSocket avec preuve secrète diffuse état, frise et secret_revealed sans fuite privée", async () => {
  const { host, player1, player2, roomCode } = await openInvestigationRoom();
  const room = wsManager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie doit exister");
  }
  const candidate = findSecretEvidence(room.investigation);
  if (candidate === undefined) {
    throw new Error("l'enquête de test doit contenir une preuve de secret");
  }
  const prereqs = prerequisiteEvidence(room.investigation, candidate.id);
  for (const [index, prereq] of prereqs.entries()) {
    player1.send({
      type: "submit",
      actionId: `prereq-${index}`,
      turn: {
        kind: "action",
        family: prereq.action.family,
        evidenceId: prereq.id,
      },
    });
    await host.waitFor(
      (message) => message.type === "state" && message.state.journal.length === index + 1,
      `hôte reçoit le prérequis ${index + 1}`,
    );
  }

  const target = candidate.action.target;
  const confronted =
    target.type === "suspect"
      ? room.investigation.suspects.find((suspect) => suspect.id === target.suspectId)
      : undefined;
  const analysisLocationName = PACK.locations.find(
    (location) => location.id === candidate.action.locationId,
  )?.name;
  const expectedPublicFact =
    confronted !== undefined
      ? `Confrontation avec ${confronted.name} : une pièce contredit sa version.`
      : candidate.action.family === "Analyse"
        ? `Analyse — ${analysisLocationName ?? candidate.action.locationId} : une pièce est examinée au créneau ${candidate.slot}.`
        : candidate.text;
  player1.send({
    type: "submit",
    actionId: "action-secret-ws",
    turn: {
      kind: "action",
      family: candidate.action.family,
      evidenceId: candidate.id,
    },
  });

  const publicIndex = prereqs.length;
  const publicFactCount = prereqs.length + 1;
  const totalFactCount = prereqs.length + 2;
  const hostState = expectType(
    await host.waitFor(
      (message) => message.type === "state" && message.state.journal.length === totalFactCount,
      "hôte reçoit l'état avec fait secret",
    ),
    "state",
  );
  expect(hostState.state.journal).toHaveLength(totalFactCount);
  expect(hostState.state.journal[publicIndex]?.text).toBe(expectedPublicFact);
  const secretFact = hostState.state.journal[publicFactCount];
  if (secretFact === undefined) {
    throw new Error("l'hôte doit recevoir le fait secret");
  }
  expect(secretFact.kind).toBe("secret");
  expect(hostState.state.frise).toHaveLength(totalFactCount);
  const hostSecret = expectType(
    await host.waitFor((message) => message.type === "secret_revealed", "hôte secret_revealed"),
    "secret_revealed",
  );
  expect(hostSecret.factId).toBe(secretFact.id);
  expect(host.messages.some((message) => message.type === "private_reading")).toBe(false);

  const player2State = expectType(
    await player2.waitFor(
      (message) => message.type === "state" && message.state.journal.length === totalFactCount,
      "player2 reçoit l'état avec fait secret",
    ),
    "state",
  );
  expect(player2State.state.journal).toHaveLength(totalFactCount);
  expect(player2State.state.journal[publicIndex]?.text).toBe(expectedPublicFact);
  expect(player2State.state.journal[publicFactCount]?.kind).toBe("secret");
  expect(player2State.state.frise).toHaveLength(totalFactCount);
  expectType(
    await player2.waitFor(
      (message) => message.type === "secret_revealed",
      "player2 secret_revealed",
    ),
    "secret_revealed",
  );
  expect(player2.messages.some((message) => message.type === "private_reading")).toBe(false);

  const player1State = expectType(
    await player1.waitFor(
      (message) => message.type === "state" && message.state.journal.length === totalFactCount,
      "player1 reçoit son propre état",
    ),
    "state",
  );
  expect(player1State.state.journal).toHaveLength(totalFactCount);
  expect(player1State.state.frise).toHaveLength(totalFactCount);
  expectType(
    await player1.waitFor(
      (message) => message.type === "secret_revealed",
      "player1 secret_revealed",
    ),
    "secret_revealed",
  );
  const privateReading = expectType(
    await player1.waitFor(
      (message) =>
        message.type === "private_reading" &&
        message.reading.id === `reading-${prereqs.length + 1}`,
      "player1 private_reading",
    ),
    "private_reading",
  );
  expect(privateReading.reading.actorId).toBe("player-1");
  expect(privateReading.reading.text.length).toBeGreaterThan(0);
  if (confronted === undefined) {
    expect(privateReading.reading.text).toBe(candidate.text);
  }
  expect(JSON.stringify(host.messages)).not.toContain(privateReading.reading.text);
  expect(JSON.stringify(player2.messages)).not.toContain(privateReading.reading.text);
});
