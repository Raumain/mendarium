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
  | "EVIDENCE_UNVERIFIABLE"
  | "NOT_ADJACENT"
  | "UNKNOWN_TARGET"
  | "TARGET_NOT_HERE"
  | "TARGET_LOCKED"
  | "WRONG_ACTION_FAMILY"
  | "SUSPECT_PATIENCE_EXHAUSTED"
  | "READING_NOT_FOUND"
  | "NO_CONVOCATION"
  | "ACCUSATION_ALREADY_LOCKED";

export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  PHASE_CLOSED: "Cette phase n'accepte pas cette action.",
  UNKNOWN_THEME: "Thème inconnu.",
  NO_VALID_INVESTIGATION: "cette seed ne produit pas d'enquête valide, rechargez",
  ROOM_NOT_FOUND: "Partie introuvable — vérifie le code",
  INVALID_HOST_TOKEN: "Jeton de session hôte invalide",
  INVALID_PLAYER_TOKEN: "Jeton de session joueur invalide",
  ROOM_CODE_EXHAUSTED: "Impossible de générer un code de partie unique, réessayez",
  INVALID_MESSAGE: "Message invalide",
  ROOM_FULL: "La partie est complète (4 joueurs maximum).",
  NOT_HOST: "Seul l'hôte peut lancer l'enquête.",
  NOT_ENOUGH_PLAYERS: "Il faut au moins 2 joueurs connectés pour lancer l'enquête.",
  NOT_PLAYER: "Seul un joueur peut agir.",
  NO_TURNS_REMAINING: "Plus aucune manche disponible.",
  OUT_OF_CREDITS: "Plus aucun crédit disponible pour ce rôle.",
  ROLE_CARD_NOT_HELD: "La carte de rôle correspondante n'est pas détenue.",
  EVIDENCE_UNVERIFIABLE: "La preuve liée à cette action est invérifiable.",
  NOT_ADJACENT: "Ce lieu n'est pas adjacent à votre position.",
  UNKNOWN_TARGET: "Cette cible est inconnue.",
  TARGET_NOT_HERE: "Cette cible n'est pas dans le lieu de votre avatar.",
  TARGET_LOCKED: "Cette cible est verrouillée par une pièce que vous ne détenez pas.",
  WRONG_ACTION_FAMILY:
    "Cette action ne correspond pas à la famille de rôle requise pour cette cible.",
  SUSPECT_PATIENCE_EXHAUSTED: "Ce suspect n'accepte plus de questions.",
  READING_NOT_FOUND: "Cette lecture privée n'est pas dans votre dossier.",
  NO_CONVOCATION: "Aucune convocation n'est en cours.",
  ACCUSATION_ALREADY_LOCKED: "Votre accusation est déjà verrouillée.",
};

export interface ThemeSummary {
  readonly themeId: string;
  readonly title: string;
  readonly subtitle: string;
}

export type Viewer =
  { readonly role: "host" } | { readonly role: "player"; readonly playerId: string };

export const ACTION_FAMILIES = ["Fouille", "Interrogatoire", "Analyse", "Archives"] as const;

export type ActionFamily = (typeof ACTION_FAMILIES)[number];

export const QUESTION_FAMILIES = [
  "ou_etiez_vous",
  "qui_avez_vous_vu",
  "parlez_moi_de_x",
  "confronte_a_piece",
] as const;

export type QuestionFamily = (typeof QUESTION_FAMILIES)[number];

export interface PublicPoi {
  readonly id: string;
  readonly name: string;
  readonly locationId: string;
}

export interface PublicAnalysisTarget {
  readonly itemId: string;
  readonly name: string;
  readonly locationId: string;
  /** Vrai quand le joueur courant détient les pièces requises pour analyser l'objet. */
  readonly available: boolean;
}

export interface PublicConfrontationTarget {
  readonly suspectId: string;
  readonly pieceId: string;
  readonly pieceLabel: string;
}

export interface PublicSuspect {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly declaredAlibi: readonly string[];
  readonly locationId: string;
  readonly questionsRemaining: number;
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
  /** Suspect concerné par un fait objectif (contradiction ou secret découvert). */
  readonly suspectId?: string;
  /** Renseigné quand le fait provient d'une lecture privée versée au dossier public. */
  readonly readingId?: string;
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

export interface PublicMobile {
  readonly id: string;
  readonly label: string;
}

export const ACCUSATION_COUNTDOWN_SECONDS = 60;

export interface AccusationCountdown {
  readonly endsAt: number;
  readonly durationSeconds: number;
}

export interface PublicConvocation {
  readonly proposerId: string;
  readonly acceptedPlayerIds: readonly string[];
  readonly unanimous: boolean;
}

export type ConvocationResponse = "accept" | "refuse";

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
  /** Tous les points d'intérêt des lieux, pour les actions contextuelles du téléphone. */
  readonly pois?: readonly PublicPoi[];
  readonly discoveredPois: readonly PublicPoi[];
  readonly lockedPois: readonly PublicPoi[];
  /** Objets analysables du lieu, avec disponibilité pour le joueur courant. */
  readonly analysisTargets?: readonly PublicAnalysisTarget[];
  /** Confrontations débloquées par les pièces détenues par le joueur courant. */
  readonly confrontations?: readonly PublicConfrontationTarget[];
  readonly mobiles: readonly PublicMobile[];
  readonly roleCards: readonly PublicRoleCard[];
  readonly turns: PublicTurns;
  readonly narration: PublicNarration;
  readonly journal: readonly PublicFact[];
  readonly frise: readonly PublicFriseEntry[];
  readonly notebook: readonly NotebookAnnotation[];
  readonly connectedPlayers: number;
  readonly convocation: PublicConvocation | null;
  readonly accusationCountdown: AccusationCountdown | null;
}

export interface PrivateReading {
  readonly id: string;
  readonly actorId: string;
  readonly round: number;
  readonly text: string;
}

export interface RevealTimelineEntry {
  readonly suspectId: string;
  readonly locations: readonly string[];
}

export type RevealEvidenceRole =
  "key" | "raw_object" | "analysis" | "contradiction" | "secret_proof" | "mobile_proof";

export interface RevealDecisiveEvidence {
  readonly id: string;
  readonly role: RevealEvidenceRole;
  readonly suspectId: string;
  readonly text: string;
}

export interface RevealPlayerPath {
  readonly playerId: string;
  readonly locations: readonly string[];
}

export type RevealAccusation =
  | {
      readonly playerId: string;
      readonly status: "locked";
      readonly suspectId: string;
      readonly mobileId: string;
    }
  | {
      readonly playerId: string;
      readonly status: "abstention";
    };

export interface RevealPayload {
  readonly culpritId: string;
  readonly mobileId: string;
  readonly method: string;
  readonly crimeLocationId: string;
  readonly timeline: readonly RevealTimelineEntry[];
  readonly decisiveEvidence: readonly RevealDecisiveEvidence[];
  readonly playerPaths: readonly RevealPlayerPath[];
  readonly accusations: readonly RevealAccusation[];
  readonly resolved: boolean;
  /** Élégance du score coopératif : manches restantes à la révélation. */
  readonly turnsRemaining: number;
  /** Dénominateur de l'élégance : total de manches de la partie. */
  readonly totalTurns: number;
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

export interface AccusationLockedMessage {
  readonly type: "accusation_locked";
  readonly suspectId: string;
  readonly mobileId: string;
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
  | PlayerResumedMessage
  | AccusationLockedMessage;

/** Cible d'une action : point d'intérêt, suspect ou pièce à analyser. */
export type SubmittedActionTarget =
  | { readonly type: "poi"; readonly poiId: string }
  | {
      readonly type: "suspect";
      readonly suspectId: string;
      readonly question: QuestionFamily;
      readonly aboutSuspectId?: string;
    }
  | { readonly type: "analysis"; readonly itemId: string };

/**
 * Tour soumis par le client. Pour une action, le serveur dérive lui-même le fait public et la
 * lecture privée depuis l'investigation et le pack ; seul un déplacement peut porter un texte
 * public optionnel, borné et normalisé par le serveur.
 */
export type SubmittedTurn =
  | {
      readonly kind: "action";
      readonly family: ActionFamily;
      readonly target?: SubmittedActionTarget;
      readonly evidenceId?: string;
    }
  | {
      readonly kind: "move";
      readonly destinationId: string;
      readonly publicText?: string;
    }
  | {
      readonly kind: "pass";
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

export interface LockAccusationMessage {
  readonly type: "lock_accusation";
  readonly suspectId: string;
  readonly mobileId: string;
}

export interface TakeRoleCardMessage {
  readonly type: "take_role_card";
  readonly family: ActionFamily;
}

export interface DropRoleCardMessage {
  readonly type: "drop_role_card";
  readonly family: ActionFamily;
}

export interface PublishReadingMessage {
  readonly type: "publish_reading";
  readonly readingId: string;
}

export interface ProposeConvocationMessage {
  readonly type: "propose_convocation";
}

export interface RespondConvocationMessage {
  readonly type: "respond_convocation";
  readonly response: ConvocationResponse;
}

export type ClientMessage =
  | SubmitMessage
  | ListThemesMessage
  | CreateRoomMessage
  | ResumeHostMessage
  | JoinRoomMessage
  | ResumePlayerMessage
  | StartGameMessage
  | LockAccusationMessage
  | TakeRoleCardMessage
  | DropRoleCardMessage
  | PublishReadingMessage
  | ProposeConvocationMessage
  | RespondConvocationMessage;
