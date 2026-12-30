import type { Investigation } from "@enquete/engine";
import {
  type NotebookAnnotation,
  type Phase,
  type PrivateReading,
  type PrivateReadingMessage,
  type PublicFact,
  type PublicFriseEntry,
  type PublicLocation,
  type PublicState,
  type PublicSuspect,
  type RevealMessage,
  type RevealPayload,
  type RevealTimelineEntry,
  SECRET_REVEALED,
  type SecretRevealedMessage,
  type ServerMessage,
  type StateMessage,
  type Viewer,
} from "@enquete/protocol";

export interface RoomPrivacyState {
  readonly roomCode: string;
  readonly phase: Phase;
  readonly investigation: Investigation;
  readonly readings: readonly PrivateReading[];
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
  readonly connectedPlayers: number;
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
    journal: [...room.journal],
    frise: [...room.frise],
    notebook: [...room.notebook],
    connectedPlayers: room.connectedPlayers,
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

  // Les messages `secret_revealed` sont dérivés du snapshot complet de l'état public :
  // chaque reconnexion les rejoue, les clients dédupliquent par `factId`.
  for (const annotation of room.notebook) {
    const secretMessage: SecretRevealedMessage = {
      type: SECRET_REVEALED,
      suspectId: annotation.suspectId,
      secretId: annotation.secretId,
      factId: annotation.factId,
      annotation: annotation.text,
    };
    messages.push(secretMessage);
  }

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
