export type Phase = "lobby" | "investigation" | "reveal";

export type ErrorCode =
  | "PHASE_CLOSED"
  | "UNKNOWN_THEME"
  | "NO_VALID_INVESTIGATION"
  | "ROOM_NOT_FOUND"
  | "INVALID_HOST_TOKEN"
  | "INVALID_PLAYER_TOKEN"
  | "ROOM_CODE_EXHAUSTED"
  | "INVALID_MESSAGE"
  | "ROOM_FULL"
  | "NOT_HOST"
  | "NOT_ENOUGH_PLAYERS"
  | "NOT_PLAYER"
  | "NO_TURNS_REMAINING"
  | "OUT_OF_CREDITS"
  | "ROLE_CARD_NOT_HELD"
  | "EVIDENCE_UNVERIFIABLE";

export interface ThemeSummary {
  readonly themeId: string;
  readonly title: string;
  readonly subtitle: string;
}

export type Viewer =
  { readonly role: "host" } | { readonly role: "player"; readonly playerId: string };

export const ACTION_FAMILIES = ["Fouille", "Interrogatoire", "Analyse", "Archives"] as const;

export type ActionFamily = (typeof ACTION_FAMILIES)[number];

export interface PublicPoi {
  readonly id: string;
  readonly name: string;
  readonly locationId: string;
}

export interface PublicSuspect {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly declaredAlibi: readonly string[];
  readonly locationId: string;
}

export interface PublicLocation {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export interface PublicPlayer {
  readonly id: string;
  readonly label: string;
  readonly connected: boolean;
  readonly locationId: string;
}

export interface PublicRoleCard {
  readonly family: ActionFamily;
  readonly holderId: string | null;
  readonly creditsRemaining: number;
}

export interface PublicTurns {
  readonly total: number;
  readonly remaining: number;
}

export interface PublicNarration {
  readonly briefing: string;
  readonly intro: string;
  readonly outroSucces: string;
  readonly outroEchec: string;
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
  readonly edges: readonly (readonly [string, string])[];
  readonly players: readonly PublicPlayer[];
  readonly discoveredPois: readonly PublicPoi[];
  readonly roleCards: readonly PublicRoleCard[];
  readonly turns: PublicTurns;
  readonly narration: PublicNarration;
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
  readonly connectedPlayers: number;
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
  readonly message?: string;
}

export interface ThemesMessage {
  readonly type: "themes";
  readonly themes: readonly ThemeSummary[];
}

export interface RoomCreatedMessage {
  readonly type: "room_created";
  readonly roomCode: string;
  readonly hostToken: string;
}

export interface PlayerJoinedMessage {
  readonly type: "player_joined";
  readonly roomCode: string;
  readonly playerId: string;
  readonly playerToken: string;
}

export interface PlayerResumedMessage {
  readonly type: "player_resumed";
  readonly roomCode: string;
  readonly playerId: string;
}

export type ServerMessage =
  | StateMessage
  | SecretRevealedMessage
  | PrivateReadingMessage
  | RevealMessage
  | ErrorMessage
  | ThemesMessage
  | RoomCreatedMessage
  | PlayerJoinedMessage
  | PlayerResumedMessage;

export type SubmittedTurn =
  | {
      readonly kind: "action";
      readonly family: ActionFamily;
      readonly publicText: string;
      readonly privateText: string;
      readonly evidenceId?: string;
    }
  | {
      readonly kind: "move";
      readonly publicText: string;
    };

export interface SubmitMessage {
  readonly type: "submit";
  readonly actionId: string;
  readonly turn: SubmittedTurn;
}

export interface ListThemesMessage {
  readonly type: "list_themes";
}

export interface CreateRoomMessage {
  readonly type: "create_room";
  readonly themeId: string;
  readonly seed?: string;
}

export interface ResumeHostMessage {
  readonly type: "resume_host";
  readonly roomCode: string;
  readonly hostToken: string;
}

export interface JoinRoomMessage {
  readonly type: "join_room";
  readonly roomCode: string;
}

export interface ResumePlayerMessage {
  readonly type: "resume_player";
  readonly roomCode: string;
  readonly playerToken: string;
}

export interface StartGameMessage {
  readonly type: "start_game";
  readonly roomCode: string;
  readonly hostToken: string;
}

export type ClientMessage =
  | SubmitMessage
  | ListThemesMessage
  | CreateRoomMessage
  | ResumeHostMessage
  | JoinRoomMessage
  | ResumePlayerMessage
  | StartGameMessage;
