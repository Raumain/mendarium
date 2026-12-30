---
status: implemented
---

# Instruction: Compte à rebours de 60 secondes

## Architecture projection

> Tree of the final files. ✅ create · ✏️ modify · ❌ delete

```txt
.
├── packages/protocol/src/index.ts ✏
├── apps/server/src/rooms/manager.ts ✏
├── apps/server/src/privacy/filter.ts ✏
├── apps/server/src/ws.ts ✏
├── apps/server/test/accusation-countdown.test.ts ✅
├── apps/server/test/accusation-countdown-ws.test.ts ✅
├── apps/web/src/host-view.ts ✏
├── apps/web/src/routes/host.tsx ✏
├── apps/web/src/ws/client.ts ✏
└── apps/web/test/host-countdown.test.ts ✅
```

## Test Scope

| Scenario     | Action                  | Observable outcome   | Actor                           |
| ------------ | ----------------------- | -------------------- | ------------------------------- |
| Setup | `RoomManager` avec horloge et timer injectés, room en investigation avec joueurs connectés | room prête, aucun décompte actif | api |
| Happy path | les joueurs connectés verrouillent un couple inexact puis le timer injecté expire à 60 s | `state` porte le décompte ; à l'expiration phase reveal avec verrous et abstentions et `reveal` diffusé | api |
| Edge case | un joueur reconnecté verrouille pendant le décompte | verrou enregistré et compté, `endsAt` inchangé, timer non réarmé | api |
| Edge case | un joueur verrouille le couple exact pendant le décompte | phase reveal immédiate, timer annulé, pas de double révélation | api |
| Edge case | un joueur déconnecté ne revient pas avant l'expiration | son verrou manquant devient abstention dans le reveal | api |
| Edge case | l'hôte rend l'écran avec le décompte actif | le HTML affiche le temps restant en secondes | browser |
| Teardown | fermeture des sockets et arrêt de l'app | aucune connexion ni timer actif | system |

## Wireframe

```txt
┌──────────────────────────────────────────────┐
│ (1) Bandeau : Révélation dans 42 s           │
├──────────────────────────────────────────────┤
│ (2) Carte, journal, frise, manches           │
└──────────────────────────────────────────────┘
```

1. Bandeau : compte à rebours affiché sur l'écran hôte quand `accusationCountdown` est non nul.
2. Corps hôte inchangé : carte, journal, frise, manches.

## Tasks to do

### `1)` Protocole : type et champ d'état du décompte

> Exposer l'échéance du décompte dans l'état public partagé.

1. Dans `packages/protocol/src/index.ts`, ajouter `ACCUSATION_COUNTDOWN_SECONDS = 60`, le type `AccusationCountdown { endsAt: number; durationSeconds: number }` et le champ `accusationCountdown: AccusationCountdown | null` à `PublicState`.
2. Vérifier que `apps/web/src/ws/client.ts` accepte ce champ dans `state` et adapter `parseServerMessage` si nécessaire.

### `2)` Serveur : état, horloge injectable et déclenchement dans le manager

> Armer le décompte quand tous les joueurs connectés ont verrouillé et le faire expirer vers la révélation.

1. Dans `RoomManagerOptions`, ajouter `now?`, `setTimer?`, `clearTimer?` (défauts `Date.now`, `setTimeout`, `clearTimeout`) ; ajouter `accusationCountdown: AccusationCountdown | null` à `Room` et `RoomPrivacyState`, et le recopier dans `publicStateFor`.
2. Ajouter au manager une Map de handles de timer et `setRoomUpdateListener(listener)` ; dans `createApp` (`apps/server/src/ws.ts`), brancher ce listener sur `broadcastRoomUpdate(roomCode)`.
3. Dans `lockAccusation` : sur couple exact, annuler le décompte et révéler comme aujourd'hui ; sinon, si aucun décompte n'est actif et que tous les joueurs connectés (au moins un) ont un verrou, poser `accusationCountdown = { endsAt: now() + 60_000, durationSeconds: 60 }` et armer le timer à 60 000 ms.
4. À l'expiration : si la room est toujours en investigation avec un décompte actif, passer `phase: "reveal"`, `accusations = buildAccusationRecords(room.players.map(p => p.playerId), room.locks)`, vider le décompte, puis notifier le listener.
5. Dans `submitTurn`, annuler le décompte si la résolution passe en `reveal` ; dans `disconnectPlayer` et `resumePlayer`, ne ni réarmer ni annuler le décompte.

### `3)` Interface hôte et diffusion WebSocket

> Annoncer le décompte sur l'hôte et diffuser la révélation à l'expiration.

1. Vérifier dans `ws.ts` que le dernier verrou diffusant le décompte envoie `state` avec `accusationCountdown`, que l'expiration passe par le listener (`state` + `reveal`) et que la reconnexion reçoit le `state` courant.
2. Dans `apps/web/src/host-view.ts`, ajouter `formatHostAccusationCountdown(countdown: AccusationCountdown | null, now: number): string | null` (« Révélation dans N s », plancher 0).
3. Dans `apps/web/src/routes/host.tsx`, exporter `HostAccusationCountdown({ state, now })` (rendu SSR-compatible, tick 1 s via `useEffect` quand le décompte est actif) et l'afficher dans `RoomScreen` tant que `state.accusationCountdown` est non nul.

### `4)` Tests serveur, WS et rendu hôte

> Prouver les scénarios de la story avec horloge et timer injectés.

1. `apps/server/test/accusation-countdown.test.ts` : déclenchement au dernier verrou connecté (couple inexact), pas de décompte sinon ni à 0 connecté ; `endsAt = now + 60_000` et timer armé à 60 000 ms ; verrou d'un joueur reconnecté pendant le décompte compté sans réarmer ; couple exact pendant le décompte → reveal immédiat et timer annulé ; expiration → abstentions pour les verrous manquants, `phase: "reveal"`, listener appelé ; expiration après reveal sans effet ; 20e manche → reveal forcé et décompte annulé ; visibilité via `publicStateFor` sans fuite de locks/accusations avant révélation.
2. `apps/server/test/accusation-countdown-ws.test.ts` : scénario WS complet — 3 joueurs, un déconnecté, décompte annoncé à l'hôte, reconnexion et verrouillage pendant le décompte, expiration → `state` reveal et `reveal` diffusés, abstention pour le déconnecté restant.
3. `apps/web/test/host-countdown.test.ts` : `formatHostAccusationCountdown` et rendu SSR de `HostAccusationCountdown` avec décompte affiché, sans décompte rien.

## Test acceptance criteria

| Task | Acceptance criteria              |
| ---- | -------------------------------- |
| 1 | `PublicState` expose `accusationCountdown` typé et la constante 60 s ; le client WS parse un `state` qui le porte |
| 2 | Le manager arme le décompte au dernier verrou connecté, l'expire vers reveal avec abstentions, l'annule sur couple exact ou reveal forcé |
| 3 | L'hôte affiche « Révélation dans N s » quand le décompte est actif et rien sinon ; l'expiration diffuse state et reveal |
| 4 | Les tests serveur (manager + WS) et le test de rendu hôte passent ; le gate Docker reste vert |
