---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Jouer un thème complet conforme au schéma

**En tant que** membre du groupe
**Je veux** jouer une enquête complète dans un manoir pendant un dîner, avec 8 invités et 6 lieux et des textes cosy sans gore
**Afin que** vivre une partie prête à l'emploi.

## Acceptance

- Thème v1 « meurtre pendant un dîner dans un manoir » : 8 invités, 6 lieux (salon, bibliothèque, cuisine, cave, jardin, bureau), narration complète (`briefing`, `intro`, `outro_succes`, `outro_echec`, descriptions, réponses, `foundText`, `revealTemplate`).
- Pack JSON versionné validé au chargement : `schemaVersion` entier, `contentVersion` semver, 8 personnages, 6 lieux, arêtes non orientées connexes sans doublon, chaque lieu ≤ 2 sauts du départ, POIs avec `decoy`.
- Seuls les 5 types de preuves (`PRESENCE`, `ABSENCE`, `TESTIMONY`, `DOCUMENT`, `TRACE_OBJECT`) et les variables `{suspect}`, `{lieu}`, `{creneau}`, `{objet}` sont acceptés ; un pack invalide ne se charge pas (erreur au démarrage).
- Le lexique exclu (sang, cadavre, etc.) est absent des packs, vérifié par la gate ; français, ton cosy.
