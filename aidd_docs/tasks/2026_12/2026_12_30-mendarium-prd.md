# Mendarium

Jeu d'enquête « party game » jouable dans un navigateur, sans installation : un écran hôte et 2 à 4 téléphones. Les enquêtes sont générées à partir d'un thème ; la v1 livre le mode coopératif complet et doit prouver que chaque enquête générée est soluble, unique et non triviale.

## Overview

Mendarium réunit 2 à 4 joueurs pour une enquête de 30 à 45 minutes. L'écran hôte porte la carte, le journal des faits publics, la frise chronologique et la narration. Chaque joueur agit depuis son téléphone, reçoit ses lectures privées et consulte son dossier.

La partie est structurée par une horloge de **20 manches**. Chaque manche est soit un déplacement — 0 crédit, 1 manche, un saut d'un seul avatar, jamais le groupe — soit une action — 1 crédit du rôle, 1 manche. Les **15 crédits** (Fouille 4, Interrogatoire 5, Analyse 3, Archives 3) restent un plafond par famille. Les 20 manches laissent **5 manches de marge pour le déplacement** : tant que le groupe cumule au plus 5 déplacements, il peut encore consacrer 15 manches à des actions ; chaque déplacement au-delà de 5 réduit d'autant le maximum d'actions. Une manche s'écoule à la première action confirmée ou au premier déplacement confirmé : n'importe qui propose, le porteur de la carte de rôle concernée confirme pour une action, et c'est son crédit qui part. Les cartes de rôle appartiennent au groupe et restent en réserve, visibles sur l'écran hôte ; tout joueur peut en tenir une, deux ou quatre, et les prendre ou les déposer librement. L'accusation peut être déclenchée à tout moment ; la partie s'achève à la révélation ou d'office à la 20ᵉ manche.

La difficulté repose sur le mensonge universel : tous les suspects mentent. Le coupable ment sur le crime ; les innocents mentent pour cacher un secret sans rapport. Une contradiction ouvre donc une question — de quoi ce suspect ment-il ? — sans condamner personne à elle seule. La carte apporte le rythme et la géographie ; le temps, les crédits et le mensonge portent la difficulté.

Le score coopératif combine résolution et élégance : **résolu (oui/non) + manches restantes sur 20**. Résoudre en 9 manches bat résoudre en 16. Aucun point individuel, aucune persistance, aucun classement.

## Problem Statement

Sans garantie de validation, un jeu d'enquête généré produit des parties insolubles ou triviales : une preuve suffit à désigner le coupable, un innocent est écarté sans que son mensonge soit élucidé, ou la résolution sort du budget. La rejouabilité et la confiance du groupe s'effondrent.

Un budget sans marge de déplacement ne permet pas d'arbitrer : le groupe ne peut pas connaître à l'avance le coût total de ses déplacements. Avec 20 manches pour 15 crédits, les 5 manches de marge rendent le plafond lisible : cinq déplacements ne coûtent aucune action, les suivants se paient en action perdue. Le temps et les crédits deviennent un vrai choix, pas une loterie.

Le dernier besoin est celui de la confidentialité : l'information doit circuler par la conversation, pas par un écran qui révélerait les secrets de chacun.

## Goals

- Prouver que 100 % des enquêtes générées respectent le contrat de validation, avec une résolution reproductible par seed et versions.
- Livrer une partie coopérative complète du lobby à la révélation, pour 2 à 4 joueurs, en 30 à 45 minutes, sans intervention manuelle.
- Faire de l'horloge de 20 manches et des 15 crédits un arbitrage réel entre déplacement et action, avec 5 manches de marge pour le déplacement.
- Livrer le score coopératif résolu + élégance (manches restantes sur 20), sans score individuel ni classement.
- Préserver la confidentialité jusqu'à la révélation : aucun client ne reçoit les secrets qui ne le concernent pas.
- Garantir la continuité de session après une mise en veille, une perte de réseau ou un rechargement.
- Valider au playtest que le budget de 20 manches et 15 crédits permet de résoudre une enquête générée en 30 à 45 minutes de jeu réel, à 2 comme à 4 joueurs (3 parties à 2 + 3 parties à 4 ; succès si ≥ 5/6 sans intervention manuelle).
- Rendre le contenu extensible à plusieurs thèmes sans refondre les règles ; la v1 n'en livre qu'un.

## Non-Goals

- Mode VS jouable en v1.
- Second thème et réglages de difficulté.
- Score individuel, classement, persistance des scores.
- Audio ou voix intégrés : on joue avec Discord ou dans la même pièce.
- Comptes utilisateurs, base de données persistante, reprise des parties après redémarrage du serveur.
- Application native.
- Traduction : français uniquement.
- Anti-triche.
- Chat textuel intégré.
- Génération de texte par LLM au runtime.
- Texte libre long saisi sur téléphone.
- Mode local ou configuration « 2-en-1 » : un écran = un hôte + N téléphones.
- Chronomètre en temps réel.
- Badge ou statut « blanchi » / « innocent » dans l'interface.

## User Stories

- En tant qu'organisateur, je veux créer une partie et partager son code, afin que 2 à 4 joueurs la rejoignent sans installation.
- En tant qu'organisateur, je veux lancer l'enquête dès que 2 joueurs sont connectés, afin de démarrer sans attendre.
- En tant que joueur, je veux rejoindre une partie avec un code, afin de jouer depuis mon téléphone.
- En tant que groupe, je veux voir sur l'écran hôte la carte des 6 lieux, les avatars, les jetons suspects et les points d'intérêt, afin de nous repérer et de décider ensemble.
- En tant que groupe, je veux que chaque action alimente un journal public et une frise chronologique, afin de construire une compréhension commune.
- En tant que joueur, je veux recevoir une lecture privée de mon action sur mon seul téléphone, afin que l'information circule par la conversation.
- En tant que groupe, je veux arbitrer entre 20 manches et 15 crédits, avec 5 manches de marge pour le déplacement, afin que chaque déplacement ou action ait un coût réel et lisible.
- En tant que joueur, je veux voir les manches restantes et les crédits restants par rôle, afin de savoir ce que nous pouvons encore nous permettre.
- En tant que joueur, je veux déplacer mon avatar sans dépenser de crédit mais en consommant une manche, afin que la carte compte sans bloquer l'enquête.
- En tant que joueur, je veux ne pouvoir agir que sur une cible présente dans le lieu où se trouve mon avatar, afin que la géographie compte.
- En tant que joueur, je veux interroger un suspect au maximum deux fois parmi quatre familles de questions, afin de gérer sa patience et d'obtenir des contradictions.
- En tant que joueur, je veux ne pouvoir confronter un suspect à une pièce que si je détiens la pièce contredite, afin que la vérité se débloque par l'enquête.
- En tant que joueur, je veux qu'une contradiction ne désigne jamais seule le coupable, afin de devoir élucider le secret de chaque suspect.
- En tant que joueur, je veux prendre ou déposer librement une carte de rôle de la réserve du groupe, afin que les rôles tournent selon les besoins sans coût ni manche.
- En tant que joueur, je veux verser volontairement une lecture privée au dossier public, afin de partager une information de façon irréversible.
- En tant que joueur, je veux consulter sur mon téléphone ma carte de rôle, les suspects, les lieux, mon dossier de preuves, mon carnet, la frise en lecture seule et l'accusation, afin de suivre la partie sans saisie longue.
- En tant que joueur, je veux que l'interface n'affiche que des faits objectifs — alibi déclaré, contradiction constatée, secret découvert — sans verdict d'innocence, afin que le doute reste vivant jusqu'au bout.
- En tant que joueur, je veux des textes courts sur mon téléphone, afin de ne pas lire de longs paragraphes en soirée.
- En tant que joueur, je veux retrouver ma session après une veille, une perte de réseau ou un rechargement, afin de ne pas perdre ma place.
- En tant que joueur, je veux proposer « convoquer tout le monde » sans consommer de crédit ni de manche, et qu'il faille l'unanimité, afin de conclure au bon moment sans qu'un joueur décide seul pour les autres.
- En tant que joueur, je veux déclencher « passer la manche », afin qu'une manche sans action possible ne bloque jamais la partie.
- En tant que joueur, je veux que la dernière manche se résolve entièrement avant l'accusation forcée, afin de ne pas perdre le résultat de mon dernier pari.
- En tant que joueur, je veux que mon verrou d'accusation reste caché jusqu'au démarrage de la révélation, afin que personne ne soit influencé.
- En tant que groupe, je veux un score coopératif résolu + manches restantes sur 20, afin que l'élégance récompense une résolution rapide sans compétition individuelle.
- En tant que groupe, je veux voir à la révélation le coupable, la timeline réelle, les preuves décisives et le chemin de chaque joueur, afin de comprendre où nous avons décroché.
- En tant qu'organisateur, je veux voir et copier la seed, et rejouer une enquête par URL, afin de partager ou rejouer exactement la même enquête.

## Acceptance Criteria

**Contrat de validation** — §4 du brief, repris intégralement à l'exception de l'invariant Budget, réécrit par le correctif temps/crédits. Le terme « blanchiment » y désigne une condition de validation, pas un statut affiché.

Modèle : les hypothèses = « X est coupable », une par suspect. Chaque preuve est une **contrainte** qui élimine certaines hypothèses. Une enquête est valide si et seulement si :

- **Unicité** : les preuves atteignables dans le budget d'actions laissent exactement 1 hypothèse survivante.
- **Double unicité** : le mobile est lui aussi déterminé de façon unique (l'accusation exige suspect + mobile).
- **Non-trivialité** : aucune preuve seule ne suffit à conclure (retirer n'importe quelle preuve du chemin laisse ≥ 2 hypothèses). Profondeur de déduction ≥ 3.
- **Blanchiment obligatoire** : chaque innocent possède un secret alternatif, et la preuve de ce secret est atteignable dans le budget. Aucun innocent n'est écartable sans avoir élucidé son mensonge.
- **Coût d'élimination ≥ 2** : écarter un innocent demande au moins 2 preuves distinctes. Une contradiction n'incrimine jamais à elle seule.
- **Verrous acycliques** : le graphe de déblocage (pièce → confrontation, clé → lieu) est un DAG de profondeur ≥ 2.
- **Redondance (INV-7)** : il existe au moins deux sous-ensembles minimaux de preuves atteignables, d'intersection vide, dont chacun laisse exactement une hypothèse survivante. Définition machine-checkable du solveur ; si le générateur ne l'atteint pas à chaud, la contrainte sera relâchée, mais c'est la définition de départ.
- **Budget** : le budget est un couple (manches, crédits par rôle) ; la résolution est atteignable en ≤ 14 manches (70 % de 20), déplacement inclus.
- **Patience bornée** : chaque suspect n'accepte que 2 questions ; la résolution reste atteignable sous cette limite.
- **Pas de lieu mort** : chaque lieu et chaque personnage offre au moins une preuve utile ou une fausse piste intentionnelle.

Ces invariants sont le cahier de tests : **property-based testing** (générer N milliers d'enquêtes, asserter les dix invariants, vérifier la reproductibilité par seed). C'est la première chose à écrire, avant toute UI.

**Critères de v1 :**

- 10 000 enquêtes générées → 100 % respectent les dix invariants du §4, avec le budget corrigé.
- Même seed + mêmes `contentVersion` et `generatorVersion` → enquête identique, bit pour bit.
- Une partie à 4 (1 hôte + 4 téléphones) se joue du lobby à la révélation sans intervention manuelle.
- Un téléphone en veille / en perte de réseau / rechargé retrouve sa session.
- Aucun client ne reçoit la solution ni les données privées d'un autre joueur avant la révélation ; ses propres lectures privées sont légitimes (vérifiable dans les tests).
- Le budget de 20 manches et 15 crédits permet de résoudre une enquête générée en 30 à 45 minutes de jeu réel, à 2 comme à 4 joueurs. Validation humaine, hors gate : 3 parties à 2 joueurs + 3 parties à 4 joueurs, succès si ≥ 5/6 se terminent en 30-45 min sans intervention manuelle.

**Lobby et lancement :**

- L'hôte lance l'enquête dès 2 joueurs connectés. Personne d'autre ne peut lancer.
- Code de partie inconnu : « Partie introuvable — vérifie le code » + ressaisie. Aucune création automatique de room depuis ce flux.

**Temps, crédits et score :**

- 20 manches par partie. 1 manche = soit un déplacement (0 crédit, 1 manche), soit une action (1 crédit du rôle, 1 manche). La manche s'écoule à la première action confirmée ou au premier déplacement confirmé : n'importe qui propose, le porteur de la carte de rôle concernée confirme sur son téléphone pour une action — c'est son crédit qui part. Pas de vote, pas d'ordre de passage.
- 15 crédits : Fouille 4, Interrogatoire 5, Analyse 3, Archives 3. Ce sont des plafonds par famille ; on n'emprunte pas sur le compteur d'un autre rôle. Chaque action consomme les crédits de sa propre famille : fouiller un point d'intérêt = 1 crédit Fouille, interroger un suspect = 1 crédit Interrogatoire, analyser une pièce = 1 crédit Analyse, consulter un registre = 1 crédit Archives. Une famille d'action n'est utilisable que par le porteur du rôle correspondant.
- Les cartes de rôle appartiennent au groupe et sont posées en réserve, visibles sur l'écran hôte. Tout joueur peut en tenir une, deux ou quatre ; prendre ou déposer une carte est gratuit, instantané et réversible. À 3 joueurs, le 4ᵉ rôle reste en réserve et ses crédits restent utilisables. Les lectures privées accumulées restent dans le dossier du joueur qui les a obtenues et ne voyagent pas avec la carte.
- 5 manches de marge pour le déplacement : les cinq premiers déplacements du groupe ne réduisent pas le nombre maximal d'actions ; chaque déplacement au-delà de 5 réduit ce maximum d'une unité.
- Le déplacement ne coûte jamais de crédit et déplace un seul avatar, jamais le groupe. Chaque saut vaut 1 déplacement et 1 manche : atteindre un lieu à 2 sauts consomme 2 des 5 manches de marge. Pas de mouvement diagonal, pas de forfait trajet. Une manche sans action est perdue.
- N'importe quel joueur peut déclencher « passer la manche » (gratuit, consomme la manche) : c'est l'anti-blocage, y compris quand plus aucun crédit n'est disponible.
- La partie se termine à l'accusation, ou d'office à la 20ᵉ manche. L'épuisement des crédits ne déclenche pas l'accusation.
- La 20ᵉ manche se résout entièrement, puis l'accusation est forcée : si c'est une action, elle est dépensée, son résultat est produit, le fait public est versé au journal, la lecture privée part sur le téléphone de l'acteur et la frise se met à jour. À l'accusation forcée, tout verrouillage manquant est enregistré comme abstention (comptée comme ratée).
- Aucun chronomètre réel : les 20 manches visibles sur l'écran hôte sont la seule tension temporelle.
- La partie est **résolue** dès qu'au moins un joueur nomme le couple exact (bon suspect + bon mobile). L'écran de révélation détaille chaque accusation individuelle. Durcir cette règle (majorité, unanimité) est un réglage de playtest ultérieur, pas la v1. Score coop = résolu (oui/non) + élégance = manches restantes sur 20. Résoudre en 9 manches bat résoudre en 16. Zéro point individuel, aucune persistance, aucun classement.

**Génération et contenu :**

- Chaque enquête tire un thème, un lieu du crime, une fenêtre horaire, 4 suspects parmi un vivier de 8, un coupable, un mobile et une méthode. Le thème définit un lieu de départ (salle commune, type salon où le groupe est réuni) : tous les joueurs y commencent et les jetons suspects partent de leur position initiale du pack. Contrainte générateur : tous les lieux sont à ≤ 2 sauts du lieu de départ, sinon la marge de 5 déplacements explose.
- La timeline couvre 5 créneaux : chaque suspect occupe un lieu à chaque créneau ; le coupable occupe le lieu du crime pendant la fenêtre et ment sur cette ligne. Les créneaux horaires sont des entiers.
- Chaque suspect reçoit un secret ; seul celui du coupable est le crime. Les trois autres secrets sont sans rapport : liaison, dette, vol, sortie interdite, trafic quelconque.
- Les innocents mentent sur leur emploi du temps pour couvrir leur secret. Les preuves dérivent de la timeline, des mensonges et des secrets ; les fausses pistes restent cohérentes.
- La seed est affichée et copiable sur l'écran hôte. Ouvrir `/host?seed=...&theme=...` rejoue exactement la même enquête, donc le même coupable, à versions égales. Un thème inconnu affiche un écran d'erreur explicite avec la liste des thèmes disponibles, sans crash ni repli silencieux sur un thème par défaut.
- Chaque thème déclare obligatoirement `schemaVersion` (entier) et `contentVersion` (semver) ; le moteur expose `GENERATOR_VERSION`. L'identité d'une enquête est le triplet `(seed, contentVersion, generatorVersion)` ; changer la seed, `contentVersion` ou `generatorVersion` change l'enquête, et la reproductibilité ne promet rien au-delà.
- `schemaVersion` est un contrat avec le chargeur, pas un composant d'identité : un pack dont la `schemaVersion` ne correspond pas à celle attendue ne se charge pas — erreur de validation au démarrage.
- Toute modification de `schemaVersion` impose une modification de `contentVersion` : c'est une règle de contribution. Aucune enquête n'a à être rejouée à travers un changement de schéma.
- **Sérialisation canonique** : JSON à clés triées alphabétiquement, entiers uniquement (aucun flottant), UTF-8 sans échappement superflu ; le test de reproductibilité compare le sha256 des deux structures. Le moteur ne manipule aucun nombre à virgule.

**Actions et interrogation :**

- On n'agit que sur une cible présente dans le lieu où se trouve l'avatar du joueur ; faire venir un suspect est impossible.
- Certains points d'intérêt sont verrouillés par une pièce détenue ailleurs ; le graphe de déblocage est acyclique.
- Chaque action produit un fait public versé au journal et à la frise de l'écran hôte, et une lecture privée envoyée uniquement au téléphone de l'acteur.
- Chaque suspect accepte au maximum 2 questions, parmi 4 familles : « Où étiez-vous ? », « Qui avez-vous vu ? », « Parlez-moi de X », « Confronté à [pièce] ». La limite est globale : pour toute la partie et tous joueurs confondus, le suspect perd patience face au groupe. Il y a donc 8 questions possibles au total pour 5 crédits d'Interrogatoire : on ne peut pas tout demander, c'est voulu.
- « Où étiez-vous ? » vérifie l'alibi déclaré et produit une contradiction si le suspect est le coupable ou a un secret. « Qui avez-vous vu ? » alimente la frise. « Parlez-moi de X » oriente sans prouver. « Confronté à [pièce] » reste verrouillé tant que le joueur ne détient pas la pièce contredite.
- Le secret d'un suspect est établi quand la pièce qui le prouve a été analysée ou quand la confrontation correspondante a été jouée. Cela produit un fait public objectif (« X cachait une dette »), pas un verdict d'innocence ; le carnet l'annote automatiquement.
- « Verser au dossier » publie une lecture privée sur l'écran hôte. L'acte est volontaire, irréversible, gratuit — ni crédit ni manche — et autorisé hors de sa manche : c'est un acte social, pas une action.

**Cartes de rôle en réserve :**

- Les cartes de rôle appartiennent au groupe. Elles sont posées en réserve, visibles sur l'écran hôte.
- Tout joueur peut en tenir une, deux ou quatre. Prendre ou déposer une carte est gratuit, instantané et réversible.
- À 3 joueurs, le 4ᵉ rôle reste en réserve et ses crédits restent utilisables ; à 2 joueurs, les quatre rôles sont répartis librement.
- Les lectures privées accumulées restent dans le dossier du joueur qui les a obtenues et ne voyagent pas avec la carte.
- Le transfert unique d'une carte a été supprimé : ni coût en manche ou en crédit, ni confirmation requis pour prendre ou déposer une carte.

**Accusation et révélation :**

- Chaque joueur peut verrouiller son accusation à tout moment, individuellement, sans vote préalable : un joueur peut donc faire basculer la partie seul.
- « Convoquer tout le monde » est une incitation sociale, pas un verrou : n'importe quel joueur peut le proposer, l'unanimité est requise. L'acte est gratuit en crédit et ne consomme aucune manche. Un refus ne bloque rien ; la proposition peut être refaite immédiatement, sans cooldown ni limite.
- Chaque joueur verrouille sur son téléphone un suspect et un mobile, sans correction. Les verrouillages restent cachés jusqu'au démarrage de la révélation.
- La révélation démarre automatiquement dès que tous les joueurs connectés ont verrouillé. À l'accusation forcée de fin de manche 20, tout verrouillage manquant est enregistré comme abstention (comptée comme ratée) et la révélation démarre quand même : on n'attend jamais un téléphone mort.
- La révélation est simultanée sur l'écran hôte : coupable, timeline réelle, preuves décisives, chemin de chaque joueur et score coop.
- Aucune mécanique de confiance : le seul signal en jeu est le temps restant et les crédits restants.

**Écrans, confidentialité et continuité :**

- L'écran hôte affiche la carte des 6 lieux, un avatar par joueur, un jeton par suspect, les points d'intérêt découverts, la réserve des cartes de rôle, le journal des faits publics, la frise chronologique, la narration, les 20 manches, les crédits restants et la seed copiable. Il ne reçoit jamais les lectures privées.
- Le téléphone affiche la carte de rôle avec crédits restants par rôle et bouton d'action contextuel ; la liste des suspects avec nom, fonction, alibi déclaré et faits objectifs ; les lieux connus, verrous et points d'intérêt découverts ; le dossier de preuves avec lecture privée ; « verser au dossier » ; le carnet chronologique et une annotation courte par suspect ; la frise en lecture seule ; l'accusation.
- L'interface n'affiche jamais de badge ni de statut « blanchi » ou « innocent ». Elle expose uniquement des faits objectifs : alibi déclaré, contradiction constatée, secret découvert.
- La narration longue est sur l'écran hôte. Sur le téléphone, la règle des 3 lignes s'applique à tout bloc de texte narratif ou d'interprétation : lecture privée, fait public, réponse de suspect. Les écrans de listes (suspects, lieux, preuves, carnet) sont à format fixe, une ligne par élément, scrollables, et ne sont pas soumis à cette limite.
- Le coupable, la timeline réelle et les lectures privées des autres joueurs ne sont accessibles à aucun client avant la révélation : un client ne reçoit ni la solution, ni les données privées d'un autre joueur, seulement ses propres lectures privées et ce qui le concerne.
- Un écran = un hôte + N téléphones. Aucun mode local.
- Reconnecter un téléphone après veille, perte de réseau ou rechargement restaure sa session. L'écran hôte utilise un jeton de session hôte dans localStorage, rejoint la room par le code dans l'URL et rattrape l'état complet à la reconnexion ; l'hôte est un client comme les autres.
- Le serveur fait foi : dès réception serveur, une action est engagée. À la reconnexion, le téléphone rattrape son état (résultat + lecture privée dans le carnet). Les soumissions sont idempotentes (identifiant d'action côté client, rejeu sans double effet).
- Le jeu est intégralement en français, au ton cosy, sans gore ni violence graphique. Aucun test objectif du ton n'existe : la revue du ton reste humaine ; seul le gate vérifie l'absence d'un lexique exclu dans les packs.

## Dependencies

- Un thème complet écrit à la main : vivier de 8 personnages, 6 lieux, secrets, mobiles, fragments et gabarits de preuves.
- Format de thème : JSON versionné, validé au chargement par un schéma (Zod), un fichier par thème ; un test du gate valide chaque pack. Le schéma des fragments et gabarits de preuves relève de la spec (`aidd-pm:04-spec`), pas du PRD.
- Champs de narration du thème (proposition provisoire, détails en spec) : `briefing` (texte d'ouverture lu par l'hôte), `intro`, `outro_succes`, `outro_echec`, `description` par lieu.
- La validation du contrat de validation avant toute UI et toute livraison serveur.
- Un playtest réel à 2 et à 4 joueurs pour valider les 30-45 minutes avec 20 manches et 15 crédits : 3 parties à 2 joueurs + 3 parties à 4 joueurs, succès si ≥ 5/6 sans intervention manuelle.
- Un format de contenu capable d'accueillir plusieurs thèmes et, plus tard, le mode VS avec K solutions disjointes, une par joueur.

## Open Questions

Aucune question ouverte : les points soulevés aux tours précédents sont tranchés.
