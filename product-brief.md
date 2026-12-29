# Brief produit & technique — jeu d'enquête multi-écran

> **Mode d'emploi.** Ce document est l'entrée du skill `01-bootstrap` du AIDD Framework (plugin `aidd-context`,
> anciennement `/generate_architecture`). Il contient les réponses aux items produit, périmètre et contraintes.
> Instructions pour l'agent :
> 1. Utilise ce brief comme source de vérité fonctionnelle. Ne me repose pas une question à laquelle il répond déjà.
> 2. Enchaîne `gather-needs` → `propose-candidates` → `audit-candidates` → `pick-and-design` → `write-install-md`.
> 3. La stack pressentie (§8) est une préférence, pas un dogme : applique l'anti-sycophancy et challenge-la si l'audit
>    la contredit. Argumente, ne valide pas par défaut.
> 4. Ne produis aucun code ni scaffolding, seulement `aidd_docs/INSTALL.md`.
> 5. Les invariants du §4 sont la spec exécutable du projet : ils passent avant toute considération d'UI ou de style.

---

## 1. Intention

Jeu d'enquête multijoueur de type « party game » à écrans séparés, dans un navigateur web, sans installation :

- **un écran partagé** (ordinateur / TV) affiche la carte, le tableau des faits et la narration ;
- **chaque joueur** joue sur son smartphone (ou sur le même écran en mode local).

Les enquêtes sont **générées procéduralement** à partir d'un thème : le coupable, les mobiles, les preuves, les
alibis et le placement des indices changent à chaque partie. Deux modes : **coopératif** et **versus**.

Objectif v1 : prouver que le générateur produit des enquêtes *réellement solubles et non triviales*, puis livrer
une partie jouable de bout en bout en coopératif.

## 2. Format et périmètre

| Paramètre | Valeur |
|---|---|
| Joueurs | 2 à 4 (le design doit rester viable à 2) |
| Durée d'une enquête | 30 à 45 min |
| Écrans | 1 hôte + N téléphones |
| Langue | FR uniquement en v1 |
| Ton | cosy, aucun gore, aucune violence graphique |
| Modes | **coop en v1**, VS conçu mais implémenté ensuite |
| Scénarios | 1 thème en v1, l'architecture doit en accueillir N |

**Hors périmètre v1 (écrit noir sur blanc pour éviter les inventions) :** audio/voix intégrée (on joue avec Discord ou
dans la même pièce), comptes utilisateurs, base de données persistante, app native, traduction, anti-triche,
mode VS, chat textuel intégré, génération de texte par LLM au runtime.

## 3. Principe de génération : on part de la solution

Interdit de tirer coupable puis indices au hasard : ça produit des enquêtes insolubles ou triviales.

Pipeline, exécuté avec un PRNG seedé, sans réseau, sans LLM au runtime :

1. Tirage : thème, lieu du crime, fenêtre horaire, 4 suspects parmi un vivier de 8.
2. Tirage de la vérité : coupable, mobile, méthode.
3. Construction d'une **timeline** : chaque suspect occupe un lieu à chaque créneau horaire (5 créneaux).
   Le coupable occupe le lieu du crime pendant la fenêtre ; il **ment** sur cette ligne.
4. **Tirage d'un secret pour chaque suspect.** Un seul secret est le crime (celui du coupable). Les trois autres
   sont des secrets sans rapport : liaison, dette, vol, sortie interdite, trafic quelconque. C'est ce secret qui
   explique pourquoi chaque innocent ment sur son emploi du temps.
5. Dérivation des preuves à partir de la timeline, des mensonges et des secrets.
6. Placement des preuves dans les lieux / sur les suspects, avec des **fausses pistes** cohérentes.
7. **Validation par solveur** (voir §4). Échec → nouvelle combinaison dérivée du même seed, boucle bornée.

**Couche contenu séparée du moteur.** Le LLM rédige les packs en amont (personnages, mobiles, secrets, fragments,
gabarits de preuves). Le runtime ne fait que de la combinatoire. Packages distincts : `engine` (zéro dépendance, pur,
testable) et `content` (données uniquement, validées par schéma).

## 4. Contrat de validation (le cœur du projet, à traiter comme une spec exécutable)

Modèle : les hypothèses = « X est coupable », une par suspect. Chaque preuve est une **contrainte** qui élimine
certaines hypothèses. Une enquête est valide si et seulement si :

- **Unicité** : les preuves atteignables dans le budget d'actions laissent exactement 1 hypothèse survivante.
- **Double unicité** : le mobile est lui aussi déterminé de façon unique (l'accusation exige suspect + mobile).
- **Non-trivialité** : aucune preuve seule ne suffit à conclure (retirer n'importe quelle preuve du chemin laisse ≥ 2
  hypothèses). Profondeur de déduction ≥ 3.
- **Blanchiment obligatoire** : chaque innocent possède un secret alternatif, et la preuve de ce secret est
  atteignable dans le budget. Aucun innocent n'est écartable sans avoir élucidé son mensonge.
- **Coût d'élimination ≥ 2** : écarter un innocent demande au moins 2 preuves distinctes. Une contradiction
  n'incrimine jamais à elle seule.
- **Verrous acycliques** : le graphe de déblocage (pièce → confrontation, clé → lieu) est un DAG de profondeur ≥ 2.
- **Redondance** : au moins 2 chemins de résolution distincts dans le budget (le joueur a un vrai choix).
- **Budget** : la résolution est atteignable en ≤ 70 % du budget total d'actions.
- **Patience bornée** : chaque suspect n'accepte que 2 questions ; la résolution reste atteignable sous cette limite.
- **Pas de lieu mort** : chaque lieu et chaque personnage offre au moins une preuve utile ou une fausse piste
  intentionnelle.

Ces invariants sont le cahier de tests : **property-based testing** (générer N milliers d'enquêtes, asserter les
dix invariants, vérifier la reproductibilité par seed). C'est la première chose à écrire, avant toute UI.

## 5. Boucle de jeu : l'enquête en détail

Phases : `lobby` → `briefing` → `enquête` → `accusation` → `révélation`.

### 5.1 L'unité de temps : la manche

**Le temps est tournant, pas réel.** Une manche = une décision collective = 1 crédit dépensé.

- **1 crédit par manche, pour le groupe** (pas par joueur). Le groupe décide à voix haute qui agit et sur quoi.
  C'est le vrai cœur social du coop, et ça garantit une durée constante : ~15 manches ≈ 30-40 min,
  **indépendamment du nombre de joueurs**.
- Les crédits sont **la monnaie d'action totale** de l'enquête, répartis par rôle :

| Rôle | Crédits | Cible de l'action |
|---|---|---|
| Fouille | 4 | points d'intérêt dans un lieu |
| Interrogatoire | 5 | suspects |
| Analyse | 3 | pièces physiques déjà collectées |
| Archives | 3 | registres, plannings, documents |

- Les crédits sont une **monnaie fixe, pas un plafond** : on n'emprunte pas sur le compteur d'un autre rôle.
  Brûler sa fouille sur des placards vides est une décision irréversible.
- Une famille d'action n'est utilisable que par le porteur du rôle correspondant.
- Le **porteur d'un rôle peut transférer sa carte** à un autre joueur (une fois, avec confirmation) : soupape
  anti-blocage si quelqu'un s'absente. Obligatoire à 2 joueurs, où chacun cumule deux rôles.

### 5.2 La carte et les déplacements

- L'écran hôte affiche une **carte des lieux** (6 lieux), un **avatar par joueur**, un **jeton par suspect**
  (position fixe dans le présent de l'enquête) et les points d'intérêt découverts.
- **Le déplacement coûte du temps, jamais des crédits** : on se déplace à la manche, et une manche sans action
  est une manche perdue. Les lieux sont reliés par un graphe ; traverser un lieu intermédiaire coûte une manche.
- **On ne peut agir que sur une cible présente dans le lieu où l'on se trouve.** Faire venir un suspect n'est pas
  possible : on va à lui.
- Certains points d'intérêt sont **verrouillés** par une pièce détenue ailleurs (la cave exige la clé des archives).
  Le graphe de déblocage est un DAG validé par le solveur.
- Conséquence assumée : **la difficulté ne vient pas de la carte**, elle vient du budget et du mensonge (§5.3).
  La carte apporte le rythme, la coordination et la géographie des secrets. Si le déplacement devenait gratuit,
  il faudrait supprimer la carte : elle n'a de sens que comme coût temporel.

### 5.3 Le mensonge universel, moteur de la difficulté

Structure identique pour tous les suspects : **alibi déclaré → emploi du temps réel → secret**.

- Le coupable ment sur **le crime**.
- Les innocents mentent aussi, mais sur **autre chose** (leur secret du §3.4).

Donc une contradiction **ne condamne personne**. Elle ouvre une question : de quoi ment-il ? La résolution complète
est toujours : constater la contradiction → chercher ce qu'il cache → trouver le secret alternatif → il est blanchi.
Pour le coupable, l'étape 2 ne mène à rien de satisfaisant : son secret est le meurtre.

C'est ce qui empêche de rusher, et c'est **la structure même du générateur**, pas un piège posé à la main.

### 5.4 Les actions

Chaque action résout en deux sorties :

- un **fait public** — versé au journal et à la frise de l'écran hôte, visible de tous ;
- une **lecture privée** — 2-3 lignes d'interprétation (« cette pièce détruit l'hypothèse X », « ce témoignage
  contredit Y »), envoyée **uniquement au téléphone de l'acteur**.

Le groupe doit se parler pour que l'information circule : c'est ce qui justifie le multi-téléphone.

**L'interrogatoire** est le cœur du jeu. Chaque suspect a **2 emplacements de question maximum** (il perd patience),
et chaque emplacement se choisit parmi 4 familles :

| Famille | Effet |
|---|---|
| Où étiez-vous ? | vérifie l'alibi déclaré ; produit une contradiction si le suspect est le coupable ou a un secret |
| Qui avez-vous vu ? | témoignage sur les autres ; alimente la frise |
| Parlez-moi de X | rumeur, opinion ; oriente sans prouver |
| Confronté à [pièce] | **verrouillé** tant que le joueur ne détient pas la pièce contredisante ; c'est là que la vérité sort |

**La fouille** révèle des pièces et des points d'intérêt (certains verrouillés). **L'analyse** transforme une pièce
brute en contrainte exploitable (elle est souvent le prérequis d'une confrontation). **Les archives** établissent
les faits objectifs : registres d'entrée, plannings, empreintes de badges.

### 5.5 Accusation et révélation

- **Quand ?** Dès que le groupe le décide (action « convoquer tout le monde »), ou **d'office à épuisement des
  crédits**. Il n'y a pas de mécanique de confiance : le seul signal est la jauge de crédits restants.
- **Comment ?** Chaque joueur verrouille sur son téléphone **un suspect + un mobile**. Pas de correction.
- **Révélation sur l'écran hôte** : le coupable, la timeline réelle, les preuves décisives, puis le chemin de chaque
  joueur (où il a décroché).
- **Score coop** : enquête résolue + élégance (crédits dépensés pour conclure). Pas de score individuel.

### 5.6 Les deux écrans

**Écran hôte (le tableau, le vrai espace de déduction)**

- la carte, les avatars, les jetons suspects, les points d'intérêt ;
- le **journal des faits publics**, en flux ;
- la **frise chronologique** : chaque fait établi s'y épingle automatiquement — c'est l'artefact collectif que le
  groupe construit ensemble ;
- la narration : mise en scène, arrivées, découvertes, révélation ;
- la jauge de crédits restants.

**Téléphone joueur**

| Élément | Rôle |
|---|---|
| Carte de rôle | crédits restants par rôle, bouton d'action contextuel |
| Liste des suspects | fiches : nom, fonction, alibi déclaré, statut (jamais interrogé / contradictions / blanchi ?) |
| Liste des lieux | lieux connus, verrous, points d'intérêt découverts |
| **Dossier de preuves** | pièces collectées + lecture privée de chacune |
| **Bouton « verser au dossier »** | publie une lecture privée sur l'écran hôte. Acte de jeu volontaire et irréversible |
| **Carnet** | journal auto-alimenté (actions + lectures, chronologique) + annotation courte par suspect. **Pas de texte libre long** : on ne tape pas sur un téléphone en soirée |
| Frise | lecture seule |
| Accusation | verrouillage suspect + mobile |

## 6. Mode VS (conçu maintenant, implémenté après)

Même coupable pour tous. Ce qui diverge : chaque joueur a **sa propre réserve d'actions** et **ses propres lectures
privées**, donc son propre dossier. On peut bluffer, marchander, cacher. Le bouton « verser au dossier » devient
« échanger » (offrir une lecture contre une autre).

Conséquence dure sur le générateur : en VS, **chaque joueur doit pouvoir résoudre seul** dans son budget. Le solveur
doit donc valider K solutions disjointes (K = nombre de joueurs), pas une seule. Ça impose une exigence de redondance
forte sur les packs — à prévoir dès la conception du format de pack, même si le mode n'est pas encore joué. Note de
design : à 2 joueurs, le VS est un duel ; le bluff ne devient intéressant qu'à 3-4.

## 7. Architecture et contraintes techniques

**Confidentialité côté serveur.** Le coupable, la timeline réelle et les lectures privées ne quittent jamais le
serveur avant la phase de révélation. Chaque client ne reçoit que ce qui le concerne. L'écran hôte reçoit l'état
public, jamais les lectures privées. C'est une règle d'architecture, pas une politesse : un client ne doit pas
pouvoir trouver la solution dans le payload réseau ni dans le state manager.

**Transport.** WebSocket, état de room en mémoire (instance unique, pas de Redis). Code de room à 4-5 caractères.
**Reconnexion obligatoire** : un téléphone qui se verrouille est le cas normal. Le joueur doit reprendre sa session
après rechargement (token de session en localStorage). Un redémarrage serveur peut tuer les parties : acceptable.

**Déploiement.** VPS perso via Dokploy, un seul service, un seul port, derrière un reverse proxy TLS.

**Principe d'architecture attendu :** le moteur d'enquête est une lib pure sans dépendance, testable
headless, indépendante du transport et de l'UI. Le serveur est une machine à états qui l'orchestre. Le front est un
client bête qui rend ce qu'on lui envoie. Front : une seule app, deux routes (hôte / joueur), pas deux projets.

**Outillage qualité.** TypeScript strict, Biome, tests unitaires + property-based, frontières de paquets vérifiées
mécaniquement (pas d'import du contenu depuis le moteur, pas d'import du transport depuis le moteur).

## 8. Stack pressentie (à challenger)

Bun + Elysia + WebSocket, TypeScript partagé entre moteur / serveur / client, React pour le front, monorepo.
Je choisis ma stack moi-même, mais le skill doit dire clairement si elle pose problème sur : la gestion simultanée
de N connexions WebSocket + un état de room en mémoire, la testabilité headless du moteur, et la simplicité de
déploiement sur un VPS unique.

## 9. Ordre de livraison

1. **Moteur headless + solveur + tests property-based.** Aucune UI. On valide que le puzzle tient.
2. Un thème complet (vivier de 8 personnages, 6 lieux, secrets, gabarits de preuves) — écrit à la main, pas généré.
3. Serveur : rooms, WebSocket, machine à états des phases, confidentialité.
4. Front : écran hôte, écran joueur, reconnexion. Partie coop complète.
5. Puis : second thème, mode VS, scoring, réglages de difficulté.

## 10. Critères d'acceptation de la v1

- 10 000 enquêtes générées → 100 % respectent les dix invariants du §4.
- Même seed + même version de pack → enquête identique, bit pour bit.
- Une partie à 4 (1 PC + 4 téléphones) se joue du lobby à la révélation sans intervention manuelle.
- Un téléphone en veille / en perte de réseau / rechargé retrouve sa session.
- Aucune donnée secrète dans un payload client avant la révélation (vérifiable dans les tests).
- Le budget de 15 crédits permet de résoudre une enquête générée en 35 minutes de jeu réel, à 2 comme à 4 joueurs
  (à valider au playtest, pas en test unitaire).

## 11. Points à trancher pendant le bootstrap

- Durée réelle de jeu : 30-45 min à 2-4 joueurs impose un volume de texte important. Décider si le texte long est
  sur l'écran hôte (lecture collective) et le téléphone en télégraphique uniquement. — orientation pressentie : oui.
- Forme exacte du pack de contenu (JSON + schéma vs constantes TS) et politique de versionnage.
- Politique de seed : affiché ? partageable ? rejouable ?
- Faut-il un chronomètre par manche (pression réelle) ou la manche est-elle purement séquentielle (pas de timer) ?
  — orientation pressentie : pas de timer en v1, la jauge de crédits suffit comme tension.
