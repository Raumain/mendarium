---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/verrouiller-mon-accusation-en-secret.md
  - aidd_docs/backlog/stories/voir-la-revelation-simultanee.md
---

# Defect: Un verrou d'accusation exact ne résout pas la partie

## Context

Phase `investigation` d'une partie ; un joueur verrouille son accusation (suspect + mobile) depuis son téléphone.

## Expected

« La partie est résolue dès qu'au moins un joueur nomme le couple exact (bon suspect + bon mobile) » (spec « Accusation et révélation », story `verrouiller-mon-accusation-en-secret`) : le serveur détecte le couple exact et démarre la révélation.

## Actual

`RoomManager.lockAccusation` (`apps/server/src/rooms/manager.ts:508-551`) enregistre le verrou sans jamais le comparer à `culpritId`/`mobileId` ni changer la phase. `apps/server/src/ws.ts:253-261` ne diffuse qu'un `state`, et `apps/server/src/privacy/filter.ts:236-239` n'émet le payload `reveal` que si `phase === "reveal"`. Cette phase n'est atteinte que par l'épuisement de la 20e manche (`apps/server/src/machine/round-resolution.ts:485-497`). `isResolutionResolved` n'est utilisé que pour le champ `resolved` du payload de révélation (`filter.ts:187`).

## Reproduction

1. Lancer une partie à 2 joueurs et déterminer le coupable + le mobile (via la seed ou un état de test).
2. Envoyer `lock_accusation` avec le couple exact.
3. Constater que `phase` reste `investigation` et qu'aucun message `reveal` n'est diffusé à l'hôte ni aux joueurs.

## Impact

Le groupe peut avoir trouvé la bonne réponse sans que la partie se conclue : il doit attendre la manche 20 (ou passer 20 manches) pour voir la révélation. Une seule personne ne peut pas renverser la partie comme prévu. Critère « Accusation » de la revue Round 3 non tenu.

## Evidence

- `apps/server/src/rooms/manager.ts:508-551`
- `apps/server/src/ws.ts:253-261`
- `apps/server/src/privacy/filter.ts:187,236-239`
- `apps/server/src/machine/round-resolution.ts:485-497`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, critère « Accusation ».

## Verification

Un test serveur montre qu'un verrou sur le couple exact passe la partie en `reveal` et construit les accusés depuis les verrous ; un test WS montre que l'hôte reçoit `reveal` et les joueurs l'état ; un verrou incorrect laisse la phase en `investigation` ; le gate reste vert.
