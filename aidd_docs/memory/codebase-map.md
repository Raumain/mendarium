# Codebase Map

```mermaid
flowchart TD
    Root["escape-game"] --> Apps["apps/ — server, web"]
    Root --> Packages["packages/ — engine, protocol, content"]
    Root --> Docs["aidd_docs/ — INSTALL.md, mémoire"]
```

## Areas

- Dépôt greenfield : seul `aidd_docs/INSTALL.md` (contrat d'installation) et le brief existent ; aucun code n'est encore livré.
- `apps/`: le serveur (orchestration, rooms, machine à états, filtre de confidentialité) et le front (écran hôte, écran joueur).
- `packages/`: le moteur pur, le protocole typé serveur ↔ client et le contenu.
- `aidd_docs/`: la documentation AIDD et la banque de mémoire.

## Entry points

- Aucun aujourd'hui : pas de code. Points d'entrée décidés dans `aidd_docs/INSTALL.md` : serveur `apps/server/src/index.ts`, front `apps/web/src/main.tsx`.

## Packages

- `@enquete/engine`: types, générateur, PRNG, validateur ; aucune dépendance, aucune I/O.
- `@enquete/protocol`: types et contrats de messages partagés serveur ↔ client.
- `@enquete/content`: données et schémas du thème, sans logique.
- `@enquete/server`: Elysia, HTTP, WebSocket, rooms, sessions, machine à états.
- `@enquete/web`: React + Vite + TanStack Router, routes `/host` et `/play`, client WebSocket.
