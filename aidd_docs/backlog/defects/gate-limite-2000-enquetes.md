---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/generer-des-enquetes-valides-et-reproductibles.md
---

# Defect: Le gate ne vérifie que 2 000 enquêtes au lieu de 10 000

## Context

Exécution du gate (`docker compose run --rm gate bun run gate`) et du test de propriété des dix invariants.

## Expected

L'acceptation de la story `generer-des-enquetes-valides-et-reproductibles` et le Done-when de la spec exigent que 10 000 enquêtes générées respectent 100 % des dix invariants.

## Actual

`package.json:12` et `Dockerfile:8` fixent `GATE_PROP_RUNS=2000` ; `packages/engine/test/invariants.prop.test.ts:13-16` prend 2 000 par défaut ; le gate exécute donc 2 000 itérations. Un run manuel à 10 000 passe (7 pass / 0 fail, 6,2 s), mais aucune configuration ne le garantit.

## Reproduction

1. Lire `package.json:12` et `Dockerfile:8` ; constater `GATE_PROP_RUNS=2000`.
2. Lancer le gate et lire la sortie du test d'invariants : « 2000 itérations ».

## Impact

Le gate ne prouve pas l'acceptation à 10 000 cas ; une régression détectée seulement entre les cas 2 001 et 10 000 passerait la CI. Le contrat de validation n'est pas vérifié à la profondeur demandée.

## Evidence

- `package.json:12`, `Dockerfile:8`
- `packages/engine/test/invariants.prop.test.ts:13-16`
- Run manuel `GATE_PROP_RUNS=10000 bun test packages/engine/test/invariants.prop.test.ts` : 7 pass / 0 fail, 10 000 itérations en 6,19 s.
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, Findings.

## Verification

Le gate affiche 10 000 itérations et passe en conteneur ; plus aucune configuration ne force 2 000 ; le gate reste vert et de durée raisonnable.
