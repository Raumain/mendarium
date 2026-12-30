# Review: alimenter un journal public et une frise chronologique

- Rounds: 5
- Started: 2026-12-30

## Round 1 · r-7f3a

- Date: 2026-12-30
- By: Raumain
- Diff: `main...HEAD`
- Axes: code, functional, relevancy
- Verdict: changes-requested
- Score: 1/1 met, 0 unmet, 0 unverified at runtime, 0 out of the diff

### Criteria

- [x] Chaque action produit un fait public ajouté au journal et une mise à jour de la frise sur l'hôte — `apps/server/src/rooms/manager.ts:327-382` (submitTurn → journal/frise), `apps/server/src/ws.ts:222-223` (broadcast to all bound sockets incl. host), `apps/web/src/routes/host.tsx:404-430` (host renders journal/frise), `apps/server/test/journal-frise.test.ts:54-145,299-400` (manager + WS host receive journal/frise). The WS test exercises a `move` (production has no role-card assignment yet); the `action` path is covered at manager level via the test seam. Green gate output was supplied by the caller, not independently re-run here.

### Findings

- `apps/server/src/rooms/messages.ts:265` : `submit` is accepted in `lobby` phase — only `reveal` closes submissions (`state-machine.ts:23`). A `move` needs no role card, so a joined player can consume rounds and publish journal/frise entries before the host launches; 20 such moves drive `turnsRemaining` to 0, force `reveal` (`round-resolution.ts:145-166`) and return the `reveal` payload (culprit, timeline) in the actor's reply, bypassing the confidentiality invariant. → Gate the turn on `phase === "investigation"` at the room/handler layer (adjust the lobby acceptance test in `round-resolution.test.ts:187` if the guard moves into the machine) — 🔴 critical, error-handling
- `packages/protocol/src/index.ts:215-229` : `SubmittedTurn` makes the client author `publicText`/`privateText` and identifies no action target (POI, suspect, question, location). The server records arbitrary strings as the "fait public" and "lecture privée" (`round-resolution.ts:111-115`); `messages.ts:76-89` only checks non-empty. Contradicts the spec (pack narration `answerTemplates`/`foundText` interpolated from generated facts; server authority; objective facts only) and leaves no target to validate later without breaking the wire contract; no length bound. → Decide the contract (product/plan): carry the action target and have the server derive journal fact + private reading from the investigation/pack; at minimum bound and reject verdict-like text. Not an executor patch until the plan decides the payload — 🟡 major, architecture
- `apps/server/src/ws.ts:216-223` : on `submit`, other sockets receive only `{type:"state"}`. `SECRET_REVEALED` is emitted by `filterOutboundMessages` only to the actor's direct reply; host and other players get it only after a later reconnect/state-filtered message. The spec makes `SECRET_REVEALED` a server-emitted protocol event (`factId`-deduped), not a client-derived one. → Broadcast the derived protocol messages per binding (at least `state` + `secret_revealed`, private readings only to their actor) instead of raw `publicStateFor` — 🟡 major, architecture
- `apps/server/src/rooms/manager.ts:331-335` : `submitTurn` takes `submission` (which embeds `turn`) and a second `RoundTurn`; `submission.turn` is unused, so two copies of the turn can diverge. → Accept `actionId` + `turn`, or build `RoundTurn` inside the manager from `submission.turn` + actorId — 🟢 minor, code-health
- `apps/server/src/rooms/messages.ts:29-37` + `apps/web/src/new-game.ts:8-29` : French error strings are duplicated and already diverge (`PHASE_CLOSED`: "La partie est close." vs "La partie est terminée."); `applySubmission`'s `PHASE_CLOSED` omits `message` while other errors include it (`messages.ts:290-300`). → Pick one source of truth (server message or client map) and return it consistently — 🟢 minor, code-health
- `apps/server/src/rooms/manager.ts:58,141` : `initialRoleCardHolders` is a test-only option on production surface. Justified today (no role-card message exists yet), but retire it when the "prendre/déposer une carte de rôle" story lands — 🟢 minor, rot

### Process note

- The executor ran Biome on the host. `aidd_docs/memory/architecture.md` requires Docker-only (`docker compose`); process breach, no code impact.

## Round 2 · r-9b4d

- Date: 2026-12-30
- By: Raumain
- Diff: `main...HEAD`
- Axes: code, functional, relevancy
- Verdict: approve
- Score: 1/1 met, 0 unmet, 0 unverified at runtime, 0 out of the diff

### Criteria

- [x] Chaque action produit un fait public ajouté au journal et une mise à jour de la frise sur l'hôte — `apps/server/src/rooms/messages.ts:290-320` (submit joueur → `manager.submitTurn`), `apps/server/src/rooms/manager.ts:331-385` (`submitTurn` → `submitRoundTurn`, journal/frise/budget persistés dans la room), `apps/server/src/machine/round-resolution.ts:81-151` (garde `phase === "investigation"` sans mutation, fait public + entrée de frise, fait secret + entrée de frise), `apps/server/src/ws.ts:125-141,245-247` (`broadcastRoomUpdate` envoie `state`, `secret_revealed`, `reveal` à l'hôte et aux autres joueurs, jamais `private_reading`), `apps/web/src/routes/host.tsx:404-430` (l'hôte rend journal et frise depuis `state`), `apps/server/test/journal-frise.test.ts:75-106,166-215,412-564` (action/secret/move côté manager, lobby refusé `PHASE_CLOSED` sans mutation, WS: hôte et joueur 2 reçoivent journal, frise et `secret_revealed`, aucune fuite de `privateText`). Gate re-run independently on the candidate: `docker compose build gate && docker compose run --rm gate bun run gate` → biome, tsc, knip, depcruise clean; 165 pass / 0 fail, 3874 expect() calls, 19 files.

## Round 3 · r-b84e

- Date: 2026-12-30
- By: Raumain
- Diff: `main...HEAD` plus the working tree (revue de l'ensemble de la codebase)
- Axes: code, functional, relevancy
- Verdict: changes-requested
- Score: 14/18 met, 3 unmet, 1 unverified at runtime, 0 out of the diff

### Criteria

- [x] 10 000 enquêtes générées respectent les dix invariants du contrat de validation — run sur le head courant : `GATE_PROP_RUNS=10000 bun test packages/engine/test/invariants.prop.test.ts` → 7 pass / 0 fail (10 000 itérations, 6,2 s) ; `packages/engine/src/validator.ts:1012-1309` (10 checks), `packages/engine/test/invariants.prop.test.ts:14-96` (assert strict, profondeur ≥ 3, verrous ≥ 2, budget ≤ 14, 16 preuves, 4 suspects, 6 lieux). Le gate par défaut reste à 2 000 (voir Findings).
- [x] Reproductibilité bit-à-bit du triplet (seed, contentVersion, generatorVersion) ; seed invalide → erreur typée, message exact, seed inchangée — `packages/engine/test/determinism.prop.test.ts:63-120` ; `packages/engine/src/generator.ts:30-52,813-829` (`NoValidInvestigationError`, 200 tentatives) ; `apps/server/test/room-creation.test.ts` (message exact) ; `apps/web/src/new-game.ts:43-48`, `apps/web/src/routes/host.tsx:179-182` (message serveur affiché, seed conservée). Gate : pass.
- [x] Pack de thème conforme : 8 personnages, 6 lieux, graphe connexe ≤ 2 sauts, 5 types de preuves, variables autorisées, lexique exclu, `schemaVersion` refusée — `packages/content/src/schemas.ts:25-64,316,359,451-509,786-795` ; `packages/content/src/theme/manoir.json` ; `packages/content/test/theme-pack.test.ts` ; `packages/content/src/index.ts:1-17` (validation au chargement, `getTheme` lève « Thème inconnu … Thèmes disponibles »). Gate : pass.
- [x] Lobby : création thème/seed, reprise hôte par jeton, code inconnu « Partie introuvable — vérifie le code » + ressaisie, thème inconnu explicite, lancement par l'hôte seul dès 2 connectés, 5e joueur `ROOM_FULL`, aucun siège après lancement — `apps/server/src/rooms/manager.ts:226-440`, `apps/server/src/rooms/session.ts`, `packages/protocol/src/index.ts:30-57` ; `apps/server/test/room-creation.test.ts`, `ws-lobby.test.ts`, `player-seat.test.ts`, `game-start.test.ts` ; `apps/web/test/host-entry.test.ts`. Gate : pass.
- [x] Horloge et crédits : 20 manches, 15 crédits (4/5/3/3), marge de 5 déplacements, pas d'emprunt, déplacement 1 saut/1 avatar, passer la manche gratuit, épuisement des crédits n'accuse pas — `packages/engine/src/types.ts:202-211`, `apps/server/src/machine/turn-budget.ts:1-145`, `apps/server/src/machine/round-resolution.ts:318-389` ; `apps/server/test/turn-budget.test.ts`, `round-resolution.test.ts`, `pass-turn.test.ts`. Gate : pass.
- [x] Rôles : 4 cartes en réserve visibles sur l'hôte, 0..4 par joueur, prise/dépôt gratuits et réversibles, 4e rôle utilisable à 3 joueurs, lectures privées attachées au joueur — `apps/server/src/machine/turn-budget.ts:28-57`, `apps/server/src/rooms/manager.ts:416-462`, `apps/web/src/routes/host.tsx:847-864` ; `apps/server/test/role-cards.test.ts`, `role-cards-ws.test.ts`. Gate : pass.
- [x] Actions serveur : cible présente dans le lieu de l'avatar, 2 questions/suspect global, 4 familles, confrontation soumise à la pièce détenue, secret via `secret_revealed` + fait `revealTemplate` + annotation, verser au dossier volontaire/irréversible/gratuit/hors manche — `apps/server/src/machine/round-resolution.ts:173-399`, `interrogation.ts`, `secret-discovery.ts`, `rooms/manager.ts:562-590` ; tests `action-location`, `interrogation`, `confrontation`, `role-actions`, `publish-reading`. Gate : pass. (Réserves sur le texte client → Findings.)
- [ ] Téléphone : carte de rôle + crédits + action contextuelle, suspects, lieux/POIs, dossier + lectures privées, carnet/frise, accusation, aucune saisie longue — gap : aucun bouton ne déclenche Fouille, Interrogatoire, Analyse, Archives ni confrontation ; l'onglet Action n'a que déplacement, passer la manche et cartes de rôle (`apps/web/src/routes/play.tsx:75-88,290-377`), et `apps/web/src/play.ts:124-146` ne construit que `move`/`pass`. Le serveur accepte ces actions, mais aucun client ne peut les émettre.
- [x] Confidentialité avant révélation : aucun payload client ne porte la solution ni les lectures d'autrui, l'hôte ne reçoit jamais les lectures, `secret_revealed` émis par le serveur — `apps/server/src/privacy/filter.ts:65-239`, `apps/server/src/ws.ts:116-148,245-252` ; tests `privacy`, `private-reading`, `revelation`. Gate : pass.
- [ ] Accusation : verrou individuel caché sans correction ; la partie est résolue dès qu'un joueur nomme le couple exact et la révélation démarre — gap : `apps/server/src/rooms/manager.ts:508-551` enregistre le verrou sans jamais le comparer à `culpritId`/`mobileId` ni passer en `reveal` ; `apps/server/src/ws.ts:253-261` ne diffuse qu'un `state` ; `apps/server/src/privacy/filter.ts:236-239` n'émet `reveal` que si `phase === "reveal"`, phase atteinte seulement par l'épuisement de la 20e manche. `isResolutionResolved` n'est utilisé que pour le champ `resolved` du payload (`filter.ts:187`).
- [ ] Compte à rebours de 60 s quand tous les joueurs connectés ont verrouillé, verrouillage encore possible pendant le décompte, expiration → abstentions + révélation — gap : absent du serveur et du client (aucun timer, message, état de deadline ni test ; grep `countdown`/`60 s`/`60000` sans résultat ; l'histoire `aidd_docs/backlog/stories/declencher-le-compte-a-rebours-de-60-secondes.md` n'a aucun code).
- [x] 20e manche entièrement résolue avant l'accusation forcée, verrous manquants enregistrés comme abstentions — `apps/server/src/machine/round-resolution.ts:382-397,485-497`, `turn-budget.ts:142-145` ; `apps/server/test/round-resolution.test.ts:65-115`, `pass-turn.test.ts:137-162`. Gate : pass.
- [x] Révélation simultanée sur l'hôte : coupable, timeline réelle, preuves décisives, chemin de chaque joueur, accusations individuelles, score coopératif résolu + manches restantes /20 — `apps/web/src/routes/host.tsx:344-500`, `apps/web/src/host-view.ts:97-101,115-235`, `apps/server/src/privacy/filter.ts:155-239` ; tests web `revelation`, `cooperative-score`, serveur `revelation`, `cooperative-score`. Gate : pass.
- [x] Continuité : reconnexion joueur/hôte restaure session et état complet, soumissions idempotentes, soumission après révélation `PHASE_CLOSED` sans mutation — `apps/server/src/ws.ts:160-250`, `rooms/session.ts`, `machine/state-machine.ts` ; tests `session-reconnect`, `host-reconnect`, `round-resolution`, `state-machine`, web `reconnect`. Gate : pass.
- [x] Convoquer tout le monde : gratuit, sans manche, unanimité, refus ne bloque rien, refaisable sans cooldown — `apps/server/src/machine/convocation.ts`, `rooms/manager.ts:464-506` ; tests `convocation`, `convocation-ws`. Gate : pass.
- [x] Écrans et ton : hôte avec carte 6 lieux, avatars, jetons suspects, POIs, réserve de rôles, journal, frise, narration, manches, crédits, seed copiable ; aucun badge « blanchi »/« innocent » ; interface en français ; blocs narratifs téléphone bornés à 3 lignes — `apps/web/src/routes/host.tsx:682-949`, `host-map.tsx`, `play.tsx:90-92`, `styles.css:2002-2003` (`line-clamp: 3`) ; tests `host-map`, `host-view`, `phone-layout`. Gate : pass.
- [x] Le gate passe : reproductibilité, idempotence, confidentialité, validation des packs — `docker compose run --rm gate bun run gate` sur le head courant : biome, tsc, knip, depcruise OK ; 313 pass / 0 fail, 5283 expect, 47 fichiers.
- Unverified at runtime: Playtest humain 3 parties à 2 + 3 à 4, ≥ 5/6 en 30–45 min sans intervention manuelle — un playtest réel sur le candidat est nécessaire.

### Findings

- `packages/protocol/src/index.ts:333-345` : `SubmittedTurn` fait rédiger `publicText`/`privateText` par le client ; pour Fouille/Analyse/Archives le serveur les recopie dans le journal public et la lecture privée (`apps/server/src/rooms/messages.ts:173-180,207`, `apps/server/src/machine/round-resolution.ts:411-414,480`), seule l'interrogation dérive ses textes du pack. Contredit « le serveur fait foi » et la narration du pack (`foundText`, `answerTemplates`). → Dériver fait public + lecture privée côté serveur depuis la preuve/le pack (comme `resolveInterrogation`), ignorer ou rejeter les textes client — 🟡 major, architecture
- `package.json:12`, `Dockerfile:8`, `packages/engine/test/invariants.prop.test.ts:13-16` : le gate tourne à `GATE_PROP_RUNS=2000` (2 000 itérations), pas les 10 000 de la spec/backlog ; le run à 10 000 passe en 6,2 s. → Passer la config du gate à 10 000 (package.json + Dockerfile) et supprimer le défaut 2 000 — 🟡 major, conform
- `packages/engine/src/validator.ts:1159-1189` : le mode « fallback » de redondance n'intersecte que les `feasibleMasks`, pas les `minimalResolutionSets` comme le définit la spec ; le mode strict reste la cible et est toujours atteint par le générateur actuel. → Calculer l'intersection sur `minimalResolutionSets` — 🟡 major, conform
- `packages/content/src/schemas.ts:540-552,658-669,759-768` : l'interdiction de citer en dur un personnage/lieu n'est vérifiée que dans `revealTemplate`, `answerTemplates` et `evidenceTemplates.text`, pas dans `narration.briefing/intro/outro_*`, `locations[].description`, `narration.pois.*.foundText`, `secrets.label`, `mobiles.label/method`, alors que la spec exige que la règle soit vérifiée par le schéma. → Étendre le contrôle des noms en dur à tous les champs textuels du pack — 🟢 minor, conform
- `apps/web/src/routes/play.tsx:425-435` : la liste des suspects est rendue en `phone-list-narrative` (bloc qui se replie) alors que le PRD 170 fixe les listes (suspects, lieux, preuves, carnet) en une ligne par élément ; `apps/web/test/phone-layout.test.ts` ne couvre pas ce cas. → Rendre chaque suspect sur une ligne fixe, ou acter l'exception PRD — 🟢 minor, frontend
- `apps/web/src/play.ts:106-122` : `createRequestId` lit `crypto.randomUUID` sans vérifier que `crypto` existe (ReferenceError possible hors Web Crypto) et le repli `Math.random` est faible et non testé. → Garder `typeof crypto !== "undefined"` et tester les branches — 🟢 minor, code-health
- `apps/web/src/routes/host.tsx:894-899` + `apps/web/src/host-map.tsx:181-244` : l'extraction de `HostMap` supprime l'affichage des `description` de lieux (encore calculées dans `apps/web/src/host-view.ts:13-14,39`). → Afficher la description (panneau/titre) ou la retirer de la vue — 🟢 minor, rot
- `apps/web/src/host-map.tsx` + `apps/web/test/host-map.test.ts` : fichiers non suivis (`git status ??`) alors que `apps/web/src/routes/host.tsx:17` importe `HostMap`. → Les ajouter au commit — 🟢 minor, code-health
- `apps/web/src/styles.css:2336,2784-2787,303,340` : le gate laisse passer des warnings Biome (`noImportantStyles` ×4, `noDescendingSpecificity` ×2). → Remplacer les `!important` par un ordre/scope CSS — 🟢 minor, standards

## Round 4 · r-6d2b

- Date: 2026-12-30
- By: Raumain
- Diff: `main...HEAD`
- Axes: code, functional, relevancy
- Verdict: changes-requested
- Score: 4/4 met, 0 unmet, 1 unverified at runtime, 0 out of the diff

### Criteria

- [x] `PublicState` expose `accusationCountdown` typé et la constante 60 s ; le client WS parse un `state` qui le porte — `packages/protocol/src/index.ts:172-177,214` (`ACCUSATION_COUNTDOWN_SECONDS = 60`, `AccusationCountdown`, champ requis), `apps/web/src/ws/client.ts:24-32` (parse `endsAt`/`durationSeconds` numériques), gate vert sur e39472a (tsc/knip). Aucun test dédié de `parseServerMessage` avec le champ → voir Findings.
- [x] Le manager arme le décompte au dernier verrou connecté, l'expire vers reveal avec abstentions, l'annule sur couple exact ou reveal forcé — `apps/server/src/rooms/manager.ts:574-642` (arme si `accusationCountdown === null` et tous les connectés ≥ 1 sont verrouillés, `endsAt = now() + 60_000`, timer 60 000 ms, non réarmé par un verrou tardif), `manager.ts:625-642` (`expireCountdown` → `phase: "reveal"`, `buildAccusationRecords`, `accusationCountdown: null`, listener), `manager.ts:751-757` (annulation à la 20e manche), `manager.ts:397-419` (`disconnectPlayer`/`resumePlayer` ne touchent pas un décompte armé) ; `apps/server/test/accusation-countdown.test.ts` (8 tests) rejoués ici via Docker : 8 pass. Gap de déclenchement à la déconnexion → Findings.
- [x] L'hôte affiche « Révélation dans N s » quand le décompte est actif et rien sinon ; l'expiration diffuse `state` et `reveal` — `apps/web/src/host-view.ts:219-228` (`Math.ceil`, plancher 0, `null` → `null`), `apps/web/src/routes/host.tsx:308-339,832` (rendu conditionnel, tick 1 s), `apps/server/src/ws.ts:144-146` (listener → `broadcastRoomUpdate`), `apps/server/src/privacy/filter.ts:295-341` (`state` + `reveal` en phase reveal, aucun lock/accusation avant) ; run enregistré sur e39472a : `host-countdown.test.ts` (2) et `accusation-countdown-ws.test.ts` (2) pass, rejoués ici via Docker : 4 pass.
- [x] Les tests serveur (manager + WS) et le test de rendu hôte passent ; le gate Docker reste vert — record sur e39472a : `docker compose build gate && docker compose run --rm gate bun run gate` → vert, biome OK (warnings CSS préexistants), tsc/knip/depcruise OK, 352 pass / 0 fail, 5692 expect(), 53 fichiers ; rejeu ciblé indépendant ici : `docker compose run --rm gate bun test apps/server/test/accusation-countdown.test.ts apps/server/test/accusation-countdown-ws.test.ts apps/web/test/host-countdown.test.ts` → 12 pass / 0 fail, 112 expect().
- Unverified at runtime: Décrément réel du bandeau sur l'hôte dans un navigateur (tick 1 s de `HostAccusationCountdown`, `apps/web/src/routes/host.tsx:318-328`) — un run navigateur montrerait « Révélation dans N s » se décrémenter chaque seconde puis disparaître à la réception du `state` reveal ; seul le rendu SSR à `now` fixe est exécuté.

### Findings

- `apps/server/src/rooms/manager.ts:397-419` : `disconnectPlayer` ne réévalue pas l'armement du décompte. Reproduit sur le head e39472a (script Docker : 2 joueurs, `player-1` verrouille un couple inexact, `player-2` se déconnecte → `phase=investigation`, `connected=1`, `allConnectedLocked=true`, `countdown=null`, `timers=0`) : tous les joueurs connectés restants ont verrouillé mais aucun décompte n'est annoncé et la révélation ne démarre jamais (ni sur `resumePlayer`, y compris d'un joueur déjà verrouillé) avant la 20e manche ou un couple exact. Contredit la story (« Quand tous les joueurs connectés ont verrouillé, un compte à rebours… ») et le PRD 161 (« on n'attend jamais un téléphone mort »). → Dans `disconnectPlayer`, si `accusationCountdown === null` et que les joueurs encore connectés (≥ 1) ont tous un verrou, armer le décompte (`endsAt = now() + 60_000`, timer 60 000 ms) sans toucher un décompte déjà actif ; ajouter tests manager + WS — 🟡 major, backend
- `apps/web/src/ws/client.ts:27-32` : le parser accepte `state.accusationCountdown === undefined`, alors que `PublicState` le déclare requis et que `HostAccusationCountdown` (`apps/web/src/routes/host.tsx:318`, `apps/web/src/host-view.ts:223`) ne gère que `null` : un `state` sans le champ passe le parse puis `formatHostAccusationCountdown` lit `countdown.endsAt` sur `undefined` (TypeError). Aucun test `parseServerMessage` ne couvre le champ. → Rejeter `undefined` (ou normaliser à `null`) et tester `parseServerMessage` avec `accusationCountdown` présent, `null` et absent — 🟢 minor, code-health
- `apps/web/src/routes/host.tsx:318-328` : l'effet du tick ignore `nowProp` et fait `setNow(Date.now())` à chaque changement de `countdown`, devenant non déterministe dans un environnement DOM même quand `now` est injecté (et redémarre l'intervalle à chaque `state` reçu, l'objet étant reconstruit au parsing JSON) ; l'horloge injectée de `HostAccusationCountdown` s'arrête au montage SSR. → Utiliser `nowProp` quand il est fourni dans l'effet/intervalle (ou un ticker injectable) — 🟢 minor, frontend

## Round 5 · r-a41d

- Date: 2026-12-30
- By: Raumain
- Diff: `main...HEAD`
- Axes: code, functional, relevancy
- Verdict: approve
- Score: 8/8 met, 0 unmet, 1 unverified at runtime, 0 out of the diff

### Criteria

- [x] (phase-1.1) `PublicState` expose `accusationCountdown` typé et la constante 60 s ; le client WS parse un `state` qui le porte — `packages/protocol/src/index.ts:172-177,214`, `apps/web/src/ws/client.ts:18-30,38-42` (`state` sans champ ou mal formé → `null`), `apps/web/test/ws-client.test.ts:34-82` ; rejeu Docker ciblé : 5 pass.
- [x] (phase-1.2) Le manager arme le décompte au dernier verrou connecté, l'expire vers reveal avec abstentions, l'annule sur couple exact ou reveal forcé — `apps/server/src/rooms/manager.ts:537-619` (`lockAccusation` → `startAccusationCountdownIfReady`), `manager.ts:637-654` (`expireCountdown` → reveal + `buildAccusationRecords` + listener), `manager.ts:763-770` (annulation sur reveal de manche), `manager.ts:575-591` (couple exact → reveal + `cancelCountdown`), `apps/server/src/privacy/filter.ts:253` ; `apps/server/test/accusation-countdown.test.ts` (11 tests) rejoués via Docker : 11 pass ; script Docker : lobby → déconnexion n'arme rien (`countdown=null`, `timers=0`).
- [x] (phase-1.3) L'hôte affiche « Révélation dans N s » quand le décompte est actif et rien sinon ; l'expiration diffuse `state` et `reveal` — `apps/web/src/host-view.ts:219-228`, `apps/web/src/routes/host.tsx:313-345,834`, `apps/server/src/ws.ts:126-146` (listener → `broadcastRoomUpdate`), `apps/server/src/ws.ts:255-260` (broadcast `state`/`reveal`), `apps/server/src/privacy/filter.ts:295-341` ; record gate f371c7e : `host-countdown.test.ts` (2) et `accusation-countdown-ws.test.ts` (3) pass, rejeu Docker : 5 pass.
- [x] (phase-1.4) Les tests serveur (manager + WS) et le test de rendu hôte passent ; le gate Docker reste vert — record sur f371c7e : `docker compose build gate && docker compose run --rm gate bun run gate` → vert, biome/tsc/knip/depcruise OK, 357 pass / 0 fail ; rejeu ciblé Docker (4 fichiers) : 21 pass / 0 fail, 189 expect().
- [x] (phase-2.1) La déconnexion d'un joueur non verrouillé arme le décompte quand les connectés restants ont tous verrouillé ; la reconnexion d'un joueur verrouillé l'arme aussi ; un décompte actif n'est ni réarmé ni annulé — `apps/server/src/rooms/manager.ts:598-619` (`startAccusationCountdownIfReady` : garde `phase === "investigation"`, `accusationCountdown === null`, `connectedPlayers.length > 0`, tous verrouillés ; arme seul), appelé dans `resumePlayer` (`manager.ts:362`), `disconnectPlayer` (`manager.ts:418`), `lockAccusation` (`manager.ts:593`) ; `apps/server/test/accusation-countdown.test.ts:328-445` (3 nouveaux tests : déconnexion + abstention, reconnexion, stabilité d'un décompte actif) et `apps/server/test/accusation-countdown-ws.test.ts:326-389` (déconnexion → `state` hôte avec décompte → expiry `state` reveal + `reveal` abstention) ; rejeu Docker : 14 pass ; script Docker : déconnexion en lobby n'arme pas, reconnexion/déconnexion après reveal ne réarment pas (`timers=1`), un décompte actif conserve `endsAt` et son timer (`cleared=false`).
- [x] (phase-2.2) `parseServerMessage` accepte un `state` avec décompte valide ou `null` et rejette absent ou mal formé — `apps/web/src/ws/client.ts:18-30,38-42` (`null` ou `{ endsAt: number fini, durationSeconds: number fini > 0 }`, sinon `null`), `apps/web/test/ws-client.test.ts:34-82` (valide, `null`, absent, `durationSeconds: 0`, `endsAt` string, string) ; rejeu Docker : pass.
- [x] (phase-2.3) `HostAccusationCountdown` utilise `now` fourni sans tick, ne redémarre pas l'intervalle à chaque `state` et garde le rendu SSR — `apps/web/src/routes/host.tsx:313-333` (`now = nowProp ?? tickNow`, effet court-circuité si `nowProp !== undefined || !hasCountdown`, deps `[nowProp, hasCountdown]`), `apps/web/test/host-countdown.test.ts:52-65` (SSR inchangé) ; rejeu Docker : 2 pass.
- [x] (phase-2.4) Les tests manager, WS et client WS passent ; le gate Docker complet reste vert — record sur f371c7e : 357 pass / 0 fail, gate vert ; rejeu Docker ciblé : 21 pass / 0 fail, 189 expect().
- Unverified at runtime: Comportement DOM du tick (`HostAccusationCountdown` : pas d'intervalle démarré quand `now` est fourni, décrément 1 s quand `now` est absent) — un run navigateur montrerait le bandeau se décrémenter chaque seconde sans redémarrage à chaque `state` et figé sur `now` fourni ; seul le rendu SSR est exécuté.

### Findings

Aucun finding actionnable : les 3 findings du Round 4 sont résolus (finding 1 : `manager.ts:598-619` + appels `manager.ts:362,418,593` + tests ; finding 2 : `client.ts:18-30,41` + tests ; finding 3 : `host.tsx:313-333`).
