import type { Investigation } from "@enquete/engine";
import type {
  Phase,
  PrivateReading,
  PrivateReadingMessage,
  PublicFact,
  PublicLocation,
  PublicState,
  PublicSuspect,
  PublicTimelineEntry,
  RevealMessage,
  RevealPayload,
  RevealTimelineEntry,
  ServerMessage,
  StateMessage,
  Viewer,
} from "@enquete/protocol";

export interface RoomPrivacyState {
  readonly roomCode: string;
  readonly phase: Phase;
  readonly investigation: Investigation;
  readonly readings: readonly PrivateReading[];
  readonly journal?: readonly PublicFact[];
  readonly timeline?: readonly PublicTimelineEntry[];
}

export function publicStateFor(room: RoomPrivacyState): PublicState {
  const suspects: PublicSuspect[] = room.investigation.suspects.map((suspect) => ({
    id: suspect.id,
    name: suspect.name,
    role: suspect.role,
    declaredAlibi: [...suspect.declaredAlibi],
  }));
  const locations: PublicLocation[] = room.investigation.locations.map((location) => ({
    id: location.id,
    name: location.name,
  }));

  return {
    roomCode: room.roomCode,
    phase: room.phase,
    seed: room.investigation.seed,
    themeId: room.investigation.themeId,
    startLocationId: room.investigation.startLocationId,
    suspects,
    locations,
    journal: [...(room.journal ?? [])],
    timeline: [...(room.timeline ?? [])],
  };
}

export function revealFor(room: RoomPrivacyState): RevealPayload {
  const timeline: RevealTimelineEntry[] = room.investigation.suspects.map((suspect) => ({
    suspectId: suspect.id,
    locations: [...suspect.actualTimeline],
  }));

  return {
    culpritId: room.investigation.culpritId,
    mobileId: room.investigation.mobileId,
    method: room.investigation.method,
    crimeLocationId: room.investigation.crime.locationId,
    timeline,
  };
}

export function filterOutboundMessages(room: RoomPrivacyState, viewer: Viewer): ServerMessage[] {
  const messages: ServerMessage[] = [];
  const stateMessage: StateMessage = { type: "state", state: publicStateFor(room) };
  messages.push(stateMessage);

  if (viewer.role === "player") {
    for (const reading of room.readings) {
      if (reading.actorId === viewer.playerId) {
        const readingMessage: PrivateReadingMessage = {
          type: "private_reading",
          reading: { id: reading.id, actorId: reading.actorId, text: reading.text },
        };
        messages.push(readingMessage);
      }
    }
  }

  if (room.phase === "reveal") {
    const revealMessage: RevealMessage = { type: "reveal", reveal: revealFor(room) };
    messages.push(revealMessage);
  }

  return messages;
}
