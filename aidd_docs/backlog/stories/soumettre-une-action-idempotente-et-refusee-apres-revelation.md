---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Soumettre une action de façon idempotente et refusée après révélation

**En tant que** joueur
**Je veux** que mes actions soient traitées une seule fois et qu'une action tardive ne corrompe pas la partie
**Afin que** jouer sereinement malgré les coupures.

## Acceptance

- Chaque soumission porte un identifiant d'action côté client ; un rejeu ne produit pas de double effet.
- Toute soumission reçue après le début de la révélation est rejetée en `PHASE_CLOSED` sans mutation d'état.
- Le serveur est autoritaire : à la réception, l'action est engagée.
