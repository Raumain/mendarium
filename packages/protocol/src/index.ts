export type Phase = "lobby" | "investigation" | "reveal";

export type ErrorCode = "PHASE_CLOSED";

export type Viewer =
  { readonly role: "host" } | { readonly role: "player"; readonly playerId: string };

export interface PublicSuspect {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly declaredAlibi: readonly string[];
}

export interface PublicLocation {
  readonly id: string;
  readonly name: string;
}

export interface PublicFact {
  readonly id: string;
  readonly round: number;
  readonly text: string;
}

export interface PublicTimelineEntry {
  readonly id: string;
  readonly round: number;
  readonly factId: string;
  readonly text: string;
}

export interface PublicState {
  readonly roomCode: string;
  readonly phase: Phase;
  readonly seed: string;
  readonly themeId: string;
  readonly startLocationId: string;
  readonly suspects: readonly PublicSuspect[];
  readonly locations: readonly PublicLocation[];
  readonly journal: readonly PublicFact[];
  readonly timeline: readonly PublicTimelineEntry[];
}

export interface PrivateReading {
  readonly id: string;
  readonly actorId: string;
  readonly text: string;
}

export interface RevealTimelineEntry {
  readonly suspectId: string;
  readonly locations: readonly string[];
}

export interface RevealPayload {
  readonly culpritId: string;
  readonly mobileId: string;
  readonly method: string;
  readonly crimeLocationId: string;
  readonly timeline: readonly RevealTimelineEntry[];
}

export interface StateMessage {
  readonly type: "state";
  readonly state: PublicState;
}

export interface PrivateReadingMessage {
  readonly type: "private_reading";
  readonly reading: PrivateReading;
}

export interface RevealMessage {
  readonly type: "reveal";
  readonly reveal: RevealPayload;
}

export interface ErrorMessage {
  readonly type: "error";
  readonly code: ErrorCode;
}

export type ServerMessage = StateMessage | PrivateReadingMessage | RevealMessage | ErrorMessage;

export interface SubmitMessage {
  readonly type: "submit";
  readonly actionId: string;
}

export type ClientMessage = SubmitMessage;
