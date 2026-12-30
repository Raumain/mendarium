import type { ActionFamily, Investigation } from "@enquete/engine";
import type { NotebookAnnotation } from "@enquete/protocol";

export interface SecretDiscovery {
  readonly suspectId: string;
  readonly secretId: string;
  readonly factText: string;
  readonly annotationText: string;
}

export interface SecretDiscoveryInput {
  readonly investigation: Investigation;
  readonly evidenceId: string;
  readonly existingAnnotations: readonly NotebookAnnotation[];
  readonly family: ActionFamily;
}

/**
 * Détermine si une preuve révèle le secret d'un suspect innocent comme fait public objectif.
 * Le secret du coupable n'est jamais révélé par découverte.
 */
export function findSecretDiscovery(input: SecretDiscoveryInput): SecretDiscovery | null {
  const { investigation, evidenceId, existingAnnotations, family } = input;
  const evidence = investigation.evidence.find((item) => item.id === evidenceId);
  if (evidence === undefined) {
    return null;
  }

  if (evidence.action.family !== family) {
    return null;
  }

  const canDiscover =
    (evidence.role === "secret_proof" &&
      evidence.action.target.type === "suspect" &&
      evidence.action.target.question === "confront" &&
      evidence.action.target.suspectId === evidence.secretOf) ||
    (evidence.role === "analysis" && evidence.action.family === "Analyse");
  if (!canDiscover) {
    return null;
  }

  if (evidence.secretOf === null) {
    return null;
  }
  const suspect = investigation.suspects.find((item) => item.id === evidence.secretOf);
  if (suspect === undefined) {
    return null;
  }
  if (suspect.secret.isCrime) {
    return null;
  }
  if (
    existingAnnotations.some(
      (annotation) =>
        annotation.suspectId === suspect.id && annotation.secretId === suspect.secret.id,
    )
  ) {
    return null;
  }

  return {
    suspectId: suspect.id,
    secretId: suspect.secret.id,
    factText: suspect.secret.revealText,
    annotationText: `Secret découvert : ${suspect.secret.label}`,
  };
}
