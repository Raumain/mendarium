---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/actions-de-role-inaccessibles-sur-le-telephone.md
---

# Task: Ajouter les actions de rôle sur le téléphone

## Outcome

Depuis le téléphone, un joueur peut déclencher Fouille, Interrogatoire (4 familles), Analyse, Archives et confrontation sur les cibles présentes dans le lieu de son avatar, en consommant le crédit de la famille du porteur de la carte.

## Scope

- Includes: constructeurs de messages `submit` par famille dans `apps/web/src/play.ts` ; boutons contextuels dans l'onglet Action (`apps/web/src/routes/play.tsx`) listant les POIs du lieu, les suspects présents avec les familles de questions et la confrontation si la pièce requise est détenue, et les objets analysables ; affichage/gating par carte de rôle et crédits restants ; câblage WebSocket dans `play.tsx`.
- Excludes: refonte visuelle, autres findings de la revue, changements de règles serveur (déjà en place).

## Done When

- Chaque famille émet un `submit` valide avec cible/`evidenceId` depuis le téléphone.
- Un test unitaire ou de rendu couvre les constructeurs et l'affichage contextuel des actions.
- Un test de flux ou serveur prouve qu'une action déclenchée depuis le téléphone produit un fait public et une lecture privée.
- Le gate reste vert.

## Completion Evidence

- Tests ajoutés pour les constructeurs et l'affichage contextuel.
- Test de flux/serveur avec fait public + lecture privée.
- Sortie verte du gate.
