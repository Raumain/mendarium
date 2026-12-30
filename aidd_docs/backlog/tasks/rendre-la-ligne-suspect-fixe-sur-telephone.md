---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/liste-suspects-telephone-non-une-ligne.md
---

# Task: Rendre la ligne suspect fixe sur le téléphone

## Outcome

La liste des suspects sur le téléphone affiche chaque suspect sur une ligne fixe d'une seule ligne, en format de liste scrollable conforme au PRD.

## Scope

- Includes: `apps/web/src/routes/play.tsx:425-435`, `apps/web/src/play.ts:325-336`, styles associés dans `apps/web/src/styles.css`, test dans `apps/web/test/phone-layout.test.ts`.
- Excludes: refonte visuelle, autres écrans de liste sauf vérification de non-régression, autres findings.

## Done When

- Chaque ligne suspect utilise le format de liste fixe (une ligne, pas de bloc narratif multi-lignes).
- Un test couvre la ligne suspect (rendu et/ou règle CSS) et vérifie qu'elle ne se replie pas.
- Le gate reste vert.

## Completion Evidence

- Test ajouté dans `phone-layout.test.ts`.
- Sortie verte du gate.
