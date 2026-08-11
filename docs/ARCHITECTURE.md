# Architecture

## Vue d'ensemble

```
┌──────────────┐        /api/*         ┌──────────────┐
│  React/Vite  │ ────────────────────► │  Express     │
│  (nginx en   │  JWT dans l'en-tête   │  Node 22     │
│   prod)      │ ◄──────────────────── │              │
└──────────────┘        JSON           └──────┬───────┘
                                              │ better-sqlite3 (synchrone)
                                       ┌──────▼───────┐
                                       │  SQLite      │
                                       │  1 fichier   │
                                       └──────────────┘
```

Backend et frontend sont deux paquets npm séparés, comme sur Lexora. En
production, nginx sert le build statique et proxifie `/api` vers le conteneur
API : même origine, donc pas de CORS et pas d'URL d'API à embarquer dans le
bundle.

## Choix techniques

### SQLite + better-sqlite3

Le besoin est un outil interne pour 4 boutiques et une poignée d'utilisateurs
simultanés. Un fichier SQLite suffit largement, se sauvegarde par une copie de
fichier, et supprime toute administration de base.

`better-sqlite3` est synchrone. C'est un choix délibéré : les requêtes se
mesurent en microsecondes sur ce volume, et l'API synchrone rend les
transactions triviales à écrire correctement — `db.transaction(...)` enveloppe
plusieurs écritures sans chaîne de promesses ni risque d'`await` oublié au
milieu d'une transaction.

Deux pragmas sont posés à la connexion (`src/db/index.js`) : `journal_mode=WAL`
(les lectures ne bloquent pas l'écriture) et `foreign_keys=ON`, que SQLite
désactive par défaut — sans lui, les `ON DELETE CASCADE` du schéma ne
s'appliqueraient pas.

### Migrations maison

`src/db/migrations/*.sql` joués dans l'ordre alphabétique, suivis dans une table
`_migration`, chaque fichier appliqué dans une transaction. Six tables ne
justifient pas un ORM ; le SQL reste lisible et le schéma auto-documenté.

Pour faire évoluer le schéma : ajouter `002_xxx.sql`, ne jamais modifier une
migration déjà appliquée.

### Authentification

JWT signé HS256, 12 h par défaut, stocké en `localStorage` côté client.

À chaque requête, `authentifier` (`src/middleware/auth.js`) vérifie la signature
**puis recharge l'utilisateur en base**. Un compte désactivé perd donc l'accès
immédiatement, sans attendre l'expiration du jeton. Les mots de passe sont
hachés en bcrypt (coût 10). Le message d'erreur de connexion est identique pour
un compte inconnu et un mot de passe faux, pour ne pas permettre d'énumérer les
comptes.

En production, `JWT_SECRET` est obligatoire : le backend refuse de démarrer sans
(`src/config.js`).

### Cloisonnement par boutique

Le contrôle d'accès est centralisé dans trois fonctions
(`src/middleware/auth.js`) plutôt que dispersé dans les routes :

- `boutiqueDePortee(req)` — boutique de travail d'une requête de lecture. Un
  vendeur est **toujours** ramené à sa boutique, même s'il envoie
  `?boutique_id=2`. Un admin filtre librement, ou voit tout s'il ne filtre pas.
- `verifierEcritureBoutique(req, id)` — un vendeur n'écrit que pour sa boutique.
- `exigerRole('admin')` — réservé aux écritures d'administration.

Chaque route ajoute la règle métier qui lui est propre (un vendeur ne modifie
que les clients dont sa boutique est référente, ne traite que les rappels qui
lui sont assignés…). Ces règles sont couvertes par les tests d'API.

## Modèle de données

```
boutique ─┬─< utilisateur
          ├─< client ─┬─< commande ─< paire ─┬─< soin
          │           │                      └─< rappel
          │           └─< rappel  (soin, fournisseur, VIP annuels, libre)
          ├─< soin        (boutique qui a réalisé le soin)
          ├─< evenement   (agenda / RDV, visibilité perso | boutique | globale)
          ├─< stock_article
          └─< note_boutique  (1 note par boutique)

collection ─┬─< modele ─< paire
            └─< collection_taxonomie   (type / forme / construction)

ref_valeur        (patines, matières, types de soin, couleurs)
regle_relance     (délai avant rappel, par domaine : soin | fournisseur)
parametre         (dates des relances de collection des VIP)
```

### Référentiel produit

Le CSV et le JSON fournis décrivent la même chose à deux niveaux de détail. Ils
alimentent trois tables :

- **`collection`** — les 5 familles du site (Dressed Shoes, Boots, Summer Shoes,
  Bandit Sneakers, Easy Shoes).
- **`modele`** — les 160 modèles du CSV, rattachés à leur collection. Le prix du
  site pouvant être une fourchette (`595 € – 640 €`), il est stocké en
  `prix_indicatif_min` / `prix_indicatif_max`, égaux si le prix est unique.
- **`collection_taxonomie`** — les axes `types`, `lasts` (formes) et
  `constructions` du JSON, dans **une table générique à trois colonnes** plutôt
  que trois tables jumelles : ce sont des listes de valeurs par collection, sans
  attribut propre. Une table par axe n'apporterait aucune contrainte
  supplémentaire et triplerait le code de lecture.

L'axe `forme` **est posé sur la paire** depuis la migration 002 :
`paire.forme` est saisie à la commande via un menu déroulant alimenté par la
taxonomie de la collection du modèle choisi, et sert de filtre sur la liste
clients. Elle a remplacé `paire.couleur` (voir `DECISIONS.md` #7).

L'axe `construction` reste, lui, un simple filtre de catalogue : rien dans le
CSV ne dit sur quelle construction un modèle donné est monté. L'ajouter sur la
paire sera trivial (une colonne, la liste de valeurs est déjà seedée) le jour où
la donnée sera fiable.

### Paires

`paire.modele_id` pointe le catalogue, mais `paire.modele_libelle` conserve le
libellé au moment de la vente. Deux raisons : une paire vendue reste lisible si
le modèle est retiré du catalogue, et les pièces hors référentiel (anciennes
collections, collaborations) peuvent être saisies en texte libre.

`collection` est également recopiée sur la paire — c'est ce que lit la
résolution des règles de relance, qui doit rester stable même si le modèle est
recatégorisé plus tard.

### Commandes

Une `commande` regroupe les paires achetées ensemble : elle porte ce qui est
commun au bon de commande (client, boutique, date d'achat, référence Shopify),
la paire garde ses caractéristiques propres. `paire.commande_id` est nullable —
les paires antérieures à la table, comme les ajouts isolés via
`POST /api/paires`, n'en ont pas. Voir `DECISIONS.md` #8.

`POST /api/commandes` valide **toutes** les paires avant la moindre écriture,
puis crée commande, paires et rappels dans une seule transaction : une erreur
sur la troisième paire ne doit pas laisser les deux premières en base.

### Rappels

`rappel` est la table centrale du produit. Huit types coexistent :

| Type | Origine | Rattaché à | Récurrence |
| --- | --- | --- | --- |
| `soin` | ajout d'une paire non-MTO | paire | non |
| `fournisseur` | ajout d'une paire MTO | paire | non |
| `anniversaire` | passage en VIP | client | annuelle |
| `collection_hiver` | passage en VIP | client | annuelle |
| `collection_ete` | passage en VIP | client | annuelle |
| `renouvellement`, `libre`, `autre` | saisie manuelle | client (± paire) | non |

Points structurants :

- **Statut** = `a_traiter` / `traite` / `ignore`. Le **report n'est pas un
  statut** : il décale `date_echeance` et incrémente `nb_reports`, le rappel
  restant ouvert. Un rappel reporté trois fois est un signal métier (client
  injoignable, relance mal calibrée) que le compteur rend visible.
- **Un seul rappel ouvert par paire et par type** pour les rappels *rattachés à
  une paire*, et **un seul rappel annuel ouvert par client et par type** pour les
  relances VIP. Deux index uniques partiels tiennent ces invariants au niveau de
  la base, y compris en cas de double soumission.

  Attention à la portée exacte du premier : il est conditionné à
  `paire_id IS NOT NULL`. Un rappel `soin` créé **sans paire** — ce que l'API
  autorise aujourd'hui — échappe donc à la contrainte, et rien n'empêche d'en
  ouvrir plusieurs pour le même client. Ce cas est signalé dans `AUDIT.md` ;
  l'invariant ne couvre que les rappels effectivement attachés à une paire :
  ```sql
  CREATE UNIQUE INDEX idx_rappel_paire_unique_ouvert ON rappel(paire_id, type)
    WHERE statut = 'a_traiter' AND paire_id IS NOT NULL
      AND type IN ('soin', 'fournisseur');

  CREATE UNIQUE INDEX idx_rappel_annuel_unique_ouvert ON rappel(client_id, type)
    WHERE statut = 'a_traiter'
      AND type IN ('anniversaire', 'collection_hiver', 'collection_ete');
  ```
  L'API vérifie en amont pour renvoyer un 409 lisible plutôt qu'une erreur
  SQLite brute.
- **`paire_id` est nullable** : les relances VIP et les rappels libres sont
  rattachés au client seul.
- **`libelle`** porte l'intitulé d'un rappel personnalisé — obligatoire côté API
  pour le type `libre`, c'est la seule chose qui dira à l'équipe pourquoi elle
  doit rappeler ce client.
- **`recurrence`** (`aucune` | `annuelle`) pilote la reconduction : à la clôture
  d'un rappel annuel, `reconduireRappelAnnuel()` crée celui de l'année suivante.
- **`boutique_assignee_id`** est la boutique *référente du client*, pas celle
  qui a vendu la paire : c'est elle qui connaît le client et qui rappellera.
- **`origine`** distingue les rappels générés automatiquement de ceux créés à la
  main, utile pour mesurer plus tard la pertinence de la règle de relance.

Le CHECK sur `type` ne pouvant pas être élargi par `ALTER TABLE`, la migration
002 **reconstruit** la table (créer / copier / supprimer / renommer, la
procédure standard SQLite). Aucune table ne référence `rappel`, la
reconstruction est donc sans effet de bord ; les données sont préservées.

### Règles de relance

Le MVP n'expose qu'un délai global par domaine (voir `DECISIONS.md` #1 et #9),
mais la table est modélisée avec un scope :

```
regle_relance(domaine ∈ {soin, fournisseur},
              scope_type ∈ {global, collection, patine}, scope_valeur, delai_mois)
```

et `resoudreDelaiMois()` prend, dans le domaine demandé, la règle la plus
spécifique qui matche (patine > collection > global). Passer à
« Boots = 4 mois » ne demandera qu'un `INSERT`, aucune migration ni changement
de code.

### Paramètres

`parametre` est une table clé/valeur pour les réglages qui ne méritent pas leur
propre table : aujourd'hui les dates des relances de collection des clients VIP
(`collection_hiver_jour`, `collection_ete_jour`, au format `MM-JJ`). Les valeurs
sont du texte, interprétées par le code qui les lit ; `src/services/parametres.js`
porte les valeurs par défaut, de sorte qu'une clé absente ne casse rien.

### Agenda, stock et notes

Trois objets simples, tous cloisonnés par boutique via le même middleware que le
reste :

- **`evenement`** — titre, date, heure facultative, note, boutique, client
  facultatif et **niveau de visibilité**. Alimente le calendrier du dashboard
  aux côtés des rappels. Voir ci-dessous.
- **`stock_article`** — consommables d'atelier (teinture, crème, cirage,
  accessoire) avec quantité et seuil d'alerte facultatif. Pas de mouvements
  détaillés au MVP : la quantité est éditable directement, et `sous_seuil` est
  calculé en SQL plutôt que stocké, pour ne jamais désynchroniser.
- **`note_boutique`** — une note libre par boutique, clé primaire sur
  `boutique_id`. Un admin doit désigner la boutique : il n'existe pas de note
  « toutes boutiques », une note d'organisation appartient à un point de vente.

### Visibilité des événements

Un événement porte un niveau : `perso`, `boutique` ou `globale`. La règle de
lecture est un **prédicat SQL unique** (`src/services/evenements.js`,
`predicatVisibilite`) réutilisé par la liste et par le calendrier — deux
implémentations divergentes auraient tôt ou tard laissé fuir un événement
personnel dans le calendrier.

| Niveau | Qui le voit |
| --- | --- |
| `perso` | son auteur, **et personne d'autre — pas même l'admin** |
| `boutique` | toute l'équipe de la boutique, plus les admins |
| `globale` | tout le monde, quelle que soit la boutique |

Ce prédicat est **distinct du filtre de portée** `boutiqueDePortee`, et c'est
volontaire : la portée sert à *restreindre* volontairement l'affichage, la
visibilité à *autoriser*. Les confondre casserait le cas « événement global créé
au Marais, lu depuis Lyon » — le filtre de portée d'un vendeur le ramènerait à
sa seule boutique. La portée n'est donc appliquée qu'aux admins, qui l'utilisent
comme filtre d'analyse.

Écriture : l'auteur peut toujours modifier ou supprimer ; un admin intervient
sur les niveaux `boutique` et `globale` ; un vendeur gère les événements
d'équipe de sa propre boutique. **Personne ne touche au `perso` d'un autre**, et
seul l'auteur peut changer le niveau de visibilité — un admin ne doit pas
pouvoir rendre public l'événement d'équipe de quelqu'un d'autre.

Un événement qu'on n'a pas le droit de voir répond **404 et non 403** : un 403
confirmerait qu'un événement existe à cette adresse, ce qui est déjà une fuite
pour un contenu personnel.

## Cycle de vie d'un rappel

```
Nouvelle commande / ajout d'une paire
      │  POST /api/commandes  (transaction : commande + paires + rappels)
      ▼
   paire MTO ? ──oui──► [fournisseur]  échéance = date_achat + délai fournisseur
      │ non
      ▼
   [soin]  échéance = date_achat + délai soin
      │
      ├── POST /api/soins ─────────► [traite]  (cloture_le = date du soin)
      │                              puis, si la case est cochée dans l'UI,
      │                              un nouveau rappel est créé explicitement
      │
      ├── PATCH statut=traite ─────► [traite]
      ├── PATCH statut=ignore ─────► [ignore]
      └── POST .../reporter ──────► [a_traiter] échéance décalée, nb_reports +1


Passage d'un client en VIP
      │  PATCH /api/clients/:id  { vip: true }
      ▼
[anniversaire] + [collection_hiver] + [collection_ete]   recurrence = annuelle
      │  (anniversaire seulement si date_anniversaire est renseignée)
      │
      ├── clôture (traite ou ignore) ──► reconduit à l'occurrence suivante
      │                                   strictement après l'échéance close
      └── retrait du VIP ──────────────► les rappels annuels ouverts et
                                          automatiques sont supprimés
```

Le calcul d'échéance (`src/utils/dates.js`) ramène le jour au dernier jour du
mois cible quand il n'existe pas : 31 janvier + 1 mois donne le 28 (ou 29)
février, jamais le 2 mars. Même règle pour les occurrences annuelles : un
anniversaire au 29 février tombe le 28 les années non bissextiles. Le report
d'un rappel en retard part d'aujourd'hui et non de l'échéance dépassée —
reporter de 7 jours un rappel en retard de 2 mois doit donner J+7, pas une date
encore dans le passé.

## Frontend

- **React 18 + react-router 6**, pas de librairie d'état : le contexte
  d'authentification et le contexte de référentiel suffisent, le reste est de
  l'état local de page.
- **`ReferentielProvider`** charge une fois modèles, collections, référentiels et
  boutiques à l'entrée dans l'application. Ces données ne bougent quasiment
  jamais ; les recharger à chaque ouverture de formulaire serait du gaspillage.
- **CSS unique**, sans framework. L'outil est utilisé en boutique, souvent
  devant le client : densité d'information, contraste des retards, pas d'effet.
- Les référentiels (patine, matière, type de soin, couleur) sont proposés en
  `<datalist>` : suggestion sans blocage, conformément à la décision #3.

## Sécurité

Ce qui est en place : hachage bcrypt, JWT vérifié à chaque requête contre la
base, cloisonnement testé, validation et normalisation de toutes les entrées
(`src/utils/validation.js`), requêtes exclusivement préparées et paramétrées —
les noms de colonnes construits dynamiquement dans les `UPDATE` proviennent
d'une liste blanche en dur, jamais de la requête.

Ce qui reste à faire avant une exposition hors réseau interne : HTTPS,
limitation du nombre de tentatives de connexion, politique de mot de passe,
journal d'audit des accès aux fiches clients, et purge/anonymisation des données
clients (RGPD — la suppression d'un client cascade déjà sur ses paires, soins et
rappels).

## Évolutions prévues

| Sujet | Ce qui est déjà prêt |
| --- | --- |
| Import Shopify | `commande.reference_shopify` (indexée) : une commande Shopify = une ligne |
| Règles de relance fines | Scope `collection` / `patine`, par domaine, dans `regle_relance` |
| Email / SMS automatiques | `rappel` porte déjà l'échéance, le type et l'assignation |
| Construction sur la paire | Valeurs seedées dans `collection_taxonomie` (axe `construction`) |
| Attribution d'un rappel à un vendeur | Colonne `rappel.assigne_a` en place |
| Réception d'une commande MTO | Clôturer le rappel `fournisseur` et ouvrir le rappel `soin` |
| Mouvements de stock | `stock_article` porte l'état ; il manque une table de mouvements |
