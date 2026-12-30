import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTheme, themes } from "@enquete/content";
import {
  canonicalSha256,
  GENERATOR_VERSION,
  generateInvestigation,
  NoValidInvestigationError,
} from "@enquete/engine";
import {
  createApp,
  filterOutboundMessages,
  generateHostToken,
  generateRoomCode,
  generateSeed,
  handleClientMessage,
  parseClientMessage,
  parseRawMessage,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  RoomManager,
  secureRandomInt,
} from "../src/index";

const THEME_ID = "mendarium-manoir";
const VALID_SEED = "mendarium-confidentialite";
const TOKEN = "a".repeat(64);

function roomOf(result: ReturnType<RoomManager["createRoom"]>) {
  if (!result.ok) {
    throw new Error(`création refusée : ${result.code} (${result.message})`);
  }
  return result.room;
}

test("un code de partie fait 5 caractères de l'alphabet non ambigu et est généré uniformément", () => {
  expect(ROOM_CODE_LENGTH).toBe(5);
  expect(ROOM_CODE_ALPHABET).toHaveLength(32);
  expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
  expect(ROOM_CODE_ALPHABET).not.toMatch(/[IO01]/);

  const positions: number[] = [];
  const deterministic = generateRoomCode((maxExclusive) => {
    positions.push(maxExclusive);
    return positions.length - 1;
  });
  expect(deterministic).toBe("ABCDE");
  expect(positions).toEqual([32, 32, 32, 32, 32]);

  const codes = new Set<string>();
  for (let index = 0; index < 200; index += 1) {
    const code = generateRoomCode();
    expect(code).toHaveLength(5);
    for (const character of code) {
      expect(ROOM_CODE_ALPHABET).toContain(character);
    }
    codes.add(code);
  }
  expect(codes.size).toBeGreaterThanOrEqual(190);

  for (let index = 0; index < 100; index += 1) {
    const value = secureRandomInt(32);
    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(32);
  }
  expect(() => secureRandomInt(0)).toThrow(RangeError);
});

test("le jeton hôte est long, hexadécimal et non devinable, la seed générée est non vide", () => {
  const first = generateHostToken();
  const second = generateHostToken();
  expect(first).toMatch(/^[0-9a-f]{64}$/);
  expect(second).toMatch(/^[0-9a-f]{64}$/);
  expect(first).not.toBe(second);

  const seed = generateSeed();
  expect(seed).toHaveLength(8);
  for (const character of seed) {
    expect(ROOM_CODE_ALPHABET).toContain(character);
  }
  expect(generateSeed()).not.toBe("");
});

test("créer une partie expose le code, le jeton hôte et l'état public lobby", () => {
  const manager = new RoomManager({
    codeGenerator: () => "abcde",
    hostTokenGenerator: () => TOKEN,
  });
  const room = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));

  expect(room.roomCode).toBe("ABCDE");
  expect(room.phase).toBe("lobby");
  expect(room.hostToken).toBe(TOKEN);
  expect(room.readings).toEqual([]);
  expect(room.journal).toEqual([]);
  expect(room.frise).toEqual([]);
  expect(room.notebook).toEqual([]);

  const expected = generateInvestigation(VALID_SEED, getTheme(THEME_ID));
  expect(room.investigation.seed).toBe(VALID_SEED);
  expect(room.investigation.culpritId).toBe(expected.culpritId);
  expect(room.investigation.mobileId).toBe(expected.mobileId);

  const messages = filterOutboundMessages(room, { role: "host" });
  expect(messages.map((message) => message.type)).toEqual(["state"]);
  const stateMessage = messages[0];
  if (stateMessage?.type !== "state") {
    throw new Error("l'hôte doit recevoir l'état public");
  }
  expect(stateMessage.state.roomCode).toBe("ABCDE");
  expect(stateMessage.state.phase).toBe("lobby");
  expect(stateMessage.state.seed).toBe(VALID_SEED);
  expect(stateMessage.state.themeId).toBe(THEME_ID);
  expect(stateMessage.state.suspects).toHaveLength(4);
  expect(JSON.stringify(messages)).not.toContain(TOKEN);
});

test("une seed absente ou vide est remplacée par une seed générée, jamais une seed explicite", () => {
  let generatedCodes = 0;
  const manager = new RoomManager({
    codeGenerator: () => {
      generatedCodes += 1;
      return `CODE${String(generatedCodes)}`;
    },
    hostTokenGenerator: () => TOKEN,
    seedGenerator: () => VALID_SEED,
  });

  const withoutSeed = roomOf(manager.createRoom({ themeId: THEME_ID }));
  expect(withoutSeed.investigation.seed).toBe(VALID_SEED);

  const emptySeed = roomOf(manager.createRoom({ themeId: THEME_ID, seed: "" }));
  expect(emptySeed.investigation.seed).toBe(VALID_SEED);

  const explicitSeed = roomOf(manager.createRoom({ themeId: THEME_ID, seed: "seed-explicite" }));
  expect(explicitSeed.investigation.seed).toBe("seed-explicite");
});

test("rejouer le même couple thème + seed produit la même enquête et le même coupable", () => {
  let codeCounter = 0;
  const manager = new RoomManager({
    codeGenerator: () => {
      codeCounter += 1;
      return `SAME${String(codeCounter)}`;
    },
    hostTokenGenerator: () => TOKEN,
  });

  const first = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));
  const second = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));

  expect(canonicalSha256(second.investigation)).toBe(canonicalSha256(first.investigation));
  expect(second.investigation.culpritId).toBe(first.investigation.culpritId);
  expect(second.investigation.mobileId).toBe(first.investigation.mobileId);
  expect(second.investigation.seed).toBe(VALID_SEED);
  expect(second.investigation.themeId).toBe(THEME_ID);
  expect(second.investigation.contentVersion).toBe(getTheme(THEME_ID).contentVersion);
  expect(second.investigation.generatorVersion).toBe(GENERATOR_VERSION);
});

test("un thème inconnu renvoie UNKNOWN_THEME avec la liste des thèmes et ne crée aucune room", () => {
  const manager = new RoomManager({
    codeGenerator: () => "AAAAA",
    hostTokenGenerator: () => TOKEN,
  });
  const result = manager.createRoom({ themeId: "theme-inconnu", seed: VALID_SEED });
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("un thème inconnu doit être refusé");
  }
  expect(result.code).toBe("UNKNOWN_THEME");
  expect(result.message).toContain('Thème inconnu : "theme-inconnu"');
  expect(result.message).toContain("mendarium-manoir");
  expect(manager.getRoom("AAAAA")).toBeUndefined();
});

test("une seed sans enquête valide renvoie NO_VALID_INVESTIGATION avec le message exact", () => {
  let generatedSeedCalls = 0;
  let receivedSeed: string | undefined;
  const manager = new RoomManager({
    codeGenerator: () => "AAAAA",
    hostTokenGenerator: () => TOKEN,
    seedGenerator: () => {
      generatedSeedCalls += 1;
      return "autre-seed";
    },
    generate: (seed) => {
      receivedSeed = seed;
      throw new NoValidInvestigationError(seed);
    },
  });
  const result = manager.createRoom({ themeId: THEME_ID, seed: "seed-invalide" });
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("une seed invalide doit être refusée");
  }
  expect(result.code).toBe("NO_VALID_INVESTIGATION");
  expect(result.message).toBe("cette seed ne produit pas d'enquête valide, rechargez");
  expect(receivedSeed).toBe("seed-invalide");
  expect(generatedSeedCalls).toBe(0);
  expect(manager.getRoom("AAAAA")).toBeUndefined();
});

test("un code déjà pris est régénéré jusqu'à un code unique dans l'instance", () => {
  const codes = ["AAAAA", "AAAAA", "BBBBB"];
  let index = 0;
  const manager = new RoomManager({
    codeGenerator: () => {
      const code = codes[index] ?? "CCCCC";
      index += 1;
      return code;
    },
    hostTokenGenerator: () => TOKEN,
  });

  const first = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));
  const second = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));
  expect(first.roomCode).toBe("AAAAA");
  expect(second.roomCode).toBe("BBBBB");
  expect(manager.getRoom("AAAAA")).toBe(first);
  expect(manager.getRoom("BBBBB")).toBe(second);
});

test("après épuisement des tentatives de code, la création échoue en ROOM_CODE_EXHAUSTED", () => {
  const manager = new RoomManager({
    codeGenerator: () => "AAAAA",
    hostTokenGenerator: () => TOKEN,
  });
  roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));
  const result = manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED });
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("un code toujours en collision doit être refusé");
  }
  expect(result.code).toBe("ROOM_CODE_EXHAUSTED");
  expect(manager.getRoom("AAAAA")?.investigation.seed).toBe(VALID_SEED);
});

test("resumeHost accepte le bon jeton, refuse un mauvais jeton ou un code inconnu", () => {
  const manager = new RoomManager({
    codeGenerator: () => "ABCDE",
    hostTokenGenerator: () => TOKEN,
  });
  const room = roomOf(manager.createRoom({ themeId: THEME_ID, seed: VALID_SEED }));

  const resumed = manager.resumeHost({ roomCode: " abcde ", hostToken: TOKEN });
  expect(resumed.ok).toBe(true);
  if (resumed.ok) {
    expect(resumed.room).toBe(room);
  }

  const wrongToken = manager.resumeHost({ roomCode: "ABCDE", hostToken: "b".repeat(64) });
  expect(wrongToken.ok).toBe(false);
  if (!wrongToken.ok) {
    expect(wrongToken.code).toBe("INVALID_HOST_TOKEN");
    expect(wrongToken.message.length).toBeGreaterThan(0);
  }

  const emptyToken = manager.resumeHost({ roomCode: "ABCDE", hostToken: "" });
  expect(emptyToken.ok).toBe(false);
  if (!emptyToken.ok) {
    expect(emptyToken.code).toBe("INVALID_HOST_TOKEN");
  }

  const unknownRoom = manager.resumeHost({ roomCode: "ZZZZZ", hostToken: TOKEN });
  expect(unknownRoom.ok).toBe(false);
  if (!unknownRoom.ok) {
    expect(unknownRoom.code).toBe("ROOM_NOT_FOUND");
    expect(unknownRoom.message).toBe("Partie introuvable — vérifie le code");
  }
});

test("list_themes expose les thèmes disponibles du contenu", () => {
  const manager = new RoomManager();
  const summaries = manager.listThemeSummaries();
  expect(summaries).toHaveLength(themes.length);
  expect(summaries[0]).toEqual({
    themeId: "mendarium-manoir",
    title: "Le dîner du manoir Mendarium",
    subtitle: getTheme(THEME_ID).subtitle,
  });
});

test("le handler répond aux messages list_themes, create_room et resume_host", () => {
  let codeCounter = 0;
  const manager = new RoomManager({
    codeGenerator: () => {
      codeCounter += 1;
      return `ROOM${String(codeCounter)}`;
    },
    hostTokenGenerator: () => TOKEN,
  });

  const themesMessages = handleClientMessage(manager, { type: "list_themes" });
  expect(themesMessages).toHaveLength(1);
  expect(themesMessages[0]?.type).toBe("themes");

  const createdMessages = handleClientMessage(manager, {
    type: "create_room",
    themeId: THEME_ID,
    seed: VALID_SEED,
  });
  expect(createdMessages.map((message) => message.type)).toEqual(["room_created", "state"]);
  const created = createdMessages[0];
  if (created?.type !== "room_created") {
    throw new Error("le créateur doit recevoir room_created");
  }
  expect(created.roomCode).toBe("ROOM1");
  expect(created.hostToken).toBe(TOKEN);
  expect(JSON.stringify(createdMessages[1])).not.toContain(TOKEN);

  const resumedMessages = handleClientMessage(manager, {
    type: "resume_host",
    roomCode: "room1",
    hostToken: TOKEN,
  });
  expect(resumedMessages.map((message) => message.type)).toEqual(["state"]);

  const unknownThemeMessages = handleClientMessage(manager, {
    type: "create_room",
    themeId: "inconnu",
  });
  expect(unknownThemeMessages).toHaveLength(1);
  expect(unknownThemeMessages[0]).toMatchObject({ type: "error", code: "UNKNOWN_THEME" });

  const invalidTokenMessages = handleClientMessage(manager, {
    type: "resume_host",
    roomCode: "ROOM1",
    hostToken: "mauvais",
  });
  expect(invalidTokenMessages).toHaveLength(1);
  expect(invalidTokenMessages[0]).toMatchObject({ type: "error", code: "INVALID_HOST_TOKEN" });

  expect(
    handleClientMessage(manager, {
      type: "submit",
      actionId: "action-1",
      turn: { kind: "move", destinationId: "bibliotheque", publicText: "Le joueur se déplace." },
    }),
  ).toEqual([{ type: "error", code: "NOT_PLAYER", message: "Seul un joueur peut agir." }]);
});

test("parseClientMessage valide strictement les messages et ne lève jamais", () => {
  expect(parseClientMessage({ type: "list_themes" })).toEqual({ type: "list_themes" });
  expect(parseClientMessage({ type: "create_room", themeId: THEME_ID })).toEqual({
    type: "create_room",
    themeId: THEME_ID,
  });
  expect(parseClientMessage({ type: "create_room", themeId: THEME_ID, seed: "s" })).toEqual({
    type: "create_room",
    themeId: THEME_ID,
    seed: "s",
  });
  expect(parseClientMessage({ type: "resume_host", roomCode: "ABCDE", hostToken: TOKEN })).toEqual({
    type: "resume_host",
    roomCode: "ABCDE",
    hostToken: TOKEN,
  });
  expect(
    parseClientMessage({
      type: "submit",
      actionId: "a1",
      turn: {
        kind: "move",
        destinationId: " salon ",
        publicText: "  Déplacement au salon.  ",
      },
    }),
  ).toEqual({
    type: "submit",
    actionId: "a1",
    turn: {
      kind: "move",
      destinationId: "salon",
      publicText: "Déplacement au salon.",
    },
  });
  expect(
    parseClientMessage({
      type: "submit",
      actionId: "a1",
      turn: { kind: "move", destinationId: "cuisine" },
    }),
  ).toEqual({
    type: "submit",
    actionId: "a1",
    turn: { kind: "move", destinationId: "cuisine" },
  });
  expect(
    parseClientMessage({
      type: "submit",
      actionId: "a2",
      turn: {
        kind: "action",
        family: "Fouille",
        target: { type: "poi", poiId: " salone " },
        publicText: "Fouille du bureau.",
        privateText: "Indice privé.",
      },
    }),
  ).toEqual({
    type: "submit",
    actionId: "a2",
    turn: {
      kind: "action",
      family: "Fouille",
      target: { type: "poi", poiId: "salone" },
      publicText: "Fouille du bureau.",
      privateText: "Indice privé.",
    },
  });
  expect(
    parseClientMessage({
      type: "submit",
      actionId: "a3",
      turn: {
        kind: "action",
        family: "Analyse",
        publicText: "Analyse de la preuve.",
        privateText: "Lecture privée.",
        evidenceId: "evidence-1",
      },
    }),
  ).toEqual({
    type: "submit",
    actionId: "a3",
    turn: {
      kind: "action",
      family: "Analyse",
      publicText: "Analyse de la preuve.",
      privateText: "Lecture privée.",
      evidenceId: "evidence-1",
    },
  });

  const invalidInputs: readonly unknown[] = [
    null,
    undefined,
    "list_themes",
    42,
    [],
    {},
    { type: "inconnu" },
    { type: "create_room" },
    { type: "create_room", themeId: 12 },
    { type: "create_room", themeId: THEME_ID, seed: 12 },
    { type: "create_room", themeId: THEME_ID, seed: null },
    { type: "resume_host", roomCode: "ABCDE" },
    { type: "resume_host", roomCode: "ABCDE", hostToken: 3 },
    { type: "submit" },
    { type: "submit", actionId: null },
    { type: "submit", actionId: "a1" },
    { type: "submit", actionId: "a1", turn: null },
    { type: "submit", actionId: "a1", turn: "move" },
    { type: "submit", actionId: "a1", turn: { kind: "inconnu", publicText: "x" } },
    { type: "submit", actionId: "a1", turn: { kind: "move" } },
    { type: "submit", actionId: "a1", turn: { kind: "move", publicText: 12 } },
    { type: "submit", actionId: "a1", turn: { kind: "move", publicText: "   " } },
    { type: "submit", actionId: "a1", turn: { kind: "move", publicText: "a".repeat(241) } },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "move", publicText: "Ligne 1\nLigne 2" },
    },
    { type: "submit", actionId: "a1", turn: { kind: "move", destinationId: 12 } },
    { type: "submit", actionId: "a1", turn: { kind: "move", destinationId: "" } },
    { type: "submit", actionId: "a1", turn: { kind: "move", destinationId: "   " } },
    { type: "submit", actionId: "a1", turn: { kind: "move", destinationId: null } },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "move", destinationId: "salon", publicText: 12 },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "move", destinationId: "salon", publicText: "   " },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: {
        kind: "action",
        family: "Fouille",
        publicText: "x",
        privateText: "a".repeat(241),
      },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "action", family: "Fouille", publicText: "x" },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "action", family: "Inconnue", publicText: "x", privateText: "y" },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "action", family: "Fouille", publicText: " ", privateText: "y" },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: { kind: "action", family: "Fouille", publicText: "x", privateText: "" },
    },
    {
      type: "submit",
      actionId: "a1",
      turn: {
        kind: "action",
        family: "Fouille",
        publicText: "x",
        privateText: "y",
        evidenceId: 3,
      },
    },
  ];
  for (const input of invalidInputs) {
    expect(parseClientMessage(input)).toBeNull();
  }
});

test("parseRawMessage refuse le JSON invalide et l'application Elysia expose /health", async () => {
  expect(parseRawMessage("{pas du json")).toBeNull();
  expect(parseRawMessage(new Uint8Array([1, 2, 3]))).toBeNull();
  expect(parseRawMessage(JSON.stringify({ type: "list_themes" }))).toEqual({
    type: "list_themes",
  });
  expect(parseRawMessage({ type: "list_themes" })).toEqual({ type: "list_themes" });

  const app = createApp();
  const response = await app.handle(new Request("http://localhost/health"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("l'application sert apps/web/dist, le fallback SPA, et signale une dist absente", async () => {
  const distDir = mkdtempSync(join(tmpdir(), "mendarium-web-"));
  try {
    mkdirSync(join(distDir, "assets"));
    writeFileSync(join(distDir, "index.html"), "<!doctype html><title>Mendarium test</title>");
    writeFileSync(join(distDir, "assets", "app.js"), "console.log('ok');");

    const app = createApp({ webDistDir: distDir });

    const healthResponse = await app.handle(new Request("http://localhost/health"));
    expect(healthResponse.status).toBe(200);
    expect(await healthResponse.json()).toEqual({ status: "ok" });

    for (const path of ["/", "/host", "/host?code=ABCDE", "/play"]) {
      const page = await app.handle(new Request(`http://localhost${path}`));
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(await page.text()).toContain("Mendarium test");
    }

    const asset = await app.handle(new Request("http://localhost/assets/app.js"));
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("javascript");
    expect(await asset.text()).toBe("console.log('ok');");

    const missingAsset = await app.handle(new Request("http://localhost/assets/absent.js"));
    expect(missingAsset.status).toBe(404);

    const traversal = await app.handle(new Request("http://localhost/..%2f..%2f..%2fpackage.json"));
    expect(traversal.status).toBe(404);
    expect(await traversal.text()).not.toContain('"name": "enquete"');

    const missingDist = createApp({ webDistDir: join(distDir, "absent") });
    const unavailable = await missingDist.handle(new Request("http://localhost/host"));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).toContain("bun run build");
  } finally {
    rmSync(distDir, { recursive: true, force: true });
  }
});
