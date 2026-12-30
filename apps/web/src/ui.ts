import type { PublicState } from "@enquete/protocol";
import type { Storage } from "./session";

export const PHASE_LABELS: Record<PublicState["phase"], string> = {
  lobby: "Salle d'attente",
  investigation: "Enquête en cours",
  reveal: "Révélation",
};

export function browserStorage(): Storage {
  return window.localStorage;
}
