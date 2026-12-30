import type {
  AccusationCountdown,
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

interface HostRevealTimelineEntry {
  readonly suspectId: string;
  readonly suspectName: string;
  readonly locations: readonly string[];
}

interface HostRevealDecisiveEvidence {
  readonly id: string;
  readonly suspectName: string;
  readonly text: string;
}

export interface HostRevealPlayerPath {
  readonly playerId: string;
  readonly playerLabel: string;
  readonly locations: readonly string[];
}

export interface HostRevealAccusation {
  readonly playerId: string;
  readonly playerLabel: string;
  readonly status: "locked" | "abstention";
  readonly suspectLabel: string | null;
  readonly mobileLabel: string | null;
  readonly suspectCorrect: boolean;
  readonly mobileCorrect: boolean;
  readonly correct: boolean;
}

export interface HostRevealView {
  readonly culpritName: string;
  readonly culpritRole: string;
  readonly mobileLabel: string;
  readonly method: string;
  readonly crimeLocationName: string;
  readonly timeline: readonly HostRevealTimelineEntry[];
  readonly decisiveEvidence: readonly HostRevealDecisiveEvidence[];
  readonly playerPaths: readonly HostRevealPlayerPath[];
  readonly accusations: readonly HostRevealAccusation[];
}

export function buildHostRevealView(reveal: RevealPayload, state: PublicState): HostRevealView {
  const suspectById = new Map(state.suspects.map((suspect) => [suspect.id, suspect]));
  const locationNames = new Map(state.locations.map((location) => [location.id, location.name]));
  const mobileLabels = new Map(state.mobiles.map((mobile) => [mobile.id, mobile.label]));
  const playerLabels = new Map(state.players.map((player) => [player.id, player.label]));
  const culprit = suspectById.get(reveal.culpritId);

  return {
    culpritName: culprit?.name ?? reveal.culpritId,
    culpritRole: culprit?.role ?? "",
    mobileLabel: mobileLabels.get(reveal.mobileId) ?? reveal.mobileId,
    method: reveal.method,
    crimeLocationName: locationNames.get(reveal.crimeLocationId) ?? reveal.crimeLocationId,
    timeline: reveal.timeline.map((entry) => ({
      suspectId: entry.suspectId,
      suspectName: suspectById.get(entry.suspectId)?.name ?? entry.suspectId,
      locations: entry.locations.map((locationId) => locationNames.get(locationId) ?? locationId),
    })),
    decisiveEvidence: reveal.decisiveEvidence.map((evidence) => ({
      id: evidence.id,
      suspectName: suspectById.get(evidence.suspectId)?.name ?? evidence.suspectId,
      text: evidence.text,
    })),
    playerPaths: reveal.playerPaths.map((path) => ({
      playerId: path.playerId,
      playerLabel: playerLabels.get(path.playerId) ?? path.playerId,
      locations: path.locations.map((locationId) => locationNames.get(locationId) ?? locationId),
    })),
    accusations: reveal.accusations.map((accusation) => {
      const playerLabel = playerLabels.get(accusation.playerId) ?? accusation.playerId;
      if (accusation.status === "abstention") {
        return {
          playerId: accusation.playerId,
          playerLabel,
          status: "abstention",
          suspectLabel: null,
          mobileLabel: null,
          suspectCorrect: false,
          mobileCorrect: false,
          correct: false,
        };
      }
      const suspectCorrect = accusation.suspectId === reveal.culpritId;
      const mobileCorrect = accusation.mobileId === reveal.mobileId;
      return {
        playerId: accusation.playerId,
        playerLabel,
        status: "locked",
        suspectLabel: suspectById.get(accusation.suspectId)?.name ?? accusation.suspectId,
        mobileLabel: mobileLabels.get(accusation.mobileId) ?? accusation.mobileId,
        suspectCorrect,
        mobileCorrect,
        correct: suspectCorrect && mobileCorrect,
      };
    }),
  };
}

export function formatHostPlayerPath(path: HostRevealPlayerPath): string {
  return `${path.playerLabel} — ${path.locations.join(" → ")}`;
}

export function formatHostAccusation(accusation: HostRevealAccusation): string {
  if (accusation.status === "abstention") {
    return `${accusation.playerLabel} — abstention`;
  }
  const verdict = accusation.correct
    ? "exacte"
    : `inexacte (suspect ${accusation.suspectCorrect ? "correct" : "incorrect"}, mobile ${
        accusation.mobileCorrect ? "correct" : "incorrect"
      })`;
  return `${accusation.playerLabel} — ${accusation.suspectLabel} / ${accusation.mobileLabel} — ${verdict}`;
}

export function formatHostAccusationCountdown(
  countdown: AccusationCountdown | null,
  now: number,
): string | null {
  if (countdown === null) {
    return null;
  }
  const seconds = Math.max(0, Math.ceil((countdown.endsAt - now) / 1000));
  return `Révélation dans ${seconds} s`;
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
