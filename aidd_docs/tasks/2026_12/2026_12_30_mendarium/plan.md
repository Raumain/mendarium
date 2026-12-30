---
objective: "Quand tous les joueurs connectés ont verrouillé, l'hôte affiche un compte à rebours de 60 s, un joueur reconnecté peut encore verrouiller, et à l'expiration les verrous manquants deviennent des abstentions puis la révélation démarre."
status: implemented
---

# Plan: Implémenter le compte à rebours de 60 secondes

Source: aidd_docs/backlog/tasks/implementer-le-compte-a-rebours-de-60-secondes.md

## Phases

| #   | Phase                   | File                         | Depends on |
| --- | ----------------------- | ---------------------------- | ---------- |
| 1   | compte-a-rebours-60s    | [`phase-1.md`](./phase-1.md) | none       |
| 2   | corrections-revue-4     | [`phase-2.md`](./phase-2.md) | 1          |

## External sources

| URL   | What it settled   |
| ----- | ----------------- |
| none  | none              |

## Impact

| Category                                           | Verdict and evidence | Handled in         |
| -------------------------------------------------- | -------------------- | ------------------ |
| runtime | none — pas de dépendance hors dépôt ; le timer standard est remplacé par un timer injecté dans les tests | none |
| regression | medium — `lockAccusation`, `submitTurn`, `filterOutboundMessages` et le rendu hôte sont modifiés ; les tests accusation/revelation/accusation-ws existants couvrent ces zones et le gate les rejoue | 1 |
| architecture | additif — champ `accusationCountdown` dans `PublicState`/`RoomPrivacyState` et listener manager → `createApp` ; aucune frontière dependency-cruiser franchie | 1 |
| documentation | none — pas de documentation utilisateur à modifier ; la mémoire projet ne décrit pas l'accusation | none |

## Rules

| Rule   | Why it applies |
| ------ | -------------- |
| Le serveur fait foi ; le front est un client bête | le décompte est décidé et expire côté serveur, l'hôte n'affiche que l'échéance diffusée |
| Aucune assertion temporelle : horloge injectée, pas de minuteur réel dans les tests | l'expiration est pilotée par une horloge et un timer injectés dans `RoomManager` |
| Confidentialité : les verrous restent cachés jusqu'à la révélation | le décompte ne publie ni `locks` ni `accusations` ; seul le `reveal` en phase reveal les expose |
| Docker partout | le gate tourne via `docker compose`, jamais sur l'hôte |

## Decisions

| Decision   | Why   |
| ---------- | ----- |
| Le décompte est un champ `accusationCountdown` de `PublicState` (`{ endsAt, durationSeconds }`), diffusé par `state` | il survit à la reconnexion du joueur et de l'hôte sans message éphémère perdu |
| Le timer est possédé par `RoomManager` (options `now`, `setTimer`, `clearTimer`) et notifie `createApp` via `setRoomUpdateListener` qui appelle `broadcastRoomUpdate` | le manager reste testable sans sockets ; l'expiration diffuse `state` + `reveal` par le chemin existant |
| Une fois armé, le décompte n'est ni réarmé par un lock ni annulé par une reconnexion ; seules la révélation immédiate sur couple exact et la révélation forcée de la 20e manche l'annulent | conforme à la spec : le décompte court jusqu'à son expiration |
