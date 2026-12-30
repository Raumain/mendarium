import type {
  ActionFamily,
  ConvocationResponse,
  DropRoleCardMessage,
  JoinRoomMessage,
  LockAccusationMessage,
  PrivateReading,
  ProposeConvocationMessage,
  PublicState,
  PublicTurns,
  PublishReadingMessage,
  QuestionFamily,
  RespondConvocationMessage,
  ResumePlayerMessage,
  SubmitMessage,
  TakeRoleCardMessage,
} from "@enquete/protocol";
import { normalizeRoomCode, type PlayerSession } from "./session";

export function addPrivateReading(
  readings: readonly PrivateReading[],
  reading: PrivateReading,
): readonly PrivateReading[] {
  if (readings.some((existing) => existing.id === reading.id)) {
    return readings;
  }
  return [...readings, reading];
}

export function buildJoinRoomMessage(code: string): JoinRoomMessage {
  return { type: "join_room", roomCode: normalizeRoomCode(code) };
}

export function buildResumePlayerMessage(session: PlayerSession): ResumePlayerMessage {
  return {
    type: "resume_player",
    roomCode: normalizeRoomCode(session.roomCode),
    playerToken: session.playerToken,
  };
}

export function canSubmitJoinCode(code: string, connected: boolean, joining: boolean): boolean {
  return connected && !joining && normalizeRoomCode(code) !== "";
}

export interface PhoneResourcesView {
  readonly turns: PublicTurns;
  readonly credits: readonly {
    readonly family: ActionFamily;
    readonly creditsRemaining: number;
  }[];
}

export interface DestinationView {
  readonly id: string;
  readonly name: string;
}

export function currentPlayerLocation(
  state: PublicState,
  playerId: string | undefined,
): DestinationView | null {
  if (state.phase !== "investigation" || playerId === undefined) {
    return null;
  }
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) {
    return null;
  }
  const location = state.locations.find((candidate) => candidate.id === player.locationId);
  if (location === undefined) {
    return null;
  }
  return { id: location.id, name: location.name };
}

export function adjacentDestinations(
  state: PublicState,
  playerId: string | undefined,
): DestinationView[] {
  if (state.phase !== "investigation" || playerId === undefined) {
    return [];
  }
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) {
    return [];
  }
  const current = player.locationId;
  const neighborIds = new Set<string>();
  for (const [from, to] of state.edges) {
    if (from === to) {
      continue;
    }
    if (from === current) {
      neighborIds.add(to);
    }
    if (to === current) {
      neighborIds.add(from);
    }
  }
  neighborIds.delete(current);
  return state.locations
    .filter((location) => neighborIds.has(location.id))
    .map((location) => ({ id: location.id, name: location.name }));
}

let fallbackSequence = 0;

function fillFallbackBytes(bytes: Uint8Array): void {
  fallbackSequence = (fallbackSequence + 1) % 0xffffffff;
  const timestamp = Date.now();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(0, Math.floor(timestamp / 0x1_0000_0000));
  view.setUint32(4, timestamp >>> 0);
  view.setUint32(8, fallbackSequence);
  view.setUint32(12, fallbackSequence ^ (timestamp >>> 0));
}

export function createRequestId(): string {
  const cryptoApi = typeof crypto === "undefined" ? undefined : crypto;
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoApi !== undefined && typeof cryptoApi.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes);
  } else {
    fillFallbackBytes(bytes);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function buildMoveMessage(
  actionId: string,
  destinationId: string,
  publicText?: string,
): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "move",
      destinationId,
      ...(publicText === undefined ? {} : { publicText }),
    },
  };
}

export function buildPassTurnMessage(actionId: string): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: { kind: "pass" },
  };
}

export type PhoneActionCommand =
  | { readonly kind: "fouille"; readonly poiId: string }
  | { readonly kind: "archives"; readonly poiId: string }
  | { readonly kind: "analyse"; readonly itemId: string }
  | {
      readonly kind: "question";
      readonly suspectId: string;
      readonly question: QuestionFamily;
      readonly aboutSuspectId?: string;
    }
  | { readonly kind: "confrontation"; readonly suspectId: string; readonly evidenceId: string };

export function buildFouilleMessage(actionId: string, poiId: string): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: "Fouille",
      target: { type: "poi", poiId },
    },
  };
}

export function buildArchivesMessage(actionId: string, poiId: string): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: "Archives",
      target: { type: "poi", poiId },
    },
  };
}

export function buildAnalyseMessage(actionId: string, itemId: string): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: "Analyse",
      target: { type: "analysis", itemId },
    },
  };
}

export function buildInterrogationMessage(
  actionId: string,
  suspectId: string,
  question: QuestionFamily,
  aboutSuspectId?: string,
): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: {
        type: "suspect",
        suspectId,
        question,
        ...(aboutSuspectId === undefined ? {} : { aboutSuspectId }),
      },
    },
  };
}

export function buildConfrontationMessage(
  actionId: string,
  suspectId: string,
  evidenceId: string,
): SubmitMessage {
  return {
    type: "submit",
    actionId,
    turn: {
      kind: "action",
      family: "Interrogatoire",
      target: { type: "suspect", suspectId, question: "confronte_a_piece" },
      evidenceId,
    },
  };
}

export function buildActionMessage(actionId: string, action: PhoneActionCommand): SubmitMessage {
  switch (action.kind) {
    case "fouille":
      return buildFouilleMessage(actionId, action.poiId);
    case "archives":
      return buildArchivesMessage(actionId, action.poiId);
    case "analyse":
      return buildAnalyseMessage(actionId, action.itemId);
    case "question":
      return buildInterrogationMessage(
        actionId,
        action.suspectId,
        action.question,
        action.aboutSuspectId,
      );
    case "confrontation":
      return buildConfrontationMessage(actionId, action.suspectId, action.evidenceId);
  }
}

export function buildPhoneResourcesView(state: PublicState): PhoneResourcesView {
  return {
    turns: {
      total: state.turns.total,
      remaining: state.turns.remaining,
    },
    credits: state.roleCards.map((card) => ({
      family: card.family,
      creditsRemaining: card.creditsRemaining,
    })),
  };
}

export interface PhoneRoleCardView {
  readonly family: ActionFamily;
  readonly creditsRemaining: number;
  readonly holderId: string | null;
  readonly holderLabel: string;
  readonly heldByMe: boolean;
}

export function buildPhoneRoleCardViews(
  state: PublicState,
  playerId: string | undefined,
): PhoneRoleCardView[] {
  const labels = new Map(state.players.map((player) => [player.id, player.label]));
  return state.roleCards.map((card) => {
    const holderId = card.holderId;
    const heldByMe = playerId !== undefined && holderId === playerId;
    const holderLabel =
      holderId === null ? "En réserve" : heldByMe ? "Toi" : (labels.get(holderId) ?? holderId);
    return {
      family: card.family,
      creditsRemaining: card.creditsRemaining,
      holderId,
      holderLabel,
      heldByMe,
    };
  });
}

export function buildTakeRoleCardMessage(family: ActionFamily): TakeRoleCardMessage {
  return { type: "take_role_card", family };
}

export function buildDropRoleCardMessage(family: ActionFamily): DropRoleCardMessage {
  return { type: "drop_role_card", family };
}

export function buildPublishReadingMessage(readingId: string): PublishReadingMessage {
  return { type: "publish_reading", readingId };
}

export function buildLockAccusationMessage(
  suspectId: string,
  mobileId: string,
): LockAccusationMessage {
  return { type: "lock_accusation", suspectId, mobileId };
}

export function buildProposeConvocationMessage(): ProposeConvocationMessage {
  return { type: "propose_convocation" };
}

export function buildRespondConvocationMessage(
  response: ConvocationResponse,
): RespondConvocationMessage {
  return { type: "respond_convocation", response };
}

export interface PhoneConvocationView {
  readonly unanimous: boolean;
  readonly proposerLabel: string;
  readonly acceptedLabels: readonly string[];
  readonly waitingForLabels: readonly string[];
  readonly canRespond: boolean;
}

export function buildPhoneConvocationView(
  state: PublicState,
  playerId: string | undefined,
): PhoneConvocationView | null {
  if (state.phase !== "investigation" || state.convocation === null) {
    return null;
  }
  const convocation = state.convocation;
  const labels = new Map(state.players.map((player) => [player.id, player.label]));
  const acceptedIds = new Set(convocation.acceptedPlayerIds);
  return {
    unanimous: convocation.unanimous,
    proposerLabel: labels.get(convocation.proposerId) ?? convocation.proposerId,
    acceptedLabels: convocation.acceptedPlayerIds.map((id) => labels.get(id) ?? id),
    waitingForLabels: state.players
      .filter((player) => !acceptedIds.has(player.id))
      .map((player) => player.label),
    canRespond: playerId !== undefined && !convocation.unanimous && !acceptedIds.has(playerId),
  };
}

export function formatPhoneConvocationStatus(view: PhoneConvocationView): string {
  if (view.unanimous) {
    return "Tout le monde est convoqué.";
  }
  const accepted = view.acceptedLabels.length === 0 ? "personne" : view.acceptedLabels.join(", ");
  const waiting =
    view.waitingForLabels.length === 0 ? "personne" : view.waitingForLabels.join(", ");
  return singleLineText(
    `${view.proposerLabel} convoque tout le monde — accepté par ${accepted} — en attente de ${waiting}`,
  );
}

export function isReadingPublished(state: PublicState, readingId: string): boolean {
  return state.journal.some((fact) => fact.readingId === readingId);
}

interface PhoneAlibiSlot {
  readonly slot: number;
  readonly locationName: string;
}

export interface PhoneSuspectView {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly declaredAlibi: readonly PhoneAlibiSlot[];
  readonly objectiveFacts: readonly string[];
  readonly questionsRemaining: number;
}

export function buildPhoneSuspectViews(state: PublicState): PhoneSuspectView[] {
  const locationNames = new Map(state.locations.map((location) => [location.id, location.name]));
  const annotationsByFactId = new Map(
    state.notebook.map((annotation) => [annotation.factId, annotation]),
  );

  return state.suspects.map((suspect) => {
    const seenFactIds = new Set<string>();
    const objectiveFacts: string[] = [];
    for (const fact of state.journal) {
      if (fact.suspectId !== suspect.id || fact.kind === undefined) {
        continue;
      }
      const annotation = annotationsByFactId.get(fact.id);
      objectiveFacts.push(
        fact.kind === "secret" && annotation !== undefined ? annotation.text : fact.text,
      );
      seenFactIds.add(fact.id);
    }
    for (const annotation of state.notebook) {
      if (annotation.suspectId !== suspect.id || seenFactIds.has(annotation.factId)) {
        continue;
      }
      objectiveFacts.push(annotation.text);
      seenFactIds.add(annotation.factId);
    }
    return {
      id: suspect.id,
      name: suspect.name,
      role: suspect.role,
      locationId: suspect.locationId,
      locationName: locationNames.get(suspect.locationId) ?? suspect.locationId,
      declaredAlibi: suspect.declaredAlibi.map((locationId, slot) => ({
        slot,
        locationName: locationNames.get(locationId) ?? locationId,
      })),
      objectiveFacts,
      questionsRemaining: suspect.questionsRemaining,
    };
  });
}

export function singleLineText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function formatPhoneSuspectRow(suspect: PhoneSuspectView): string {
  const alibi =
    suspect.declaredAlibi.length === 0
      ? "aucun"
      : suspect.declaredAlibi
          .map((slot) => `créneau ${slot.slot} : ${slot.locationName}`)
          .join(" ; ");
  const facts = suspect.objectiveFacts.length === 0 ? "aucun" : suspect.objectiveFacts.join(" ; ");
  return singleLineText(
    `${suspect.name} — ${suspect.role} — ${suspect.locationName} — Alibi déclaré : ${alibi} — Faits objectifs : ${facts}`,
  );
}

export interface PhoneLocationView {
  readonly id: string;
  readonly name: string;
  readonly isCurrent: boolean;
  readonly discoveredPois: readonly string[];
  readonly lockedPois: readonly string[];
}

export function buildPhoneLocationViews(
  state: PublicState,
  playerId: string | undefined,
): PhoneLocationView[] {
  const currentLocationId =
    playerId === undefined
      ? undefined
      : state.players.find((player) => player.id === playerId)?.locationId;
  return state.locations.map((location) => ({
    id: location.id,
    name: location.name,
    isCurrent: location.id === currentLocationId,
    discoveredPois: state.discoveredPois
      .filter((poi) => poi.locationId === location.id)
      .map((poi) => poi.name),
    lockedPois: state.lockedPois
      .filter((poi) => poi.locationId === location.id)
      .map((poi) => poi.name),
  }));
}

export function formatPhoneLocationRow(location: PhoneLocationView): string {
  const parts = [location.name];
  if (location.isCurrent) {
    parts.push("lieu actuel");
  }
  if (location.lockedPois.length > 0) {
    parts.push(`Verrous : ${location.lockedPois.join(", ")}`);
  }
  if (location.discoveredPois.length > 0) {
    parts.push(`POIs découverts : ${location.discoveredPois.join(", ")}`);
  }
  return singleLineText(parts.join(" — "));
}

export interface PhoneFriseEntry {
  readonly factId: string;
  readonly round: number;
  readonly text: string;
}

export function buildPhoneFriseEntries(state: PublicState): PhoneFriseEntry[] {
  const textByFactId = new Map(state.journal.map((fact) => [fact.id, fact.text]));
  return state.frise.map((entry) => ({
    factId: entry.factId,
    round: entry.round,
    text: textByFactId.get(entry.factId) ?? entry.factId,
  }));
}

type PhoneNotebookEntryKind = "public" | "private" | "annotation";

export interface PhoneNotebookEntry {
  readonly id: string;
  readonly round: number;
  readonly kind: PhoneNotebookEntryKind;
  readonly text: string;
}

export function buildPhoneNotebookEntries(
  state: PublicState,
  readings: readonly PrivateReading[],
): PhoneNotebookEntry[] {
  const annotatedFactIds = new Set(state.notebook.map((annotation) => annotation.factId));
  const ordered: { readonly entry: PhoneNotebookEntry; readonly order: number }[] = [];

  state.journal.forEach((fact, index) => {
    if (fact.kind === "secret" && annotatedFactIds.has(fact.id)) {
      return;
    }
    ordered.push({
      entry: { id: fact.id, round: fact.round, kind: "public", text: fact.text },
      order: index,
    });
  });
  state.notebook.forEach((annotation, index) => {
    ordered.push({
      entry: {
        id: `annotation-${annotation.factId}`,
        round: annotation.round,
        kind: "annotation",
        text: annotation.text,
      },
      order: 1000 + index,
    });
  });
  readings.forEach((reading, index) => {
    ordered.push({
      entry: {
        id: reading.id,
        round: reading.round,
        kind: "private",
        text: reading.text,
      },
      order: 2000 + index,
    });
  });

  return ordered
    .sort((first, second) => first.entry.round - second.entry.round || first.order - second.order)
    .map((item) => item.entry);
}

export interface PhoneAccusationView {
  readonly suspects: readonly {
    readonly id: string;
    readonly name: string;
    readonly role: string;
  }[];
  readonly mobiles: readonly { readonly id: string; readonly label: string }[];
}

export function buildPhoneAccusationView(state: PublicState): PhoneAccusationView {
  return {
    suspects: state.suspects.map((suspect) => ({
      id: suspect.id,
      name: suspect.name,
      role: suspect.role,
    })),
    mobiles: state.mobiles.map((mobile) => ({ id: mobile.id, label: mobile.label })),
  };
}

interface PhonePoiActionView {
  readonly id: string;
  readonly name: string;
  readonly locked: boolean;
}

interface PhoneAnalysisActionView {
  readonly itemId: string;
  readonly name: string;
}

interface PhoneConfrontationActionView {
  readonly pieceId: string;
  readonly pieceLabel: string;
}

interface PhoneSuspectActionView {
  readonly id: string;
  readonly name: string;
  readonly questionsRemaining: number;
  readonly otherSuspects: readonly { readonly id: string; readonly name: string }[];
  readonly confrontations: readonly PhoneConfrontationActionView[];
}

export interface PhoneActionContextView {
  readonly canUseFamily: Readonly<Record<ActionFamily, boolean>>;
  readonly pois: readonly PhonePoiActionView[];
  readonly analyses: readonly PhoneAnalysisActionView[];
  readonly suspects: readonly PhoneSuspectActionView[];
}

export function buildPhoneActionContext(
  state: PublicState,
  playerId: string | undefined,
): PhoneActionContextView {
  const canUseFamily: Record<ActionFamily, boolean> = {
    Fouille: false,
    Interrogatoire: false,
    Analyse: false,
    Archives: false,
  };
  const location = currentPlayerLocation(state, playerId);
  if (location === null || playerId === undefined || state.turns.remaining <= 0) {
    return { canUseFamily, pois: [], analyses: [], suspects: [] };
  }
  for (const card of state.roleCards) {
    if (card.holderId === playerId && card.creditsRemaining > 0) {
      canUseFamily[card.family] = true;
    }
  }
  const lockedIds = new Set(state.lockedPois.map((poi) => poi.id));
  const allPois =
    state.pois ??
    Array.from(
      new Map([...state.discoveredPois, ...state.lockedPois].map((poi) => [poi.id, poi])).values(),
    );
  const pois = allPois
    .filter((poi) => poi.locationId === location.id)
    .map((poi) => ({ id: poi.id, name: poi.name, locked: lockedIds.has(poi.id) }));
  const analyses = (state.analysisTargets ?? [])
    .filter((target) => target.locationId === location.id && target.available)
    .map((target) => ({ itemId: target.itemId, name: target.name }));
  const suspects = state.suspects
    .filter((suspect) => suspect.locationId === location.id)
    .map((suspect) => ({
      id: suspect.id,
      name: suspect.name,
      questionsRemaining: suspect.questionsRemaining,
      otherSuspects: state.suspects
        .filter((candidate) => candidate.id !== suspect.id)
        .map((candidate) => ({ id: candidate.id, name: candidate.name })),
      confrontations: (state.confrontations ?? [])
        .filter((confrontation) => confrontation.suspectId === suspect.id)
        .map((confrontation) => ({
          pieceId: confrontation.pieceId,
          pieceLabel: confrontation.pieceLabel,
        })),
    }));
  return { canUseFamily, pois, analyses, suspects };
}
