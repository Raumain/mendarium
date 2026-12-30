---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/gate-limite-2000-enquetes.md
---

# Task: Porter le gate à 10 000 enquêtes

## Outcome

Le gate exécute 10 000 enquêtes du test de propriété des dix invariants par défaut.

## Scope

- Includes: `package.json:12` et `Dockerfile:8` (`GATE_PROP_RUNS`), défaut de `packages/engine/test/invariants.prop.test.ts:13-16`, timeout du test si nécessaire ; vérifier `docker-compose.yml` pour une éventuelle surcharge.
- Excludes: modifier le générateur ou le validateur, réduire les autres suites de tests.

## Done When

- `docker compose run --rm gate bun run gate` affiche 10 000 itérations pour le test d'invariants et passe.
- Aucune configuration du dépôt ne force 2 000.
- La durée du gate reste raisonnable.

## Completion Evidence

- Sortie du gate avec « 10000 itérations » et 0 échec.
