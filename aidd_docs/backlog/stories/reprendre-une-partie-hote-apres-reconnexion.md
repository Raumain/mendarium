---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Reprendre une partie hôte après reconnexion

**En tant qu'** organisateur
**Je veux** retrouver ma partie hôte après un rechargement ou une coupure
**Afin que** ne pas perdre l'écran partagé.

## Acceptance

- Un jeton de session hôte persistant est stocké dans `localStorage`.
- L'hôte rejoint la salle par le code dans l'URL et rattrape l'état complet à la reconnexion.
- L'hôte est un client comme les autres et n'a aucun pouvoir d'action.
