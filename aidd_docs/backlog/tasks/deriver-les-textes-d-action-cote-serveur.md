---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/defects/texte-des-actions-redige-par-le-client.md
---

# Task: Dériver les textes d'action côté serveur

## Outcome

Le fait public et la lecture privée des actions Fouille, Analyse et Archives sont dérivés côté serveur de la preuve générée et de la narration du pack ; les textes narratifs fournis par le client ne sont plus recopiés.

## Scope

- Includes: `apps/server/src/machine/round-resolution.ts:411-414,480` (dérivation par preuve/cible/famille depuis l'investigation et le pack, sur le modèle de `resolveInterrogation`) ; `apps/server/src/rooms/messages.ts:173-180,207` et `packages/protocol/src/index.ts:333-345` (retirer ou ignorer `publicText`/`privateText` pour les actions) ; tests serveur vérifiant qu'un texte client arbitraire n'entre ni dans le journal ni dans la lecture.
- Excludes: refonte de la narration, interrogation (déjà dérivée du pack), anti-triche (non-goal).

## Done When

- Un test envoie un `submit` avec des `publicText`/`privateText` arbitraires pour un POI, une analyse et des archives et constate que le journal public et la lecture privée contiennent les textes dérivés du pack, pas les textes client.
- Les tests existants des actions de rôle restent verts.
- Le gate reste vert.

## Completion Evidence

- Tests serveur ajoutés pour les trois familles concernées.
- Sortie verte du gate.
