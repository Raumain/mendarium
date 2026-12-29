---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Garantir la confidentialité avant la révélation

**En tant que** membre du groupe
**Je veux** que le coupable, la timeline réelle et les lectures des autres restent secrets avant la révélation
**Afin que** l'enquête reste collective.

## Acceptance

- Avant la révélation, aucun client ne reçoit la solution ni la lecture privée d'un autre joueur ; seul l'acteur reçoit ses propres lectures.
- L'écran hôte ne reçoit jamais les lectures privées.
- Un test vérifie l'absence de secret dans les payloads client avant la révélation.
- Après le début de la révélation, toute soumission est rejetée en `PHASE_CLOSED` sans mutation d'état.
