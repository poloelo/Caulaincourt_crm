# Audit technique — Caulaincourt CRM

Audit réalisé le 10 août 2026 sur la branche `main` (commit `25d06d8`).
Périmètre : API Express/SQLite, front React/Vite, schéma, tests, conteneurisation,
dépendances. ~9 800 lignes hors verrous de dépendances.

**Vérifications exécutées** : `npm test` (backend) → 61/61 tests passent ;
`npm run build` (frontend) → succès ; `npm audit` sur les deux paquets ; seed
rejoué sur base vierge pour vérifier son comportement par défaut.

---

## Synthèse

Le projet est nettement au-dessus de la moyenne pour un MVP interne : le
cloisonnement par boutique est centralisé et testé, les écritures composées sont
transactionnelles, les invariants métier sont tenus par des index uniques
partiels et pas seulement par du code applicatif, et les décisions produit sont
documentées avec leurs limites assumées. Les requêtes sont intégralement
paramétrées — j'ai relu chaque interpolation `${}` dans du SQL : toutes
proviennent de listes blanches en dur, aucune d'une entrée utilisateur.

Trois constats méritent une correction avant toute mise en service réelle : le
jeu de démonstration est activé par défaut alors que la documentation le présente
comme optionnel, l'interface ne sait afficher que les 50 premiers clients, et le
`docker-compose` fournit un mot de passe de comptes par défaut là où il exige
déjà un `JWT_SECRET`.

| Sévérité | Nombre | Constats |
| --- | --- | --- |
| Élevée | 3 | S7, B1, B2 |
| Moyenne | 6 | S1, S2, S5, B3, B5, Q2 |
| Faible | 10 | S3, S4, S6, B4, B6, B7, B8, Q1, Q3, Q5 |
| Observations | 3 | Q6, Q7, Q8 |

---

## Sécurité

### S7 — Mot de passe des comptes initiaux à valeur par défaut (élevée)

`docker-compose.yml` exige `JWT_SECRET` (`${JWT_SECRET:?...}`) mais retombe sur
une valeur par défaut pour le mot de passe du seed :
`SEED_PASSWORD: ${SEED_PASSWORD:-caulaincourt}`. Or `src/index.js:14-17` joue le
seed sur toute base vierge. Un premier `docker compose up` en production sans
`SEED_PASSWORD` dans le `.env` crée donc cinq comptes — dont
`admin@caulaincourt.paris` — avec le mot de passe `caulaincourt`, publié dans le
README. Le README ne signale pas qu'il faut le changer.

**Correction** : appliquer à `SEED_PASSWORD` le même traitement qu'à
`JWT_SECRET` (`${SEED_PASSWORD:?definir SEED_PASSWORD dans .env}`), et forcer un
changement de mot de passe à la première connexion, ou au minimum le documenter
comme étape obligatoire de mise en service.

### S1 — Aucune limitation des tentatives de connexion (moyenne)

`POST /api/auth/login` (`src/routes/auth.js:19`) n'est protégé par aucun
compteur. bcrypt en coût 10 plafonne la cadence à quelques dizaines d'essais par
seconde et par cœur, ce qui reste largement suffisant pour une attaque par
dictionnaire contre un mot de passe faible. `docs/ARCHITECTURE.md:327-329` liste
déjà le point comme « à faire avant une exposition hors réseau interne » — le
constat confirme l'analyse, il ne la contredit pas.

**Correction** : `express-rate-limit` sur `/api/auth/login`, fenêtre glissante
par IP et par email, plus un verrouillage temporaire du compte au-delà d'un
seuil.

### S2 — Le secret JWT par défaut ne saute qu'en `NODE_ENV=production` (moyenne)

`src/config.js:12-14` refuse de démarrer sans `JWT_SECRET`, mais uniquement si
`NODE_ENV === 'production'`. Hors de ce cas, `src/config.js:22` retombe sur
`'dev-secret-caulaincourt-ne-pas-utiliser-en-prod'`, valeur publiée dans le
dépôt. Un déploiement fait au plus simple — `npm start` sur une machine de la
boutique, sans variable d'environnement — tourne donc avec un secret public :
n'importe qui peut forger un jeton `role: admin` et obtenir un accès total.
Le chemin `docker compose` est sain (il pose `NODE_ENV: production`), c'est le
déploiement manuel qui est exposé.

**Correction** : refuser le secret par défaut dès que le processus écoute sur
autre chose que la boucle locale, ou plus simplement exiger `JWT_SECRET` sauf
quand `NODE_ENV === 'test'`.

### S5 — Dépendances front vulnérables (moyenne)

`npm audit` côté backend : 0 vulnérabilité. Côté frontend, 4 :

| Paquet | Sévérité | Nature | Portée réelle |
| --- | --- | --- | --- |
| `vite` ≤ 6.4.2 | élevée | serveur de dev | développement seulement |
| `esbuild` ≤ 0.24.2 | modérée | serveur de dev | développement seulement |
| `react-router` 6.x | modérée | redirection ouverte via antislash dans `<Link>` | **embarqué dans le bundle** |
| `react-router` 6.x | modérée | injection de constructeur via `deserializeErrors()` | hydratation SSR — non utilisée ici |

Seule la redirection ouverte concerne le code livré, et le CRM ne construit
aucune URL de navigation à partir d'une entrée utilisateur, donc l'exploitabilité
est faible. Cela reste une dette à solder pendant qu'elle est peu coûteuse.

**Correction** : `npm audit fix` pour la chaîne `react-router`, et montée de Vite
sur la ligne corrigée lors de la prochaine passe d'outillage.

### S3 — CORS ouvert par défaut (faible)

`src/config.js:24` : `corsOrigin: process.env.CORS_ORIGIN ?? '*'`, et le
`docker-compose.yml` ne pose pas `CORS_ORIGIN`. En production l'API n'est pas
publiée sur l'hôte (aucun `ports:` sur le service `api`) et nginx sert tout en
même origine, donc l'ouverture n'est pas exploitable en l'état. Elle le
deviendrait au premier changement de topologie. Le jeton étant transmis en
en-tête `Authorization` et non en cookie, il n'y a pas de risque CSRF associé.

**Correction** : défaut à `false` (même origine) plutôt qu'à `*`, et
`CORS_ORIGIN` explicite si un jour le front est servi ailleurs.

### S4 — Pas d'en-têtes de sécurité (faible)

Ni `helmet` côté API, ni CSP / `X-Frame-Options` / HSTS côté nginx
(`frontend/nginx.conf`). Le jeton vit en `localStorage`, donc une XSS
signifierait un vol de session. Le risque effectif est bas — React échappe par
défaut et le code ne contient aucun `dangerouslySetInnerHTML` ni `eval`
(vérifié) — mais une CSP est le filet qui rattrape la faute future.

### S6 — Aucun parcours de récupération de mot de passe (faible)

Un vendeur qui oublie son mot de passe n'a aucun recours : il n'existe pas de
réinitialisation, et l'écran Paramètres n'expose pas la remise à zéro que l'API
sait pourtant faire (`PATCH /api/admin/utilisateurs/:id { mot_de_passe }`,
`src/routes/admin.js:129-133`). Le seul chemin est une écriture directe en base.

**Correction** : un bouton « Réinitialiser le mot de passe » dans le tableau des
utilisateurs — l'API existe, il ne manque que trois lignes de front.

---

## Défauts fonctionnels

### B1 — Le jeu de démonstration est activé par défaut (élevée)

`src/config.js:30` : `jeuDeDonnees: process.env.SEED_DEMO !== 'false'`. La
variable non renseignée vaut donc **vrai**. Or le README (l. 53-59) présente le
jeu de démo comme un ajout opt-in — « `SEED_DEMO=true` ajoute en plus un jeu de
démonstration […] à laisser à `false` en usage réel » — et `.env.example` livre
`SEED_DEMO=false`.

Vérifié : `npm run seed` sur une base vierge, sans aucune variable
d'environnement, crée **30 clients fictifs et 70 rappels**. Le chemin Docker est
protégé (compose pose `SEED_DEMO: ${SEED_DEMO:-false}`), mais toute installation
locale ou tout déploiement manuel démarre avec de la donnée fictive mêlée à la
donnée réelle — indétectable une fois que l'équipe a commencé à saisir.

**Correction** : `jeuDeDonnees: process.env.SEED_DEMO === 'true'`. Le
comportement rejoint alors la documentation et `.env.example`.

### B2 — L'interface ne peut pas dépasser les 50 premiers clients (élevée)

`GET /api/clients` accepte `limite` et `offset`
(`src/routes/clients.js:47-48`) et plafonne à 50 par défaut. Le front ne les
envoie jamais : `ClientsPage.jsx:29-43` ne construit que `q`, `portee`, `vip`,
`modele`, `forme`. Aucun composant de pagination n'existe (vérifié sur
l'ensemble du dossier `src/`). L'écran affiche pourtant `donnees.total`, donc au
51ᵉ client il annonce « 128 clients » et n'en montre que 50, sans indication ni
moyen d'atteindre les suivants.

Le même schéma existe ailleurs, à des seuils plus hauts : rappels plafonnés à 200
(`src/routes/rappels.js:61`, et l'API n'expose même pas d'`offset` sur cette
route), paires à 100, soins à 100. La file de rappels affiche `stats.ouverts` en
en-tête : elle annoncera « 240 ouverts » en n'en listant que 200.

Le défaut est invisible aujourd'hui parce que le seed de démo produit exactement
30 clients. Il se déclenchera dans les premières semaines d'usage réel, quatre
boutiques dépassant 50 clients rapidement.

**Correction** : pagination sur l'écran Clients (l'API est déjà prête), et ajout
d'un `offset` sur `/api/rappels` avec le même traitement. À défaut, afficher au
minimum un avertissement « liste tronquée » quand `clients.length < total`.

### B3 — Le délai fournisseur retombe toujours sur le délai de soin (moyenne)

`resoudreDelaiMois()` (`src/services/rappels.js:25-42`) prend un paramètre
`domaine` (`soin` ou `fournisseur`) mais son repli final est inconditionnel :
`return regle?.delai_mois ?? config.delaiSoinMoisParDefaut`. La variable
`DELAI_FOURNISSEUR_MOIS` n'agit donc jamais par ce chemin — elle n'a d'effet que
via la ligne insérée au seed (`src/db/seed.js:155`). Si cette règle est
désactivée (`actif = 0`) ou absente d'une base restaurée partiellement, les
rappels MTO prennent silencieusement le délai d'entretien.

Latent aujourd'hui : la migration 002 insère la règle `fournisseur` et le test
« le délai fournisseur se règle indépendamment du délai de soin » passe. C'est
une correction d'une ligne.

**Correction** :
```js
const defaut = domaine === 'fournisseur'
  ? config.delaiFournisseurMoisParDefaut
  : config.delaiSoinMoisParDefaut;
return regle?.delai_mois ?? defaut;
```

### B5 — `crypto.randomUUID()` casse la saisie de commande hors HTTPS (moyenne)

`FormulaireCommande.jsx:9` appelle `crypto.randomUUID()` pour la clé React de
chaque ligne. Cette API n'existe que dans un *contexte sécurisé* : HTTPS, ou
`localhost`. Le `docker-compose` publie le front en HTTP simple sur le port 8080.
Ouvert depuis le poste qui héberge le conteneur, tout fonctionne ; ouvert depuis
un autre poste de la boutique via `http://192.168.x.x:8080` — l'usage attendu
pour quatre points de vente — `crypto.randomUUID` est `undefined` et la modale
« Nouvelle commande » lève une `TypeError` au montage. L'écran le plus important
du CRM devient inutilisable, sans message d'erreur exploitable.

**Correction** : un compteur incrémental suffit pour une clé de liste locale, ou
un repli `crypto.randomUUID?.() ?? String(++compteur)`. Servir le front en HTTPS
résout aussi le problème, et serait de toute façon souhaitable (cf. S1/S4).

### B4 — `PATCH /api/paires/:id` ne resynchronise pas le rappel (faible)

La mise à jour d'une paire (`src/routes/paires.js:177-202`) écrit les colonnes
sans jamais toucher au rappel associé. Deux conséquences :

- corriger une `date_achat` saisie de travers laisse le rappel de soin sur
  l'échéance calculée depuis la date erronée ;
- décocher `mto` sur une paire reçue ne crée pas le rappel de soin attendu — la
  paire conserve son seul rappel `fournisseur`.

Le second cas est partiellement assumé (`services/rappels.js:88-92` annonce que
le rappel de soin sera créé à la main ; `ARCHITECTURE.md:342` liste « Réception
d'une commande MTO » en évolution prévue). Le premier est une incohérence
simple : rien ne signale à l'utilisateur que la correction de date n'a pas
propagé.

**Correction** : recalculer l'échéance du rappel ouvert quand `date_achat`
change, ou afficher explicitement que l'échéance existante est conservée.

### B6 — `assigne_a` n'est pas validé (faible)

`POST /api/rappels` (`src/routes/rappels.js:131`) et le `PATCH` correspondant
acceptent n'importe quel identifiant d'utilisateur existant, y compris un vendeur
d'une autre boutique. Seule la clé étrangère filtre. Un rappel peut ainsi être
assigné à quelqu'un qui ne le verra jamais dans sa file.

**Correction** : vérifier que l'utilisateur ciblé appartient à la boutique
assignée.

### B7 — Les deux délais sont enregistrés en deux requêtes (faible)

`ParametresPage.jsx:132-133` enchaîne deux `PUT`. Si le second échoue, le premier
est déjà appliqué mais l'interface n'affiche qu'une erreur — l'administrateur
croit que rien n'a été enregistré alors que le délai de soin a changé.

**Correction** : un seul appel portant les deux domaines, ou un rechargement
systématique avant l'affichage de l'erreur.

### B8 — La fiche client appelle tout le tableau de bord pour deux nombres (faible)

`ClientDetailPage.jsx:34-41` appelle `GET /api/dashboard` à chaque ouverture de
fiche, uniquement pour lire `delai_relance_mois` et `delai_fournisseur_mois`. Cet
endpoint exécute une dizaine d'agrégats, dont un bloc de sous-requêtes par
boutique pour les admins (`src/routes/dashboard.js:130-142`). Sans conséquence au
volume actuel, mais c'est un appel disproportionné sur l'écran le plus consulté.

**Correction** : lire les délais depuis `GET /api/admin/regles-relance`, ou les
joindre à la réponse de `GET /api/clients/:id`.

---

## Qualité et outillage

### Q2 — Aucune intégration continue (moyenne)

Pas de `.github/workflows`. Les 61 tests passent en local et rien ne les exécute
sur une poussée ou une pull request, alors que le dépôt fonctionne déjà par PR
(trois fusionnées). C'est l'ajout au meilleur rapport effort/valeur du lot : un
workflow de quinze lignes (`npm ci`, `npm test`, `npm run build`) verrouille tout
le travail de test déjà réalisé.

### Q1 — Aucun linter ni formateur (faible)

Ni ESLint, ni Prettier, ni `.editorconfig`. `src/middleware/erreurs.js:8` porte
pourtant un `// eslint-disable-next-line no-unused-vars` qui ne désactive rien —
la configuration à laquelle il se réfère n'existe pas. Le style est en pratique
très homogène, ce qui rend l'adoption d'ESLint peu coûteuse aujourd'hui et de
plus en plus coûteuse ensuite.

### Q3 — Aucun test frontend (faible)

Le paquet `frontend` n'a pas de script `test` ni de lanceur. La seule vérification
est la réussite du build. Les composants les plus porteurs de règles — le
formulaire de commande multi-paires, le calendrier — ne sont couverts
qu'indirectement par les tests d'API.

### Q5 — Deux scories documentaires (faible)

La documentation est de très bon niveau : `DECISIONS.md` explique onze arbitrages
avec leurs conséquences et la manière de revenir dessus. Deux passages ont
décroché du code :

- `ARCHITECTURE.md:116-120` affirme que les axes de taxonomie « ne sont pas
  encore posés sur la paire » et que les ajouter « sera trivial ». La migration
  002 a ajouté `paire.forme`, l'API la valide et l'interface la propose dans un
  menu déroulant. Le paragraphe décrit un état antérieur.
- `.env.example` annonce « `SEED_DEMO=true` crée 8 clients fictifs » quand le
  README et `DECISIONS.md` #11 en décrivent 30 — c'est 30 (vérifié).

### Q6 — La sauvegarde n'est pas outillée (observation)

`ARCHITECTURE.md:28-29` indique que la base « se sauvegarde par une copie de
fichier ». Avec `journal_mode = WAL` (`src/db/index.js:17`), une copie à chaud du
seul fichier `.sqlite` peut capturer un état incohérent : les transactions
récentes vivent dans le `-wal`. La commande sûre est `VACUUM INTO` ou
`sqlite3 .backup`. Aucun script ni tâche planifiée n'accompagne le volume Docker
`base-crm` — pour l'unique dépôt du fichier client de quatre boutiques, c'est le
risque opérationnel le plus concret de l'ensemble.

### Q7 — Journalisation minimale (observation)

`morgan('dev')` vers la sortie standard, sans identifiant de requête ni
persistance. Le journal d'audit des accès aux fiches clients est déjà listé comme
à faire dans `ARCHITECTURE.md:330` ; c'est une exigence RGPD dès que les fiches
contiennent des coordonnées nominatives, ce qui est le cas.

### Q8 — Recherche : les jokers SQL ne sont pas neutralisés (observation)

Les recherches construisent `%${saisie}%` sans échapper `%` ni `_`
(`src/routes/clients.js:75`, `src/routes/rappels.js:75`). Ce n'est pas une
injection — les valeurs restent des paramètres liés — mais une saisie contenant
`_` se comporte comme un joker et remonte des résultats inattendus.

---

## Ce qui est solide

Ces points sont relevés parce qu'ils sont inhabituels à ce stade d'un projet et
qu'il serait dommage de les perdre lors d'une reprise :

- **Cloisonnement centralisé et testé.** Trois fonctions dans
  `src/middleware/auth.js` portent toute la règle d'accès, et les tests couvrent
  les tentatives de contournement (`?boutique_id` forcé par un vendeur,
  modification hors boutique, création d'utilisateur par un non-admin).
- **Invariants tenus par la base.** Les deux index uniques partiels de la
  migration 002 garantissent « un seul rappel ouvert par paire et par type » et
  « un seul rappel annuel ouvert par client et par type » même en cas de double
  soumission. L'API vérifie en amont uniquement pour renvoyer un 409 lisible.
- **Transactions systématiques** sur les écritures composées : commande + paires
  + rappels en un bloc, client + rappels VIP en un bloc, avec validation de
  toutes les lignes avant la première écriture.
- **Visibilité des événements** traitée par un prédicat SQL unique réutilisé par
  la liste et par le calendrier, avec 404 plutôt que 403 sur un événement
  personnel — la nuance est juste et elle est testée.
- **Migrations versionnées**, atomiques, jamais rétro-modifiées, avec la
  reconstruction de table `rappel` faite selon la procédure standard SQLite.
- **Calculs de dates rigoureux** : ramener au dernier jour du mois, 29 février,
  report qui repart d'aujourd'hui et non d'une échéance dépassée — tout cela est
  couvert par des tests unitaires.
- **Documentation qui explique les arbitrages** plutôt que de paraphraser le
  code, y compris les limites assumées et la manière d'en sortir.

---

## Ordre de traitement suggéré

1. **B1** — une ligne (`=== 'true'`) : évite de la donnée fictive en production.
2. **S7** — une ligne de compose : évite des comptes à mot de passe connu.
3. **B5** — quelques lignes : débloque la saisie de commande sur le réseau de la
   boutique.
4. **B2** — pagination sur l'écran Clients : l'API est prête, seul le front
   manque.
5. **Q2** — workflow CI : verrouille les 61 tests existants.
6. **S1 / S2** — limitation des tentatives et durcissement du secret JWT, avant
   toute exposition hors réseau interne.
7. **B3, B4, S5, S6** — corrections courtes, à grouper dans une même passe.
8. **Q6** — script de sauvegarde `VACUUM INTO` et tâche planifiée.
