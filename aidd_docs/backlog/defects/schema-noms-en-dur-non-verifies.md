---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/jouer-un-theme-complet-conforme-au-schema.md
---

# Defect: Le schéma ne vérifie pas les noms en dur dans tous les textes du pack

## Context

Validation du pack de thème au chargement (`validateThemePack`, `packages/content/src/schemas.ts`), règle « aucun texte du pack ne référence un élément généré autrement que par une variable de gabarit ».

## Expected

Spec « Preuves » : aucun texte du pack ne référence un élément généré autrement que par une variable de gabarit, règle vérifiée par le schéma.

## Actual

Le refus des noms de personnage ou de lieu codés en dur n'est implémenté que pour `secrets.revealTemplate` (`schemas.ts:540-552`), `narration.suspects.*.answerTemplates` (`:658-669`) et `evidenceTemplates.text` (`:759-768`). Il ne s'applique pas à `narration.briefing/intro/outro_*`, `locations[].description`, `narration.pois.*.foundText`, `secrets.label`, `mobiles.label`, `mobiles.method` (seuls le lexique exclu, les marqueurs et les entiers sont contrôlés par `collectRecursiveIssues`, `:270-304`).

## Reproduction

1. Modifier un pack de test en insérant un nom de personnage ou de lieu dans `narration.briefing` ou `locations[0].description`.
2. Appeler `validateThemePack`.
3. Constater que le pack est accepté alors que la règle de la spec est violée.

## Impact

Un futur pack pourrait citer en dur un élément généré sans échec du gate ; le pack manoir actuel est conforme (aucun nom en dur trouvé), le risque porte sur l'évolution du contenu.

## Evidence

- `packages/content/src/schemas.ts:270-304,540-552,658-669,759-768`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, Findings.

## Verification

Des tests de mutation ajoutent un nom de personnage ou de lieu dans chacun des champs non couverts et attendent un rejet ; le pack manoir reste valide ; le gate reste vert.
