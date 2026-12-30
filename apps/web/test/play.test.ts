import { expect, test } from "bun:test";
import { ERROR_MESSAGES, type PrivateReading, type PublicState } from "@enquete/protocol";
import { errorText } from "../src/new-game";
import {
  addPrivateReading,
  adjacentDestinations,
  buildDropRoleCardMessage,
  buildJoinRoomMessage,
  buildLockAccusationMessage,
  buildMoveMessage,
  buildPassTurnMessage,
  buildPhoneAccusationView,
  buildPhoneConvocationView,
  buildPhoneFriseEntries,
  buildPhoneLocationViews,
  buildPhoneNotebookEntries,
  buildPhoneResourcesView,
  buildPhoneRoleCardViews,
  buildPhoneSuspectViews,
  buildProposeConvocationMessage,
  buildPublishReadingMessage,
  buildRespondConvocationMessage,
  buildResumePlayerMessage,
  buildTakeRoleCardMessage,
  canSubmitJoinCode,
  createRequestId,
  currentPlayerLocation,
  formatPhoneConvocationStatus,
  formatPhoneLocationRow,
  formatPhoneSuspectRow,
  isReadingPublished,
  singleLineText,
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
  const first: PrivateReading = {
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: "Première lecture.",
  };
  const second: PrivateReading = {
    id: "reading-2",
    actorId: "player-1",
    round: 2,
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
    lockedPois: [],
    mobiles: [],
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
    convocation: null,
    accusationCountdown: null,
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

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function withGlobalCrypto<T>(value: unknown, run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });
  try {
    return run();
  } finally {
    if (descriptor !== undefined) {
      Object.defineProperty(globalThis, "crypto", descriptor);
    }
  }
}

test("createRequestId produit un UUID v4 distinct", () => {
  const first = createRequestId();
  const second = createRequestId();
  expect(first).toMatch(UUID_V4_PATTERN);
  expect(second).toMatch(UUID_V4_PATTERN);
  expect(first).not.toBe(second);
});

test("createRequestId privilégie randomUUID quand il est disponible", () => {
  const expected = "11111111-1111-4111-8111-111111111111";
  const id = withGlobalCrypto({ randomUUID: () => expected }, () => createRequestId());
  expect(id).toBe(expected);
});

test("createRequestId se rabat sur getRandomValues sans randomUUID", () => {
  const stub = {
    getRandomValues: (bytes: Uint8Array): Uint8Array => {
      bytes.fill(0xab);
      return bytes;
    },
  };
  expect(withGlobalCrypto(stub, () => createRequestId())).toBe(
    "abababab-abab-4bab-abab-abababababab",
  );
});

test("createRequestId fonctionne sans crypto global ni Math.random", () => {
  const originalRandom = Math.random;
  Math.random = () => {
    throw new Error("Math.random ne doit pas être utilisé");
  };
  try {
    const first = withGlobalCrypto(undefined, () => createRequestId());
    const second = withGlobalCrypto(undefined, () => createRequestId());
    expect(first).toMatch(UUID_V4_PATTERN);
    expect(second).toMatch(UUID_V4_PATTERN);
    expect(first).not.toBe(second);
  } finally {
    Math.random = originalRandom;
  }
});

test("createRequestId se rabat sur le repli quand crypto n'a aucune méthode utile", () => {
  const first = withGlobalCrypto({}, () => createRequestId());
  const second = withGlobalCrypto({}, () => createRequestId());
  expect(first).toMatch(UUID_V4_PATTERN);
  expect(second).toMatch(UUID_V4_PATTERN);
  expect(first).not.toBe(second);
});

test("buildPassTurnMessage construit un submit pass sans texte ni cible", () => {
  expect(buildPassTurnMessage("action-1")).toEqual({
    type: "submit",
    actionId: "action-1",
    turn: { kind: "pass" },
  });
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

test("une session reprise rejoue le jeton et rattrape avatar, crédits et lecture privée au carnet", () => {
  const storage = new MemoryStorage();
  savePlayerSession(storage, {
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
    playerId: "player-1",
  });
  const stored = loadPlayerSession(storage);
  if (stored === null) {
    throw new Error("la session joueur doit être relue depuis le stockage");
  }
  expect(buildResumePlayerMessage(stored)).toEqual({
    type: "resume_player",
    roomCode: "ABCDE",
    playerToken: "jeton-joueur",
  });

  const resumedState = makeInvestigationState({
    players: [
      { id: "player-1", label: "Joueur 1", connected: true, locationId: "salon" },
      { id: "player-2", label: "Joueur 2", connected: true, locationId: "hall" },
    ],
    roleCards: [
      { family: "Fouille", holderId: "player-1", creditsRemaining: 3 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
      { family: "Analyse", holderId: "player-2", creditsRemaining: 3 },
      { family: "Archives", holderId: null, creditsRemaining: 3 },
    ],
    journal: [{ id: "fact-1", round: 2, text: "Le joueur 1 explore le salon." }],
    frise: [{ factId: "fact-1", round: 2 }],
  });
  const replayedReading: PrivateReading = {
    id: "reading-1",
    actorId: "player-1",
    round: 2,
    text: "Lecture privée rejouée après reconnexion.",
  };
  const readings = addPrivateReading([], replayedReading);

  expect(currentPlayerLocation(resumedState, stored.playerId)).toEqual({
    id: "salon",
    name: "Salon",
  });
  expect(buildPhoneResourcesView(resumedState).credits).toContainEqual({
    family: "Fouille",
    creditsRemaining: 3,
  });
  expect(buildPhoneRoleCardViews(resumedState, stored.playerId)[0]).toMatchObject({
    family: "Fouille",
    heldByMe: true,
    holderLabel: "Toi",
  });
  expect(buildPhoneNotebookEntries(resumedState, readings)).toEqual([
    { id: "fact-1", round: 2, kind: "public", text: "Le joueur 1 explore le salon." },
    {
      id: "reading-1",
      round: 2,
      kind: "private",
      text: "Lecture privée rejouée après reconnexion.",
    },
  ]);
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
    lockedPois: [],
    mobiles: [],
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
    convocation: null,
    accusationCountdown: null,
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
  const first: PrivateReading = {
    id: "reading-1",
    actorId: "player-1",
    round: 1,
    text: "Première lecture.",
  };
  const second: PrivateReading = {
    id: "reading-2",
    actorId: "player-1",
    round: 2,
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

function makePhoneState() {
  return makeInvestigationState({
    suspects: [
      {
        id: "suspect-1",
        name: "Alice",
        role: "Invitée",
        declaredAlibi: ["salon", "hall"],
        locationId: "hall",
        questionsRemaining: 1,
      },
      {
        id: "suspect-2",
        name: "Bruno",
        role: "Majordome",
        declaredAlibi: ["cuisine"],
        locationId: "salon",
        questionsRemaining: 2,
      },
    ],
    journal: [
      { id: "fact-1", round: 1, text: "Déplacement vers Salon" },
      {
        id: "fact-2",
        round: 2,
        text: "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
        kind: "contradiction",
        suspectId: "suspect-1",
      },
      {
        id: "fact-3",
        round: 3,
        text: "Alice cachait une dette importante.",
        kind: "secret",
        suspectId: "suspect-1",
      },
      {
        id: "fact-4",
        round: 3,
        text: "Contradiction : l'alibi déclaré de Bruno ne tient pas au créneau 0.",
        kind: "contradiction",
        suspectId: "suspect-2",
      },
    ],
    frise: [
      { factId: "fact-1", round: 1 },
      { factId: "fact-2", round: 2 },
      { factId: "fact-manquant", round: 4 },
    ],
    notebook: [
      {
        suspectId: "suspect-1",
        secretId: "secret-1",
        factId: "fact-3",
        round: 3,
        text: "Secret découvert : dette",
      },
    ],
    discoveredPois: [
      { id: "poi-1", name: "Tableau", locationId: "hall" },
      { id: "poi-2", name: "Coffre", locationId: "salon" },
    ],
    lockedPois: [{ id: "poi-3", name: "Trappe de cave", locationId: "cuisine" }],
    mobiles: [
      { id: "mobile-1", label: "Héritage" },
      { id: "mobile-2", label: "Jalousie" },
    ],
  });
}

test("buildPhoneSuspectViews expose nom, fonction, alibi déclaré et faits objectifs par suspect", () => {
  const views = buildPhoneSuspectViews(makePhoneState());

  expect(views).toEqual([
    {
      id: "suspect-1",
      name: "Alice",
      role: "Invitée",
      locationId: "hall",
      locationName: "Hall",
      declaredAlibi: [
        { slot: 0, locationName: "Salon" },
        { slot: 1, locationName: "Hall" },
      ],
      objectiveFacts: [
        "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
        "Secret découvert : dette",
      ],
      questionsRemaining: 1,
    },
    {
      id: "suspect-2",
      name: "Bruno",
      role: "Majordome",
      locationId: "salon",
      locationName: "Salon",
      declaredAlibi: [{ slot: 0, locationName: "Cuisine" }],
      objectiveFacts: ["Contradiction : l'alibi déclaré de Bruno ne tient pas au créneau 0."],
      questionsRemaining: 2,
    },
  ]);
});

test("buildPhoneLocationViews expose lieux connus, verrous et POIs découverts par lieu", () => {
  const state = makePhoneState();

  expect(buildPhoneLocationViews(state, "player-1")).toEqual([
    {
      id: "hall",
      name: "Hall",
      isCurrent: true,
      discoveredPois: ["Tableau"],
      lockedPois: [],
    },
    {
      id: "salon",
      name: "Salon",
      isCurrent: false,
      discoveredPois: ["Coffre"],
      lockedPois: [],
    },
    {
      id: "cuisine",
      name: "Cuisine",
      isCurrent: false,
      discoveredPois: [],
      lockedPois: ["Trappe de cave"],
    },
    {
      id: "jardin",
      name: "Jardin",
      isCurrent: false,
      discoveredPois: [],
      lockedPois: [],
    },
  ]);
  expect(
    buildPhoneLocationViews(makePhoneState(), undefined).every((view) => !view.isCurrent),
  ).toBe(true);
});

test("buildPhoneFriseEntries joint le journal et reste en lecture seule", () => {
  expect(buildPhoneFriseEntries(makePhoneState())).toEqual([
    { factId: "fact-1", round: 1, text: "Déplacement vers Salon" },
    {
      factId: "fact-2",
      round: 2,
      text: "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
    },
    { factId: "fact-manquant", round: 4, text: "fact-manquant" },
  ]);
});

test("buildPhoneNotebookEntries ordonne faits publics, annotations et lectures par manche", () => {
  const readings: readonly PrivateReading[] = [
    { id: "reading-1", actorId: "player-1", round: 1, text: "Première lecture." },
    { id: "reading-2", actorId: "player-1", round: 3, text: "Troisième manche." },
  ];

  expect(buildPhoneNotebookEntries(makePhoneState(), readings)).toEqual([
    { id: "fact-1", round: 1, kind: "public", text: "Déplacement vers Salon" },
    { id: "reading-1", round: 1, kind: "private", text: "Première lecture." },
    {
      id: "fact-2",
      round: 2,
      kind: "public",
      text: "Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1.",
    },
    {
      id: "fact-4",
      round: 3,
      kind: "public",
      text: "Contradiction : l'alibi déclaré de Bruno ne tient pas au créneau 0.",
    },
    {
      id: "annotation-fact-3",
      round: 3,
      kind: "annotation",
      text: "Secret découvert : dette",
    },
    { id: "reading-2", round: 3, kind: "private", text: "Troisième manche." },
  ]);
});

test("singleLineText aplatit les retours et espaces pour tenir chaque ligne de liste", () => {
  expect(singleLineText("  Alice\n  cachait   une dette \t")).toBe("Alice cachait une dette");
});

test("formatPhoneSuspectRow tient chaque suspect sur une seule ligne", () => {
  const [first] = buildPhoneSuspectViews(makePhoneState());
  if (first === undefined) {
    throw new Error("un suspect est attendu");
  }
  const row = formatPhoneSuspectRow(first);
  expect(row).toBe(
    "Alice — Invitée — Hall — Alibi déclaré : créneau 0 : Salon ; créneau 1 : Hall — Faits objectifs : Contradiction : l'alibi déclaré de Alice ne tient pas au créneau 1. ; Secret découvert : dette",
  );
  expect(row).not.toContain("\n");
});

test("formatPhoneLocationRow tient chaque lieu sur une seule ligne", () => {
  const views = buildPhoneLocationViews(makePhoneState(), "player-1");
  const current = views.find((view) => view.id === "hall");
  const locked = views.find((view) => view.id === "cuisine");
  if (current === undefined || locked === undefined) {
    throw new Error("les lieux attendus doivent exister");
  }
  expect(formatPhoneLocationRow(current)).toBe("Hall — lieu actuel — POIs découverts : Tableau");
  expect(formatPhoneLocationRow(locked)).toBe("Cuisine — Verrous : Trappe de cave");
});

test("buildPhoneAccusationView expose suspects et mobiles disponibles", () => {
  expect(buildPhoneAccusationView(makePhoneState())).toEqual({
    suspects: [
      { id: "suspect-1", name: "Alice", role: "Invitée" },
      { id: "suspect-2", name: "Bruno", role: "Majordome" },
    ],
    mobiles: [
      { id: "mobile-1", label: "Héritage" },
      { id: "mobile-2", label: "Jalousie" },
    ],
  });
});

test("buildLockAccusationMessage construit lock_accusation avec suspect et mobile", () => {
  expect(buildLockAccusationMessage("suspect-1", "mobile-1")).toEqual({
    type: "lock_accusation",
    suspectId: "suspect-1",
    mobileId: "mobile-1",
  });
});

test("les messages de convocation sont gratuits et typés", () => {
  expect(buildProposeConvocationMessage()).toEqual({ type: "propose_convocation" });
  expect(buildRespondConvocationMessage("accept")).toEqual({
    type: "respond_convocation",
    response: "accept",
  });
  expect(buildRespondConvocationMessage("refuse")).toEqual({
    type: "respond_convocation",
    response: "refuse",
  });
});

test("buildPhoneConvocationView expose l'état d'attente puis l'unanimité", () => {
  const pending = makeInvestigationState({
    convocation: {
      proposerId: "player-1",
      acceptedPlayerIds: ["player-1"],
      unanimous: false,
    },
  });

  expect(buildPhoneConvocationView(pending, "player-1")).toEqual({
    unanimous: false,
    proposerLabel: "Joueur 1",
    acceptedLabels: ["Joueur 1"],
    waitingForLabels: ["Joueur 2"],
    canRespond: false,
  });
  expect(buildPhoneConvocationView(pending, "player-2")).toEqual({
    unanimous: false,
    proposerLabel: "Joueur 1",
    acceptedLabels: ["Joueur 1"],
    waitingForLabels: ["Joueur 2"],
    canRespond: true,
  });
  const pendingView = buildPhoneConvocationView(pending, "player-1");
  if (pendingView === null) {
    throw new Error("vue de convocation attendue");
  }
  expect(formatPhoneConvocationStatus(pendingView)).toBe(
    "Joueur 1 convoque tout le monde — accepté par Joueur 1 — en attente de Joueur 2",
  );

  const unanimous = makeInvestigationState({
    convocation: {
      proposerId: "player-1",
      acceptedPlayerIds: ["player-1", "player-2"],
      unanimous: true,
    },
  });
  const unanimousView = buildPhoneConvocationView(unanimous, "player-2");
  if (unanimousView === null) {
    throw new Error("vue de convocation attendue");
  }
  expect(unanimousView.canRespond).toBe(false);
  expect(formatPhoneConvocationStatus(unanimousView)).toBe("Tout le monde est convoqué.");
  expect(buildPhoneConvocationView(makeInvestigationState(), "player-1")).toBeNull();
  expect(
    buildPhoneConvocationView(makeInvestigationState({ phase: "lobby" }), "player-1"),
  ).toBeNull();
});
