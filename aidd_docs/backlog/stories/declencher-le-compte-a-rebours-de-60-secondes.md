---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Déclencher le compte à rebours de 60 secondes

**En tant que** membre du groupe
**Je veux** un compte à rebours de 60 secondes annoncé sur l'hôte quand tous les joueurs connectés ont verrouillé
**Afin que** clore les derniers hésitants sans bloquer la révélation.

## Acceptance

- Quand tous les joueurs connectés ont verrouillé, un compte à rebours de 60 secondes est annoncé sur l'écran hôte.
- Un joueur qui revient pendant le compte à rebours peut encore verrouiller.
- À l'expiration, les verrous manquants deviennent des abstentions (échec) et la révélation démarre.
