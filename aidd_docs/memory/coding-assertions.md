# Coding Assertions

## Before commit

- Aucun gate n'est câblé aujourd'hui : dépôt greenfield, ni manifeste, ni script, ni `Dockerfile`.
- Contrat décidé dans `aidd_docs/INSTALL.md` : `docker compose run --rm gate` exécute `bun run gate` dans le conteneur `ci`, six étapes ordonnées (`bun install --frozen-lockfile`, `biome ci`, `tsc --noEmit`, `knip`, `depcruise`, `bun test`), sans réseau ni auto-correction.

## Before push

- Même gate qu'avant commit ; la CI GitHub Actions le rejoue dans le conteneur, jamais sur le runner.

## Behavior

I fix is needed, spawn 1 agent per assertion to fix (e.g typechecking / tests / rules violated on category UI = 3 agents).
