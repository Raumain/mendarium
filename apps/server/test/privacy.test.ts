import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import type { Phase, PrivateReading, ServerMessage, Viewer } from "@enquete/protocol";
import { filterOutboundMessages, type RoomPrivacyState } from "../src/privacy/filter";

const investigation = structuredClone(
  generateInvestigation("mendarium-confidentialite", getTheme("mendarium-manoir")),
);
const canarySuspect = investigation.suspects[0];
if (canarySuspect?.secret === undefined) {
  throw new Error("le thème mendarium-manoir doit fournir un suspect avec secret");
}
canarySuspect.secret.revealText = "CANARY-SECRET-REVEAL";
investigation.method = "CANARY-METHOD";

const READINGS: readonly PrivateReading[] = [
  { id: "reading-a", actorId: "player-a", round: 1, text: "CANARY-READING-A-texte" },
  { id: "reading-b", actorId: "player-b", round: 2, text: "CANARY-READING-B-secret" },
];

const HOST: Viewer = { role: "host" };
const PLAYER_A: Viewer = { role: "player", playerId: "player-a" };
const PLAYER_B: Viewer = { role: "player", playerId: "player-b" };

const FORBIDDEN_KEYS = new Set([
  "culpritId",
  "mobileId",
  "method",
  "actualTimeline",
  "secret",
  "isCrime",
  "revealText",
  "crime",
  "evidence",
  "eliminates",
  "requires",
  "secretOf",
  "inMinimalResolutionSet",
  "revealsInnocentSecret",
  "falseLeadText",
  "evidenceId",
  "decoy",
  "reveal",
  "crimeLocationId",
]);

function makeRoom(phase: Phase): RoomPrivacyState {
  return {
    roomCode: "ROOM-CANARY",
    phase,
    investigation,
    readings: READINGS,
    journal: [],
    frise: [],
    notebook: [],
    connectedPlayers: 0,
  };
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, keys);
    }
    return keys;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

function privateReadingsOf(messages: readonly ServerMessage[]) {
  return messages.filter((message) => message.type === "private_reading");
}

test("avant la révélation, aucun payload client ne contient la solution ni la lecture privée d'un autre joueur", () => {
  const room = makeRoom("investigation");
  const cases: readonly { readonly viewer: Viewer; readonly forbidden: readonly string[] }[] = [
    {
      viewer: HOST,
      forbidden: [
        "CANARY-SECRET-REVEAL",
        "CANARY-METHOD",
        "CANARY-READING-A-texte",
        "CANARY-READING-B-secret",
      ],
    },
    {
      viewer: PLAYER_A,
      forbidden: ["CANARY-SECRET-REVEAL", "CANARY-METHOD", "CANARY-READING-B-secret"],
    },
    {
      viewer: PLAYER_B,
      forbidden: ["CANARY-SECRET-REVEAL", "CANARY-METHOD", "CANARY-READING-A-texte"],
    },
  ];

  for (const testCase of cases) {
    const messages = filterOutboundMessages(room, testCase.viewer);
    expect(messages.some((message) => message.type === "reveal")).toBe(false);
    for (const key of collectKeys(messages)) {
      expect(FORBIDDEN_KEYS.has(key)).toBe(false);
    }
    const serialized = JSON.stringify(messages);
    for (const canary of testCase.forbidden) {
      expect(serialized).not.toContain(canary);
    }
  }

  expect(privateReadingsOf(filterOutboundMessages(room, HOST))).toHaveLength(0);
  expect(privateReadingsOf(filterOutboundMessages(room, PLAYER_A))).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-a",
        actorId: "player-a",
        round: 1,
        text: "CANARY-READING-A-texte",
      },
    },
  ]);
  expect(JSON.stringify(filterOutboundMessages(room, PLAYER_A))).not.toContain(
    "CANARY-READING-B-secret",
  );
  expect(privateReadingsOf(filterOutboundMessages(room, PLAYER_B))).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-b",
        actorId: "player-b",
        round: 2,
        text: "CANARY-READING-B-secret",
      },
    },
  ]);
  expect(JSON.stringify(filterOutboundMessages(room, PLAYER_B))).not.toContain(
    "CANARY-READING-A-texte",
  );
});

test("l'écran hôte ne reçoit jamais les lectures privées, même après la révélation", () => {
  const room = makeRoom("reveal");
  const hostMessages = filterOutboundMessages(room, HOST);
  expect(hostMessages.map((message) => message.type)).toEqual(["state", "reveal"]);
  expect(privateReadingsOf(hostMessages)).toHaveLength(0);
  const hostSerialized = JSON.stringify(hostMessages);
  expect(hostSerialized).not.toContain("CANARY-READING-A-texte");
  expect(hostSerialized).not.toContain("CANARY-READING-B-secret");
  expect(hostSerialized).not.toContain("CANARY-SECRET-REVEAL");

  const revealMessage = hostMessages.find((message) => message.type === "reveal");
  if (revealMessage?.type !== "reveal") {
    throw new Error("l'hôte doit recevoir la révélation");
  }
  expect(revealMessage.reveal.culpritId).toBe(investigation.culpritId);
  expect(revealMessage.reveal.mobileId).toBe(investigation.mobileId);
  expect(revealMessage.reveal.timeline).toHaveLength(investigation.suspects.length);

  const playerAMessages = filterOutboundMessages(room, PLAYER_A);
  expect(playerAMessages.map((message) => message.type)).toEqual([
    "state",
    "private_reading",
    "reveal",
  ]);
  expect(privateReadingsOf(playerAMessages)).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-a",
        actorId: "player-a",
        round: 1,
        text: "CANARY-READING-A-texte",
      },
    },
  ]);

  const playerBMessages = filterOutboundMessages(room, PLAYER_B);
  expect(playerBMessages.map((message) => message.type)).toEqual([
    "state",
    "private_reading",
    "reveal",
  ]);
  expect(privateReadingsOf(playerBMessages)).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-b",
        actorId: "player-b",
        round: 2,
        text: "CANARY-READING-B-secret",
      },
    },
  ]);
});

test("après la révélation, un joueur ne reçoit toujours que ses propres lectures", () => {
  const room = makeRoom("reveal");
  const messages = filterOutboundMessages(room, PLAYER_A);
  const privateReadings = privateReadingsOf(messages);
  expect(privateReadings).toHaveLength(1);
  expect(privateReadings).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-a",
        actorId: "player-a",
        round: 1,
        text: "CANARY-READING-A-texte",
      },
    },
  ]);
  expect(JSON.stringify(messages)).not.toContain("CANARY-READING-B-secret");
});

test("avant la révélation, les lectures privées ne partent qu'à leur acteur", () => {
  const room = makeRoom("investigation");
  expect(privateReadingsOf(filterOutboundMessages(room, HOST))).toHaveLength(0);
  expect(privateReadingsOf(filterOutboundMessages(room, PLAYER_A))).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-a",
        actorId: "player-a",
        round: 1,
        text: "CANARY-READING-A-texte",
      },
    },
  ]);
  expect(privateReadingsOf(filterOutboundMessages(room, PLAYER_B))).toEqual([
    {
      type: "private_reading",
      reading: {
        id: "reading-b",
        actorId: "player-b",
        round: 2,
        text: "CANARY-READING-B-secret",
      },
    },
  ]);
  for (const viewer of [HOST, PLAYER_A, PLAYER_B]) {
    const messages = filterOutboundMessages(room, viewer);
    expect(messages.some((message) => message.type === "reveal")).toBe(false);
  }
});
