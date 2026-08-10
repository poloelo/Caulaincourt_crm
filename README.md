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

**Comptes créés par le seed** (mot de passe `caulaincourt`) :

| Email | Rôle | Portée |
| --- | --- | --- |
| `admin@caulaincourt.paris` | admin | les 4 boutiques |
| `vendeur1@caulaincourt.paris` | vendeur | Caulaincourt Montmartre |
| `vendeur2@caulaincourt.paris` | vendeur | Caulaincourt Marais |
| `vendeur3@caulaincourt.paris` | vendeur | Caulaincourt Saint-Germain |
| `vendeur4@caulaincourt.paris` | vendeur | Caulaincourt Lyon |

### Avec Docker

```bash
cp .env.example .env      # renseigner JWT_SECRET
docker compose up --build # front sur http://localhost:8080
```

Au premier démarrage sur une base vierge, l'API joue les migrations **et** le
seed du référentiel (160 modèles, 5 collections, 4 boutiques, comptes initiaux).
Passer `SEED_DEMO=true` dans `.env` pour ajouter en plus 8 clients fictifs avec
paires, soins et rappels — pratique pour une démo, à laisser à `false` en usage
réel.

> Les images Docker n'ont pas pu être construites dans l'environnement de
> développement utilisé (pas de daemon Docker) ; les fichiers `Dockerfile` /
> `docker-compose.yml` sont fournis mais le build reste à valider chez vous.

---

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` (backend) | API en rechargement automatique |
| `npm run migrate` | Applique les migrations SQL en attente |
| `npm run seed` | Migrations + référentiel + comptes (+ démo) — idempotent |
| `npm run db:reset` | **Supprime** la base et rejoue tout |
| `npm test` | Tests unitaires + tests d'API (21 tests) |
| `npm run build` (frontend) | Build de production dans `dist/` |

---

## Ce que fait le CRM

1. **Clients** — CRUD, recherche par nom, prénom, email ou téléphone (les
   séparateurs du numéro sont ignorés : `0612345678` retrouve `06 12 34 56 78`).
2. **Paires** — ajout d'une paire à un client : modèle choisi dans le catalogue
   (160 références importées du site), couleur, patine, matière, pointure, prix,
   date d'achat, référence Shopify.
3. **Soins** — enregistrement d'un soin réalisé sur une paire, avec historique.
4. **Rappels automatiques** — à l'ajout d'une paire, un rappel de soin est créé
   à `date_achat + délai` (délai global configurable par l'admin, 3 mois par
   défaut). Enregistrer un soin clôture le rappel ouvert de la paire.
5. **Dashboard boutique** — file des rappels de la boutique, triée par échéance,
   avec retards en évidence.
6. **Dashboard admin** — mêmes indicateurs, consolidés et filtrables par
   boutique, plus un comparatif des 4 points de vente.
7. **Traitement des rappels** — traité / reporté (+7, +15, +30, +90 j ou date
   libre) / ignoré, et réouverture possible.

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
    routes/        auth, clients, paires, soins, rappels, référentiel, admin, dashboard
    services/      règles de relance et cycle de vie des rappels
    utils/         dates, CSV, validation, erreurs HTTP
  tests/           tests unitaires + tests d'API sur base jetable
frontend/
  src/
    api/           client HTTP + gestion du jeton
    auth/          contexte d'authentification
    components/    UI partagée, formulaires paire et soin
    lib/           formatage, référentiel produit chargé une fois
    pages/         connexion, dashboard, rappels, clients, fiche client, paramètres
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
