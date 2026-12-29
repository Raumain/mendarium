---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Agir uniquement sur une cible présente dans mon lieu

**En tant que** joueur
**Je veux** ne pouvoir agir que sur une cible présente dans le lieu où se trouve mon avatar
**Afin que** la géographie compte.

## Acceptance

- Une action ne vise qu'une cible présente dans le lieu de l'avatar ; amener un suspect est impossible.
- Certains POIs sont verrouillés par un objet détenu ailleurs ; le graphe de déverrouillage est acyclique.
