# Brief technique — bootstrap

> **Mode d'emploi pour l'agent.** Ce document est l'entrée du skill `01-bootstrap` (plugin `aidd-context`).
> Il porte **uniquement** les contraintes techniques, d'outillage et de périmètre. Les règles de jeu, les invariants
> et les constantes de gameplay sont dans un document séparé (spec de jeu) : tu n'as pas à les redéfinir, seulement
> à concevoir une architecture qui les accueille.
>
> Enchaînement attendu : `gather-needs` → `propose-candidates` → `audit-candidates` → `pick-and-design` →
> `write-install-md`.
>
> **Avant de proposer quoi que ce soit**, produis un bloc « ce que je déduis de ce brief / ce qui me manque ».
>
> **Toutes les décisions techniques sont prises ici.** Tu ne proposes pas d'alternatives, tu ne remplaces rien par une
> préférence, tu ne laisses aucun choix ouvert. Ton unique rôle est de vérifier que la stack imposée est faisable, de
> concevoir l'architecture autour, et d'écrire `aidd_docs/INSTALL.md`. Si tu détectes une impossibilité réelle
> (une contrainte qui ne peut pas être satisfaite), tu **arrêtes** et tu me la signales avant d'écrire quoi que ce
> soit — tu ne substitues pas silencieusement.
>
> Ne produis **aucun code, aucun fichier, aucun scaffolding**. Seulement `aidd_docs/INSTALL.md`.

---

## 1. État du dépôt

- Dépôt **vierge** (greenfield), aucun code existant.
- Le framework AIDD est installé par moi, hors de ton périmètre.
- Ce brief est le seul document d'entrée. Aucun `AGENT.md`, aucun `package.json` n'existe encore.
- Cible de déploiement : mon VPS, via **Dokploy**, un seul service, un seul port, derrière le proxy TLS de Dokploy.

## 2. Le projet en deux lignes

Jeu d'enquête multijoueur en navigateur, à écrans séparés : un écran hôte (carte, faits publics, narration) et
2 à 4 téléphones joueurs. Enquêtes générées procéduralement à partir d'un seed. v1 = mode coopératif, un seul thème,
français uniquement.

Architecture non négociable : **le moteur d'enquête est une bibliothèque pure, déterministe, sans dépendance,
testable en headless.** Le serveur est une machine à états qui l'orchestre. Le front est un client bête. La validité
d'une enquête est décidée par **énumération exhaustive**, jamais par heuristique.

Hors périmètre v1 : comptes utilisateurs, base de données, audio, app native, traduction, mode versus, appel LLM au
runtime, chat textuel, PWA installable.

## 3. Contraintes non négociables

| Id | Contrainte |
|---|---|
| C1 | **Docker partout** (§5). Aucune commande d'exécution, d'installation ou de build n'est lancée sur l'hôte. |
| C2 | **TypeScript strict**, avec `noUncheckedIndexedAccess` et `exactOptionalPropertyTypes` activés. |
| C3 | **Moteur déterministe** : aucune horloge, aucun aléa, aucune I/O. PRNG et horloge injectés. |
| C4 | **Frontières de paquets vérifiées mécaniquement** par dependency-cruiser (§7), pas par convention. |
| C5 | **Confidentialité serveur** : la solution et les données privées d'un joueur ne quittent jamais le serveur avant la révélation. |
| C6 | **Zéro état persistant** : état de room en mémoire, instance unique. Pas de Redis, pas de Postgres, pas de fichier. |
| C7 | **Mobile-first, cible iOS Safari** : 80 % des joueurs seront sur iPhone, en onglet, sans PWA installée. |

## 4. Stack imposée (aucune variante)

| Rôle | Choix |
|---|---|
| Runtime, gestionnaire de paquets, tests | **Bun** (workspaces Bun) |
| Serveur HTTP + WebSocket | **Elysia**, une seule instance, un seul port, WebSocket via `.ws()` natif |
| Build du front | **Vite** |
| UI | **React** |
| Routage client | **TanStack Router**, en routage par code (pas de plugin de génération de routes, pas de routage par fichiers) |
| État client | **état local React** (`useState`/`useReducer`) + un client WebSocket typé. Aucun gestionnaire d'état tiers, aucun cache de requêtes serveur. |
| Langage | **TypeScript** strict |
| Lint + format + tri des imports | **Biome**, seul outil (pas d'ESLint, pas de Prettier) |
| Code mort | **Knip** |
| Tests | **`bun test`** + **fast-check** pour les propriétés |
| Frontières d'imports | **dependency-cruiser** |
| Conteneurs | **Docker + Docker Compose**, un seul `Dockerfile` multi-étagé |
| CI | **GitHub Actions**, qui construit l'image et exécute le gate dedans |

Écart explicite : **TanStack Query n'est pas installé en v1.** L'état du jeu arrive par WebSocket, poussé par le
serveur ; il n'y a aucun endpoint HTTP de données. Seule route HTTP hors WebSocket : `GET /health`, qui ne passe
pas par le front. Si TanStack Query devait apparaître, ce serait dans un second temps et sur décision explicite.

Espace de noms des paquets : `@enquete/engine`, `@enquete/content`, `@enquete/protocol`, `@enquete/server`,
`@enquete/web`.

## 5. Docker : les règles dures

Tout tourne dans des conteneurs. **Aucune commande d'exécution, d'installation ou de build sur l'hôte** — pas de
`bun install`, pas de `bun run`, pas de `tsc` local. Seule l'orchestration (`docker compose`) est appelée depuis
l'hôte. `INSTALL.md` expose une table de commandes qui ne contient **que** des formes `docker compose ...`.

| Id | Règle |
|---|---|
| D1 | Un seul `Dockerfile`, multi-étagé, avec exactement ces cibles : `base`, `deps`, `dev`, `ci`, `prod`. |
| D2 | Version de Bun figée dans une unique déclaration `ARG BUN_VERSION=...` en tête de fichier. Jamais `latest`. La valeur exacte figure dans `INSTALL.md`. |
| D3 | `bun install --frozen-lockfile` dans toutes les étapes, dev compris. |
| D4 | `node_modules` dans un volume nommé, jamais monté depuis l'hôte. Aucun symlink entre hôtes et conteneur. |
| D5 | Le code source est monté en volume **uniquement** dans la cible `dev`. Les cibles `ci` et `prod` copient les sources à la construction. |
| D6 | Processus non root : l'utilisateur `bun` de l'image officielle. |
| D7 | `.dockerignore` exclut `node_modules`, `.git`, `dist`, `aidd_docs`, `*_docs`. |
| D8 | `docker compose` expose exactement deux services : `dev` (le développement) et `gate` (le gate, profil séparé). |
| D9 | La CI construit la cible `ci` et lance `bun run gate` **dans le conteneur**, exactement comme en local. Aucune commande de test lancée directement sur le runner. |
| D10 | Le serveur écoute sur le port `3000`. C'est le seul port exposé. HTTP et WebSocket partagent ce port. |
| D11 | Déploiement Dokploy : la configuration du proxy active explicitement l'upgrade WebSocket. `INSTALL.md` fournit la configuration exacte, pas une recommandation. |

## 6. Quality gate déterministe

Une seule porte d'entrée : `bun run gate`. Elle s'exécute dans le conteneur, s'arrête au premier échec, sort en code
non nul. Ordre figé, six étapes :

1. `bun install --frozen-lockfile` — échoue si le lockfile est désynchronisé
2. `biome ci` — lint + format **en vérification**
3. `tsc --noEmit` — typecheck de tous les paquets
4. `knip` — dépendances, exports et fichiers non utilisés
5. `depcruise` — frontières de paquets
6. `bun test` — unitaires et propriétés ; les suites property-based lisent leur nombre d'itérations dans `GATE_PROP_RUNS`

Règles de déterminisme du gate, toutes obligatoires :

| Id | Règle |
|---|---|
| G1 | **Zéro auto-correction** : pas de `--write`, `--fix`, `--update`, pas de mise à jour de snapshot. Le gate constate. |
| G2 | **Aucun accès réseau** pendant le gate : dépendances déjà installées, rien à télécharger. |
| G3 | **Seed explicite** pour tout test aléatoire, affichée dans le rapport d'échec et rejouable à l'identique. |
| G4 | **Aucune assertion temporelle** : pas de dépendance à `Date.now()`, à un timeout réel, ni à l'ordre d'arrivée de messages non synchronisé. |
| G5 | **Sortie stable** : mêmes erreurs, même ordre, même code de sortie sur la même entrée. |
| G6 | **Versions exactes** (sans `^`) pour les outils du gate : Biome, TypeScript, Knip, dependency-cruiser, fast-check. Lockfile commité. |
| G7 | `GATE_PROP_RUNS` vaut **10000** par défaut. Le gate ne lance jamais plus. La commande de vérification pré-déploiement, hors gate, est `docker compose run --rm -e GATE_PROP_RUNS=10000 gate bun run test:prop`. |

## 7. Arborescence imposée

```
packages/engine      # TS pur, zéro dépendance runtime, zéro I/O
packages/protocol    # types et contrats de messages partagés serveur <-> client
packages/content     # données + schémas uniquement
apps/server          # Elysia, WebSocket, rooms en mémoire, machine à états
apps/web             # React + Vite + TanStack Router, routes /host et /play
```

Frontières, vérifiées par dependency-cruiser :

| Id | Règle |
|---|---|
| F1 | `engine` n'importe aucun autre paquet du dépôt et aucune API Bun, Node ou navigateur. |
| F2 | `content` n'importe ni `engine`, ni `server`, ni `web`. |
| F3 | `protocol` n'importe ni `engine`, ni `content`, ni `server`. |
| F4 | `server` peut importer `engine`, `content`, `protocol`. Jamais `web`. |
| F5 | `web` peut importer `protocol`. Jamais `engine`, jamais `content`, jamais `server`. |

## 8. Protocole, session et cycle de vie d'une room

| Id | Règle |
|---|---|
| P1 | Une seule connexion WebSocket par client, un seul port (`3000`). |
| P2 | Messages : enveloppe JSON typée `{ type, payload }`, types définis dans `@enquete/protocol`. Aucune variante non typée. |
| P3 | Code de room à 5 caractères, non devinable, unique au sein de l'instance. |
| P4 | Jeton de session par joueur, stocké en `localStorage`. À la reconnexion, le jeton est renvoyé dans la première requête : le joueur retrouve son avatar, ses crédits et son dossier privé sans intervention. |
| P5 | Deux routes front : `/host` (écran hôte) et `/play` (téléphone). Un seul site, un seul build. |
| P6 | Une room inactive pendant 30 minutes est détruite. |
| P7 | Aucun message serveur → client ne contient la solution ni la donnée privée d'un autre joueur avant la phase de révélation. Le filtrage passe par un point unique, testé. |
| P8 | Un redémarrage serveur détruit les parties en cours. Aucune persistance, aucune reprise. |

Variables d'environnement, liste exhaustive : `PORT` (3000), `ROOM_TTL_MINUTES` (30), `GATE_PROP_RUNS` (10000).

## 9. Règles de test

| Id | Règle |
|---|---|
| T1 | Le moteur est testé par propriétés : générer N milliers d'entrées et asserter les invariants décrits dans la spec de jeu. |
| T2 | Chaque test de propriété est reproductible par seed, et affiche la seed en cas d'échec. |
| T3 | Les tests unitaires couvrent la machine à états du serveur, les cas limites du protocole et la reconnexion par jeton. |
| T4 | Un test échoue si une donnée secrète apparaît dans un payload client avant la révélation. |
| T5 | Aucun test d'interface dans le gate. L'ergonomie se tranche au playtest. |
| T6 | Aucun test ne dépend de l'horloge réelle ni d'un minuteur : l'horloge est injectée, le temps est manipulé dans les tests. |

## 10. Ce que l'audit doit confirmer

L'audit ne choisit rien. Il certifie que la stack du §4 satisfait les contraintes du §3 et du §5, en vérifiant :

- Bun + Elysia : WebSocket natif sur le même port que l'HTTP, 5 clients par room, N rooms en mémoire simultanées.
- Le moteur pur TS tourne dans `bun test` sans import accidentel d'API runtime.
- Les workspaces Bun passent en `--frozen-lockfile` dans une image Docker.
- `biome ci`, `tsc --noEmit`, `knip`, `depcruise` s'exécutent bien dans la cible `ci`.
- Le déploiement Dokploy : port unique, upgrade WebSocket effectif à travers le proxy, variables d'environnement.

Si une de ces vérifications échoue, tu arrêtes et tu me le signales. Tu ne remplaces pas la stack.

## 11. Ce que je ne veux pas dans `aidd_docs/INSTALL.md`

- Pas de code, pas de scaffolding, pas de fichier créé.
- Pas de redéfinition des règles du jeu ni des invariants : ils vivent dans la spec de jeu.
- Pas de fonctionnalité hors périmètre v1 (VS, comptes, DB, i18n, PWA installable).
- Pas de commande à lancer sur l'hôte autre que `docker compose`.
- Pas de « recommandation », pas de « pourrait », pas de « à décider » : des décisions.
- Pas d'écart avec ce brief sans arrêt préalable et signalement.

## 12. Définition de terminé

`aidd_docs/INSTALL.md` contient : la vision technique, les décisions et leurs raisons, la stack finale avec ses
versions exactes, le pattern d'architecture retenu, l'arborescence des dossiers, le diagramme Mermaid, la
configuration Docker complète (cibles, services, volumes, utilisateur, port), la définition exacte du gate et ses
commandes, les variables d'environnement, les étapes d'installation, les étapes de déploiement sur Dokploy avec la
configuration du proxy.
