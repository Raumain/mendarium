---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Retrouver ma session après veille, perte de réseau ou rechargement

**En tant que** joueur
**Je veux** retrouver ma session après une veille, une perte de réseau ou un rechargement
**Afin que** ne pas perdre ma place.

## Acceptance

- Un jeton de session en `localStorage` est rejoué à la reconnexion ; le joueur retrouve avatar, crédits et dossier privé.
- À la reconnexion, le téléphone rattrape résultat et lecture privée dans le carnet.
