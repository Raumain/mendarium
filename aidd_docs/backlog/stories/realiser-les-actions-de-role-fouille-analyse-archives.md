---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Réaliser les actions de rôle Fouille, Analyse, Archives

**En tant que** joueur
**Je veux** fouiller, analyser une pièce ou consulter un registre avec le rôle correspondant
**Afin que** obtenir des faits et des lectures privées.

## Acceptance

- Chaque action consomme 1 crédit de sa famille et exige la carte de rôle correspondante.
- Chaque action produit un fait public (journal + frise) et une lecture privée à l'acteur.
- Analyser une pièce prouvant un secret émet `SECRET_REVEALED {suspect, secretId}` et publie le fait correspondant.
