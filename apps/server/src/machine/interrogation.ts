import { getTheme } from "@enquete/content";
import type { Evidence, Investigation, InvestigationSuspect } from "@enquete/engine";
import type { QuestionFamily } from "@enquete/protocol";

export interface InterrogationOutcome {
  readonly publicFactText: string;
  readonly privateReadingText: string;
  readonly contradiction: boolean;
}

export interface InterrogationInput {
  readonly investigation: Investigation;
  readonly suspectId: string;
  readonly question: QuestionFamily;
  readonly aboutSuspectId?: string;
  readonly evidence?: Evidence;
}

interface TemplateVariables {
  readonly suspect: string;
  readonly lieu: string;
  readonly creneau: string;
  readonly objet: string;
}

const FALLBACK_TEMPLATE =
  "Réponse de {suspect} — lieu : {lieu}, créneau : {creneau}, objet : {objet}.";

function interpolate(template: string, variables: TemplateVariables): string {
  return template
    .split("{suspect}")
    .join(variables.suspect)
    .split("{lieu}")
    .join(variables.lieu)
    .split("{creneau}")
    .join(variables.creneau)
    .split("{objet}")
    .join(variables.objet);
}

function pickOtherSuspect(
  suspects: readonly InvestigationSuspect[],
  askedId: string,
  aboutSuspectId: string | undefined,
): InvestigationSuspect | undefined {
  if (aboutSuspectId !== undefined) {
    return suspects.find((candidate) => candidate.id === aboutSuspectId);
  }
  return suspects.find((candidate) => candidate.id !== askedId);
}

function findAlibiMismatch(suspect: InvestigationSuspect): number | undefined {
  const length = Math.max(suspect.declaredAlibi.length, suspect.actualTimeline.length);
  for (let slot = 0; slot < length; slot += 1) {
    if (suspect.declaredAlibi[slot] !== suspect.actualTimeline[slot]) {
      return slot;
    }
  }
  return undefined;
}

function sharedDeclaredSlot(asked: InvestigationSuspect, seen: InvestigationSuspect): number {
  const length = Math.max(asked.declaredAlibi.length, seen.declaredAlibi.length);
  for (let slot = 0; slot < length; slot += 1) {
    const location = asked.declaredAlibi[slot];
    if (location !== undefined && location === seen.declaredAlibi[slot]) {
      return slot;
    }
  }
  return 0;
}

function nonStartDeclaredSlot(suspect: InvestigationSuspect, startLocationId: string): number {
  for (let slot = 0; slot < suspect.declaredAlibi.length; slot += 1) {
    const location = suspect.declaredAlibi[slot];
    if (location !== undefined && location !== startLocationId) {
      return slot;
    }
  }
  return 0;
}

function evidenceKindLabel(kind: Evidence["kind"]): string {
  switch (kind) {
    case "PRESENCE":
      return "un relevé de présence";
    case "ABSENCE":
      return "un relevé d'absence";
    case "TESTIMONY":
      return "un témoignage";
    case "DOCUMENT":
      return "un document";
    case "TRACE_OBJECT":
      return "une trace matérielle";
  }
}

function shortEvidenceLabel(evidence: Evidence, investigation: Investigation): string {
  const target = evidence.action.target;
  if (target.type === "poi") {
    const poiName = investigation.locations
      .flatMap((location) => location.pois)
      .find((poi) => poi.id === target.poiId)?.name;
    if (poiName !== undefined) {
      return poiName;
    }
  }
  return evidenceKindLabel(evidence.kind);
}

/**
 * Résout une question posée à un suspect. Les textes produits restent objectifs et ne révèlent
 * jamais la chronologie réelle ni le secret du coupable.
 */
export function resolveInterrogation(input: InterrogationInput): InterrogationOutcome | null {
  const { investigation, suspectId, question, aboutSuspectId, evidence } = input;
  const asked = investigation.suspects.find((candidate) => candidate.id === suspectId);
  if (asked === undefined) {
    return null;
  }

  const pack = getTheme(investigation.themeId);
  const locationNames = new Map(pack.locations.map((location) => [location.id, location.name]));
  const locationName = (locationId: string): string => locationNames.get(locationId) ?? locationId;
  const template =
    pack.narration.suspects[suspectId]?.answerTemplates?.[question] ?? FALLBACK_TEMPLATE;
  const reading = (variables: TemplateVariables): string => interpolate(template, variables);

  switch (question) {
    case "ou_etiez_vous": {
      const mismatch = findAlibiMismatch(asked);
      const contradiction = mismatch !== undefined;
      const slot = mismatch ?? 0;
      const declaredLocationId = asked.declaredAlibi[slot] ?? investigation.startLocationId;
      const privateReadingText = reading({
        suspect: asked.name,
        lieu: locationName(declaredLocationId),
        creneau: String(slot),
        objet: "l'alibi déclaré",
      });
      const publicFactText = contradiction
        ? `Contradiction : l'alibi déclaré de ${asked.name} ne tient pas au créneau ${slot}.`
        : `L'alibi déclaré de ${asked.name} est cohérent au créneau ${slot}.`;
      return { publicFactText, privateReadingText, contradiction };
    }
    case "qui_avez_vous_vu": {
      const seen = pickOtherSuspect(investigation.suspects, asked.id, aboutSuspectId) ?? asked;
      const slot = sharedDeclaredSlot(asked, seen);
      const locationId =
        asked.declaredAlibi[slot] ?? seen.declaredAlibi[slot] ?? investigation.startLocationId;
      const seenLocationName = locationName(locationId);
      const privateReadingText = reading({
        suspect: seen.name,
        lieu: seenLocationName,
        creneau: String(slot),
        objet: "un témoignage",
      });
      const publicFactText = `${asked.name} affirme avoir vu ${seen.name} à ${seenLocationName} au créneau ${slot}.`;
      return { publicFactText, privateReadingText, contradiction: false };
    }
    case "parlez_moi_de_x": {
      const about = pickOtherSuspect(investigation.suspects, asked.id, aboutSuspectId) ?? asked;
      const slot = nonStartDeclaredSlot(about, investigation.startLocationId);
      const aboutLocationId = about.declaredAlibi[slot] ?? investigation.startLocationId;
      const privateReadingText = reading({
        suspect: about.name,
        lieu: locationName(aboutLocationId),
        creneau: String(slot),
        objet: "une question",
      });
      const publicFactText = `${asked.name} évoque ${about.name} au créneau ${slot} sans élément matériel.`;
      return { publicFactText, privateReadingText, contradiction: false };
    }
    case "confronte_a_piece": {
      const required = investigation.evidence.find((candidate) =>
        evidence?.requires.includes(candidate.id),
      );
      const objet =
        required !== undefined
          ? shortEvidenceLabel(required, investigation)
          : evidence !== undefined
            ? evidenceKindLabel(evidence.kind)
            : "une pièce";
      const pieceLocationId =
        required?.action.locationId ?? evidence?.action.locationId ?? asked.initialLocationId;
      const pieceSlot = required?.slot ?? evidence?.slot ?? 0;
      const privateReadingText = reading({
        suspect: asked.name,
        lieu: locationName(pieceLocationId),
        creneau: String(pieceSlot),
        objet,
      });
      const publicFactText = `Confrontation avec ${asked.name} : une pièce contredit sa version.`;
      return { publicFactText, privateReadingText, contradiction: false };
    }
  }
}
