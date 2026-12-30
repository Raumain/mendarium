---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/schema-noms-en-dur-non-verifies.md
---

# Task: Étendre la vérification des noms en dur dans le pack

## Outcome

Le schéma refuse un nom de personnage ou de lieu codé en dur dans tous les champs textuels du pack, y compris la narration, les descriptions de lieu, les `foundText`, les libellés et les méthodes.

## Scope

- Includes: `packages/content/src/schemas.ts` — appliquer le contrôle des noms en dur à `narration.briefing/intro/outro_*`, `locations[].description`, `narration.pois.*.foundText`, `secrets.label`, `mobiles.label`, `mobiles.method` ; tests de mutation dans `packages/content/test/theme-pack.test.ts`.
- Excludes: modifier le pack manoir lui-même, changer le schéma JSON ou ses versions.

## Done When

- Un test par champ nouvellement couvert insère un nom de personnage ou de lieu en dur et attend un rejet de `validateThemePack`.
- Le pack manoir actuel reste valide.
- Le gate reste vert.

## Completion Evidence

- Tests de mutation ajoutés.
- Sortie verte du gate.
