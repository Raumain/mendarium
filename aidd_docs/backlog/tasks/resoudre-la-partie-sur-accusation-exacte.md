---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/verrou-accusation-correct-sans-resolution.md
---

# Task: Résoudre la partie sur accusation exacte

## Outcome

Un verrou d'accusation sur le couple exact (suspect + mobile) fait passer la partie en `reveal` et diffuse le payload de révélation construit depuis les verrous.

## Scope

- Includes: `RoomManager.lockAccusation` (`apps/server/src/rooms/manager.ts`) — après enregistrement d'un nouveau verrou, si `isAccusationCorrect` alors passer `phase` à `reveal` et construire `accusations` via `buildAccusationRecords` ; diffusion WS (`apps/server/src/ws.ts`) d'un `state` et du `reveal` à l'hôte et aux joueurs ; tests manager et WS ; garder les verrous secrets tant que la révélation n'a pas démarré.
- Excludes: compte à rebours de 60 secondes (tâche dédiée sur la story correspondante), durcissement de la règle d'accusation (non-goal).

## Done When

- Un test serveur montre que verrouiller le couple exact passe `phase` en `reveal`, expose les accusations depuis les verrous et `resolved: true`.
- Un test WS montre que l'hôte reçoit `reveal` et que les joueurs reçoivent l'état.
- Un verrou incorrect ne déclenche pas la révélation.
- Le gate reste vert.

## Completion Evidence

- Tests manager et WS ajoutés.
- Sortie verte du gate.
