# Testing

Dépôt greenfield : aucun test n'existe encore ; le contrat ci-dessous est décidé dans `aidd_docs/INSTALL.md`.

## Strategy

- Propriétés sur le moteur : fast-check génère des milliers d'entrées et vérifie les invariants de la spec de jeu.
- Unitaires : machine à états du serveur, cas limites du protocole, reconnexion par jeton.
- Un test échoue si une donnée secrète apparaît dans un payload client avant la révélation.
- Aucun test d'interface dans le gate ; l'ergonomie se tranche au playtest.

## Tools

- `bun test` : runner unique, unitaires et propriétés.
- fast-check : tests de propriétés.
- Biome, `tsc --noEmit`, Knip, dependency-cruiser : étapes du gate.

## Conventions

- Chaque test de propriété est reproductible par seed, affichée en cas d'échec.
- Aucune assertion temporelle : horloge injectée, temps manipulé dans les tests, pas de minuteur réel.
- `GATE_PROP_RUNS` fixe le nombre d'itérations des propriétés : 2000 dans le gate (jamais plus), 10000 pour la vérification pré-déploiement via `test:prop`.
- Tests dans `test/` à côté de chaque paquet concerné (`packages/engine/test`, `apps/server/test`).

## Run

- Gate complet : `docker compose run --rm gate`.
- Propriétés pré-déploiement : `docker compose run --rm -e GATE_PROP_RUNS=10000 gate bun run test:prop`.
