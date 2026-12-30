---
status: implemented
---

# Instruction: Corrections de la revue Round 4

## Architecture projection

> Tree of the final files. ✅ create · ✏️ modify · ❌ delete

```txt
.
├── apps/server/src/rooms/manager.ts ✏
├── apps/server/test/accusation-countdown.test.ts ✏
├── apps/server/test/accusation-countdown-ws.test.ts ✏
├── apps/web/src/ws/client.ts ✏
├── apps/web/src/routes/host.tsx ✏
└── apps/web/test/ws-client.test.ts ✏
```

## Test Scope

| Scenario     | Action                  | Observable outcome   | Actor                           |
| ------------ | ----------------------- | -------------------- | ------------------------------- |
| Setup | `RoomManager` avec horloge et timer injectés, room en investigation | room prête | api |
| Happy path | un joueur verrouille un couple inexact puis l'autre se déconnecte | décompte armé à `now + 60 000`, `publicStateFor` l'expose, expiration → reveal avec abstention | api |
| Edge case | un joueur déjà verrouillé se reconnecte alors que personne n'est connecté | décompte armé à la reconnexion | api |
| Edge case | déconnexion ou reconnexion pendant un décompte actif | `endsAt` et timer inchangés | api |
| Edge case | `state` WS avec `accusationCountdown` absent ou mal formé | `parseServerMessage` renvoie `null` | api |
| Edge case | `HostAccusationCountdown` rendu avec `now` fourni | texte calculé depuis `now`, tick non démarré | browser |
| Teardown | fermeture des sockets et arrêt de l'app | aucune connexion ni timer actif | system |

## Tasks to do

### `1)` Manager : réévaluer l'armement du décompte sur déconnexion et reconnexion

> Armer le décompte dès que les joueurs connectés restants ont tous verrouillé.

1. Extraire l'armement dans `startAccusationCountdownIfReady(room)` : n'arme que si `phase === "investigation"`, `accusationCountdown === null`, au moins un connecté et tous les connectés verrouillés ; pose `endsAt = now() + 60_000`, `durationSeconds: 60` et arme le timer de 60 000 ms.
2. L'appeler dans `lockAccusation`, `disconnectPlayer` et `resumePlayer` ; ne jamais réarmer un décompte actif ni l'annuler sur déconnexion/reconnexion.

### `2)` Client WS : validation stricte de `accusationCountdown`

> Rejeter un `state` dont `accusationCountdown` est absent ou invalide.

1. Dans `apps/web/src/ws/client.ts`, exiger la présence du champ : `null` ou objet `{ endsAt: nombre fini, durationSeconds: nombre fini > 0 }` ; sinon `parseServerMessage` renvoie `null`.
2. Ajouter les tests de parsing (présent valide, `null`, absent, mal formé) dans `apps/web/test/ws-client.test.ts`.

### `3)` Hôte : respecter la prop `now` dans le tick du décompte

> Utiliser l'horloge injectée quand `now` est fournie et ne démarrer le tick que sans `now` et avec un décompte actif.

1. Dans `HostAccusationCountdown` (`apps/web/src/routes/host.tsx`), calculer l'affichage à partir de `nowProp` si fournie, sinon de l'état du tick ; dépendre de `nowProp` et d'un booléen `hasCountdown`, pas de l'objet décompte.
2. Garder le rendu SSR inchangé.

### `4)` Tests serveur du déclenchement sur déconnexion/reconnexion

> Prouver l'armement par déconnexion, par reconnexion et la stabilité d'un décompte actif.

1. Dans `apps/server/test/accusation-countdown.test.ts` : déconnexion du dernier joueur non verrouillé → décompte armé, `publicStateFor` l'expose, expiration → abstention ; `resumePlayer` d'un joueur verrouillé seul connecté → décompte armé ; déconnexion/reconnexion pendant un décompte actif → `endsAt` et timer inchangés.
2. Dans `apps/server/test/accusation-countdown-ws.test.ts` : déconnexion du joueur non verrouillé → l'hôte reçoit un `state` avec décompte, expiration → `state` reveal et `reveal` avec abstention.

## Test acceptance criteria

| Task | Acceptance criteria              |
| ---- | -------------------------------- |
| 1 | La déconnexion d'un joueur non verrouillé arme le décompte quand les connectés restants ont tous verrouillé ; la reconnexion d'un joueur verrouillé l'arme aussi ; un décompte actif n'est ni réarmé ni annulé |
| 2 | `parseServerMessage` accepte un `state` avec décompte valide ou `null` et rejette absent ou mal formé |
| 3 | `HostAccusationCountdown` utilise `now` fourni sans tick, ne redémarre pas l'intervalle à chaque `state` et garde le rendu SSR |
| 4 | Les tests manager, WS et client WS passent ; le gate Docker complet reste vert |
