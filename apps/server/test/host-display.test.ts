import { describe, expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import type { PublicState, ServerMessage } from "@enquete/protocol";
import {
  filterOutboundMessages,
  publicStateFor,
  type RoomPrivacyState,
} from "../src/privacy/filter";
import { listThemeSummaries, RoomManager } from "../src/rooms/manager";

const SEED = "mendarium-confidentialite";

function firstThemeId(): string {
  const theme = listThemeSummaries()[0];
  if (theme === undefined) {
    throw new Error("Aucun thème disponible");
  }
  return theme.themeId;
}

function stateOf(messages: readonly ServerMessage[]): PublicState {
  const message = messages.find((entry) => entry.type === "state");
  if (message === undefined || message.type !== "state") {
    throw new Error("État public absent des messages hôte");
  }
  return message.state;
}

function buildRoomWithPlayers() {
  const manager = new RoomManager();
  const themeId = firstThemeId();
  const created = manager.createRoom({ themeId, seed: SEED });
  if (!created.ok) {
    throw new Error(created.message);
  }
  const first = manager.joinRoom({ roomCode: created.room.roomCode });
  if (!first.ok) {
    throw new Error(first.message);
  }
  const second = manager.joinRoom({ roomCode: created.room.roomCode });
  if (!second.ok) {
    throw new Error(second.message);
  }
  return { themeId, room: second.room };
}

describe("état public de l'écran hôte", () => {
  test("expose carte, joueurs, rôles, manches, narration et seed", () => {
    const { themeId, room } = buildRoomWithPlayers();
    const investigation = room.investigation;
    const pack = getTheme(themeId);
    const messages = filterOutboundMessages(room, { role: "host" });
    const state = stateOf(messages);

    expect(state.seed).toBe(SEED);
    expect(state.locations).toHaveLength(6);
    expect(state.locations.every((location) => location.description.length > 0)).toBe(true);
    expect(state.edges.map(([from, to]) => [from, to])).toEqual(
      investigation.edges.map(([from, to]) => [from, to]),
    );

    expect(state.suspects).toHaveLength(4);
    const suspectById = new Map(investigation.suspects.map((suspect) => [suspect.id, suspect]));
    for (const suspect of state.suspects) {
      const original = suspectById.get(suspect.id);
      expect(original).toBeDefined();
      if (original === undefined) {
        throw new Error(`Suspect inconnu : ${suspect.id}`);
      }
      expect(suspect.locationId).toBe(original.initialLocationId);
    }

    expect(state.players).toEqual([
      {
        id: "player-1",
        label: "Joueur 1",
        connected: true,
        locationId: investigation.startLocationId,
      },
      {
        id: "player-2",
        label: "Joueur 2",
        connected: true,
        locationId: investigation.startLocationId,
      },
    ]);

    expect(state.roleCards).toEqual([
      { family: "Fouille", holderId: null, creditsRemaining: 4 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 5 },
      { family: "Analyse", holderId: null, creditsRemaining: 3 },
      { family: "Archives", holderId: null, creditsRemaining: 3 },
    ]);
    expect(state.turns).toEqual({ total: 20, remaining: 20 });
    expect(state.discoveredPois).toEqual([]);

    expect(state.narration.briefing).toBe(pack.narration.briefing);
    expect(state.narration.intro).toBe(pack.narration.intro);
    expect(state.narration.outroSucces).toBe(pack.narration.outro_succes);
    expect(state.narration.outroEchec).toBe(pack.narration.outro_echec);
    expect(state.narration.briefing.length).toBeGreaterThan(0);
    expect(state.narration.intro.length).toBeGreaterThan(0);

    const serialized = JSON.stringify(messages);
    for (const player of room.players) {
      expect(serialized.includes(player.playerToken)).toBe(false);
    }
  });

  test("ne transmet jamais de lecture privée ni son texte à l'hôte", () => {
    const { room } = buildRoomWithPlayers();
    const canary = "LECTURE-PRIVEE-CANARI";
    const roomWithReading: RoomPrivacyState = {
      ...room,
      readings: [{ id: "reading-1", actorId: "player-1", round: 1, text: canary }],
    };

    const hostMessages = filterOutboundMessages(roomWithReading, { role: "host" });

    expect(hostMessages.some((message) => message.type === "private_reading")).toBe(false);
    expect(JSON.stringify(hostMessages).includes(canary)).toBe(false);
  });

  test("reflète les champs optionnels de la room dans l'état public", () => {
    const { room } = buildRoomWithPlayers();
    const investigation = room.investigation;
    const firstPoiEntry = investigation.locations
      .flatMap((location) => location.pois.map((poi) => ({ locationId: location.id, poi })))
      .at(0);
    if (firstPoiEntry === undefined) {
      throw new Error("L'investigation ne contient aucun point d'intérêt");
    }

    const extendedRoom: RoomPrivacyState = {
      ...room,
      discoveredPoiIds: [firstPoiEntry.poi.id],
      roleCardHolders: {
        Fouille: "player-1",
        Interrogatoire: null,
        Analyse: "player-2",
        Archives: null,
      },
      creditsRemaining: {
        Fouille: 1,
        Interrogatoire: 2,
        Analyse: 3,
        Archives: 4,
      },
      turnsRemaining: 7,
    };

    const state = publicStateFor(extendedRoom);

    expect(state.discoveredPois).toEqual([
      {
        id: firstPoiEntry.poi.id,
        name: firstPoiEntry.poi.name,
        locationId: firstPoiEntry.locationId,
      },
    ]);
    expect(state.roleCards).toEqual([
      { family: "Fouille", holderId: "player-1", creditsRemaining: 1 },
      { family: "Interrogatoire", holderId: null, creditsRemaining: 2 },
      { family: "Analyse", holderId: "player-2", creditsRemaining: 3 },
      { family: "Archives", holderId: null, creditsRemaining: 4 },
    ]);
    expect(state.turns).toEqual({ total: 20, remaining: 7 });
  });
});
