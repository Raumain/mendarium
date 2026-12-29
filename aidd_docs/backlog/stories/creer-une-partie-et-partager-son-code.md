---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Créer une partie et partager son code

**En tant qu'** organisateur
**Je veux** créer une partie et partager son code
**Afin que** 2 à 4 joueurs la rejoignent sans installation.

## Acceptance

- L'écran « nouvelle partie » propose le choix du thème et une seed optionnelle.
- La partie expose un code de 5 caractères non devinable, unique par instance.
- L'URL hôte sans code de salle affiche l'écran « nouvelle partie » ; si un jeton de session hôte existe, la reprise de sa partie est proposée.
