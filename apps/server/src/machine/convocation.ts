import type { ConvocationResponse, PublicConvocation } from "@enquete/protocol";

export type ConvocationResult =
  | { readonly ok: true; readonly convocation: PublicConvocation | null }
  | { readonly ok: false; readonly code: "NO_CONVOCATION" };

function isUnanimous(acceptedPlayerIds: readonly string[], playerIds: readonly string[]): boolean {
  return playerIds.every((playerId) => acceptedPlayerIds.includes(playerId));
}

/**
 * Propose « convoquer tout le monde ». Le proposant est compté comme acceptant ;
 * une proposition en cours du même joueur est idempotente. Aucun coût ni délai.
 */
export function proposeConvocation(
  current: PublicConvocation | null,
  proposerId: string,
  playerIds: readonly string[],
): PublicConvocation | null {
  if (current?.unanimous === true) {
    return current;
  }
  if (current !== null && current.proposerId === proposerId) {
    return current;
  }
  const acceptedPlayerIds = [proposerId];
  return {
    proposerId,
    acceptedPlayerIds,
    unanimous: isUnanimous(acceptedPlayerIds, playerIds),
  };
}

/**
 * Accepte ou refuse la convocation en cours. Un refus efface la proposition sans
 * bloquer les suivantes ; l'acceptation rend la convocation unanime quand tous
 * les joueurs ont accepté.
 */
export function respondConvocation(
  current: PublicConvocation | null,
  playerId: string,
  response: ConvocationResponse,
  playerIds: readonly string[],
): ConvocationResult {
  if (current === null) {
    return { ok: false, code: "NO_CONVOCATION" };
  }
  if (current.unanimous) {
    return { ok: true, convocation: current };
  }
  if (response === "refuse") {
    return { ok: true, convocation: null };
  }
  if (current.acceptedPlayerIds.includes(playerId)) {
    return { ok: true, convocation: current };
  }
  const acceptedPlayerIds = [...current.acceptedPlayerIds, playerId];
  return {
    ok: true,
    convocation: {
      ...current,
      acceptedPlayerIds,
      unanimous: isUnanimous(acceptedPlayerIds, playerIds),
    },
  };
}
