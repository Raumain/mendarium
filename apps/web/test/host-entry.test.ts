import { expect, test } from "bun:test";
import type { ThemeSummary } from "@enquete/protocol";
import {
  buildCreateRoomMessage,
  errorText,
  isReplayUrl,
  resolveRequestedTheme,
} from "../src/new-game";
import {
  buildResumeHostMessage,
  clearHostSession,
  loadHostSession,
  resolveHostEntry,
  type Storage,
  saveHostSession,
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

test("l'URL hôte sans code affiche nouvelle partie sans reprise si aucune session n'existe", () => {
  const storage = new MemoryStorage();
  expect(resolveHostEntry({ storage })).toEqual({ mode: "new-game", resume: null });
  expect(resolveHostEntry({ urlCode: "   ", storage })).toEqual({
    mode: "new-game",
    resume: null,
  });
});

test("l'URL hôte sans code propose la reprise quand un jeton de session hôte existe", () => {
  const storage = new MemoryStorage();
  saveHostSession(storage, { roomCode: "abcde", hostToken: "token-1" });
  expect(resolveHostEntry({ storage })).toEqual({
    mode: "new-game",
    resume: { roomCode: "ABCDE" },
  });
});

test("un code dans l'URL ouvre la room, normalisé en majuscules", () => {
  const storage = new MemoryStorage();
  saveHostSession(storage, { roomCode: "AAAAA", hostToken: "token-1" });
  expect(resolveHostEntry({ urlCode: "  bbbbb ", storage })).toEqual({
    mode: "room",
    roomCode: "BBBBB",
  });
});

test("la session hôte se sauvegarde, se recharge et s'efface ; une session incomplète est ignorée", () => {
  const storage = new MemoryStorage();
  expect(loadHostSession(storage)).toBeNull();

  saveHostSession(storage, { roomCode: "abcde", hostToken: "jeton" });
  expect(storage.getItem("enquete.hostRoomCode")).toBe("ABCDE");
  expect(storage.getItem("enquete.hostToken")).toBe("jeton");
  expect(loadHostSession(storage)).toEqual({ roomCode: "ABCDE", hostToken: "jeton" });

  storage.setItem("enquete.hostToken", "");
  expect(loadHostSession(storage)).toBeNull();

  saveHostSession(storage, { roomCode: "abcde", hostToken: "jeton" });
  clearHostSession(storage);
  expect(storage.getItem("enquete.hostRoomCode")).toBeNull();
  expect(storage.getItem("enquete.hostToken")).toBeNull();
  expect(loadHostSession(storage)).toBeNull();
});

test("buildResumeHostMessage rejoint la salle par le code normalisé avec le jeton hôte", () => {
  expect(buildResumeHostMessage({ roomCode: " abcde ", hostToken: "jeton-hote" })).toEqual({
    type: "resume_host",
    roomCode: "ABCDE",
    hostToken: "jeton-hote",
  });
});

test("buildCreateRoomMessage omet une seed vide ou blanche et transmet une seed non vide", () => {
  const withoutSeed = buildCreateRoomMessage("mendarium-manoir", "");
  expect(withoutSeed).toEqual({ type: "create_room", themeId: "mendarium-manoir" });
  expect("seed" in withoutSeed).toBe(false);

  const whitespaceSeed = buildCreateRoomMessage("mendarium-manoir", "   ");
  expect(whitespaceSeed).toEqual({ type: "create_room", themeId: "mendarium-manoir" });
  expect("seed" in whitespaceSeed).toBe(false);

  expect(buildCreateRoomMessage("mendarium-manoir", "  ma-seed  ")).toEqual({
    type: "create_room",
    themeId: "mendarium-manoir",
    seed: "ma-seed",
  });
});

test("errorText privilégie le message serveur et retombe sur un texte français par code", () => {
  expect(errorText("ROOM_NOT_FOUND", "Message serveur")).toBe("Message serveur");
  expect(errorText("ROOM_NOT_FOUND")).toBe("Partie introuvable — vérifie le code");
  expect(errorText("NO_VALID_INVESTIGATION", "")).toBe(
    "cette seed ne produit pas d'enquête valide, rechargez",
  );
});

test("resolveRequestedTheme sélectionne un thème connu et signale explicitement un thème inconnu", () => {
  const themes: readonly ThemeSummary[] = [
    { themeId: "mendarium-manoir", title: "Le dîner du manoir Mendarium", subtitle: "Manoir" },
    { themeId: "autre-theme", title: "Autre thème", subtitle: "Autre" },
  ];
  expect(resolveRequestedTheme(undefined, themes)).toEqual({ kind: "default" });
  expect(resolveRequestedTheme("   ", themes)).toEqual({ kind: "default" });
  expect(resolveRequestedTheme("mendarium-manoir", themes)).toEqual({
    kind: "known",
    themeId: "mendarium-manoir",
  });
  const unknown = resolveRequestedTheme("theme-inconnu", themes);
  expect(unknown.kind).toBe("unknown");
  if (unknown.kind === "unknown") {
    expect(unknown.message).toBe(
      'Thème inconnu : "theme-inconnu". Thèmes disponibles : mendarium-manoir, autre-theme',
    );
  }
});

test("isReplayUrl exige un thème et une seed non vides", () => {
  expect(isReplayUrl("mendarium-manoir", "ma-seed")).toBe(true);
  expect(isReplayUrl(undefined, "ma-seed")).toBe(false);
  expect(isReplayUrl("mendarium-manoir", undefined)).toBe(false);
  expect(isReplayUrl("", "ma-seed")).toBe(false);
  expect(isReplayUrl("mendarium-manoir", "   ")).toBe(false);
});
