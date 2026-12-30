---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/consulter-mon-telephone-sans-saisie-longue.md
  - aidd_docs/backlog/stories/realiser-les-actions-de-role-fouille-analyse-archives.md
  - aidd_docs/backlog/stories/interroger-un-suspect-deux-fois-maximum-parmi-quatre-familles.md
  - aidd_docs/backlog/stories/confronter-un-suspect-a-la-piece-detenu.md
---

# Defect: Aucune action de rôle n'est déclenchable depuis le téléphone

## Context

Écran joueur (`apps/web`, route `/play`) pendant la phase `investigation` ; l'hôte n'a aucun pouvoir d'action, le téléphone est la seule surface joueur.

## Expected

Le téléphone expose la carte de rôle avec les crédits restants et une action contextuelle par famille (Fouille, Interrogatoire, Analyse, Archives) ainsi que la confrontation, et permet de soumettre ces actions au serveur (story `consulter-mon-telephone-sans-saisie-longue`, PRD « Écrans, confidentialité et continuité », spec « Écrans et ton »). Chaque action produit un fait public et une lecture privée.

## Actual

L'onglet Action ne propose que le déplacement, « Passer la manche » et la prise/dépôt des cartes de rôle (`apps/web/src/routes/play.tsx:75-88,290-377`). `apps/web/src/play.ts:124-146` ne construit que `move` et `pass`. Aucun bouton ni message `submit` pour Fouille, Interrogatoire, Analyse, Archives ou confrontation ; aucun crédit ne peut être dépensé depuis un client, aucune preuve ni lecture privée ne peut être obtenue en jeu.

## Reproduction

1. Créer une partie et la lancer à 2 joueurs.
2. Prendre une carte de rôle sur un téléphone.
3. Se placer dans un lieu contenant un point d'intérêt ou un suspect.
4. Constater qu'aucune action de la famille correspondante n'est proposée ; seuls « Aller à … », « Passer la manche », « Prendre/Déposer » existent.

## Impact

La partie ne peut pas être jouée du lobby à la révélation : les actions de rôle, l'interrogatoire, la confrontation, la découverte de secrets et les lectures privées sont inaccessibles aux joueurs, et le budget de crédits reste inutilisé. Critère « Téléphone » de la revue Round 3 non tenu.

## Evidence

- `apps/web/src/routes/play.tsx:75-88,290-377`
- `apps/web/src/play.ts:124-146`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, critère « Téléphone » ; gate courant : 313 pass / 0 fail mais aucun test UI d'action.

## Verification

Un test de rendu/UI montre qu'en phase investigation le téléphone présente les actions contextuelles des cibles présentes et qu'un clic émet un message `submit` valide pour chaque famille ; le serveur répond avec fait public + lecture privée ; le gate reste vert.
