---
source: aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
generated_at: 2026-12-30T00:24:52+01:00
status: clean
---

# Shadow Areas Report

Source: `aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md`
Generated: `2026-12-30T00:24:52+01:00`

Total gaps: 0 | Blocker: 0 | Major: 0 | Minor: 0

---

## Gaps by Category

### unstated assumption

#### Closed

**[major]** Where does each player's avatar start at round 1?
> tous les lieux sont à ≤ 2 sauts du lieu de départ

### ambiguous term

#### Closed

**[major]** How is the deduction depth of "profondeur de déduction ≥ 3" measured?
> profondeur de déduction ≥ 3

**[major]** How is "une fausse piste intentionnelle" verified for the "aucun lieu mort" invariant?
> aucun lieu mort

**[major]** Does the rule "1, 2 ou 4" roles per player forbid holding zero or three role cards?
> un joueur peut en tenir 1, 2 ou 4 ; ... librement prises ou déposées

### missing edge case

#### Closed

**[major]** What happens when a fifth player tries to join a room that already holds four players?
> 1 écran hôte et 2 à 4 téléphones

**[major]** Can a player join a game after the investigation has started?
> code de partie inconnu → « Partie introuvable — vérifie le code » et ressaisie, sans création automatique de room

**[major]** Does a player who reconnects after the other connected players have all locked still get to lock before the revelation starts?
> la révélation démarre dès que tous les joueurs connectés ont verrouillé

### missing actor

#### Closed

**[major]** Who creates the game room and the code shared with players?
> code de partie inconnu → « Partie introuvable — vérifie le code »

**[major]** Who confirms a déplacement from proposal to executed move?
> la manche s'écoule à la première action ou au premier déplacement confirmé, le porteur du rôle concerné confirme pour une action

### missing failure mode

#### Closed

**[major]** What does the host display when no valid inquiry can be generated for the requested seed and theme?
> 10 000 enquêtes générées respectent les dix invariants du contrat de validation

**[major]** How does the server respond to a submission received after the revelation has started?
> les soumissions sont idempotentes (rejeu sans double effet)

**[minor]** What does the host show when its URL lacks the room code?
> l'hôte rejoint la room par le code dans l'URL et rattrape l'état complet à la reconnexion

### missing acceptance criterion

#### Closed

**[major]** Which observable event marks a suspect's secret as discovered?
> l'interface n'affiche jamais de badge ni statut « blanchi » ou « innocent », uniquement des faits objectifs (alibi déclaré, contradiction constatée, secret découvert)

**[minor]** What objective check confirms the cosy tone beyond the excluded lexicon?
> jeu intégralement en français, ton cosy, sans gore ni violence graphique, pack exempt du lexique exclu vérifié par le gate

### missing dependency

#### Closed

**[major]** Which theme is delivered in v1 and who authors its content pack?
> thème unique en v1 mais structure extensible

**[major]** Which data defines the adjacency between the 6 locations used for "sauts" et "pas de diagonale"?
> tous les lieux sont à ≤ 2 sauts du lieu de départ
