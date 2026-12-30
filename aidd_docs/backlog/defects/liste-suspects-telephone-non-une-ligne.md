---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/des-textes-courts-sur-le-telephone.md
---

# Defect: La liste des suspects du téléphone n'est pas en lignes fixes d'une ligne

## Context

Téléphone, onglet Enquête, sous-onglet Suspects (`apps/web/src/routes/play.tsx`).

## Expected

Story `des-textes-courts-sur-le-telephone` et PRD « Écrans, confidentialité et continuité » : les écrans de listes (suspects, lieux, preuves, carnet) sont en format fixe, une ligne par élément, scrollables.

## Actual

Chaque suspect est rendu dans un élément `phone-list-narrative` avec `NarrativeText`, qui replie le texte concaténé (nom, rôle, lieu, alibi déclaré, faits objectifs) sur plusieurs lignes (`apps/web/src/routes/play.tsx:425-435`, `apps/web/src/play.ts:325-336`). Le test `apps/web/test/phone-layout.test.ts` couvre les lignes de lieu mais pas les suspects.

## Reproduction

1. Lancer une partie avec des suspects ayant un alibi déclaré de 5 créneaux et des faits objectifs.
2. Ouvrir le téléphone, onglet Enquête → Suspects.
3. Constater que la ligne suspect se replie sur plusieurs lignes au lieu d'une seule ligne de liste fixe.

## Impact

Lisibilité mobile et cohérence avec la règle des listes à format fixe ; écart avec l'acceptation de la story `des-textes-courts-sur-le-telephone`.

## Evidence

- `apps/web/src/routes/play.tsx:425-435`
- `apps/web/src/play.ts:325-336`
- `apps/web/test/phone-layout.test.ts`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, Findings.

## Verification

Un test vérifie que chaque ligne suspect utilise le format de liste fixe (une ligne, classe dédiée) et ne se replie pas ; le gate reste vert.
