import { getTheme } from "@enquete/content";
import type { Investigation } from "@enquete/engine";
import {
  ACTION_FAMILIES,
  type ActionFamily,
  type NotebookAnnotation,
  type Phase,
  type PrivateReading,
  type PrivateReadingMessage,
  type PublicConvocation,
  type PublicFact,
  type PublicFriseEntry,
  type PublicLocation,
  type PublicNarration,
  type PublicPlayer,
  type PublicPoi,
  type PublicRoleCard,
  type PublicState,
  type PublicSuspect,
  type PublicTurns,
  type RevealAccusation,
  type RevealDecisiveEvidence,
  type RevealMessage,
  type RevealPayload,
  type RevealPlayerPath,
  type RevealTimelineEntry,
  SECRET_REVEALED,
  type SecretRevealedMessage,
  type ServerMessage,
  type StateMessage,
  type Viewer,
} from "@enquete/protocol";
import { isResolutionResolved } from "../machine/round-resolution";

export interface RoomPlayerView {
  readonly playerId: string;
  readonly connected: boolean;
  readonly locationId?: string;
}

export interface RoomPrivacyState {
  readonly roomCode: string;
  readonly phase: Phase;
  readonly investigation: Investigation;
  readonly readings: readonly PrivateReading[];
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
  readonly connectedPlayers: number;
  readonly players?: readonly RoomPlayerView[];
  readonly discoveredPoiIds?: readonly string[];
  readonly roleCardHolders?: Readonly<Record<ActionFamily, string | null>>;
  readonly creditsRemaining?: Readonly<Record<ActionFamily, number>>;
  readonly turnsRemaining?: number;
  readonly questionsBySuspect?: Readonly<Record<string, number>>;
  readonly convocation?: PublicConvocation | null;
  readonly locks?: Readonly<
    Record<string, { readonly suspectId: string; readonly mobileId: string }>
  >;
  readonly accusations?: readonly RevealAccusation[];
  /** Chemin parcouru par l'avatar de chaque joueur, du lieu de départ jusqu'à sa position. */
  readonly playerPaths?: Readonly<Record<string, readonly string[]>>;
}

export function publicStateFor(room: RoomPrivacyState): PublicState {
  const { investigation } = room;
  const pack = getTheme(investigation.themeId);
  const descriptions = new Map(pack.locations.map((entry) => [entry.id, entry.description]));

  const suspects: PublicSuspect[] = investigation.suspects.map((suspect) => ({
    id: suspect.id,
    name: suspect.name,
    role: suspect.role,
    declaredAlibi: [...suspect.declaredAlibi],
    locationId: suspect.initialLocationId,
    questionsRemaining: Math.max(
      0,
      investigation.budget.questionsPerSuspect - (room.questionsBySuspect?.[suspect.id] ?? 0),
    ),
  }));
  const locations: PublicLocation[] = investigation.locations.map((location) => ({
    id: location.id,
    name: location.name,
    description: descriptions.get(location.id) ?? "",
  }));
  const edges: readonly (readonly [string, string])[] = investigation.edges.map(
    ([from, to]) => [from, to] as const,
  );
  const players: PublicPlayer[] = (room.players ?? []).map((player, index) => ({
    id: player.playerId,
    label: `Joueur ${index + 1}`,
    connected: player.connected,
    locationId: player.locationId ?? investigation.startLocationId,
  }));
  const discoveredIds = new Set(room.discoveredPoiIds ?? []);
  const discoveredPois: PublicPoi[] = [];
  const lockedPois: PublicPoi[] = [];
  for (const location of investigation.locations) {
    for (const poi of location.pois) {
      if (discoveredIds.has(poi.id)) {
        discoveredPois.push({ id: poi.id, name: poi.name, locationId: location.id });
        continue;
      }
      const evidence = investigation.evidence.find(
        (candidate) =>
          candidate.action.target.type === "poi" && candidate.action.target.poiId === poi.id,
      );
      if (evidence !== undefined && evidence.requires.length > 0) {
        lockedPois.push({ id: poi.id, name: poi.name, locationId: location.id });
      }
    }
  }
  const holders = room.roleCardHolders;
  const credits = room.creditsRemaining ?? investigation.budget.credits;
  const roleCards: PublicRoleCard[] = ACTION_FAMILIES.map((family) => ({
    family,
    holderId: holders?.[family] ?? null,
    creditsRemaining: credits[family],
  }));
  const turns: PublicTurns = {
    total: investigation.budget.totalTurns,
    remaining: room.turnsRemaining ?? investigation.budget.totalTurns,
  };
  const narration: PublicNarration = {
    briefing: pack.narration.briefing,
    intro: pack.narration.intro,
    outroSucces: pack.narration.outro_succes,
    outroEchec: pack.narration.outro_echec,
  };

  return {
    roomCode: room.roomCode,
    phase: room.phase,
    seed: investigation.seed,
    themeId: investigation.themeId,
    startLocationId: investigation.startLocationId,
    suspects,
    locations,
    edges,
    players,
    discoveredPois,
    lockedPois,
    mobiles: investigation.mobiles.map((mobile) => ({ id: mobile.id, label: mobile.label })),
    roleCards,
    turns,
    narration,
    journal: [...room.journal],
    frise: [...room.frise],
    notebook: [...room.notebook],
    connectedPlayers: room.connectedPlayers,
    convocation: room.convocation ?? null,
  };
}

export function revealFor(room: RoomPrivacyState): RevealPayload {
  const timeline: RevealTimelineEntry[] = room.investigation.suspects.map((suspect) => ({
    suspectId: suspect.id,
    locations: [...suspect.actualTimeline],
  }));
  const decisiveEvidence: RevealDecisiveEvidence[] = room.investigation.evidence
    .filter(
      (evidence) =>
        evidence.eliminates.suspects.length > 0 || evidence.eliminates.mobiles.length > 0,
    )
    .map((evidence) => ({
      id: evidence.id,
      role: evidence.role,
      suspectId: evidence.subjectSuspectId,
      text: evidence.text,
    }));
  const playerPaths: RevealPlayerPath[] = (room.players ?? []).map((player) => ({
    playerId: player.playerId,
    locations: [...(room.playerPaths?.[player.playerId] ?? [room.investigation.startLocationId])],
  }));

  const accusations = room.accusations ?? [];
  const totalTurns = room.investigation.budget.totalTurns;
  return {
    culpritId: room.investigation.culpritId,
    mobileId: room.investigation.mobileId,
    method: room.investigation.method,
    crimeLocationId: room.investigation.crime.locationId,
    timeline,
    decisiveEvidence,
    playerPaths,
    accusations,
    resolved: isResolutionResolved(room.investigation, accusations),
    turnsRemaining: room.turnsRemaining ?? totalTurns,
    totalTurns,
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
          reading: {
            id: reading.id,
            actorId: reading.actorId,
            round: reading.round,
            text: reading.text,
          },
        };
        messages.push(readingMessage);
      }
    }
    const lock = room.locks?.[viewer.playerId];
    if (lock !== undefined) {
      messages.push({
        type: "accusation_locked",
        suspectId: lock.suspectId,
        mobileId: lock.mobileId,
      });
    }
  }

  if (room.phase === "reveal") {
    const revealMessage: RevealMessage = { type: "reveal", reveal: revealFor(room) };
    messages.push(revealMessage);
  }

  return messages;
}
