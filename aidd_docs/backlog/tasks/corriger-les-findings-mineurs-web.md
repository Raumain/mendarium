---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
---

# Task: Corriger les findings mineurs web de la revue

## Outcome

Travail technique issu de la revue Round 3, sans parent produit : la garde `crypto` de `createRequestId` est complétée, les descriptions de lieux de `HostMap` sont rendues ou retirées de la vue, les fichiers `host-map` sont suivis par git et les warnings Biome CSS sont supprimés.

## Scope

- Includes: `apps/web/src/play.ts:106-122` et `apps/web/test/play.test.ts` (garde `typeof crypto`, test des branches, repli sans `Math.random` si possible) ; `apps/web/src/host-map.tsx:181-244`, `apps/web/src/routes/host.tsx:894-899`, `apps/web/src/host-view.ts:13-14,39` (description de lieu) ; ajout au suivi git de `apps/web/src/host-map.tsx` et `apps/web/test/host-map.test.ts` ; `apps/web/src/styles.css:2336,2784-2787,303,340` (retirer les `!important` et corriger la spécificité descendante).
- Excludes: refonte visuelle, autres findings majeurs de la revue, changements fonctionnels de jeu.

## Done When

- `createRequestId` fonctionne sans `crypto` global et ses branches sont couvertes par des tests.
- La description de lieu est de nouveau affichée sur l'hôte, ou retirée de `HostLocationView` après décision explicite.
- `apps/web/src/host-map.tsx` et `apps/web/test/host-map.test.ts` ne sont plus non suivis.
- `biome ci` ne remonte plus de warning `noImportantStyles` ni `noDescendingSpecificity` sur les lignes citées.
- Le gate reste vert.

## Completion Evidence

- Tests ajoutés pour `createRequestId` et la description de lieu.
- Sortie de `biome ci` sans les warnings visés.
- Sortie verte du gate.
