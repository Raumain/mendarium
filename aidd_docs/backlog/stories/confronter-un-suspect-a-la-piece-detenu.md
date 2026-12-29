---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Confronter un suspect à une pièce détenue

**En tant que** joueur
**Je veux** ne confronter un suspect à une pièce que si je détiens la pièce contredite
**Afin que** la vérité se débloque par l'enquête.

## Acceptance

- La confrontation n'est possible que si le joueur détient la pièce contredite.
- Jouer la confrontation établit le secret du suspect : `SECRET_REVEALED`, fait public avec `revealTemplate` dans le journal, annotation automatique du carnet.
- Le secret établi est un fait objectif (« X cachait une dette »), pas un verdict d'innocence.
