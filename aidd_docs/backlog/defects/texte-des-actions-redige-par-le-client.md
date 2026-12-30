---
type: defect
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
related_to:
  - aidd_docs/backlog/stories/realiser-les-actions-de-role-fouille-analyse-archives.md
  - aidd_docs/backlog/stories/n-afficher-que-des-faits-objectifs-sans-verdict-d-innocence.md
---

# Defect: Le fait public et la lecture privée des actions sont rédigés par le client

## Context

Action `submit` de type `action` pour une famille Fouille, Analyse ou Archives (point d'intérêt, objet analysé, registre archivé) reçue par le serveur.

## Expected

Le serveur fait foi et la narration provient du pack : le fait public et la lecture privée d'une action sont dérivés côté serveur de la preuve générée et des gabarits du pack (`foundText`, `answerTemplates`, `revealTemplate`), comme l'interrogatoire. Le client ne rédige ni le journal public ni la lecture privée (spec « Narration du pack », « Continuité et autorité » ; PRD « Le serveur fait foi », « faits objectifs »).

## Actual

`SubmittedTurn` porte `publicText` et `privateText` fournis par le client (`packages/protocol/src/index.ts:333-345`). `apps/server/src/rooms/messages.ts:173-180,207` les normalise et les transmet ; `apps/server/src/machine/round-resolution.ts:411-414,480` utilise `interrogationOutcome` pour l'interrogatoire mais retombe sur `turn.publicText` / `turn.privateText` pour toutes les autres actions.

## Reproduction

1. Envoyer un `submit` `action` famille `Fouille` sur un POI avec `publicText: "texte arbitraire"` et `privateText: "lecture arbitraire"`.
2. Lire le journal public de l'hôte et la lecture privée du joueur.
3. Constater que les textes arbitraires sont enregistrés.

## Impact

Un client peut écrire n'importe quel texte dans le journal public et sa lecture privée ; la narration du pack n'est pas appliquée aux actions Fouille/Analyse/Archives ; l'invariant « faits objectifs » n'est plus garanti côté serveur.

## Evidence

- `packages/protocol/src/index.ts:333-345`
- `apps/server/src/rooms/messages.ts:173-180,207`
- `apps/server/src/machine/round-resolution.ts:411-414,480`
- `aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md`, Round 3, Findings.

## Verification

Tests serveur : un `submit` avec des textes client arbitraires produit un fait public et une lecture privée issus du pack/des faits générés, sans les textes arbitraires ; le gate reste vert.
