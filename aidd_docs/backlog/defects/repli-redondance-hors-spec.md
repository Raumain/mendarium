---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/generer-des-enquetes-valides-et-reproductibles.md
---

# Defect: Le repli de l'invariant de redondance ne suit pas la définition de la spec

## Context

Validation d'une enquête par `validateInvestigation` (`packages/engine/src/validator.ts`), invariant `redondance`, quand le mode strict (deux ensembles minimaux faisables disjoints) n'est pas atteint.

## Expected

Spec « Contrat de validation » : le repli documenté exige « ≥ 2 ensembles minimaux de résolution et aucune preuve présente dans tous », tandis que la définition stricte reste la cible.

## Actual

Le mode `fallback` (`packages/engine/src/validator.ts:1159-1189`) intersecte uniquement les masques des évaluations faisables (`feasibleMasks`) et exige `feasibleMasks.length >= 2` ; les `minimalResolutionSets` ne sont pas utilisés pour ce calcul. Le générateur actuel atteint toujours le mode strict (assert dans `packages/engine/test/invariants.prop.test.ts:50-51`), donc aucun cas courant n'est concerné.

## Reproduction

1. Lire `packages/engine/src/validator.ts:1159-1189`.
2. Comparer le calcul du mode `fallback` à la définition de la spec (`aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md`, ligne 9).
3. Constater que l'intersection porte sur les ensembles faisables et pas sur tous les ensembles minimaux de résolution.

## Impact

Le contrat de validation diffère de la spec pour le mode de repli : une enquête non stricte pourrait être acceptée ou refusée selon une règle différente de celle documentée. Risque actuel limité car le générateur atteint toujours le mode strict.

## Evidence

- `packages/engine/src/validator.ts:1159-1189`
- `packages/engine/test/invariants.prop.test.ts:50-51`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, Findings.

## Verification

Un test du validateur couvre un cas non strict et vérifie le calcul sur les ensembles minimaux de résolution ; le mode strict reste inchangé ; le gate reste vert.
