# INSTALL.md - Enquête

## Vision

Jeu d'enquête multijoueur en navigateur, à écrans séparés : un écran hôte et 2 à 4 téléphones joueurs, avec des enquêtes générées procéduralement à partir d'un seed.

Enquête est un jeu grand public, joué en coopérative dans un onglet de navigateur. 80 % des joueurs utilisent un iPhone sous iOS Safari, sans PWA installée : l'interface joueur est mobile-first, tandis que l'écran hôte porte la carte, les faits publics et la narration. Le moteur d'enquête est une bibliothèque TypeScript pure, déterministe et testable en headless ; le serveur l'orchestre et ne laisse jamais fuiter la solution ni les données privées d'un autre joueur avant la révélation.

## Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Architecture | Monolithe modulaire en monorepo Bun workspaces : moteur pur, contenu, protocole, serveur et front séparés ; serveur = machine à états, front = client bête. | Le brief exige un moteur sans I/O, des frontières vérifiées mécaniquement et un déploiement mono-service. Les workspaces donnent les frontières sans introduire de microservices ni de réseau supplémentaire. |
| Front-end | React 19.3.1 + Vite 8.4.6 en SPA, TanStack Router 1.172.1 en routage par code, état local React et client WebSocket typé. | SEO non requis, routes `/host` et `/play` seulement, cible mobile iOS Safari. Aucun gestionnaire d'état tiers ni TanStack Query : l'état arrive poussé par WebSocket. |
| Back-end | Elysia 1.4.34 sur Bun 1.5.0, une seule instance, un seul port 3000, HTTP et WebSocket natif `.ws()` sur le même serveur. | Une seule connexion WebSocket par client et un seul port imposés ; les rooms sont en mémoire et la machine à états reste dans le serveur. |
| Database | Aucune : état des rooms en mémoire uniquement, aucun Redis, PostgreSQL, fichier ni autre stockage persistant. | C6 et P8 imposent zéro état persistant et la destruction des parties au redémarrage. La v1 n'a ni comptes ni historique. |
| Auth | Aucun fournisseur d'authentification : code de room à 5 caractères et jeton de session par joueur stocké dans `localStorage`. | Pas de comptes utilisateurs en v1. Le jeton suffit à retrouver avatar, crédits et dossier privé à la reconnexion ; il est renvoyé dans la première requête WebSocket. |
| Hosting | Dokploy sur VPS, une Application Dockerfile, cible `prod`, port interne 3000, derrière le proxy TLS Traefik de Dokploy. | Un seul service et un seul port exposé. Dokploy fournit TLS, domaine et routage ; HTTP/2 est désactivé sur `websecure` et l'upgrade WebSocket est explicite pour éviter le gotcha Safari 26 / Traefik. |

## Stack summary

Toutes les versions ci-dessous sont figées exactement, sans `^` ; `bun.lock` est commité.

- **Runtime, gestionnaire de paquets, tests :** Bun 1.5.0, image officielle `oven/bun:1.5.0` (utilisateur non root `bun`), Bun workspaces, `bun test`.
- **Back-end :** Elysia 1.4.34, WebSocket natif `.ws()` sur le port 3000, HTTP et WebSocket partagés.
- **Front-end :** React 19.3.1, React DOM 19.3.1, Vite 8.4.6, `@vitejs/plugin-react` 6.4.0, `@tanstack/react-router` 1.172.1 en routage par code.
- **Langage :** TypeScript 7.1.2, `strict`, `noUncheckedIndexedAccess` et `exactOptionalPropertyTypes`.
- **Gate :** `@biomejs/biome` 2.6.12, TypeScript 7.1.2, `knip` 6.59.0, `dependency-cruiser` 18.9.1, `fast-check` 5.0.1.
- **Types :** `@types/bun` 1.5.0.
- **Base de données :** aucune.
- **Authentification :** aucune ; jeton de session par joueur dans `localStorage`.
- **Intégrations clés :** aucune intégration runtime externe ; GitHub Actions pour la CI, Dokploy pour le déploiement. TanStack Query n'est pas installé.
- **Hébergement :** Dokploy sur VPS, Application unique, port interne 3000, Traefik TLS Dokploy.

## Architecture

```mermaid
flowchart TB
  subgraph WEB["apps/web - client bête"]
    W1["Routes /host et /play"]
    W2["Client WebSocket typé"]
  end
  subgraph SERVER["apps/server - machine à états"]
    S1["HTTP /health + assets + fallback SPA"]
    S2["WS /ws"]
    S3["Rooms, sessions, TTL"]
    S4["Machine à états"]
    S5["Filtre de confidentialité"]
  end
  subgraph PACKAGES["packages"]
    E["@enquete/engine - pur, déterministe"]
    C["@enquete/content - données + schémas"]
    P["@enquete/protocol - enveloppes typées"]
  end
  W1 --> W2
  W1 -->|"HTTP"| S1
  W2 -->|"WS JSON typé"| S2
  S2 --> S3
  S3 --> S4
  S4 --> E
  S4 --> C
  S4 --> S5
  S5 -->|"payload filtré"| S2
  S1 --> S3
  W2 -.->|"importe"| P
  S2 -.->|"importe"| P
  S3 -.->|"importe"| P
  S4 -.->|"importe"| E
  S4 -.->|"importe"| C
```

`apps/web` ne parle qu'au protocole et au WebSocket ; il n'importe jamais `engine`, `content` ou `server`. `apps/server` est le seul à orchestrer : il importe `engine`, `content` et `protocol`, tient les rooms et sessions en mémoire, fait avancer la machine à états et fait passer chaque message sortant par le filtre de confidentialité unique. `packages/engine` n'importe aucun paquet du dépôt ni aucune API Bun, Node ou navigateur ; `content` et `protocol` sont des feuilles sans dépendance vers `engine`, `server` ou `web`.

## Folder structure

```
enquete/
├── .dockerignore
├── .github/
│   └── workflows/
│       └── gate.yml
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── biome.json
├── tsconfig.json
├── tsconfig.base.json
├── knip.json
├── .dependency-cruiser.cjs
├── package.json
├── bun.lock
├── aidd_docs/
│   └── INSTALL.md
├── packages/
│   ├── engine/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── types.ts
│   │   │   ├── prng.ts
│   │   │   ├── generator/
│   │   │   └── validator.ts
│   │   └── test/
│   │       ├── determinism.prop.test.ts
│   │       └── invariants.prop.test.ts
│   ├── protocol/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── envelope.ts
│   │       └── messages.ts
│   └── content/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── schemas.ts
│           └── theme/
├── apps/
│   ├── server/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── http.ts
│   │   │   ├── ws.ts
│   │   │   ├── clock.ts
│   │   │   ├── rooms/
│   │   │   │   ├── manager.ts
│   │   │   │   ├── room.ts
│   │   │   │   └── session.ts
│   │   │   ├── machine/
│   │   │   │   └── state-machine.ts
│   │   │   └── privacy/
│   │   │       └── filter.ts
│   │   └── test/
│   │       ├── rooms.test.ts
│   │       ├── session-reconnect.test.ts
│   │       └── privacy.test.ts
│   └── web/
│       ├── package.json
│       ├── tsconfig.json
│       ├── index.html
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── router.tsx
│           ├── styles.css
│           ├── ws/
│           │   └── client.ts
│           └── routes/
│               ├── host.tsx
│               └── play.tsx
```

## Install steps

Aucune commande Bun, TypeScript ou build n'est lancée sur l'hôte. Seules les commandes `docker compose` de la table ci-dessous sont utilisées ; Dokploy exécute le build de production sur le VPS.

1. Provisionner l'hôte : Docker Engine + plugin Compose sur le poste de développement, VPS avec Dokploy installé, et enregistrement DNS `A` du domaine d'hébergement vers l'IP du VPS.
2. Initialiser le dépôt Git et le pousser sur GitHub ; le dépôt reste vierge de code à ce stade, `aidd_docs/INSTALL.md` est le seul document produit par ce bootstrap.
3. Démarrer l'environnement de développement dans les conteneurs : `docker compose up --build dev`.
4. Construire et exécuter le gate dans le conteneur : `docker compose build gate`, puis `docker compose run --rm gate`.
5. Lancer la vérification pré-déploiement des propriétés, hors gate : `docker compose run --rm -e GATE_PROP_RUNS=10000 gate bun run test:prop`.
6. Créer l'Application Dokploy (source GitHub, builder Dockerfile, cible `prod`, port interne 3000, variables d'environnement et domaine HTTPS) puis la déployer.
7. Appliquer la configuration Traefik de la section « Déploiement Dokploy », recharger Traefik, vérifier `GET /health` puis une connexion `wss://<domaine>/ws` depuis iOS Safari.

### Commandes autorisées

Toutes les commandes d'exécution, d'installation et de build passent par `docker compose` :

| Commande | Usage |
| --- | --- |
| `docker compose up --build dev` | Démarrer le développement (serveur + front en watch), port 3000 exposé. |
| `docker compose down` | Arrêter les services de développement. |
| `docker compose logs -f dev` | Suivre les logs de développement. |
| `docker compose build gate` | Construire la cible Docker `ci`. |
| `docker compose run --rm gate` | Exécuter `bun run gate` dans le conteneur `ci`, sans réseau. |
| `docker compose run --rm gate bun run gate` | Forme explicite équivalente du gate. |
| `docker compose run --rm -e GATE_PROP_RUNS=10000 gate bun run test:prop` | Vérification pré-déploiement des propriétés, hors gate. |

## Quality gate

Le gate est une porte unique, déterministe, exécutée dans le conteneur `ci` avec `network_mode: none`. Le script racine s'arrête au premier échec et propage un code de sortie non nul :

```text
bun run gate =
  bun install --frozen-lockfile
  && biome ci
  && tsc --noEmit
  && knip
  && depcruise
  && GATE_PROP_RUNS=2000 bun test
```

- **Étape 1 — `bun install --frozen-lockfile` :** échoue si `bun.lock` est désynchronisé. Le conteneur `ci` contient déjà `node_modules` et le cache Bun copiés depuis `deps` ; le gate s'exécute sans réseau.
- **Étape 2 — `biome ci` :** lint, format et tri des imports en vérification uniquement. Aucun `--write` ni `--fix`.
- **Étape 3 — `tsc --noEmit` :** typecheck de tous les workspaces, avec `strict`, `noUncheckedIndexedAccess` et `exactOptionalPropertyTypes`.
- **Étape 4 — `knip` :** dépendances, exports et fichiers non utilisés. Aucune correction automatique.
- **Étape 5 — `depcruise` :** frontières F1 à F5 vérifiées mécaniquement, sans cache ni correction.
- **Étape 6 — `bun test` :** unitaires et propriétés. `GATE_PROP_RUNS=2000` est imposé par le script du gate : le gate ne lance jamais plus de 2000 itérations par propriété, même si la variable est surchargée dans l'environnement.

Règles de déterminisme appliquées : zéro auto-correction (G1), aucun accès réseau dans le conteneur du gate (G2), seed explicite et rejouable dans chaque suite property-based avec affichage de la seed en cas d'échec (G3), aucune assertion temporelle — horloge injectée et temps manipulé dans les tests (G4), sortie stable et ordre fixe (G5), versions exactes des outils du gate sans `^` et `bun.lock` commité (G6), `GATE_PROP_RUNS` à 2000 par défaut et jamais dépassé par le gate (G7). `bun run test:prop` lit `GATE_PROP_RUNS` et sert uniquement à la vérification pré-déploiement à 10000 itérations.

Les tests unitaires couvrent la machine à états du serveur, les cas limites du protocole et la reconnexion par jeton ; les tests de propriétés couvrent les invariants du moteur ; un test échoue si une donnée secrète apparaît dans un payload client avant la révélation ; aucun test d'interface n'entre dans le gate (T5).

## Docker configuration

### Dockerfile

Un seul `Dockerfile`, multi-étagé, avec exactement les cibles `base`, `deps`, `dev`, `ci` et `prod`. `ARG BUN_VERSION=1.5.0` est déclaré une seule fois en tête de fichier. L'utilisateur `bun` de l'image officielle est utilisé pour tous les processus d'exécution ; `node_modules` n'est jamais monté depuis l'hôte.

```dockerfile
ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION} AS base
WORKDIR /app
RUN chown bun:bun /app
ENV PORT=3000 \
    ROOM_TTL_MINUTES=30 \
    GATE_PROP_RUNS=2000 \
    BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
EXPOSE 3000
USER bun

FROM base AS deps
COPY --chown=bun:bun package.json bun.lock ./
COPY --chown=bun:bun packages/engine/package.json packages/engine/
COPY --chown=bun:bun packages/protocol/package.json packages/protocol/
COPY --chown=bun:bun packages/content/package.json packages/content/
COPY --chown=bun:bun apps/server/package.json apps/server/
COPY --chown=bun:bun apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

FROM base AS dev
ENV NODE_ENV=development
RUN mkdir -p /app/apps/web/dist
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
CMD ["bun", "run", "dev"]

FROM base AS ci
ENV NODE_ENV=test
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=deps --chown=bun:bun /home/bun/.bun /home/bun/.bun
COPY --chown=bun:bun . .
CMD ["bun", "run", "gate"]

FROM base AS prod
ENV NODE_ENV=production
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun . .
RUN bun run build
CMD ["bun", "run", "start"]
```

### docker-compose.yml

Deux services exactement : `dev` et `gate`, ce dernier derrière le profil `gate`. Le code source n'est monté que dans `dev` (en lecture seule) ; le volume nommé `dev_node_modules` masque tout `node_modules` de l'hôte. `gate` utilise les `node_modules` et le cache Bun embarqués dans la cible `ci`, jamais un montage hôte.

```yaml
services:
  dev:
    build:
      context: .
      target: dev
    user: bun
    ports:
      - "3000:3000"
    volumes:
      - .:/app:ro
      - dev_node_modules:/app/node_modules
      - dev_web_dist:/app/apps/web/dist
    environment:
      PORT: "3000"
      ROOM_TTL_MINUTES: "30"
      GATE_PROP_RUNS: "2000"
    command: ["bun", "run", "dev"]

  gate:
    build:
      context: .
      target: ci
    profiles: ["gate"]
    user: bun
    network_mode: none
    environment:
      PORT: "3000"
      ROOM_TTL_MINUTES: "30"
      GATE_PROP_RUNS: "2000"
    command: ["bun", "run", "gate"]

volumes:
  dev_node_modules:
  dev_web_dist:
```

### .dockerignore

```text
node_modules
.git
dist
aidd_docs
*_docs
```

### GitHub Actions

La CI construit la cible `ci` et lance `bun run gate` dans le conteneur, exactement comme en local. Aucune commande de test n'est lancée sur le runner.

```yaml
name: gate

on:
  push:
  pull_request:

jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Construire la cible ci
        run: docker compose build gate
      - name: Exécuter le gate dans le conteneur
        run: docker compose run --rm gate bun run gate
```

### Frontières dependency-cruiser

| Id | Règle vérifiée |
| --- | --- |
| F1 | `engine` n'importe aucun autre paquet du dépôt et aucune API Bun, Node ou navigateur. |
| F2 | `content` n'importe ni `engine`, ni `server`, ni `web`. |
| F3 | `protocol` n'importe ni `engine`, ni `content`, ni `server`. |
| F4 | `server` peut importer `engine`, `content`, `protocol` ; jamais `web`. |
| F5 | `web` peut importer `protocol` ; jamais `engine`, `content` ou `server`. |

## Variables d'environnement

Liste exhaustive :

| Variable | Valeur par défaut | Portée |
| --- | --- | --- |
| `PORT` | `3000` | Serveur Elysia, port unique HTTP + WebSocket. |
| `ROOM_TTL_MINUTES` | `30` | Destruction d'une room inactive ; horloge injectée dans les tests. |
| `GATE_PROP_RUNS` | `2000` | Nombre d'itérations des propriétés ; plafonné à 2000 dans le gate, 10000 uniquement via `test:prop` hors gate. |

## Déploiement Dokploy

1. **Application :** créer une Application dans Dokploy, source GitHub du dépôt, builder **Dockerfile**, `Docker File` = `Dockerfile`, `Docker Context Path` = `.`, `Docker Build Stage` = `prod`. Le service écoute sur le port interne `3000` ; aucun port n'est publié sur l'hôte.
2. **Variables :** définir `PORT=3000` et `ROOM_TTL_MINUTES=30` dans l'onglet Environment. `GATE_PROP_RUNS` n'est pas nécessaire en production ; il reste à sa valeur par défaut du conteneur.
3. **Domaine principal :** ajouter `enquete.example.com` (remplacer par le domaine réel) avec Path `/`, Container port `3000`, HTTPS activé, certificat Let's Encrypt, aucun middleware. Vérifier `GET https://enquete.example.com/health` → `200`.
4. **Désactiver HTTP/2 sur `websecure` :** dans `/etc/dokploy/traefik/traefik.yml`, ajouter `http2: { maxConcurrentStreams: 0 }` sous l'entrée `websecure` et supprimer le bloc `http3` s'il est présent ; conserver les autres clés déjà présentes. L'entrée doit contenir au minimum la configuration ci-dessous. Cette configuration force HTTP/1.1 pour le handshake WebSocket et neutralise l'échec Safari 26 / iOS 26 lié à RFC 8441 (WebSocket-over-HTTP/2) derrière Traefik. Recharger Traefik depuis Dokploy (`Infrastructure → Dokploy Server → Traefik → Reload`).

```yaml
entryPoints:
  web:
    address: :80
  websecure:
    address: :443
    http2:
      maxConcurrentStreams: 0
    http:
      tls:
        certResolver: letsencrypt
```

5. **Upgrade WebSocket explicite :** créer le fichier dynamique `/etc/dokploy/traefik/dynamic/enquete-ws.yml` avec le middleware suivant, puis ajouter dans Dokploy un second domaine pour le même hôte avec Path `/ws`, Container port `3000`, HTTPS activé, certificat Let's Encrypt et Middleware `enquete-ws-upgrade@file`. Le routeur `/ws` porte l'upgrade explicite ; le routeur `/` sert uniquement le front et `/health`.

```yaml
http:
  middlewares:
    enquete-ws-upgrade:
      headers:
        customRequestHeaders:
          Connection: "Upgrade"
          Upgrade: "websocket"
```

6. **Redéploiement et vérification :** redéployer l'Application si nécessaire, vérifier que `wss://enquete.example.com/ws` se connecte depuis iOS Safari (et pas seulement Chrome), et que `GET /health` répond `200`. Un redémarrage du serveur détruit les rooms en cours, sans reprise : comportement voulu par P8.

## Audit summary

Résultats de l'audit de la stack imposée :

| Candidate | Verdict | Notes |
| --- | --- | --- |
| Stack imposée : Bun 1.5.0 + Elysia 1.4.34 + Vite 8.4.6 + React 19.3.1 + TanStack Router 1.172.1 + Docker + Dokploy | ⚠️ | Faisable et sans blocage ; unique gotcha réel : Safari 26 / iOS 26 bascule WebSocket en RFC 8441 sur HTTP/2 et échoue derrière Traefik. Mitigé de façon déterministe par `http2.maxConcurrentStreams: 0` sur `websecure` et l'upgrade explicite du routeur `/ws`. |

- **Compatibilité technique :** Elysia 1.4.34 expose `.ws()` sur le même serveur Bun et le même port 3000 que l'HTTP ; une room de 5 connexions (hôte + 4 joueurs) et N rooms en mémoire tiennent dans une seule instance. Le moteur TS pur reste sans I/O et aucune API runtime n'entre dans `engine` ; le filtre de confidentialité est un point unique traversé par toute sortie serveur, testé par T4.
- **Maturité de l'écosystème :** les versions retenues sont les versions stables courantes (Bun 1.5.0, Elysia 1.4.34, Vite 8.4.6, React 19.3.1, TanStack Router 1.172.1, Biome 2.6.12, TypeScript 7.1.2, Knip 6.59.0, dependency-cruiser 18.9.1, fast-check 5.0.1). Bun 1.5.0 annonce Node 26.12.1, ce qui satisfait les `engines` de dependency-cruiser (`>=26`) ; l'image officielle fournit le symlink `node` vers Bun, donc `depcruise`, `knip` et `biome ci` s'exécutent dans la cible `ci`. Le coût d'hébergement est réaliste : VPS Dokploy existant, zéro service managé additionnel, 0 € de coût marginal.
- **Gotchas connus :** (1) Safari 26 / iOS 26 utilise WebSocket-over-HTTP/2 (RFC 8441) et échoue contre un backend HTTP/1.1 derrière Traefik récent ; la cible étant iOS Safari, la configuration proxy de ce document désactive HTTP/2 sur `websecure` et ajoute l'upgrade explicite sur `/ws`. (2) `bun install --frozen-lockfile` en workspaces dans Docker exige de copier tous les `package.json` de workspaces avant l'install, ce que fait la cible `deps`. (3) Le gate hors réseau exige que `node_modules` et le cache Bun soient déjà dans l'image `ci`, ce que fait la cible `ci` ; `gate` tourne avec `network_mode: none`.
