import type { CreateRoomMessage, ErrorCode } from "@enquete/protocol";

export function buildCreateRoomMessage(themeId: string, seedInput: string): CreateRoomMessage {
  const seed = seedInput.trim();
  if (seed === "") {
    return { type: "create_room", themeId };
  }
  return { type: "create_room", themeId, seed };
}

const ERROR_TEXT_BY_CODE: Record<ErrorCode, string> = {
  PHASE_CLOSED: "La partie est terminée.",
  UNKNOWN_THEME: "Thème inconnu.",
  NO_VALID_INVESTIGATION: "cette seed ne produit pas d'enquête valide, rechargez",
  ROOM_NOT_FOUND: "Partie introuvable — vérifie le code",
  INVALID_HOST_TOKEN: "Session hôte invalide, reprends la partie depuis « Nouvelle partie ».",
  INVALID_PLAYER_TOKEN: "Session joueur invalide, rejoins la partie avec son code.",
  ROOM_CODE_EXHAUSTED: "Impossible de générer un code de partie unique, réessayez",
  INVALID_MESSAGE: "Message invalide.",
  ROOM_FULL: "La partie est complète (4 joueurs maximum).",
  NOT_HOST: "Seul l'hôte peut lancer l'enquête.",
  NOT_ENOUGH_PLAYERS: "Il faut au moins 2 joueurs connectés pour lancer l'enquête.",
  NOT_PLAYER: "Seul un joueur peut agir.",
  NO_TURNS_REMAINING: "Plus aucune manche disponible.",
  OUT_OF_CREDITS: "Plus aucun crédit disponible pour ce rôle.",
  ROLE_CARD_NOT_HELD: "La carte de rôle correspondante n'est pas détenue.",
  EVIDENCE_UNVERIFIABLE: "La preuve liée à cette action est invérifiable.",
};

export function errorText(code: ErrorCode, message?: string | undefined): string {
  if (message !== undefined && message !== "") {
    return message;
  }
  return ERROR_TEXT_BY_CODE[code];
}
