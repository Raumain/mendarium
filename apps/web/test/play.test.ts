import { expect, test } from "bun:test";
import { ERROR_MESSAGES, type PrivateReading, type PublicState } from "@enquete/protocol";
import { errorText } from "../src/new-game";
import {
  addPrivateReading,
  buildJoinRoomMessage,
  buildPhoneResourcesView,
  buildResumePlayerMessage,
  canSubmitJoinCode,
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
