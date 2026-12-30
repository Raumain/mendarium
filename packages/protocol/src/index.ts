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

export type PublicFactKind = "contradiction" | "secret";

export interface PublicFact {
  readonly id: string;
  readonly round: number;
  readonly text: string;
  readonly kind?: PublicFactKind;
}

export interface NotebookAnnotation {
  readonly suspectId: string;
  readonly secretId: string;
  readonly factId: string;
  readonly round: number;
  readonly text: string;
}

export interface PublicFriseEntry {
  readonly factId: string;
  readonly round: number;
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
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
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

export const SECRET_REVEALED = "secret_revealed" as const;

/**
 * Message dérivé du snapshot complet de l'état public : à chaque connexion ou reconnexion,
 * le serveur rejoue les annotations du carnet sous forme de messages `secret_revealed`.
 * Les clients doivent dédupliquer par `factId`.
 */
export interface SecretRevealedMessage {
  readonly type: typeof SECRET_REVEALED;
  readonly suspectId: string;
  readonly secretId: string;
  readonly factId: string;
  readonly annotation: string;
}

export interface RevealMessage {
  readonly type: "reveal";
  readonly reveal: RevealPayload;
}

export interface ErrorMessage {
  readonly type: "error";
  readonly code: ErrorCode;
}

export type ServerMessage =
  StateMessage | SecretRevealedMessage | PrivateReadingMessage | RevealMessage | ErrorMessage;

export interface SubmitMessage {
  readonly type: "submit";
  readonly actionId: string;
}

export type ClientMessage = SubmitMessage;
