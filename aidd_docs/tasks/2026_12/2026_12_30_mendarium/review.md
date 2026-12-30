# Review: alimenter un journal public et une frise chronologique

- Rounds: 2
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
