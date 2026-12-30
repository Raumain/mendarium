import type {
  ActionFamily,
  PublicLocation,
  PublicPlayer,
  PublicPoi,
  PublicState,
  PublicSuspect,
  RevealPayload,
} from "@enquete/protocol";

export interface HostLocationView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly neighbors: readonly PublicLocation[];
  readonly players: readonly PublicPlayer[];
  readonly suspects: readonly PublicSuspect[];
  readonly discoveredPois: readonly PublicPoi[];
}

export function buildHostLocationViews(state: PublicState): HostLocationView[] {
  const neighborsById = new Map<string, Set<string>>();
  for (const location of state.locations) {
    neighborsById.set(location.id, new Set());
  }
  for (const [from, to] of state.edges) {
    if (from === to) {
      continue;
    }
    neighborsById.get(from)?.add(to);
    neighborsById.get(to)?.add(from);
  }

  return state.locations.map((location) => {
    const neighborIds = neighborsById.get(location.id) ?? new Set<string>();
    return {
      id: location.id,
      name: location.name,
      description: location.description,
      neighbors: state.locations.filter((candidate) => neighborIds.has(candidate.id)),
      players: state.players.filter((player) => player.locationId === location.id),
      suspects: state.suspects.filter((suspect) => suspect.locationId === location.id),
      discoveredPois: state.discoveredPois.filter((poi) => poi.locationId === location.id),
    };
  });
}

export interface HostRoleCardView {
  readonly family: ActionFamily;
  readonly creditsRemaining: number;
  readonly holderLabel: string;
}

export function buildRoleCardViews(state: PublicState): HostRoleCardView[] {
  const labels = new Map(state.players.map((player) => [player.id, player.label]));
  return state.roleCards.map((card) => {
    const holderId = card.holderId;
    const holderLabel = holderId === null ? "En réserve" : (labels.get(holderId) ?? holderId);
    return {
      family: card.family,
      creditsRemaining: card.creditsRemaining,
      holderLabel,
    };
  });
}

export interface HostFriseEntry {
  readonly factId: string;
  readonly round: number;
  readonly text: string;
}

export function buildFriseEntries(state: PublicState): HostFriseEntry[] {
  const textByFactId = new Map(state.journal.map((fact) => [fact.id, fact.text]));
  return state.frise.map((entry) => ({
    factId: entry.factId,
    round: entry.round,
    text: textByFactId.get(entry.factId) ?? entry.factId,
  }));
}

export type HostCooperativeScoreView = Pick<
  RevealPayload,
  "resolved" | "turnsRemaining" | "totalTurns"
>;

export function buildHostCooperativeScore(
  reveal: HostCooperativeScoreView,
): HostCooperativeScoreView {
  return {
    resolved: reveal.resolved,
    turnsRemaining: reveal.turnsRemaining,
    totalTurns: reveal.totalTurns,
  };
}

export function formatHostCooperativeScore(reveal: HostCooperativeScoreView): string {
  const score = buildHostCooperativeScore(reveal);
  const resolvedLabel = score.resolved ? "Oui" : "Non";
  return `Résolu : ${resolvedLabel} — Élégance : ${score.turnsRemaining} / ${score.totalTurns} manches restantes`;
}

export function formatHostConvocation(state: PublicState): string {
  if (state.phase !== "investigation") {
    return "";
  }
  const convocation = state.convocation;
  if (convocation === null) {
    return "Aucune convocation en cours.";
  }
  if (convocation.unanimous) {
    return "Tout le monde est convoqué.";
  }
  const labels = new Map(state.players.map((player) => [player.id, player.label]));
  const proposer = labels.get(convocation.proposerId) ?? convocation.proposerId;
  const accepted = convocation.acceptedPlayerIds
    .map((playerId) => labels.get(playerId) ?? playerId)
    .join(", ");
  return `${proposer} convoque tout le monde — accepté par ${accepted}.`;
}
