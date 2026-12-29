---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Rejoindre une partie avec un code

**En tant qu'** joueur
**Je veux** rejoindre une partie avec un code
**Afin que** jouer depuis mon téléphone.

## Acceptance

- Un code inconnu affiche « Partie introuvable — vérifie le code » et permet une nouvelle saisie, sans création automatique de salle.
- Seule la phase `lobby` accepte de nouveaux sièges ; un 5e joueur reçoit `ROOM_FULL` et la salle reste inchangée.
- Après lancement, un jeton de session ne reprend qu'un siège existant.
