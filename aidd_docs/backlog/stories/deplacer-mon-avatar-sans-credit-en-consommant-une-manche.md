---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Déplacer mon avatar sans crédit en consommant une manche

**En tant que** joueur
**Je veux** déplacer mon avatar sans dépenser de crédit mais en consommant une manche
**Afin que** la carte compte sans bloquer l'enquête.

## Acceptance

- Un déplacement = 1 saut vers un lieu adjacent, sans diagonale ni tarif forfaitaire, pour un seul avatar (jamais le groupe).
- 0 crédit, 1 manche ; le joueur qui déplace confirme sur son téléphone ; le serveur valide l'adjacence et le budget de manches puis diffuse à tous les écrans.
- Une manche sans action est perdue ; aucun minuteur réel.
