# Project Brief

## What it is

- Jeu d'enquête multijoueur en navigateur, à écrans séparés : un écran hôte (carte, faits publics, narration) et 2 à 4 téléphones joueurs, servis par un seul site.
- v1 : mode coopératif, un seul thème, français uniquement ; 80 % des joueurs sur iPhone (iOS Safari, onglet, sans PWA installée).

## Why it exists

- Enquêtes générées procéduralement à partir d'un seed : une partie rejouable sans contenu écrit à la main.
- La solution et les données privées d'un joueur ne quittent jamais le serveur avant la révélation.

## Domain language

| Term | Meaning |
| --- | --- |
| room | Partie en cours, tenue en mémoire serveur ; code à 5 caractères, détruite après 30 min d'inactivité et à chaque redémarrage |
| hôte | Écran partagé (route `/host`) : carte, faits publics, narration |
| joueur | Téléphone (route `/play`), 2 à 4 par room |
| jeton de session | Identifiant par joueur stocké en `localStorage`, renvoyé à la reconnexion pour retrouver avatar, crédits et dossier privé |
| seed | Graine explicite d'une enquête ; rend génération et tests reproductibles |
| révélation | Phase à partir de laquelle la solution et les données privées peuvent sortir du serveur |

## Key features

- Génération procédurale d'enquêtes à partir d'un seed.
- Écran hôte et téléphones joueurs synchronisés par WebSocket.
- Moteur d'enquête pur, déterministe, validé par énumération exhaustive.
- Reconnexion d'un joueur par jeton, sans intervention.
