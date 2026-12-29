---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Générer des enquêtes valides et reproductibles

**En tant que** membre du groupe
**Je veux** que chaque enquête générée soit résoluble, unique et non triviale
**Afin que** la partie ne soit jamais bloquée ou triviale.

## Acceptance

- 10 000 cas générés respectent 100 % des dix invariants : Unicité, Double unicité (motif), Non-trivialité (profondeur ≥ 3), Blanchiment obligatoire, Coût d'élimination ≥ 2, Verrous acycliques (profondeur ≥ 2), Redondance, Budget ≤ 14 manches déplacement inclus, Patience bornée (2 questions/suspect), Pas de lieu mort (POI utile ou `decoy: true` flaggé).
- Même triplet `(seed, contentVersion, generatorVersion)` → cas identique bit pour bit ; sérialisation canonique (clés triées, entiers, UTF-8) comparée par sha256.
