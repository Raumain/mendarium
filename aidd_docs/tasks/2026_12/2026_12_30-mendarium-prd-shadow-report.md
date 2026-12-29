---
source: aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
generated_at: 2026-12-30T00:13:34+01:00
status: clean
---

# Shadow Areas Report

Source: `aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md`
Generated: `2026-12-30T00:13:34+01:00`

Total gaps: 0 | Blocker: 0 | Major: 0 | Minor: 0

---

## Gaps by Category

### unstated assumption

#### Closed

**[major]** Which action types consume the Analyse and Archives credit families?
> 15 crédits : Fouille 4, Interrogatoire 5, Analyse 3, Archives 3. Ce sont des plafonds par famille ; on n'emprunte pas sur le compteur d'un autre rôle. Une famille d'action n'est utilisable que par le porteur du rôle correspondant.

**[major]** Where do players start on the map at round 1?
> l'écran hôte affiche la carte des 6 lieux, un avatar par joueur, un jeton par suspect, les points d'intérêt découverts

**[major]** Does transferring a role card consume a manche or a credit?
> Une carte de rôle peut être transférée une seule fois par partie et par carte, décidée par son porteur, avec confirmation.

**[major]** Does « verser au dossier » consume a manche or a credit?
> « Verser au dossier » publie une lecture privée sur l'écran hôte. L'acte est volontaire et irréversible.

### ambiguous term

#### Closed

**[blocker]** How is the single action of a manche allocated when several players want to act at the same time?
> 20 manches par partie. 1 manche = soit un déplacement (0 crédit, 1 manche), soit une action (1 crédit du rôle, 1 manche).

**[blocker]** Which player lockings must name the correct suspect and mobile for the party to count as « résolu »?
> Score coop = résolu (oui/non) + élégance = manches restantes sur 20. Résoudre en 9 manches bat résoudre en 16.

**[major]** Does a déplacement move one player's avatar or the whole group together?
> tant que le groupe se déplace au plus 5 fois, il peut encore consacrer 15 manches à des actions ; chaque déplacement au-delà de 5 réduit d'autant le maximum d'actions.

**[major]** Does crossing an intermediate location count as one déplacement or two toward the 5-move allowance?
> Le déplacement ne coûte jamais de crédit ; traverser un lieu intermédiaire coûte une manche ; une manche sans action est perdue.

**[major]** Which action or evidence marks a suspect's secret as « secret découvert »?
> L'interface n'affiche jamais de badge ni de statut « blanchi » ou « innocent ». Elle expose uniquement des faits objectifs : alibi déclaré, contradiction constatée, secret découvert.

**[major]** Does the no-secret-data acceptance test exempt the acting player's own private readings?
> Aucune donnée secrète dans un payload client avant la révélation (vérifiable dans les tests).

**[major]** Is a suspect's two-question limit shared across all players for the whole game?
> Chaque suspect accepte au maximum 2 questions, parmi 4 familles : « Où étiez-vous ? », « Qui avez-vous vu ? », « Parlez-moi de X », « Confronté à [pièce] ».

**[major]** What makes two resolution paths distinct for the Redondance invariant?
> Redondance : au moins 2 chemins de résolution distincts dans le budget (le joueur a un vrai choix).

**[major]** Is unanimity required for every accusation, or can the accusation be triggered at any time without it?
> L'accusation peut être déclenchée à tout moment. N'importe quel joueur peut proposer « convoquer tout le monde » ; l'unanimité est requise.

**[minor]** Which canonical serialization defines « bit pour bit » when comparing two generated enquiries?
> Même seed + mêmes `contentVersion` et `generatorVersion` → enquête identique, bit pour bit.

### missing edge case

#### Closed

**[blocker]** How are the four role cards distributed when exactly three players join?
> À 2 joueurs, chaque joueur cumule deux cartes de rôle.

**[major]** How does the host screen recover the party after a reload or sleep?
> Un téléphone en veille / en perte de réseau / rechargé retrouve sa session.

**[major]** How does the group pass a manche when no player can pay for any remaining action?
> La partie se termine à l'accusation, ou d'office à la 20ᵉ manche. L'épuisement des crédits ne déclenche pas l'accusation.

### missing actor

#### Closed

**[major]** Who starts the investigation from the lobby once the required players have joined?
> En tant qu'organisateur, je veux créer une partie et partager son code, afin que 2 à 4 joueurs la rejoignent sans installation.

**[major]** Does the receiver of a transferred role card have to confirm, or only the sender?
> décidée par son porteur, avec confirmation.

### missing failure mode

#### Closed

**[major]** What happens to the accusation if one player's phone never reconnects after the call to order?
> Les verrouillages restent cachés jusqu'à ce que les N joueurs aient verrouillé.

**[major]** What happens to an action submission interrupted by a network loss before the phone receives confirmation?
> Reconnecter un téléphone après veille, perte de réseau ou rechargement restaure sa session.

**[major]** What does the host screen display when the `theme` parameter names an unknown theme?
> Ouvrir `/host?seed=...&theme=...` rejoue exactement la même enquête, donc le même coupable, à versions égales.

**[minor]** What error does a phone display when it enters an unknown game code?
> En tant que joueur, je veux rejoindre une partie avec un code, afin de jouer depuis mon téléphone.

**[minor]** When can the group propose « convoquer tout le monde » again after one player declines?
> N'importe quel joueur peut proposer « convoquer tout le monde » ; l'unanimité est requise.

### missing acceptance criterion

#### Closed

**[major]** What sample size and pass threshold validate the 35-minute playtest at 2 and 4 players?
> Le budget de 20 manches et 15 crédits permet de résoudre une enquête générée en 35 minutes de jeu réel, à 2 comme à 4 joueurs (à valider au playtest, pas en test unitaire).

**[minor]** What objective test verifies the cosy tone and absence of gore?
> Le jeu est intégralement en français, au ton cosy, sans gore ni violence graphique.

### missing dependency

#### Closed

**[major]** What schema defines the fragments and preuve gabarits of a theme pack?
> Un thème complet écrit à la main : vivier de 8 personnages, 6 lieux, secrets, mobiles, fragments et gabarits de preuves.

**[major]** Which theme fields supply the host's long-form narration?
> La narration longue est sur l'écran hôte.
