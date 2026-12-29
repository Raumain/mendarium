---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Voir et copier la seed et rejouer une enquête par URL

**En tant qu'** organisateur
**Je veux** voir et copier la seed, et rejouer une enquête par URL
**Afin que** partager ou rejouer exactement la même enquête.

## Acceptance

- La seed est affichée et copiable sur l'hôte.
- Ouvrir `/host?seed=...&theme=...` rejoue exactement la même enquête (même coupable) à versions égales ; identité = `(seed, contentVersion, generatorVersion)`.
- Un thème inconnu affiche une erreur explicite listant les thèmes disponibles, sans crash ni repli silencieux.
- Après 200 tentatives dérivées de la même seed sans enquête valide : erreur typée et message « cette seed ne produit pas d'enquête valide, rechargez » ; la seed n'est jamais modifiée silencieusement.
