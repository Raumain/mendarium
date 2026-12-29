---
type: story
status: ready
source:
  - aidd_docs/tasks/2026_12/2026_12_30-mendarium-prd.md
  - aidd_docs/tasks/2026_12/2026_12_30_mendarium/spec.md
---

# Story: Interroger un suspect deux fois maximum parmi quatre familles

**En tant que** joueur
**Je veux** interroger un suspect au maximum deux fois parmi quatre familles de questions
**Afin que** gérer sa patience et obtenir des contradictions.

## Acceptance

- 4 familles : « Où étiez-vous ? », « Qui avez-vous vu ? », « Parlez-moi de X », « Confronté à [pièce] » (verrouillée jusqu'à détenir la pièce contredite).
- Maximum 2 questions par suspect pour toute la partie, tous joueurs confondus ; 8 questions possibles pour 5 crédits Interrogatoire.
- « Où étiez-vous ? » vérifie l'alibi déclaré et produit une contradiction si le suspect est coupable ou a un secret ; « Qui avez-vous vu ? » alimente la frise ; « Parlez-moi de X » guide sans prouver.
- Une contradiction ne désigne jamais seule le coupable.
