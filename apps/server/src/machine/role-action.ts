import { getTheme } from "@enquete/content";
import type { ActionFamily, Evidence, Investigation } from "@enquete/engine";
import type { SubmittedActionTarget } from "@enquete/protocol";

export interface RoleActionOutcome {
  readonly publicFactText: string;
  readonly privateReadingText: string;
}

export interface RoleActionInput {
  readonly investigation: Investigation;
  readonly family: ActionFamily;
  readonly target?: SubmittedActionTarget;
  readonly evidence?: Evidence;
}

function resolvePoiId(input: RoleActionInput): string | undefined {
  if (input.target?.type === "poi") {
    return input.target.poiId;
  }
  if (input.evidence?.action.target.type === "poi") {
    return input.evidence.action.target.poiId;
  }
  return undefined;
}

function isAnalysisAction(input: RoleActionInput): boolean {
  return input.target?.type === "analysis" || input.evidence?.action.target.type === "analysis";
}

function findPoiName(investigation: Investigation, poiId: string): string | undefined {
  for (const location of investigation.locations) {
    const poi = location.pois.find((candidate) => candidate.id === poiId);
    if (poi !== undefined) {
      return poi.name;
    }
  }
  return undefined;
}

/**
 * Dérive le fait public et la lecture privée d'une action de rôle (Fouille, Analyse, Archives)
 * depuis la preuve générée et la narration du pack, dans l'esprit de `resolveInterrogation`.
 * Le fait public est objectif et distingue de la lecture privée, qui porte le texte narratif du
 * point d'intérêt ou le résultat détaillé de l'analyse.
 */
export function resolveRoleAction(input: RoleActionInput): RoleActionOutcome {
  const { investigation, family, evidence } = input;
  const pack = getTheme(investigation.themeId);
  const evidenceText = evidence?.text;
  const poiId = resolvePoiId(input);
  const foundText = poiId === undefined ? undefined : pack.narration.pois[poiId]?.foundText;

  if (evidenceText !== undefined && evidenceText.trim() !== "") {
    if (isAnalysisAction(input)) {
      const locationName =
        pack.locations.find((location) => location.id === evidence?.action.locationId)?.name ??
        evidence?.action.locationId ??
        "lieu inconnu";
      const slot = evidence?.slot ?? 0;
      return {
        publicFactText: `Analyse — ${locationName} : une pièce est examinée au créneau ${slot}.`,
        privateReadingText: evidenceText,
      };
    }
    return {
      publicFactText: evidenceText,
      privateReadingText:
        foundText !== undefined && foundText.trim() !== "" ? foundText : evidenceText,
    };
  }

  if (foundText !== undefined && foundText.trim() !== "") {
    const poiName = poiId === undefined ? undefined : findPoiName(investigation, poiId);
    return {
      publicFactText: `${family} — ${poiName ?? poiId ?? "cible"} : aucun élément matériel relevé.`,
      privateReadingText: foundText,
    };
  }

  const fallback = `Action ${family} effectuée.`;
  return { publicFactText: fallback, privateReadingText: fallback };
}
