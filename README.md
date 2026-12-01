# Caulaincourt — Mini CRM boutique

CRM local pour le suivi client de la marque Caulaincourt (chaussures, patines,
soins du cuir). Il **complète Shopify** sans le remplacer : les paiements, les
stocks et les avoirs restent sur Shopify ; le CRM porte la relation client dans
la durée — qui a acheté quoi, quelle patine, quel soin, et **quand relancer**.

Chaque boutique gère ses clients et sa file de rappels ; un administrateur
dispose d'une vue consolidée sur les 4 boutiques.

---

## Démarrage rapide

### En local (développement)

```bash
# 1. API
cd backend
npm install
npm run seed          # migrations + référentiel produit + comptes de démo
npm run dev           # http://localhost:4000

# 2. Front (autre terminal)
cd frontend
npm install
npm run dev           # http://localhost:5173
```

Le serveur Vite proxifie `/api` vers `http://localhost:4000` : il n'y a aucune
URL d'API à configurer côté client.

**Comptes créés par le seed** (mot de passe initial `SEED_PASSWORD`, par défaut
`caulaincourt`) — chaque compte doit **choisir un mot de passe personnel à sa
première connexion** ; l'API refuse toute autre action d'ici là :

| Email | Rôle | Portée |
| --- | --- | --- |
| `admin@caulaincourt.paris` | admin | les 4 boutiques |
| `vendeur1@caulaincourt.paris` | vendeur | Caulaincourt Montmartre |
| `vendeur2@caulaincourt.paris` | vendeur | Caulaincourt Marais |
| `vendeur3@caulaincourt.paris` | vendeur | Caulaincourt Saint-Germain |
| `vendeur4@caulaincourt.paris` | vendeur | Caulaincourt Lyon |

Un compte créé ou dont le mot de passe est réinitialisé par un admin (écran
Paramètres) repasse par la même étape. Politique : 10 caractères minimum, au
moins une lettre et un chiffre. Après 5 échecs de connexion sur un même compte
(30 depuis une même IP), les tentatives sont refusées pendant 15 minutes.

### Avec Docker

```bash
cp .env.example .env      # renseigner JWT_SECRET (openssl rand -hex 32) et CRM_DOMAINE
docker compose up -d --build
```

Le CRM est alors servi en **HTTPS** sur `https://<CRM_DOMAINE>` (le port 80
redirige vers 443). Trois conteneurs : `caddy` (HTTPS) → `web` (nginx, front +
relais `/api`) → `api` (Node + SQLite).

Au premier démarrage sur une base vierge, l'API joue les migrations **et** le
seed du référentiel (160 modèles, 5 collections, 4 boutiques, comptes initiaux).

`SEED_DEMO=true` — et uniquement cette valeur explicite — ajoute un jeu de
démonstration représentatif : 30
clients aux noms plausibles répartis inégalement sur les 4 boutiques, 8 VIP avec
anniversaires étalés sur l'année, des commandes de 1 à 3 paires dans les 5
collections dont 4 en MTO, des rappels à tous les stades (en retard, du jour, à
venir, traités, reportés), des événements sur les trois niveaux de visibilité,
du stock avec quelques références sous seuil et une note d'organisation par
boutique. Pratique pour une démo ; le défaut est **désactivé**, et il doit le
rester en usage réel — les noms sont plausibles, et deviennent indiscernables
des vrais clients une fois la saisie commencée.

Le seed est idempotent : `npm run seed` peut être rejoué sans rien dupliquer.

> **Le seed est additif : il n'écrit que des `INSERT`, jamais de `DELETE`.** Sur
> une base déjà seedée avec la démo activée, repasser `SEED_DEMO` à `false` et
> rejouer le seed n'enlève pas les clients fictifs déjà créés — le seed vous le
> signale et vous renvoie vers `npm run demo:purge`, qui les retire (avec leurs
> commandes, paires, soins et rappels) sans toucher aux vraies données. Si la
> base ne contient encore rien de réel, `npm run db:reset` est plus direct.

Build et démarrage validés le 1er décembre 2026 (Docker 29) : images construites,
redirection HTTP → HTTPS, en-têtes de sécurité, sauvegarde au démarrage,
limitation des connexions à travers les deux proxys, fuseau Europe/Paris.

### HTTPS

`CRM_DOMAINE` choisit le certificat :

- **Domaine public** (`crm.caulaincourt.paris`, enregistrement DNS pointant vers
  le serveur, ports 80 et 443 ouverts) : certificat Let's Encrypt obtenu et
  renouvelé automatiquement par Caddy. C'est la configuration recommandée pour
  4 boutiques sur plusieurs sites.
- **Réseau local** (`localhost`, une IP comme `192.168.1.10`, ou un nom en
  `.local`) : Caddy émet le certificat avec sa propre autorité. Pour éviter
  l'avertissement du navigateur, installer une fois son certificat racine sur
  chaque poste :

  ```bash
  docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-racine.crt
  ```

  puis l'importer comme autorité de confiance (macOS : Trousseau d'accès ;
  Windows : « Autorités de certification racines de confiance »).

Le volume `caddy-data` contient les certificats : ne pas le supprimer.

### Sauvegardes

L'API sauvegarde la base **chaque jour à `SAUVEGARDE_HEURE`** (03:00 par
défaut), et au démarrage si la sauvegarde du jour manque, dans le volume
`sauvegardes-crm` : un fichier `caulaincourt-AAAA-MM-JJ.sqlite` par jour,
conservé `SAUVEGARDE_RETENTION_JOURS` jours (30). La copie passe par l'API de
sauvegarde de SQLite : elle est cohérente même pendant l'activité.

Ces sauvegardes sont sur le même disque que la base. **Copiez-les ailleurs**
régulièrement (disque externe, stockage distant) :

```bash
docker compose cp api:/app/sauvegardes ./sauvegardes
```

Sauvegarde immédiate : `docker compose exec api npm run sauvegarde`
(hors Docker : `npm run sauvegarde`, dans `backend/data/sauvegardes`).

**Restaurer** une sauvegarde :

```bash
docker compose stop api
docker compose cp ./sauvegardes/caulaincourt-2026-12-01.sqlite api:/app/base/restauration.sqlite
docker compose run --rm --no-deps api npm run restauration -- /app/base/restauration.sqlite
docker compose start api
```

Le script vérifie l'intégrité du fichier et qu'il s'agit bien d'une base du
CRM, met la base courante de côté (`caulaincourt.sqlite.avant-restauration`) et
supprime l'ancien journal WAL, qui corromprait la base restaurée s'il restait
en place. Hors Docker : arrêter l'API, puis
`npm run restauration -- chemin/de/la/sauvegarde.sqlite`.

---

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` (backend) | API en rechargement automatique |
| `npm run migrate` | Applique les migrations SQL en attente |
| `npm run seed` | Migrations + référentiel + comptes (+ démo) — idempotent |
| `npm run db:reset` | **Supprime** la base et rejoue tout |
| `npm run rappels:resync` | Diagnostique les rappels désynchronisés (`-- --appliquer` pour réparer) |
| `npm run demo:purge` | Retire le jeu de démonstration d'une base en service (`-- --appliquer`) |
| `npm run sauvegarde` | Sauvegarde immédiate de la base (rotation comprise) |
| `npm run restauration -- <fichier>` | Restaure une sauvegarde (API arrêtée) |
| `npm test` | Tests unitaires + tests d'API (93 tests) |
| `npm run build` (frontend) | Build de production dans `dist/` |
| `npm test` (e2e) | Parcours clés dans un vrai navigateur (Playwright) — voir ci-dessous |

### Tests de bout en bout

`e2e/` rejoue dans Chromium les parcours clés : première connexion et
changement de mot de passe, saisie d'une commande avec une paire MTO,
« Paire reçue », traitement d'un rappel, export RGPD. Playwright lance lui-même
l'API (sur une base jetable avec le jeu de démo) et le front.

```bash
cd e2e
npm install
npx playwright install chromium   # une fois, si aucun Chromium n'est installé
npm test
```

---

## Ce que fait le CRM

1. **Clients** — CRUD, date d'anniversaire, statut **VIP** (⭐), recherche par
   nom, prénom, email ou téléphone (les séparateurs du numéro sont ignorés :
   `0612345678` retrouve `06 12 34 56 78`), et filtres VIP / modèle acheté /
   forme.
2. **Commandes** — une commande regroupe plusieurs paires partageant client,
   date d'achat et référence Shopify. Chaque paire porte son modèle (catalogue
   de 160 références), sa **forme**, sa patine, sa matière, sa pointure, son
   prix, et une case **MTO** (fabrication sur commande).
3. **Soins** — enregistrement d'un soin réalisé sur une paire, avec historique.
4. **Rappels automatiques**
   - paire en stock → rappel **soin** à `date_achat + délai soin` ;
   - paire **MTO** → rappel **fournisseur** à `date_achat + délai fournisseur`,
     et pas de rappel de soin tant que la paire n'est pas livrée ;
   - client **VIP** → trois relances **annuelles** : anniversaire, collection
     hiver, collection été. Reconduites automatiquement à leur clôture.
   - Enregistrer un soin clôture le rappel de soin ouvert de la paire.
5. **Rappels manuels** — création d'un rappel personnalisé avec son propre
   intitulé, son échéance et sa note, rattaché à un client et éventuellement à
   une paire.
6. **Dashboard** — to-do **« relances du jour »** actionnable sur place
   (traiter / +7 j / ignorer), **calendrier mensuel** mêlant rappels et
   événements, indicateurs, et **bloc-notes** par boutique.
   Côté admin : mêmes éléments consolidés, filtrables par boutique, plus un
   comparatif des 4 points de vente.
7. **Traitement des rappels** — traité / reporté (+7, +15, +30, +90 j ou date
   libre) / ignoré, et réouverture possible.
8. **Événements / RDV** — agenda (titre, date, heure, note) avec trois niveaux
   de visibilité : **perso** (l'auteur seul, admin compris), **boutique**
   (l'équipe du point de vente + les admins) et **globale** (toutes les
   boutiques). Le calendrier du dashboard applique le même filtre.
9. **Commandes** — écran transverse : recherche par client, référence Shopify
   ou modèle, période, et filtre des paires MTO pas encore reçues.
10. **RGPD** — consentement aux sollicitations (daté), export JSON de toutes les
   données d'un client, anonymisation par un admin (identité, coordonnées,
   notes et rappels effacés ; ventes conservées pour les statistiques).
11. **Stock d'atelier** — teintures, crèmes, cirages et accessoires, avec
   quantité ajustable en un clic et alerte visuelle sous le seuil.

### Hors périmètre (assumé)

Synchronisation Shopify (l'import reste manuel via le champ
`reference_shopify`), envoi automatique d'email ou de SMS au client, gestion des
stocks et des paiements. L'architecture laisse la place à ces ajouts : voir
`docs/ARCHITECTURE.md`.

---

## Structure

```
backend/
  data/            CSV modèles + catalogue JSON (sources du seed)
  src/
    db/            connexion, migrations SQL, seed, reset
    middleware/    authentification JWT, cloisonnement boutique, erreurs
    routes/        auth, clients, commandes, paires, soins, rappels, événements,
                   stock, notes, référentiel, admin, dashboard
    services/      règles de relance, cycle de vie des rappels, paramètres
    utils/         dates, CSV, validation, erreurs HTTP
  tests/           tests unitaires + tests d'API sur base jetable
frontend/
  src/
    api/           client HTTP + gestion du jeton
    auth/          contexte d'authentification
    components/    UI partagée, calendrier, notes, formulaires client / commande /
                   soin / rappel
    lib/           formatage, référentiel produit chargé une fois
    pages/         connexion, dashboard, rappels, clients, fiche client,
                   événements, stock, paramètres
docs/
  ARCHITECTURE.md  choix techniques et modèle de données
  DECISIONS.md     décisions produit et leurs conséquences
```

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — modèle de données, choix
  techniques, sécurité, évolutions prévues.
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — les 4 arbitrages produit qui
  structurent le MVP, ce qu'ils impliquent et comment revenir dessus.
