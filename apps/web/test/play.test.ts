import { expect, test } from "bun:test";
import { ERROR_MESSAGES, type PrivateReading, type PublicState } from "@enquete/protocol";
import { errorText } from "../src/new-game";
import {
  addPrivateReading,
  adjacentDestinations,
  buildDropRoleCardMessage,
  buildJoinRoomMessage,
  buildMoveMessage,
  buildPhoneResourcesView,
  buildPhoneRoleCardViews,
  buildPublishReadingMessage,
  buildResumePlayerMessage,
  buildTakeRoleCardMessage,
  canSubmitJoinCode,
  currentPlayerLocation,
  isReadingPublished,
} from "../src/play";
import {
  clearPlayerSession,
  loadPlayerSession,
  normalizeRoomCode,
  type Storage,
  savePlayerSession,
} from "../src/session";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

test("normalizeRoomCode et buildJoinRoomMessage normalisent le code saisi", () => {
  expect(normalizeRoomCode("  ab cde ")).toBe("AB CDE");
  expect(normalizeRoomCode("abcde")).toBe("ABCDE");
  expect(buildJoinRoomMessage("  abcde ")).toEqual({
    type: "join_room",
    roomCode: "ABCDE",
  });
});

test("buildResumePlayerMessage construit resume_player avec le code normalisé", () => {
  expect(buildResumePlayerMessage({ roomCode: " abcde ", playerToken: "jeton-joueur" })).toEqual({
    type: "resume_player",
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
  });
});

test("canSubmitJoinCode refuse la soumission sans connexion ouverte ou avec un code vide", () => {
  expect(canSubmitJoinCode("ABCDE", true, false)).toBe(true);
  expect(canSubmitJoinCode(" abcde ", true, false)).toBe(true);
  expect(canSubmitJoinCode("ABCDE", false, false)).toBe(false);
  expect(canSubmitJoinCode("ABCDE", true, true)).toBe(false);
  expect(canSubmitJoinCode("   ", true, false)).toBe(false);
});

test("la session joueur se sauvegarde, se recharge et s'efface ; une session incomplète est ignorée", () => {
  const storage = new MemoryStorage();
  expect(loadPlayerSession(storage)).toBeNull();

  savePlayerSession(storage, { roomCode: "abcde", playerToken: "jeton-joueur" });
  expect(storage.getItem("enquete.playerRoomCode")).toBe("ABCDE");
  expect(storage.getItem("enquete.playerToken")).toBe("jeton-joueur");
  expect(loadPlayerSession(storage)).toEqual({
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
  });

  clearPlayerSession(storage);
  expect(storage.getItem("enquete.playerRoomCode")).toBeNull();
  expect(storage.getItem("enquete.playerToken")).toBeNull();
  expect(loadPlayerSession(storage)).toBeNull();

  storage.setItem("enquete.playerRoomCode", "ABCDE");
  expect(loadPlayerSession(storage)).toBeNull();
  storage.setItem("enquete.playerToken", "");
  expect(loadPlayerSession(storage)).toBeNull();
  storage.setItem("enquete.playerToken", "jeton-joueur");
  storage.setItem("enquete.playerRoomCode", "   ");
  expect(loadPlayerSession(storage)).toBeNull();
});

test("errorText fournit les textes français de code inconnu et de jeton joueur invalide", () => {
  expect(errorText("ROOM_NOT_FOUND")).toBe("Partie introuvable — vérifie le code");
  expect(errorText("ROOM_NOT_FOUND", "Message serveur")).toBe("Message serveur");
  expect(errorText("INVALID_PLAYER_TOKEN")).toBe(ERROR_MESSAGES.INVALID_PLAYER_TOKEN);
});

test("addPrivateReading ajoute les lectures dans l'ordre sans muter le tableau reçu", () => {
  const first: PrivateReading = { id: "reading-1", actorId: "player-1", text: "Première lecture." };
  const second: PrivateReading = {
    id: "reading-2",
    actorId: "player-1",
    text: "Deuxième lecture.",
  };
  const initial: readonly PrivateReading[] = [];

  const afterFirst = addPrivateReading(initial, first);
  expect(afterFirst).toEqual([first]);
  expect(initial).toEqual([]);

  const afterSecond = addPrivateReading(afterFirst, second);
  expect(afterSecond).toEqual([first, second]);
  expect(afterFirst).toEqual([first]);
  expect(afterSecond).not.toBe(afterFirst);
});

function makeInvestigationState(overrides: Partial<PublicState> = {}): PublicState {
  return {
    roomCode: "ABCDE",
    phase: "investigation",
    seed: "seed-test",
    themeId: "mendarium",
    startLocationId: "hall",
    suspects: [],
    locations: [
      { id: "hall", name: "Hall", description: "Grand hall" },
      { id: "salon", name: "Salon", description: "Salon" },
      { id: "cuisine", name: "Cuisine", description: "Cuisine" },
      { id: "jardin", name: "Jardin", description: "Jardin" },
    ],
    edges: [
      ["hall", "salon"],
      ["salon", "hall"],
      ["hall", "cuisine"],
      ["hall", "hall"],
    ],
    players: [
      { id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" },
      { id: "player-2", label: "Joueur 2", connected: true, locationId: "salon" },
    ],
    discoveredPois: [],
    roleCards: [],
    turns: { total: 20, remaining: 20 },
    narration: {
      briefing: "Briefing",
      intro: "Intro",
      outroSucces: "Gagné",
      outroEchec: "Perdu",
    },
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 2,
    ...overrides,
  };
}

test("currentPlayerLocation expose le lieu du joueur en investigation et null sinon", () => {
  const state = makeInvestigationState();
  expect(currentPlayerLocation(state, "player-1")).toEqual({ id: "hall", name: "Hall" });
  expect(currentPlayerLocation(state, "player-2")).toEqual({ id: "salon", name: "Salon" });

  expect(currentPlayerLocation(state, undefined)).toBeNull();
  expect(currentPlayerLocation(state, "inconnu")).toBeNull();
  expect(currentPlayerLocation(makeInvestigationState({ phase: "lobby" }), "player-1")).toBeNull();
  expect(
    currentPlayerLocation(
      makeInvestigationState({
        players: [{ id: "player-1", label: "Joueur 1", connected: true, locationId: "nulle-part" }],
      }),
      "player-1",
    ),
  ).toBeNull();
});

test("adjacentDestinations suit le graphe non orienté, déduplique et exclut le lieu courant", () => {
  const state = makeInvestigationState();

  expect(adjacentDestinations(state, "player-1")).toEqual([
    { id: "salon", name: "Salon" },
    { id: "cuisine", name: "Cuisine" },
  ]);
  expect(adjacentDestinations(state, "player-2")).toEqual([{ id: "hall", name: "Hall" }]);

  const reverseOnly = makeInvestigationState({
    edges: [["salon", "hall"]],
  });
  expect(adjacentDestinations(reverseOnly, "player-1")).toEqual([{ id: "salon", name: "Salon" }]);

  const orderState = makeInvestigationState({
    locations: [
      { id: "cuisine", name: "Cuisine", description: "Cuisine" },
      { id: "hall", name: "Hall", description: "Grand hall" },
      { id: "salon", name: "Salon", description: "Salon" },
    ],
  });
  expect(adjacentDestinations(orderState, "player-1")).toEqual([
    { id: "cuisine", name: "Cuisine" },
    { id: "salon", name: "Salon" },
  ]);
});

test("adjacentDestinations est vide pour un joueur inconnu ou hors investigation", () => {
  const state = makeInvestigationState();
  expect(adjacentDestinations(state, undefined)).toEqual([]);
  expect(adjacentDestinations(state, "inconnu")).toEqual([]);
  expect(adjacentDestinations(makeInvestigationState({ phase: "lobby" }), "player-1")).toEqual([]);
  expect(adjacentDestinations(makeInvestigationState({ phase: "reveal" }), "player-1")).toEqual([]);
});

test("buildMoveMessage construit un submit move avec publicText optionnel", () => {
  expect(buildMoveMessage("action-1", "salon")).toEqual({
    type: "submit",
    actionId: "action-1",
    turn: { kind: "move", destinationId: "salon" },
  });
  expect(buildMoveMessage("action-2", "cuisine", "Je vais en cuisine.")).toEqual({
    type: "submit",
    actionId: "action-2",
    turn: { kind: "move", destinationId: "cuisine", publicText: "Je vais en cuisine." },
  });
  expect("publicText" in buildMoveMessage("action-1", "salon").turn).toBe(false);
});

test("errorText fournit le texte français de NOT_ADJACENT", () => {
  expect(errorText("NOT_ADJACENT")).toBe(ERROR_MESSAGES.NOT_ADJACENT);
  expect(errorText("NOT_ADJACENT", "Message serveur")).toBe("Message serveur");
});

test("la session joueur gère playerId optionnel : ancienne session, persistance et effacement", () => {
  const storage = new MemoryStorage();
  storage.setItem("enquete.playerRoomCode", "ABCDE");
  storage.setItem("enquete.playerToken", "jeton-joueur");
  const legacy = loadPlayerSession(storage);
  expect(legacy).toEqual({ roomCode: "ABCDE", playerToken: "jeton-joueur" });
  expect(legacy?.playerId).toBeUndefined();

  savePlayerSession(storage, {
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
    playerId: "player-1",
  });
  expect(storage.getItem("enquete.playerId")).toBe("player-1");
  expect(loadPlayerSession(storage)).toEqual({
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
    playerId: "player-1",
  });

  savePlayerSession(storage, { roomCode: "ABCDE", playerToken: "jeton-joueur" });
  expect(storage.getItem("enquete.playerId")).toBeNull();
  expect(loadPlayerSession(storage)).toEqual({ roomCode: "ABCDE", playerToken: "jeton-joueur" });

  savePlayerSession(storage, {
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
    playerId: "player-1",
  });
  clearPlayerSession(storage);
  expect(storage.getItem("enquete.playerId")).toBeNull();
  expect(loadPlayerSession(storage)).toBeNull();
});

test("buildPhoneResourcesView expose les manches et les crédits par rôle dans l'ordre des cartes", () => {
  const state: PublicState = {
    roomCode: "ABCDE",
    phase: "lobby",
    seed: "seed-test",
    themeId: "mendarium",
    startLocationId: "hall",
    suspects: [],
    locations: [{ id: "hall", name: "Hall", description: "Grand hall" }],
    edges: [],
    players: [{ id: "player-1", label: "Joueur 1", connected: true, locationId: "hall" }],
    discoveredPois: [],
    roleCards: [
      { family: "Fouille", holderId: "player-1", creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
      { family: "Analyse", holderId: "player-2", creditsRemaining: 3 },
    ],
    turns: { total: 20, remaining: 17 },
    narration: {
      briefing: "Briefing",
      intro: "Intro",
      outroSucces: "Gagné",
      outroEchec: "Perdu",
    },
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 1,
  };

  expect(buildPhoneResourcesView(state)).toEqual({
    turns: { total: 20, remaining: 17 },
    credits: [
      { family: "Fouille", creditsRemaining: 4 },
      { family: "Interrogatoire", creditsRemaining: 5 },
      { family: "Analyse", creditsRemaining: 3 },
    ],
  });
});

test("buildPhoneRoleCardViews expose les cartes, la réserve et le détenteur courant", () => {
  const state = makeInvestigationState({
    roleCards: [
      { family: "Fouille", holderId: "player-1", creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
      { family: "Analyse", holderId: "player-2", creditsRemaining: 3 },
      { family: "Archives", holderId: "inconnu", creditsRemaining: 3 },
    ],
  });

  expect(buildPhoneRoleCardViews(state, "player-1")).toEqual([
    {
      family: "Fouille",
      creditsRemaining: 4,
      holderId: "player-1",
      holderLabel: "Toi",
      heldByMe: true,
    },
    {
      family: "Interrogatoire",
      creditsRemaining: 5,
      holderId: null,
      holderLabel: "En réserve",
      heldByMe: false,
    },
    {
      family: "Analyse",
      creditsRemaining: 3,
      holderId: "player-2",
      holderLabel: "Joueur 2",
      heldByMe: false,
    },
    {
      family: "Archives",
      creditsRemaining: 3,
      holderId: "inconnu",
      holderLabel: "inconnu",
      heldByMe: false,
    },
  ]);

  const withoutPlayer = buildPhoneRoleCardViews(state, undefined);
  expect(withoutPlayer.every((card) => !card.heldByMe)).toBe(true);
  expect(withoutPlayer[0]?.holderLabel).toBe("Joueur 1");
});

test("les constructeurs de messages prennent et déposent une carte de rôle", () => {
  expect(buildTakeRoleCardMessage("Fouille")).toEqual({
    type: "take_role_card",
    family: "Fouille",
  });
  expect(buildDropRoleCardMessage("Archives")).toEqual({
    type: "drop_role_card",
    family: "Archives",
  });
});

test("verser une lecture construit publish_reading et se lit dans le journal public", () => {
  expect(buildPublishReadingMessage("reading-1")).toEqual({
    type: "publish_reading",
    readingId: "reading-1",
  });

  const unpublished = makeInvestigationState();
  expect(isReadingPublished(unpublished, "reading-1")).toBe(false);

  const published = makeInvestigationState({
    journal: [
      { id: "fact-1", round: 1, text: "Lecture versée.", readingId: "reading-1" },
      { id: "fact-2", round: 2, text: "Fait public sans lecture." },
    ],
  });
  expect(isReadingPublished(published, "reading-1")).toBe(true);
  expect(isReadingPublished(published, "reading-2")).toBe(false);
});

test("addPrivateReading déduplique par id lors du rejeu de reconnexion", () => {
  const first: PrivateReading = { id: "reading-1", actorId: "player-1", text: "Première lecture." };
  const second: PrivateReading = {
    id: "reading-2",
    actorId: "player-1",
    text: "Deuxième lecture.",
  };
  const existing: readonly PrivateReading[] = [first, second];

  const replay = addPrivateReading(existing, { ...first });
  expect(replay).toBe(existing);
  expect(replay).toEqual([first, second]);

  const onlyFirst: readonly PrivateReading[] = [first];
  const replayFirstOnly = addPrivateReading(onlyFirst, { ...first });
  expect(replayFirstOnly).toBe(onlyFirst);
  expect(replayFirstOnly).toEqual([first]);
});
