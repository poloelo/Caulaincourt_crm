# Décisions produit

Les arbitrages structurants sont consignés ici avec leurs conséquences et le
chemin de retour, parce que ce sont les points les plus susceptibles de bouger
après un premier usage en boutique.

Les décisions #1 à #4 ont été validées avant l'implémentation du MVP. Les
décisions #5, #6 et #9 sont des **hypothèses** : les questions ont été posées
mais pas tranchées, l'option par défaut a été appliquée et reste facile à
changer — chaque section dit comment.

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
  | Lire les commandes et paires du client (prix, réf. Shopify) | oui | oui | oui |
  | Modifier / supprimer une paire | si vendue par sa boutique | si vendue par sa boutique | oui |
  | Voir les compteurs par boutique (`GET /admin/boutiques`) | non | non | oui |

- **Lecture des ventes (arbitré le 1er décembre 2026).** Les commandes et les
  paires suivent la fiche client : leur lecture est ouverte à toutes les
  boutiques, car le dossier client n'a de sens que complet (savoir qu'un client
  a acheté une paire à Lyon est précisément ce qui permet de bien le servir à
  Paris). Ce n'était jusque-là qu'une conséquence non examinée du code ; c'est
  désormais une décision. Les **compteurs par boutique** (clients, rappels
  ouverts), eux, sont une donnée de pilotage : `GET /api/admin/boutiques` ne
  renvoie à un vendeur que l'identité des boutiques (id, nom, ville).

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

---

## #5 — Dates des relances de collection : deux dates fixes, configurables

**Statut : hypothèse.** La question a été posée mais pas tranchée ; ce choix est
appliqué par défaut et se change en deux clics.

**Décision.** Les relances « collection hiver » et « collection été » des
clients VIP tombent le **1er septembre** et le **1er mars**, identiques pour
tous les VIP. Les deux dates sont stockées dans la table `parametre`
(`collection_hiver_jour`, `collection_ete_jour`, au format `MM-JJ`) et se
modifient depuis l'écran Paramètres.

**Pourquoi ces dates.** Environ un mois avant la mise en vente : l'équipe a le
temps d'appeler avant que la collection n'arrive, et le rappel ne se noie pas
dans le rush de sortie.

**Conséquences.**

- Tous les VIP d'une boutique remontent le même jour dans la file. Pour une
  quarantaine de clients c'est gérable ; au-delà, il faudra étaler.
- Changer une date ne redate pas les rappels déjà ouverts — même principe que
  les délais de relance (#1). La nouvelle date s'applique aux rappels créés
  ensuite, y compris à la reconduction annuelle du rappel en cours.

**Pour étaler la charge.** `jourMoisVip()` (`src/services/rappels.js`) est le
seul point à modifier : renvoyer une date décalée selon l'identifiant ou
l'anniversaire du client au lieu du paramètre global.

---

## #6 — Rappels VIP annuels : reconduits à la clôture

**Statut : hypothèse**, comme #5.

**Décision.** Un rappel annuel (anniversaire, collection hiver, collection été)
est reconduit pour l'année suivante **au moment où il est clôturé**, qu'il soit
traité ou ignoré. Pas de tâche de fond, pas de recalcul à l'ouverture du
dashboard.

**Pourquoi.** C'est le mécanisme le plus simple qui tienne l'invariant « un VIP
a toujours une prochaine échéance ». Il ne demande aucun ordonnanceur, et
chaque année laisse sa propre ligne dans l'historique du client — on voit qu'un
VIP a été appelé pour son anniversaire en 2026 et pas en 2027.

**Conséquences et garde-fous.**

- La prochaine occurrence est calculée **strictement après l'échéance close**,
  pas après la date du jour : traiter un rappel avec trois semaines de retard
  donne quand même la bonne date l'année suivante.
- Un index unique partiel garantit **un seul rappel annuel ouvert par client et
  par type**. Basculer VIP → non VIP → VIP n'empile pas les rappels.
- Retirer le statut VIP **supprime** les rappels annuels encore ouverts et
  générés automatiquement (sinon ils se reconduiraient indéfiniment). Les
  rappels VIP déjà traités restent dans l'historique.
- Clôturer un rappel annuel d'un client qui n'est plus VIP ne reconduit rien.
- Un VIP sans date d'anniversaire n'a que les deux rappels de collection ; le
  troisième est créé automatiquement à la première édition qui renseigne la
  date.

**Angle mort assumé.** Si personne ne clôture un rappel annuel, il reste
simplement en retard dans la file — il ne se dédouble pas, mais il ne se
reprogramme pas non plus. C'est le comportement voulu : un rappel non traité
doit rester visible, pas disparaître au profit du suivant.

**Pour ajouter un rattrapage.** Appeler `genererRappelsVip()` sur les clients
VIP au chargement du dashboard couvrirait les rappels supprimés à la main. La
fonction est déjà idempotente ; il n'y a qu'à l'appeler.

---

## #7 — « Couleur » remplacée par « forme », sans perdre l'historique

**Décision.** Le champ **couleur** disparaît du formulaire de commande, au
profit d'un champ **forme** (le *last*) en liste déroulante, alimenté par
`collection_taxonomie` et filtré par la collection du modèle choisi.

**Ce qui a été fait de la donnée existante.** Cette décision a d'abord été
appliquée à moitié : la colonne `paire.couleur` était conservée, mais l'API ne
l'acceptait plus en écriture — aucune paire créée depuis ne pouvait donc en
porter, pendant que les 13 valeurs de référence continuaient d'être seedées et
servies, et que deux écrans continuaient de l'afficher. Une donnée morte qui a
l'air vivante finit par être « réparée » par quelqu'un qui croit à un oubli, ce
qui aurait annulé la décision.

La **migration 004** termine le retrait sans rien perdre : la couleur des paires
qui en portaient une (bases antérieures à la migration 002, où la saisie était
encore possible) est recopiée dans `paire.notes` sous la forme
« Couleur (archivée) : Cognac » — l'endroit où un vendeur ira la chercher —
avant que la colonne ne soit supprimée. L'axe `couleur` de `ref_valeur` est
retiré, et le `CHECK` de la table resserré pour qu'il ne puisse pas revenir.

**Pourquoi la forme n'était pas déjà là.** `ARCHITECTURE.md` l'annonçait comme
évolution prévue : la taxonomie était seedée depuis le catalogue JSON mais rien
ne reliait un modèle à sa forme. Le choix reste donc à la main du vendeur, qui
sélectionne la forme parmi celles de la collection.

---

## #8 — Une table `commande` plutôt qu'un simple endpoint multi-paires

**Décision.** Les ventes de plusieurs paires passent par une table `commande`
(client, boutique, date d'achat, référence Shopify, notes) et
`POST /api/commandes`, qui crée la commande, ses paires et leurs rappels dans
**une seule transaction**. `paire.commande_id` est nullable.

**Pourquoi la table plutôt que l'endpoint seul.** L'alternative — un endpoint
qui accepte un tableau de paires sans rien matérialiser — laissait la commande
sans identité : impossible d'afficher « commande du 12/03, 3 paires » autrement
qu'en regroupant sur (client, date), ce qui est un regroupement fragile. Or la
`reference_shopify` appartient conceptuellement au bon de commande, pas à la
paire : c'est exactement l'entité qui manquait. Le jour où l'import Shopify
arrivera, une commande Shopify correspondra à une ligne de `commande`.

**Conséquences.**

- La paire reste l'unité suivie dans le temps : c'est elle qui porte les soins
  et les rappels. La commande ne fait que regrouper.
- `POST /api/paires` continue d'exister pour l'ajout d'une paire isolée, et
  reste le chemin utilisé par les tests et les intégrations éventuelles.
- Les paires antérieures à cette migration ont `commande_id = NULL` et
  s'affichent normalement.
- Toutes les paires d'une commande partagent date d'achat et référence : c'est
  le sens même du regroupement, mais cela veut dire qu'on ne peut pas mêler
  deux dates dans une commande. C'est voulu.

---

## #9 — MTO : rappel fournisseur au lieu du rappel de soin

**Statut : hypothèse** sur le point de départ du délai (question posée, non
tranchée).

**Décision.** Une paire cochée **MTO** ne déclenche **pas** de rappel de soin
mais un rappel de type `fournisseur`, calculé à partir de la **date de
commande**, avec une **règle de délai qui lui est propre** (3 mois par défaut),
réglable indépendamment du délai de soin dans l'écran Paramètres.

**Pourquoi pas de rappel de soin.** Une paire MTO n'est pas encore au pied du
client : programmer un entretien à 3 mois de la commande n'a aucun sens tant
que la paire n'est pas livrée. Le rappel de soin sera créé à la main — ou, plus
tard, par une réception de commande qui reste à modéliser.

**Pourquoi une règle séparée.** Un délai fournisseur suit les contraintes de
l'atelier, un délai de soin suit l'usure du cuir. Les faire bouger ensemble
aurait garanti que l'un des deux soit toujours faux. La table `regle_relance`
porte donc une colonne `domaine` (`soin` | `fournisseur`), et la résolution
hiérarchique (patine > collection > global) fonctionne dans chaque domaine.

**Ce qui reste ouvert.** Si le fournisseur annonce un délai différent à chaque
commande, un champ « livraison prévue » sur la paire MTO serait plus juste
qu'une règle globale. C'était la troisième option de la question posée ; elle
demande un champ de saisie de plus, et se branche sur le même mécanisme
(`genererRappelPaire` n'aurait qu'à préférer cette date à `date_achat + délai`).

---

## #10 — Visibilité des événements : le « perso » est opaque, admin compris

**Décision.** Un événement `perso` n'est visible que de son auteur. Un
administrateur ne le voit pas, ne peut pas le modifier, et son existence même
n'est pas révélée : l'accès direct répond `404`, pas `403`.

**Pourquoi.** Un niveau « perso » qui serait lisible par l'administration ne
serait pas un niveau perso — l'équipe cesserait de s'en servir, et noterait ses
pense-bêtes ailleurs. Le prix payé est qu'un admin ne peut pas faire le ménage
dans les agendas personnels ; c'est le comportement voulu.

**Conséquences.**

- Un admin garde la main sur tout ce qui est collectif (`boutique` et
  `globale`) : c'est là que se joue l'organisation.
- **Seul l'auteur change le niveau de visibilité.** Un admin qui pourrait
  passer un événement d'équipe en `globale` contournerait indirectement le
  choix de l'auteur.
- Un vendeur gère les événements d'équipe de sa propre boutique, pas seulement
  les siens : en boutique, l'agenda collectif est un objet partagé.
- La règle de lecture est un **prédicat SQL unique** partagé par la liste et le
  calendrier. C'était le vrai risque de l'implémentation : deux requêtes
  distinctes auraient fini par diverger, et un événement personnel aurait fuité
  dans le calendrier de quelqu'un d'autre.
- Le prédicat de visibilité est **séparé du filtre de portée boutique**
  (`boutiqueDePortee`). Les confondre cassait le cas « événement global créé au
  Marais, lu depuis Lyon ». La portée reste donc un filtre d'analyse réservé à
  l'admin.

**Migration.** Les événements créés avant l'introduction des niveaux étaient de
fait des événements d'équipe : le `DEFAULT 'boutique'` de la migration 003 les
place au bon niveau, sans perte.

---

## #11 — Jeu de démonstration : des scénarios nommés, pas de l'aléatoire

**Décision.** Le seed de démonstration (`src/db/demo.js`) décrit 30 clients dont
chacun porte un **`scenario` explicite** (`retard`, `aujourdhui`,
`cette_semaine`, `traite`, `reporte`…) qui détermine la date d'achat, donc l'état
de son rappel.

**Pourquoi pas de l'aléatoire ni du modulo.** La version initiale calculait les
décalages par arithmétique modulo sur l'index du client. C'était compact et
illisible : impossible de dire pourquoi tel client était en retard, ni de
garantir qu'un état donné serait représenté. Avec des scénarios nommés, la donnée
de démo se lit comme une phrase — « Mme Fontaine, Montmartre, retard lourd » — et
l'on sait ce qu'on va voir à l'écran.

**Ce que le jeu couvre**, par construction : 30 clients aux noms français
plausibles répartis inégalement (12 à Montmartre, 4 à Lyon, la boutique la plus
récente) ; 8 VIP dont les anniversaires tombent sur 10 mois différents ; des
commandes de 1 à 3 paires prises dans les 5 collections, avec formes et patines
variées ; 4 paires MTO et leurs rappels fournisseur ; des rappels en retard, dus
du jour, à venir, traités, ignorés, et deux reportés trois fois ; des événements
sur les trois niveaux de visibilité ; du stock avec une ou deux références sous
seuil par boutique ; une note d'organisation par boutique.

**Idempotence.** Chaque bloc se protège indépendamment — les clients par un
compteur, le stock par sa contrainte d'unicité, les notes par un
`ON CONFLICT DO NOTHING`. Rejouer `npm run seed` ne duplique rien et complète ce
qui manque, ce qui est vérifié dans les tests.

**Dosage assumé.** Deux réglages ont été faits après lecture des données
produites : 8 VIP sur 30 (une première version en mettait 10, soit un tiers, au
lieu du quart demandé), et une ou deux alertes de stock par boutique (une
première version en produisait 16 sur 44 — le tableau de bord avait l'air en
panne de tout).

---

## #12 — Les événements ont un statut, pas les relances d'agenda

**Décision (1er décembre 2026).** Un événement porte un statut minimal :
`prevu`, `honore`, `annule`. La liste propose « Honoré » / « Annulé » en un clic,
un filtre « Passés à solder », et le calendrier efface (sans les masquer) les
événements soldés.

**Pourquoi pas la fusion rappel / événement.** L'audit proposait aussi de
fusionner les deux objets. Rejeté pour la livraison : le rappel porte un cycle
de vie riche (reports comptés, reconduction VIP, clôture par un soin) que
l'événement n'a pas à hériter. La frontière est rendue explicite à la place :
légende du calendrier en deux groupes (« Relances » / « Agenda », pastille ronde
ou carrée), et un renvoi dans le formulaire d'événement vers la fiche client
pour toute relance à ne pas oublier.

---

## #13 — Réception d'une paire MTO : un acte daté

**Décision (1er décembre 2026).** L'arrivée d'une paire MTO passe par l'action
« Paire reçue » (`POST /api/paires/:id/reception`) plutôt que par une case
décochée. La date de réception est enregistrée (`paire.date_reception`) et
c'est elle qui lance le délai du premier entretien : une paire commandée en
janvier et remise en mai est entretenue à partir de mai. Décocher MTO dans le
formulaire de modification reste possible pour corriger une saisie ; le rappel
de soin part alors de la date d'achat.
