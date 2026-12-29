# Architecture

## Stack

- TypeScript strict (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), runtime Bun, monorepo Bun workspaces.
- Serveur Elysia : une instance, un seul port 3000, `GET /health` en HTTP et WebSocket natif `.ws()` sur le même serveur.
- Front React + Vite + TanStack Router en SPA, routage par code, routes `/host` et `/play`.
- Moteur d'enquête en bibliothèque pure : zéro dépendance runtime, zéro I/O, PRNG et horloge injectés.
- Qualité : Biome (lint, format, tri des imports), Knip (code mort), dependency-cruiser (frontières), `bun test` + fast-check.

## How it fits together

```mermaid
flowchart LR
    Web["apps/web — client bête"] <-->|"WS JSON typé via @enquete/protocol"| Server["apps/server — machine à états"]
    Server --> Engine["packages/engine — pur, déterministe"]
    Server --> Content["packages/content — données et schémas"]
```

## Key decisions

- Architecture non négociable : le moteur est une bibliothèque pure, déterministe, testable en headless ; la validité d'une enquête est décidée par énumération exhaustive, jamais par heuristique ; le serveur est une machine à états, le front un client bête.
- Frontières vérifiées mécaniquement par dependency-cruiser : `engine` n'importe rien du dépôt ni aucune API Bun/Node/navigateur ; `protocol` et `content` sont des feuilles ; seul `server` orchestre ; `web` n'importe que `protocol`.
- Zéro état persistant : rooms en mémoire, instance unique, pas de base, pas de Redis, pas de fichier ; un redémarrage détruit les parties en cours.
- Confidentialité : chaque message sortant passe par un filtre unique et testé ; solution et données privées d'un joueur ne partent qu'à la révélation.
- État client en React local + client WebSocket typé ; ni TanStack Query ni gestionnaire d'état tiers ; seul endpoint HTTP de données hors WebSocket : `GET /health`, qui ne passe pas par le front.
- Docker partout : aucune commande Bun, TypeScript ou build sur l'hôte, seul `docker compose` est appelé ; déploiement mono-service Dokploy (Application Dockerfile, cible `prod`, port interne 3000, proxy TLS Traefik).

## Gotchas

- Safari 26 / iOS 26 bascule le WebSocket en RFC 8441 sur HTTP/2 et échoue derrière Traefik : `http2.maxConcurrentStreams: 0` sur `websecure` et upgrade WebSocket explicite sur le routeur `/ws` sont requis ; configuration exacte dans `aidd_docs/INSTALL.md`.
- `node_modules` vit dans des volumes Docker nommés, jamais monté depuis l'hôte ; le code source n'est monté que dans la cible `dev`.
- Le gate tourne sans réseau (`network_mode: none`) : `node_modules` et le cache Bun doivent déjà être embarqués dans l'image `ci`.
- `bun install --frozen-lockfile` en workspaces dans Docker exige de copier chaque `package.json` de workspace avant l'install (cible `deps`).
