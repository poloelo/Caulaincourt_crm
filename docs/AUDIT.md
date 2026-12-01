# Audit de cohérence — CRM Caulaincourt

Audit à froid réalisé le 11 août 2026 sur `main` (`25d06d8`), après les lots
VIP / MTO / commandes multi-paires / événements / stock. Question posée : est-ce
que l'ensemble reste cohérent maintenant que tout est empilé ?

**Aucune correction n'a été appliquée.** Ce document est là pour être tranché
point par point.

`ARCHITECTURE.md` et `DECISIONS.md` ont été relus puis confrontés au code : les
divergences constatées sont signalées comme telles, et la doc n'a jamais été
prise pour argent comptant. Plusieurs constats ci-dessous ont été **vérifiés en
exécutant l'API** contre une base jetable, pas seulement par lecture — les
transcriptions sont incluses.

Repères à la rédaction : `npm test` → 61/61 ; `npm run build` → OK.

| Sévérité | Nombre |
| --- | --- |
| Bloquant | 4 |
| Gênant | 10 |
| Cosmétique | 3 |

---

## État au 11 août 2026

Passe de correction des quatre bloquants et du nettoyage sans arbitrage requis.
`npm test` → **69/69** (8 tests ajoutés sur la modification d'une paire).

| Constat | État |
| --- | --- |
| Saisie de commande hors poste serveur | **corrigé** — compteur local au lieu de `crypto.randomUUID` |
| Modifier une paire ne resynchronise aucun rappel | **corrigé** — `resynchroniserRappelPaire`, 8 tests, script de rattrapage |
| `SEED_DEMO` activé par défaut | **corrigé** — opt-in strict `=== 'true'` |
| Écran Clients plafonné à 50 | **corrigé** — `limite`/`offset` câblés, navigation de pages |
| `couleur` retiré à moitié | **corrigé** — migration 004, valeurs archivées dans les notes |
| Indicateurs dashboard jamais lus | **corrigé** — tuile « Soins réalisés », compteurs traités/ignorés/à venir |
| CA du dashboard mal nommé | **corrigé** — « valeur des paires vendues », mention explicite du périmètre |
| Deux passages de doc divergents | **corrigé** — `ARCHITECTURE.md`, `DECISIONS.md` #7, `.env.example`, `README.md` |
| Rappel/événement, cycle de vie des événements | **en attente d'arbitrage** (options 1 / 2, voir ci-dessous) |
| Cloisonnement en lecture | **en attente d'arbitrage** |
| Absence de `vente_produit` | **reporté** — sera traité comme demande séparée |
| Rappel `soin` sans paire, type `autre`, délai fournisseur, reports multiples | **non traité** dans cette passe |

## État au 1er décembre 2026

Passe de livraison (lots 1 à 3). `npm test` → **93/93** (backend) et 6/6 parcours e2e.

| Constat | État |
| --- | --- |
| Réception MTO non atteignable depuis l'interface (pas d'écran de modification de paire) | **corrigé** — action « Paire reçue » datée, modification / suppression de paire et de soin |
| Rappel/événement, cycle de vie des événements | **corrigé** — statut prévu / honoré / annulé, légende en deux groupes (DECISIONS #12) |
| Cloisonnement en lecture | **arbitré** — lecture des ventes ouverte et documentée, compteurs réservés aux admins (DECISIONS #4) |
| Rappel `soin` sans paire | **corrigé** — paire obligatoire côté API et formulaire |
| Type `autre` | **corrigé** — retiré des types créables (valeur historique) |
| Délai fournisseur | **corrigé** — défaut par domaine, configuration appliquée à l'installation |
| Rappel reporté plusieurs fois | **corrigé** — badge à partir de 2 reports, filtre dédié |
| Liste des rappels tronquée à 200 sans le dire | **corrigé** — total renvoyé, avertissement affiché |
| Légende du calendrier | **corrigé** |
| Absence de `vente_produit` / CA des soins | **reporté** — hors périmètre de la livraison |
| Écran Commandes transverse | **corrigé** — menu Commandes, recherche et filtres |

Une conséquence à surveiller, née de la correction du bloquant n° 2 : le rappel
de soin d'une paire MTO réceptionnée est calculé depuis `date_achat + délai`,
c'est-à-dire depuis la date de **commande**. Une paire commandée il y a plus que
le délai de soin voit donc son rappel d'entretien naître déjà en retard. C'est le
comportement demandé, et il est cohérent avec les paires en stock ; s'il s'avère
gênant en boutique, le point de bascule est le paramètre `dateReference` de
`genererRappelPaire`, où passer la date de réception suffirait.

---

## Bloquant

### [Bloquant] Modifier une paire ne resynchronise aucun rappel — une paire MTO reçue perd tout suivi d'entretien

**Où** : `backend/src/routes/paires.js:177-202` (`PATCH /api/paires/:id`) ;
`backend/src/services/rappels.js:97-124` (`genererRappelPaire`).

**Constat** : le `PATCH` écrit les colonnes de la paire et s'arrête là. Il ne
touche jamais au rappel associé. Vérifié en exécutant l'API :

```
1. paire créée non-MTO   -> rappel type = soin | échéance 2026-04-10
2. après PATCH mto=true  -> rappels du client : soin/a_traiter/2026-04-10
3. paire créée MTO       -> rappel type = fournisseur
4. après PATCH mto=false -> rappels paire 2 : fournisseur/a_traiter
5. date_achat 2026-01-10 -> 2025-06-01 : échéance du rappel inchangée (2026-04-10)
```

Il n'y a donc **pas** de coexistence des deux rappels, comme on pouvait le
craindre : c'est l'inverse, le rappel initial subsiste seul et il est le mauvais.
Trois cas :

- cocher MTO après coup laisse un rappel **soin** sur une paire qui n'est pas
  encore fabriquée ;
- décocher MTO (la paire arrive, elle est remise au client) laisse un rappel
  **fournisseur** ouvert et ne crée **jamais** le rappel de soin ;
- corriger une `date_achat` saisie de travers laisse l'échéance calculée depuis
  la date erronée — ici l'échéance devrait passer au 2025-09-01, elle reste au
  2026-04-10.

**Pourquoi c'est un problème** : le cas 2 est le plus grave et c'est le plus
fréquent en boutique. Le parcours normal d'une commande MTO est : je commande, la
paire arrive quelques mois plus tard, je décoche MTO au moment de la remettre au
client. À cet instant précis, le CRM cesse définitivement de suivre cette paire :
aucun rappel d'entretien ne sera jamais créé. C'est exactement la promesse du
produit — « qui a acheté quoi, et quand relancer » — qui tombe, silencieusement,
sur les paires les plus chères du catalogue. Personne ne s'en apercevra : il n'y
a pas d'erreur, juste une ligne qui n'apparaît jamais dans la file.

`ARCHITECTURE.md:342` liste « Réception d'une commande MTO » comme une évolution
prévue, et `services/rappels.js:88-92` annonce que le rappel de soin « sera créé
à la main ». Mais rien dans l'interface ne le demande ni ne le rappelle au moment
où on décoche la case : l'intention documentée n'est branchée nulle part.

**Pistes** :
1. Traiter la bascule `mto` dans le `PATCH` : clôturer le rappel fournisseur
   ouvert et appeler `genererRappelPaire` avec la date du jour comme référence —
   c'est la date de remise au client, pas la date de commande, qui doit lancer le
   compte à rebours de l'entretien.
2. Sortir la réception du `PATCH` générique et en faire une action explicite
   (`POST /api/paires/:id/reception`), avec un bouton « Paire reçue » sur la
   fiche client. Plus verbeux, mais l'acte métier devient visible et daté, ce que
   le simple décochage d'une case ne donne pas.

Dans les deux cas, recalculer l'échéance du rappel ouvert quand `date_achat`
change, ou afficher explicitement que l'échéance existante est conservée.

---

### [Bloquant] Le jeu de démonstration est activé par défaut, contrairement à ce qu'annonce la documentation

**Où** : `backend/src/config.js:30` ; confronté à `README.md:53-59`,
`.env.example`, `DECISIONS.md` #11.

**Constat** : `jeuDeDonnees: process.env.SEED_DEMO !== 'false'`. La variable non
renseignée vaut donc **vrai**. Or le README présente le jeu de démo comme un
ajout opt-in (« `SEED_DEMO=true` ajoute en plus […] à laisser à `false` en usage
réel ») et `.env.example` livre `SEED_DEMO=false`. Vérifié : `npm run seed` sur
une base vierge, sans aucune variable d'environnement, crée **30 clients fictifs
et 70 rappels**.

Le chemin `docker compose` est protégé (le compose pose explicitement
`SEED_DEMO: ${SEED_DEMO:-false}`). C'est l'installation locale et tout
déploiement manuel — `npm run seed` puis `npm start`, le chemin décrit en tête du
README — qui démarrent avec de la donnée fictive.

**Pourquoi c'est un problème** : Mme Fontaine et ses vingt-neuf camarades
inventées se retrouvent dans le fichier client réel, avec leurs paires, leurs
rappels et leurs anniversaires. L'équipe ne peut pas les distinguer des vrais
clients : les noms sont plausibles, c'est même explicitement l'objectif de
`DECISIONS.md` #11. Une fois que la boutique a commencé à saisir par-dessus, il
n'existe plus aucun critère pour trier le fictif du réel, et la file de rappels
enverra l'équipe relancer des gens qui n'existent pas.

**Pistes** :
1. `jeuDeDonnees: process.env.SEED_DEMO === 'true'` — le comportement rejoint
   alors la documentation et `.env.example`.
2. En complément, marquer la donnée de démo (une colonne `demo` ou un préfixe sur
   `notes`) pour qu'une base déjà polluée puisse être nettoyée d'un `DELETE`
   plutôt que d'un tri manuel.

---

### [Bloquant] L'écran Clients ne peut pas dépasser les 50 premiers clients

**Où** : `backend/src/routes/clients.js:47-48` ;
`frontend/src/pages/ClientsPage.jsx:29-43`.

**Constat** : l'API accepte `limite` et `offset` et plafonne à 50 par défaut. Le
front ne les envoie jamais — il ne construit que `q`, `portee`, `vip`, `modele`,
`forme` — et aucun composant de pagination n'existe dans `frontend/src`. L'écran
affiche pourtant `donnees.total` : au 51ᵉ client il annonce « 128 clients » et
n'en montre que 50, sans indication ni moyen d'atteindre les suivants.

Le même schéma existe ailleurs, à des seuils plus hauts : rappels plafonnés à 200
(`routes/rappels.js:61` — et l'API n'expose même pas d'`offset` sur cette route),
paires 100, soins 100. La file de rappels affiche `stats.ouverts` en en-tête :
elle annoncera « 240 ouverts » en n'en listant que 200.

**Pourquoi c'est un problème** : quatre boutiques dépassent 50 clients en
quelques semaines. À partir de là, une partie du fichier devient invisible depuis
l'interface — sans message, sans bouton, sans indice. Le vendeur qui ne trouve
pas un client conclura que le CRM l'a perdu. Le défaut est masqué aujourd'hui
parce que le seed de démo produit exactement 30 clients : il se déclenchera
précisément au moment où l'outil commencera à servir.

**Pistes** :
1. Pagination sur l'écran Clients — l'API est déjà prête, seul le front manque —
   et ajout d'un `offset` sur `/api/rappels` pour traiter la file de la même
   façon.
2. À défaut, et à très court terme : afficher un avertissement « liste tronquée,
   affinez votre recherche » dès que `clients.length < total`. Ce n'est pas une
   solution, mais cela transforme une perte silencieuse en information.

---

### [Bloquant] La saisie de commande est inutilisable depuis un autre poste que celui qui héberge le serveur

**Où** : `frontend/src/components/FormulaireCommande.jsx:9`.

**Constat** : `cle: crypto.randomUUID()` sert de clé React à chaque ligne de
commande. Cette API n'existe que dans un *contexte sécurisé* : HTTPS, ou
`localhost`. Le `docker-compose.yml` publie le front en HTTP simple sur le port
8080.

**Pourquoi c'est un problème** : ouvert depuis le poste qui héberge le
conteneur, tout fonctionne. Ouvert depuis n'importe quel autre poste de la
boutique via `http://192.168.x.x:8080` — c'est-à-dire l'usage attendu dès qu'on
parle de quatre points de vente — `crypto.randomUUID` est `undefined` et la
modale « Nouvelle commande » lève une `TypeError` au montage. L'écran central du
CRM affiche une page blanche, sans message exploitable. Le défaut ne se voit pas
en développement, uniquement en situation réelle.

Ce point n'est pas un problème de cohérence conceptuelle, mais il est bloquant et
il aurait été malhonnête de le taire.

**Pistes** :
1. Un compteur incrémental suffit pour une clé de liste locale, ou un repli
   `crypto.randomUUID?.() ?? String(++compteur)`.
2. Servir le front en HTTPS — souhaitable de toute façon, le jeton de session
   circule aujourd'hui en clair sur le réseau de la boutique.

---

## Gênant

### [Gênant] Rappel et événement peuvent décrire la même chose, et rien ne les départage

**Où** : `backend/src/services/rappels.js:155-205` (rappels VIP annuels) ;
`backend/src/routes/evenements.js` ; `frontend/src/components/Calendrier.jsx:126-151`.

**Constat** : le CRM génère automatiquement un rappel de type `anniversaire`
pour chaque client VIP, et permet par ailleurs de créer un événement libre dont
le titre peut parfaitement être « Anniversaire Mme Fontaine ». Rien n'empêche la
coexistence, et rien ne la détecte.

Dans le détail d'une journée du calendrier, les deux lignes se ressemblent au
point de se confondre — seule la couleur de la pastille les sépare :

```
● Anniversaire — ⭐ Camille Fontaine          (rappel  : type + client cliquable)
● 14:30 · Anniversaire Mme Fontaine           (événement : heure + titre libre)
```

À la décharge du code, la différenciation n'est pas nulle : les pastilles ont des
couleurs distinctes (`styles.css:342-346`), une légende est présente, et les deux
genres ne s'affichent pas avec la même structure. Le problème n'est pas
l'absence de signal visuel, c'est l'absence de **frontière conceptuelle**.

**Pourquoi c'est un problème** : la vendeuse qui veut noter « rappeler Mme
Fontaine pour son anniversaire » a deux endroits pour le faire et aucun critère
pour choisir. Si elle prend « Événement », son entrée n'apparaîtra jamais dans la
file de rappels ni dans la to-do du jour : elle se croit couverte et le client
n'est pas rappelé. Si le client est VIP, elle crée en plus un doublon du rappel
automatique. La distinction rappel/événement est une distinction d'implémentation
(l'un a un cycle de vie et une file, l'autre est un post-it daté) ; personne en
boutique ne pense en ces termes.

**Pistes** :
1. Assumer la frontière et la rendre explicite dans l'interface : renommer les
   deux objets par ce qu'ils font (« À relancer » vs « Agenda de la boutique »),
   et sur le formulaire d'événement, afficher un renvoi « pour une relance
   client, passez par la fiche client » quand un client est rattaché.
2. Fusionner : ne garder qu'une entité datée avec un drapeau « demande une action
   » (qui la fait entrer dans la file) et un niveau de visibilité. Plus ambitieux,
   mais cela supprime la question au lieu de la documenter. À arbitrer avec le
   point suivant, qui pousse dans le même sens.

---

### [Gênant] Un événement n'a aucun cycle de vie : passé, il reste identique à un événement à venir

**Où** : table `evenement` (`migrations/002_evolutions.sql:87-98`,
`003_visibilite_evenements.sql`) ; `frontend/src/pages/EvenementsPage.jsx:108,117`.

**Constat** : la table `evenement` n'a ni `statut`, ni `cloture_le`, ni aucune
colonne d'état — contrairement à `rappel` qui porte `statut`, `nb_reports`,
`cloture_le` et `cloture_par`. Un RDV honoré, un RDV annulé et un RDV oublié sont
trois lignes rigoureusement identiques une fois la date passée.

L'écran Événements limite les dégâts : il filtre sur « À venir » par défaut
(`params.du = dateDuJour()`) avec une bascule « Tout l'historique ». Le
calendrier du dashboard, lui, affiche le mois entier, jours passés compris.

**Pourquoi c'est un problème** : le seul moyen de « solder » un RDV est de le
supprimer, ce qui efface la trace. L'équipe se retrouve à choisir entre garder un
agenda qui accumule indéfiniment des lignes mortes, ou détruire l'historique des
rendez-vous — alors que le CRM est justement construit pour garder la mémoire de
la relation client. C'est une asymétrie franche avec les rappels, dont
`DECISIONS.md` explique longuement pourquoi le report est un compteur et non un
statut : ce soin apporté au cycle de vie côté rappel n'a jamais été porté côté
événement.

**Pistes** :
1. Ajouter un `statut` minimal (`prevu` / `honore` / `annule`) avec une action en
   un clic dans la liste, et griser les événements passés non soldés dans le
   calendrier.
2. Plus léger : une colonne `archive` booléenne et un bouton « Archiver », qui
   sort l'événement du calendrier sans le détruire. Suffit à traiter le
   symptôme sans ouvrir le sujet de l'état.

---

### [Gênant] Un rappel « soin » peut être créé sans paire, autant de fois qu'on veut

**Où** : `backend/src/routes/rappels.js:105-153` ;
`frontend/src/components/FormulaireRappel.jsx:6-10,82-93`.

**Constat** : `paire_id` est optionnel, et le garde-fou anti-doublon n'est armé
que si une paire est fournie : `if (TYPES_PAIRE.includes(type) && paireId !== null)`.
Les deux index uniques partiels de la migration 002 sont eux aussi conditionnés à
`paire_id IS NOT NULL`. Résultat, vérifié en exécutant l'API :

```
3x rappel type=soin SANS paire_id -> statuts HTTP : 201, 201, 201
```

Le formulaire ne se contente pas de le permettre, il y invite : « Soin » est
proposé dans la liste des types, et le sélecteur de paire a « — Aucune paire — »
comme valeur par défaut.

**Pourquoi c'est un problème** : la file de rappels affiche alors « Soin — Mme
Fontaine » sans modèle, sans date d'achat, sans dernier soin. La vendeuse ne sait
pas de quelle paire il s'agit : l'information qui rend le rappel actionnable est
justement celle qui manque. Et l'invariant central annoncé par
`ARCHITECTURE.md:164-176` — « un seul rappel ouvert par paire et par type », tenu
« au niveau de la base » — est vrai pour les rappels attachés à une paire et
silencieusement faux pour les autres. La doc affirme une garantie que le schéma
ne donne pas dans ce cas.

**Pistes** :
1. Rendre `paire_id` obligatoire pour le type `soin` côté API, et retirer « Soin
   » du formulaire quand le client n'a aucune paire. Un rappel sans paire relève
   du type `libre`, qui existe pour ça et qui exige un intitulé.
2. Si le cas « soin sans paire identifiée » est jugé légitime, l'assumer :
   exiger alors un `libelle`, exactement comme pour `libre`, pour que la ligne
   dise au moins pourquoi elle existe.

---

### [Gênant] Trois régimes de lecture cohabitent, et les commandes traversent les boutiques sans que la doc le prévoie

**Où** : `backend/src/middleware/auth.js:62-69` ; `routes/commandes.js:55-58` ;
`routes/paires.js:127-138` ; `routes/admin.js:20-30` ;
`services/evenements.js:18-38` ; confronté à `DECISIONS.md` #4.

**Constat** : le cloisonnement en écriture est homogène et solide — chaque route
passe par `verifierEcritureBoutique` ou une règle métier explicite, et les tests
couvrent les tentatives de contournement. En **lecture**, trois régimes
différents coexistent :

| Régime | Entités | Comportement pour un vendeur |
| --- | --- | --- |
| Filtre de portée | listes clients, rappels, paires, soins, stock, notes | ramené à sa boutique |
| Aucun contrôle | `GET /commandes/:id`, `GET /paires/:id`, `GET /admin/boutiques` | accès total |
| Prédicat de visibilité | événements | perso / boutique / globale |

Vérifié en exécutant l'API, avec le vendeur du Marais sur des données de
Montmartre :

```
B. commande Montmartre lue par vendeur Marais -> HTTP 200 | réf #CAUL-SECRET | prix 640
C. paire Montmartre lue par vendeur Marais    -> HTTP 200
D. GET /admin/boutiques par un vendeur -> Montmartre:1cl/4rap  Marais:0cl/0rap …
```

`DECISIONS.md` #4 documente et justifie la lecture globale — mais **pour la fiche
client**, et son tableau de droits ne mentionne ni les commandes, ni les paires,
ni les compteurs par boutique. La lecture inter-boutiques des commandes n'est
donc pas une décision consignée : c'est une conséquence non examinée du fait que
`getCommande()` et `getPaire()` chargent la ligne sans jamais interroger la
boutique.

**Pourquoi c'est un problème** : ce n'est pas une faille grave — on parle de
collègues de la même maison, et la lecture du dossier client est déjà globale par
choix assumé. Mais l'incohérence est réelle : un vendeur ne peut pas voir
l'agenda d'équipe d'une autre boutique, et peut voir le prix payé et la référence
Shopify de ses commandes. Et `GET /admin/boutiques`, ouvert à tous, expose les
compteurs de clients et de rappels en retard de chaque point de vente — une
donnée de pilotage qui, dans un réseau où les boutiques se comparent, n'a pas
vocation à circuler.

**Pistes** :
1. Aligner la lecture des commandes et des paires sur celle des clients (accès,
   mais explicitement documenté dans `DECISIONS.md` #4, avec le drapeau
   `modifiable` déjà en place côté client) — et restreindre les compteurs de
   `GET /admin/boutiques` aux admins, en ne renvoyant aux vendeurs que
   `id`/`nom`, seuls nécessaires aux listes déroulantes.
2. Si le cloisonnement doit être strict sur les ventes : ajouter la vérification
   de boutique sur `getCommande` / `getPaire`, en gardant l'accès pour la
   boutique référente du client comme pour la boutique de vente.

---

### [Gênant] `couleur` : une colonne morte, un référentiel mort, deux affichages fantômes

**Où** : `paire.couleur` (`migrations/001_init.sql:115`) ;
`ref_valeur` axe `couleur` (13 valeurs seedées, `db/seed.js:28-29`) ;
`routes/paires.js:41-72` (`normaliserPaire`) ;
`frontend/src/lib/ReferentielContext.jsx:42` ;
`frontend/src/pages/ClientDetailPage.jsx:129` ;
`frontend/src/components/FormulaireSoin.jsx:72`.

**Constat** : `DECISIONS.md` #7 acte le remplacement de « couleur » par « forme »
et la migration 002 conserve délibérément la colonne pour ne pas détruire
l'historique — décision saine. Mais le retrait n'a été fait qu'à moitié :

- `normaliserPaire` n'accepte pas `couleur`, donc **aucune paire créée
  aujourd'hui ne peut en avoir** ;
- les 13 valeurs de couleur restent seedées dans `ref_valeur` et servies par
  `GET /api/referentiel/valeurs` ;
- `ReferentielContext` expose `couleurs`, que **plus aucun composant ne
  consomme** (vérifié : une seule occurrence dans tout `frontend/src`, sa propre
  déclaration) ;
- la fiche client et le formulaire de soin affichent toujours `paire.couleur`.

**Pourquoi c'est un problème** : c'est du code mort qui a l'air vivant. La
prochaine personne qui ouvrira le formulaire de commande cherchera pourquoi le
champ couleur a disparu alors que le référentiel le propose toujours, et pourra
« le remettre » en croyant réparer un oubli — annulant une décision produit
délibérée. Sur une base fraîche, les deux affichages sont morts par construction
puisque la colonne ne peut plus être remplie.

**Pistes** :
1. Aller au bout : retirer l'axe `couleur` du seed et du référentiel, retirer
   `couleurs` du contexte, et garder les deux affichages en les conditionnant
   explicitement (`{p.couleur && …}` avec un commentaire « donnée historique,
   antérieure à la migration 002 »).
2. Faire l'inverse et rebrancher la couleur en saisie, si l'usage boutique l'a
   réclamée depuis. Le sujet mérite d'être posé plutôt que laissé dans cet
   entre-deux.

---

### [Gênant] Aucune notion de vente hors paire : le chiffre d'affaires du dashboard est partiel sans le dire

**Où** : `backend/src/routes/dashboard.js:115-121` ; tables `soin` et
`stock_article`.

**Constat** : il n'existe **aucune** table `vente_produit` ni équivalent dans le
schéma (vérifié : les seize tables sont listées, aucune ne concerne une vente de
produit ou de prestation). Concrètement :

- `soin` n'a pas de prix : un entretien facturé 40 € est enregistré comme un acte,
  pas comme une vente ;
- `stock_article` suit des quantités de consommables sans aucun mouvement ni
  prix : sortir un pot de crème pour le vendre n'est pas distinguable de le sortir
  pour l'utiliser en atelier ;
- `paire.prix` est donc la seule valeur monétaire du système.

Or le dashboard agrège `IFNULL(SUM(p.prix), 0) AS ca` et l'histogramme
l'affiche en infobulle comme un chiffre d'affaires.

**Pourquoi c'est un problème** : il n'y a pas de doublon conceptuel entre « soin
vendu » et « produit vendu » — il n'y a ni l'un ni l'autre. Le risque est
l'inverse de celui redouté : un indicateur nommé « CA » qui ne compte que les
paires sera lu comme le CA de la boutique, et sous-estimera silencieusement
l'activité d'entretien et de produits, qui est précisément ce que ce CRM est
censé développer. Le pilotage se fera sur un chiffre faux.

**Pistes** :
1. À très court terme, sans toucher au schéma : renommer l'indicateur en
   « Valeur des paires vendues » pour qu'il dise ce qu'il mesure.
2. Si le suivi du CA est un objectif : ajouter un prix optionnel sur `soin`, et
   une table de mouvements de stock portant un sens (`sortie_vente` /
   `sortie_atelier` / `reappro`) — `ARCHITECTURE.md:343` identifie déjà ce manque.
   C'est le seul point de cet audit qui appelle une vraie décision produit plutôt
   qu'une correction.

---

### [Gênant] Le type de rappel `autre` n'est plus atteignable dans les filtres

**Où** : `backend/src/services/rappels.js:14-16` (`TYPES_RAPPEL`) ;
`backend/src/routes/rappels.js:21` (`TYPES_MANUELS`) ;
`frontend/src/pages/RappelsPage.jsx:128-137` ;
`frontend/src/components/FormulaireRappel.jsx:6-10`.

**Constat** : l'énumération a grossi de 3 types (001) à 8 (002). Le suivi des
consommateurs est presque complet — `LIBELLE_TYPE_RAPPEL` et `TON_TYPE_RAPPEL`
couvrent bien les 8 cas, le calendrier et la file les affichent tous. Une seule
valeur décroche : `autre`.

Elle est acceptée par l'API (`TYPES_MANUELS` la contient), présente dans le
`CHECK` de la table, et héritée des lignes migrées depuis la 001 — mais elle
n'est proposée ni par le formulaire de création (qui offre `libre`, `soin`,
`renouvellement`), ni par le filtre de la page Rappels (qui en liste 7 sur 8).

**Pourquoi c'est un problème** : un rappel de type `autre` — qu'il vienne d'une
base antérieure à la migration 002 ou d'un appel direct à l'API — est visible
sous « Tous » mais introuvable par filtrage. C'est le genre de trou qui fait
douter du filtre lui-même : « j'ai filtré et il a disparu, donc le filtre est
cassé ». Faible impact aujourd'hui, mais c'est un symptôme de l'énumération qui a
grandi sans passe de synchronisation.

**Pistes** :
1. Supprimer `autre` de `TYPES_MANUELS` et le traiter comme une valeur purement
   historique (le `CHECK` la garde pour les lignes migrées), ce qui rend
   l'énumération applicative cohérente avec ce que l'interface propose.
2. Ou l'ajouter au filtre pour fermer le trou, si l'on veut conserver un
   fourre-tout.

---

### [Gênant] La réponse du dashboard traîne des indicateurs d'une composition précédente

**Où** : `backend/src/routes/dashboard.js:81-89` ;
`backend/src/services/rappels.js:266-293` (`statistiquesRappels`) ;
`frontend/src/pages/DashboardPage.jsx:187-199`.

**Constat** : il n'y a pas de widget mort dans l'interface — tous les blocs
affichés sont alimentés. Le résidu est côté API : plusieurs indicateurs sont
calculés à chaque appel et ne sont lus par personne. Vérifié par recherche sur
tout `frontend/src` :

| Champ renvoyé | Consommé côté front |
| --- | --- |
| `volumes.soins` | **jamais** |
| `rappels.a_traiter_maintenant` | **jamais** |
| `rappels.traites` | **jamais** |
| `rappels.ignores` | **jamais** |
| `par_collection`, `ventes_par_mois`, `alertes_stock`, `a_venir` | oui |

**Pourquoi c'est un problème** : impact minime en soi, mais c'est la trace des
recompositions successives du dashboard, et elle induit en erreur. Le nombre de
soins réalisés est calculé à chaque chargement et n'est affiché nulle part —
alors que c'est précisément l'indicateur qui dirait si le CRM remplit sa mission.
Quelqu'un qui lit l'API croira que ces chiffres sont affichés quelque part et
cherchera où.

**Pistes** :
1. Retirer les champs non lus de la réponse, et de `statistiquesRappels` ce qui
   n'est utilisé ni par le dashboard ni par la page Rappels.
2. Ou, mieux au vu du point précédent : afficher « Soins réalisés » comme
   septième tuile. Le calcul existe déjà, il ne manque que la tuile.

---

### [Gênant] Le délai fournisseur retombe sur le délai de soin, et la migration le fige à 3 mois

**Où** : `backend/src/services/rappels.js:25-42` ;
`backend/src/db/migrations/002_evolutions.sql:66-67` ;
`backend/src/db/seed.js:154-155` ; `backend/src/config.js:27`.

**Constat** : deux petites incohérences sur le même sujet.

1. `resoudreDelaiMois()` prend un paramètre `domaine` mais son repli final est
   inconditionnel : `return regle?.delai_mois ?? config.delaiSoinMoisParDefaut`.
   `DELAI_FOURNISSEUR_MOIS` n'agit donc jamais par ce chemin.
2. La migration 002 insère la règle fournisseur avec un `3` **codé en dur**, là
   où `seed.js` utilise `config.delaiFournisseurMoisParDefaut`. Sur une base
   existante, c'est la migration qui passe en premier et le `ON CONFLICT DO
   NOTHING` du seed n'y touche plus : la variable d'environnement est ignorée.

**Pourquoi c'est un problème** : un exploitant qui pose `DELAI_FOURNISSEUR_MOIS=5`
dans son `.env` — la variable est documentée dans `.env.example` et câblée dans
le `docker-compose.yml` — obtiendra 3 mois. Silencieusement. Et si la règle
fournisseur venait à être désactivée ou absente d'une base restaurée
partiellement, les rappels MTO prendraient le délai d'entretien sans que rien ne
le signale. Le point 1 est latent aujourd'hui (la règle existe, le test passe) ;
le point 2 est actif.

**Pistes** :
1. Choisir le défaut selon le domaine dans `resoudreDelaiMois`, et laisser le
   seed — qui lit la config — poser les deux règles, la migration se contentant
   de créer la colonne.
2. Ou assumer que le délai n'est configurable que depuis l'écran Paramètres, et
   retirer `DELAI_SOIN_MOIS` / `DELAI_FOURNISSEUR_MOIS` de `.env.example` et du
   compose. Deux chemins de configuration pour un même réglage, dont un qui ne
   marche pas, valent moins qu'un seul qui marche.

---

### [Gênant] Un rappel reporté trois fois ressemble à un rappel normal

**Où** : `frontend/src/pages/RappelsPage.jsx:196` ;
`frontend/src/styles.css:206` ; `frontend/src/pages/DashboardPage.jsx:63`.

**Constat** : le compteur `nb_reports` est bien alimenté, bien renvoyé, et bien
affiché — sous la forme d'un texte « reporté ×3 ». Tout le style qui lui est
appliqué tient en une ligne : `.echeance__reports { font-style: italic; }`. Pas
de couleur, pas de badge, aucun seuil.

**Pourquoi c'est un problème** : `DECISIONS.md` justifie explicitement le choix
du compteur plutôt que d'un statut par le fait qu'« un rappel reporté trois fois
est un signal métier (client injoignable, relance mal calibrée) que le compteur
rend visible ». L'intention est juste, mais elle s'arrête à la base de données :
dans une file de 200 lignes, un italique de 12 pixels ne se voit pas. Le signal
est enregistré, il n'est pas transmis. Les clients difficiles à joindre — ceux
qui demandent justement une action différente — restent noyés dans la masse.

**Pistes** :
1. Au-delà d'un seuil (2 ou 3 reports), traiter la ligne comme une alerte :
   badge coloré, comme `ligne--retard` le fait déjà pour le retard.
2. Ajouter un filtre « reportés plus de 2 fois » sur la page Rappels, et une
   tuile correspondante sur le dashboard. Le calcul est trivial, la donnée est là.

---

## Cosmétique

### [Cosmétique] La navigation ne dit pas où trouver les commandes, ni ce qui sépare Rappels et Événements

**Où** : `frontend/src/components/Layout.jsx:4-10`.

**Constat** : le menu est Tableau de bord · Rappels · Clients · Événements / RDV ·
Stock (· Paramètres). Deux remarques :

- il n'y a **aucune entrée Commandes ou Paires**. Elles ne sont accessibles que
  depuis une fiche client. C'est un choix défendable — le modèle est
  client-centré — mais il n'est écrit nulle part, et `GET /api/commandes` et
  `GET /api/paires` existent en transverse sans écran pour les servir ;
- « Rappels » et « Événements / RDV » sont deux entrées de même niveau dont la
  frontière est celle décrite plus haut : invisible pour quelqu'un qui n'a pas lu
  le code.

**Pourquoi c'est un problème** : le menu grossit sans plan de classement lisible.
Une vendeuse qui cherche « la commande de M. Dubois » n'a pas d'entrée évidente ;
qui veut noter une relance hésite entre deux onglets. Rien n'est cassé, mais
l'outil demande d'avoir compris son modèle interne pour être navigué.

**Pistes** :
1. Grouper le menu par intention plutôt que par table : « À faire » (rappels +
   agenda), « Clients », « Atelier » (stock). Traite en même temps le flou
   rappel/événement.
2. Plus simple : ajouter un écran Commandes transverse — l'API est déjà là — pour
   les cas « je cherche une vente, pas un client ».

---

### [Cosmétique] La légende du calendrier présente l'événement comme un cinquième type de rappel

**Où** : `frontend/src/components/Calendrier.jsx:108-114`.

**Constat** : la légende aligne cinq pastilles au même niveau — Soin,
Fournisseur, VIP, Personnalisé, Événement / RDV — alors que les quatre premières
sont des types de rappel et la cinquième un objet d'une autre nature.

**Pourquoi c'est un problème** : c'est le corollaire visuel du flou conceptuel
signalé plus haut. La légende enseigne à l'équipe que l'événement est une
cinquième variété de rappel, ce qui est exactement la confusion à éviter.

**Pistes** :
1. Séparer la légende en deux groupes titrés (« Relances » / « Agenda »).
2. Différencier aussi la forme et pas seulement la couleur (pastille ronde pour
   les relances, carrée pour l'agenda), ce qui aide également les daltoniens.

---

### [Cosmétique] Deux passages de documentation ont décroché du code

**Où** : `docs/ARCHITECTURE.md:116-120` ; `.env.example`.

**Constat** : la documentation est globalement fidèle et de très bon niveau —
c'est la confrontation systématique au code qui le dit, pas une politesse. Deux
passages ont vieilli :

- `ARCHITECTURE.md:116-120` affirme que les axes de taxonomie « ne sont pas
  encore posés sur la paire » et qu'ajouter `paire.forme` « sera trivial ». La
  migration 002 a ajouté la colonne, l'API la valide, l'interface la propose dans
  un menu déroulant alimenté par la taxonomie de la collection. Le paragraphe
  décrit un état antérieur ;
- `.env.example` annonce « `SEED_DEMO=true` crée 8 clients fictifs » quand le
  README et `DECISIONS.md` #11 en décrivent 30. C'est 30 (vérifié).

**Pourquoi c'est un problème** : mineur, mais ces deux passages sont dans les
premiers fichiers que lira un repreneur, et le second touche au réglage du point
bloquant `SEED_DEMO`.

**Pistes** :
1. Réécrire le paragraphe taxonomie au présent et corriger `.env.example`.
2. Ajouter au bas de `DECISIONS.md` une ligne de date de dernière relecture, pour
   qu'on sache à quel état du code la doc a été confrontée.

---

## Ce qui a été vérifié et qui tient

Les points suivants faisaient partie des suspicions à lever. Ils ont été
contrôlés et **ne présentent pas de défaut** — c'est une réponse à part entière.

- **Retrait du statut VIP.** `annulerRappelsVip` (`services/rappels.js:213-222`)
  supprime les rappels annuels encore ouverts **et** d'origine automatique, en
  conservant l'historique traité et les rappels créés à la main. Le cas inverse
  (repasser VIP) est idempotent. Quatre tests couvrent le cycle complet, y compris
  « clôturer un rappel annuel d'un client qui n'est plus VIP ne reconduit rien ».
  C'est traité avec plus de soin que la moyenne du projet.
- **Commande multi-paires et délais différenciés.** `POST /api/commandes` appelle
  `creerPaireAvecRappel` **par paire** (`routes/commandes.js:113-120`), et chaque
  appel résout son propre délai depuis la collection et la patine de *sa* paire.
  Aucune échéance n'est héritée de la commande. La validation de toutes les lignes
  précède la première écriture, le tout dans une transaction unique.
- **Combinaison des filtres clients.** VIP, modèle et forme s'accumulent bien en
  **ET** logique (`conditions.join(' AND ')`, `routes/clients.js:96`), les filtres
  sur les paires passant par des `EXISTS` pour ne pas dupliquer un client qui
  possède plusieurs paires du modèle. Couvert par un test dédié.
- **Migrations et données seedées.** Aucune migration ne convertit un `CHECK`
  fermé en texte libre ni ne casse des données existantes. L'élargissement de
  l'énumération `rappel.type` passe par une reconstruction de table en règle
  (créer / copier / supprimer / renommer) avec report explicite de toutes les
  colonnes ; `evenement.visibilite` et `regle_relance.domaine` sont ajoutés avec
  un `DEFAULT` qui donne la bonne valeur aux lignes existantes. Chaque fichier est
  joué dans sa propre transaction.
- **Rappels et événements sur le calendrier.** Ils *sont* différenciés :
  pastilles de couleurs distinctes, légende, et structures d'affichage
  différentes dans le détail du jour. Le problème signalé plus haut porte sur la
  frontière conceptuelle, pas sur l'absence de signal visuel.
- **Cloisonnement en écriture.** Homogène sur les huit entités (client, paire,
  commande, soin, rappel, événement, stock, note) : chacune passe par
  `verifierEcritureBoutique` ou une règle métier explicite, et les tentatives de
  contournement (`?boutique_id` forcé, écriture hors boutique, création
  d'utilisateur par un vendeur) sont couvertes par des tests. Les ajouts récents
  n'ont pas relâché la règle — c'est en lecture, et seulement en lecture, que les
  régimes divergent.

---

## Synthèse

Le socle est sain : cloisonnement en écriture homogène, transactions
systématiques, migrations propres, 61 tests qui couvrent les règles VIP et MTO
mieux que la moyenne des projets de cette taille. Les défauts ne viennent pas de
l'architecture mais des **jointures entre les lots** : ce que le lot N ajoute
n'est pas toujours rebranché sur ce que le lot N−1 avait posé — le `PATCH` d'une
paire ignore le moteur de rappels, l'événement n'a pas hérité du cycle de vie du
rappel, `couleur` a été retiré à moitié. Un point bloquant coûte au produit sa
promesse centrale (une paire MTO reçue perd tout suivi d'entretien) et trois
autres relèvent de la configuration ou du front. Rien ici n'appelle une
refonte — deux jours de couture entre modules, et une seule vraie décision
produit à trancher : faut-il suivre le chiffre d'affaires des soins et des
produits, aujourd'hui absent du modèle ?
