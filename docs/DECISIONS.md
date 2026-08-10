# Décisions produit

Quatre arbitrages ont été tranchés avant l'implémentation. Ils sont consignés
ici avec leurs conséquences et le chemin de retour, parce que ce sont les points
les plus susceptibles de bouger après un premier usage en boutique.

---

## #1 — Un délai de relance global unique

**Décision.** Une seule valeur, en mois, entre l'achat d'une paire et le rappel
de soin. Valeur par défaut : **3 mois**. Modifiable par un admin depuis
l'écran Paramètres.

**Conséquences.**

- Une paire d'espadrilles à 92 € et une paire de boots Goodyear à 780 € sont
  relancées au même rythme. C'est probablement trop grossier à terme, mais cela
  évite de figer une grille de délais avant d'avoir observé le comportement réel
  des clients.
- Modifier le délai **ne redate pas les rappels déjà ouverts**. Ils ont été
  calculés avec la règle en vigueur au moment de la vente ; les redater après
  coup rendrait la file incompréhensible pour l'équipe. Le nouveau délai
  s'applique aux paires enregistrées ensuite. L'écran Paramètres le dit
  explicitement.

**Pour affiner plus tard.** La table `regle_relance` porte déjà un scope
(`global` / `collection` / `patine`) et la résolution prend la règle la plus
spécifique. Passer à « Boots = 4 mois, Easy Shoes = 12 mois » ne demande qu'un
`INSERT` par règle, plus l'écran d'administration correspondant. Aucun
changement de schéma ni de logique de calcul.

---

## #2 — Rappel unique, non récurrent

**Décision.** Un rappel de soin est créé à l'ajout d'une paire. Quand il est
traité — ou qu'un soin est enregistré sur la paire — il se ferme, et **rien
n'est régénéré automatiquement**.

**Conséquences.**

- Le CRM n'entretient pas tout seul un cycle infini de relances. C'est cohérent
  avec un MVP où l'équipe contacte elle-même le client : personne ne veut d'une
  file qui se remplit sans intervention humaine.
- Enregistrer un soin **clôture** le rappel ouvert de la paire, avec la date du
  soin comme date de clôture et une trace dans le commentaire du rappel
  (« clôturé par le soin “Nettoyage” du 2026-08-10 »). C'est une résolution, pas
  une régénération.
- Pour ne pas perdre le fil du suivi, le formulaire de soin propose une case
  **« Planifier le prochain rappel de soin »**, cochée par défaut, avec une
  échéance pré-remplie à `aujourd'hui + délai`. Le rappel suivant existe donc en
  un clic, mais c'est un geste explicite de la boutique.
- Une paire ne peut avoir qu'**un seul rappel de soin ouvert** à la fois,
  garanti par un index unique en base. Une tentative de doublon renvoie un 409.

**Pour passer en récurrent.** Il suffit d'appeler `genererRappelSoin()` à la fin
de `cloturerRappelApresSoin()` (`src/services/rappels.js`), avec la date du soin
comme référence. L'invariant « un seul rappel ouvert » et le calcul d'échéance
restent valables tels quels.

---

## #3 — Référentiels suggérés, saisie libre autorisée

**Décision.** Le **modèle** est choisi dans le catalogue (160 références
importées du CSV), avec une case « modèle hors catalogue » pour les anciennes
collections et les collaborations. Les **couleurs, patines et matières** sont
proposées via des listes de référence seedées, mais toute valeur libre est
acceptée.

**Conséquences.**

- Le champ modèle cesse d'être du texte libre : les statistiques par collection
  et les futures règles de relance par collection deviennent fiables.
- Les autres champs restent tolérants. Une boutique bloquée en pleine vente
  parce que « cognac patiné main » n'est pas dans la liste, c'est une donnée
  saisie dans les notes — donc perdue.
- Contrepartie assumée : des variantes orthographiques vont apparaître sur les
  couleurs et les patines. Elles se nettoient a posteriori avec une requête, et
  les valeurs les plus fréquentes pourront être promues dans `ref_valeur`.

**Valeurs seedées.** 8 patines, 11 matières, 8 types de soin, 13 couleurs —
`REFERENTIELS` dans `src/db/seed.js`. Elles sont éditables en base ; un écran
d'administration n'a pas été jugé prioritaire pour le MVP.

---

## #4 — Cloisonné par boutique, recherche globale en lecture

**Décision.** Un vendeur voit par défaut les clients et les rappels de sa
boutique. Il peut basculer la recherche client sur « toutes les boutiques » et
consulter la fiche d'un client rattaché ailleurs, sans pouvoir la modifier.

**Conséquences.**

- Un client Caulaincourt passe d'une boutique à l'autre : lui répondre « je ne
  vous trouve pas » parce qu'il a acheté ailleurs serait absurde.
- Le détail des droits :

  | Action | Vendeur, client de sa boutique | Vendeur, client d'une autre | Admin |
  | --- | --- | --- | --- |
  | Consulter la fiche | oui | oui | oui |
  | Modifier / supprimer la fiche | oui | non (403) | oui |
  | Ajouter une paire, enregistrer un soin | oui | oui, pour **sa** boutique | oui |
  | Traiter un rappel | oui | non (403) | oui |
  | Transférer un client à une autre boutique | non | non | oui |

- Un vendeur qui vend à un client d'une autre boutique enregistre bien la vente
  au compte de sa propre boutique (`paire.boutique_vente_id`), mais le rappel
  généré reste assigné à la **boutique référente du client** : c'est elle qui le
  connaît et qui le rappellera.
- `boutiqueDePortee()` ignore le paramètre `?boutique_id` pour un vendeur : la
  portée ne peut pas être élargie depuis le client. C'est couvert par un test.
- La fiche d'un client d'une autre boutique affiche un bandeau explicite
  « consultation seule ».

**Pour durcir.** Remplacer le sélecteur de périmètre par une portée fixe dans
`ClientsPage` et retirer la branche `portee === 'toutes'` de
`GET /api/clients` suffit à revenir à un cloisonnement strict.
