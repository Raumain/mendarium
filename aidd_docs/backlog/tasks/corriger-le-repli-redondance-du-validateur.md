---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/repli-redondance-hors-spec.md
---

# Task: Corriger le repli de redondance du validateur

## Outcome

Le mode `fallback` de l'invariant `redondance` applique la définition de la spec sur les ensembles minimaux de résolution (`minimalResolutionSets`).

## Scope

- Includes: `packages/engine/src/validator.ts:1159-1189` ; test dédié dans `packages/engine/test/validator.test.ts` ou `invariants.prop.test.ts` couvrant un cas non strict (≥ 2 ensembles minimaux de résolution, aucune preuve présente dans tous).
- Excludes: changer la définition du mode strict, modifier le générateur ou le pack.

## Done When

- Le calcul du mode `fallback` intersecte les `minimalResolutionSets`.
- Un test couvre le cas fallback et le comportement existant est conservé.
- Le mode strict reste inchangé et le gate reste vert.

## Completion Evidence

- Test ajouté pour le mode fallback.
- Sortie verte du gate.
