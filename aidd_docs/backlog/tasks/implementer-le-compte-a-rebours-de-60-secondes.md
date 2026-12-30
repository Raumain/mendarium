---
type: task
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/review.md
parent: aidd_docs/backlog/stories/declencher-le-compte-a-rebours-de-60-secondes.md
---

# Task: Implémenter le compte à rebours de 60 secondes

## Outcome

Quand tous les joueurs connectés ont verrouillé, un compte à rebours de 60 secondes est annoncé sur l'écran hôte ; un joueur qui revient pendant le décompte peut encore verrouiller ; à l'expiration, les verrous manquants deviennent des abstentions et la révélation démarre.

## Scope

- Includes: état de décompte (échéance, joueurs connectés verrouillés) côté serveur avec horloge injectable pour les tests ; déclenchement dans le manager après le dernier verrou d'un joueur connecté ; gestion de la reconnexion/verrouillage pendant le décompte ; expiration → `buildAccusationRecords` avec abstentions + `phase: "reveal"` + diffusion `state`/`reveal` ; message de protocole pour annoncer le décompte ; affichage du décompte sur l'écran hôte ; tests serveur, WS et rendu hôte ; interaction avec la résolution immédiate sur couple exact.
- Excludes: chronomètre réel des manches (non-goal), durcissement de la règle d'accusation (majorité/unanimaté), refonte visuelle.

## Done When

- Un scénario testé montre : tous les joueurs connectés verrouillent → décompte de 60 s visible sur l'hôte.
- Un joueur reconnecté pendant le décompte peut verrouiller et est compté.
- À l'expiration, les verrous manquants deviennent des abstentions et la révélation démarre.
- Le gate reste vert.

## Completion Evidence

- Tests serveur/WS du décompte et du verrouillage tardif.
- Test de rendu hôte du décompte.
- Sortie verte du gate.
