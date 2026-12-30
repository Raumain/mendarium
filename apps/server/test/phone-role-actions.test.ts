import { expect, test } from "bun:test";
import type {
  PrivateReading,
  PublicState,
  ServerMessage,
  SubmitMessage,
  Viewer,
} from "@enquete/protocol";
import {
  buildAnalyseMessage,
  buildArchivesMessage,
  buildConfrontationMessage,
  buildFouilleMessage,
  buildInterrogationMessage,
  buildMoveMessage,
  buildPhoneActionContext,
} from "../../web/src/play";
import { filterOutboundMessages, handleClientMessage, RoomManager } from "../src/index";

const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";
const PLAYER_ID = "player-1";
const PLAYER_VIEWER: Viewer = { role: "player", playerId: PLAYER_ID };
const HOST_VIEWER: Viewer = { role: "host" };

function startedRoom() {
  const manager = new RoomManager({
    codeGenerator: () => "PHONA",
    hostTokenGenerator: () => "host-token",
    playerTokenGenerator: () => "player-token",
    initialRoleCardHolders: {
      Fouille: PLAYER_ID,
      Interrogatoire: PLAYER_ID,
      Analyse: PLAYER_ID,
      Archives: PLAYER_ID,
    },
  });
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error(`création refusée : ${created.code}`);
  }
  const roomCode = created.room.roomCode;
  for (let index = 0; index < 2; index += 1) {
    const joined = manager.joinRoom({ roomCode });
    if (!joined.ok) {
      throw new Error(`jonction refusée : ${joined.code}`);
    }
  }
  const started = manager.startGame({ roomCode, hostToken: "host-token" });
  if (!started.ok) {
    throw new Error(`lancement refusé : ${started.code}`);
  }
  return { manager, roomCode };
}

function stateMessageOf(messages: readonly ServerMessage[]): PublicState {
  const stateMessage = messages.find((message) => message.type === "state");
  if (stateMessage?.type !== "state") {
    throw new Error("état public attendu");
  }
  return stateMessage.state;
}

function phoneState(manager: RoomManager, roomCode: string): PublicState {
  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  return stateMessageOf(filterOutboundMessages(room, PLAYER_VIEWER));
}

function submitFromPhone(
  manager: RoomManager,
  roomCode: string,
  message: SubmitMessage,
): { readonly messages: readonly ServerMessage[]; readonly state: PublicState } {
  const messages = handleClientMessage(manager, message, {
    roomCode,
    viewer: PLAYER_VIEWER,
  });
  expect(messages.some((outgoing) => outgoing.type === "error")).toBe(false);
  return { messages, state: stateMessageOf(messages) };
}

function expectPublicFactAndPrivateReading(
  manager: RoomManager,
  roomCode: string,
  result: {
    readonly messages: readonly ServerMessage[];
    readonly state: PublicState;
  },
  before: PublicState,
): PrivateReading {
  const { messages, state } = result;
  expect(state.journal.length).toBeGreaterThan(before.journal.length);
  expect(state.frise.length).toBeGreaterThan(before.frise.length);

  const readings = messages.filter(
    (message): message is Extract<ServerMessage, { type: "private_reading" }> =>
      message.type === "private_reading",
  );
  const reading = readings.at(-1)?.reading;
  if (reading === undefined) {
    throw new Error("la lecture privée de l'action doit partir sur le téléphone");
  }
  expect(reading.actorId).toBe(PLAYER_ID);
  expect(reading.text.length).toBeGreaterThan(0);

  const room = manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("room introuvable");
  }
  const hostMessages = filterOutboundMessages(room, HOST_VIEWER);
  expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
  expect(JSON.stringify(hostMessages)).not.toContain(reading.text);
  const hostState = hostMessages.find(
    (message): message is Extract<ServerMessage, { type: "state" }> => message.type === "state",
  );
  if (hostState === undefined) {
    throw new Error("état public hôte attendu");
  }
  expect(hostState.state.journal.length).toBeGreaterThan(before.journal.length);
  expect(hostState.state.frise.length).toBeGreaterThan(before.frise.length);
  return reading;
}

test("le téléphone expose POIs, objets analysables et confrontations détenues sans fuite", () => {
  const { manager, roomCode } = startedRoom();
  const initial = phoneState(manager, roomCode);

  expect(initial.pois).toHaveLength(18);
  expect(initial.pois?.filter((poi) => poi.locationId === "salon")).toEqual([
    { id: "salon-table-basse", name: "Table basse", locationId: "salon" },
    { id: "salon-piano", name: "Piano droit", locationId: "salon" },
    { id: "salon-bougie", name: "Bougie parfumée", locationId: "salon" },
  ]);
  expect(initial.analysisTargets).toEqual([
    { itemId: "a-raw", name: "Table basse", locationId: "salon", available: false },
  ]);
  expect(initial.confrontations).toEqual([]);
  expect(JSON.stringify(initial)).not.toMatch(/requires|secretOf|culpritId|evidenceId/);

  const beforeFouille = phoneState(manager, roomCode);
  const fouille = submitFromPhone(
    manager,
    roomCode,
    buildFouilleMessage("fouille-cle", "salon-piano"),
  );
  expectPublicFactAndPrivateReading(manager, roomCode, fouille, beforeFouille);

  const beforeRaw = phoneState(manager, roomCode);
  const raw = submitFromPhone(
    manager,
    roomCode,
    buildFouilleMessage("fouille-objet", "salon-table-basse"),
  );
  expectPublicFactAndPrivateReading(manager, roomCode, raw, beforeRaw);

  const afterRaw = phoneState(manager, roomCode);
  expect(afterRaw.analysisTargets).toEqual([
    { itemId: "a-raw", name: "Table basse", locationId: "salon", available: true },
  ]);
  expect(buildPhoneActionContext(afterRaw, PLAYER_ID).analyses).toEqual([
    { itemId: "a-raw", name: "Table basse" },
  ]);
});

test("les quatre familles déclenchées depuis le téléphone produisent fait public et lecture privée", () => {
  const { manager, roomCode } = startedRoom();

  const fouille = submitFromPhone(
    manager,
    roomCode,
    buildFouilleMessage("fouille-cle", "salon-piano"),
  );
  expect(fouille.state.journal.length).toBeGreaterThan(0);
  const raw = submitFromPhone(
    manager,
    roomCode,
    buildFouilleMessage("fouille-objet", "salon-table-basse"),
  );
  expect(raw.state.journal.length).toBeGreaterThan(fouille.state.journal.length);

  const beforeAnalyse = phoneState(manager, roomCode);
  const analyseTarget = beforeAnalyse.analysisTargets?.find((target) => target.available);
  if (analyseTarget === undefined) {
    throw new Error("un objet analysable doit être disponible après la fouille");
  }
  const analyse = submitFromPhone(
    manager,
    roomCode,
    buildAnalyseMessage("analyse-objet", analyseTarget.itemId),
  );
  expectPublicFactAndPrivateReading(manager, roomCode, analyse, beforeAnalyse);
  expect(analyse.messages.some((message) => message.type === "secret_revealed")).toBe(true);

  const beforeConfrontation = phoneState(manager, roomCode);
  const context = buildPhoneActionContext(beforeConfrontation, PLAYER_ID);
  const confrontable = context.suspects.find((suspect) => suspect.confrontations.length > 0);
  const confrontation = confrontable?.confrontations[0];
  if (confrontable === undefined || confrontation === undefined) {
    throw new Error("une confrontation doit être disponible avec la pièce détenue");
  }
  const confront = submitFromPhone(
    manager,
    roomCode,
    buildConfrontationMessage("confrontation-1", confrontable.id, confrontation.pieceId),
  );
  expectPublicFactAndPrivateReading(manager, roomCode, confront, beforeConfrontation);

  const present = context.suspects.filter((suspect) => suspect.questionsRemaining > 0);
  const [alibiSuspect, seenSuspect, xSuspect] = present;
  if (alibiSuspect === undefined || seenSuspect === undefined || xSuspect === undefined) {
    throw new Error("trois suspects présents avec patience doivent exister");
  }

  const questions = [
    buildInterrogationMessage("question-alibi", alibiSuspect.id, "ou_etiez_vous"),
    buildInterrogationMessage("question-temoin", seenSuspect.id, "qui_avez_vous_vu"),
    buildInterrogationMessage("question-x", xSuspect.id, "parlez_moi_de_x", alibiSuspect.id),
  ];
  for (const question of questions) {
    const before = phoneState(manager, roomCode);
    const result = submitFromPhone(manager, roomCode, question);
    expectPublicFactAndPrivateReading(manager, roomCode, result, before);
  }

  const beforeMove = phoneState(manager, roomCode);
  const moveBureau = submitFromPhone(manager, roomCode, buildMoveMessage("move-1", "bureau"));
  expect(moveBureau.state.journal.length).toBeGreaterThan(beforeMove.journal.length);
  const moveJardin = submitFromPhone(manager, roomCode, buildMoveMessage("move-2", "jardin"));
  expect(moveJardin.state.journal.length).toBeGreaterThan(moveBureau.state.journal.length);

  const beforeArchives = phoneState(manager, roomCode);
  const archiveContext = buildPhoneActionContext(beforeArchives, PLAYER_ID);
  expect(archiveContext.pois.map((poi) => poi.id)).toContain("jardin-outils");
  const archives = submitFromPhone(
    manager,
    roomCode,
    buildArchivesMessage("archives-1", "jardin-outils"),
  );
  expectPublicFactAndPrivateReading(manager, roomCode, archives, beforeArchives);
});
