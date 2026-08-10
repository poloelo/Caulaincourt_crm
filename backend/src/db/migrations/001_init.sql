-- ---------------------------------------------------------------------------
-- Migration 001 — schéma initial du CRM Caulaincourt
--
-- Conventions :
--   * les dates "métier" (achat, soin, échéance) sont stockées en TEXT ISO
--     'YYYY-MM-DD' : on ne raisonne jamais en heure sur ces objets.
--   * les horodatages techniques (created_at/updated_at) sont en TEXT ISO
--     complet UTC, produits par datetime('now').
--   * les libellés d'énumération sont en français et contraints par CHECK.
-- ---------------------------------------------------------------------------

-- Boutiques ------------------------------------------------------------------
CREATE TABLE boutique (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nom         TEXT    NOT NULL UNIQUE,
  adresse     TEXT,
  ville       TEXT,
  actif       INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Utilisateurs ---------------------------------------------------------------
-- boutique_id est NULL pour un admin global, obligatoire pour un vendeur
-- (contrainte applicative + CHECK ci-dessous).
CREATE TABLE utilisateur (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nom               TEXT    NOT NULL,
  email             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  mot_de_passe_hash TEXT    NOT NULL,
  role              TEXT    NOT NULL CHECK (role IN ('admin', 'vendeur')),
  boutique_id       INTEGER REFERENCES boutique(id) ON DELETE RESTRICT,
  actif             INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (role = 'admin' OR boutique_id IS NOT NULL)
);
CREATE INDEX idx_utilisateur_boutique ON utilisateur(boutique_id);

-- Référentiel produit --------------------------------------------------------
-- `collection` = famille de produit du site (Dressed Shoes, Boots, ...).
-- La taxonomie du catalogue JSON (types / lasts / constructions) est stockée
-- dans une table générique plutôt qu'en trois tables jumelles : ce sont des
-- listes de valeurs par collection, sans attribut propre.
CREATE TABLE collection (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nom    TEXT NOT NULL UNIQUE,
  slug   TEXT NOT NULL UNIQUE,
  url    TEXT,
  ordre  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE collection_taxonomie (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  collection_id INTEGER NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
  axe           TEXT    NOT NULL CHECK (axe IN ('type', 'forme', 'construction')),
  valeur        TEXT    NOT NULL,
  UNIQUE (collection_id, axe, valeur)
);
CREATE INDEX idx_taxonomie_collection ON collection_taxonomie(collection_id, axe);

-- Modèles importés du CSV. Le prix du site peut être une fourchette
-- ("595 € – 640 €") : on stocke min/max, égaux si prix unique.
CREATE TABLE modele (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  nom                   TEXT    NOT NULL,
  collection_id         INTEGER NOT NULL REFERENCES collection(id) ON DELETE RESTRICT,
  prix_indicatif_min    REAL,
  prix_indicatif_max    REAL,
  nb_variantes_patine   INTEGER NOT NULL DEFAULT 0,
  statut                TEXT,
  actif                 INTEGER NOT NULL DEFAULT 1,
  created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (collection_id, nom)
);
CREATE INDEX idx_modele_nom ON modele(nom COLLATE NOCASE);

-- Référentiels ouverts (proposés à la saisie, mais valeur libre autorisée
-- côté paire/soin : cf. docs/DECISIONS.md #3).
CREATE TABLE ref_valeur (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  axe    TEXT    NOT NULL CHECK (axe IN ('patine', 'matiere', 'type_soin', 'couleur')),
  valeur TEXT    NOT NULL,
  ordre  INTEGER NOT NULL DEFAULT 0,
  actif  INTEGER NOT NULL DEFAULT 1,
  UNIQUE (axe, valeur)
);

-- Clients --------------------------------------------------------------------
CREATE TABLE client (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  nom                   TEXT    NOT NULL,
  prenom                TEXT,
  email                 TEXT COLLATE NOCASE,
  telephone             TEXT,
  boutique_referente_id INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  notes                 TEXT,
  created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_client_boutique ON client(boutique_referente_id);
CREATE INDEX idx_client_nom      ON client(nom COLLATE NOCASE, prenom COLLATE NOCASE);
CREATE INDEX idx_client_email    ON client(email);
CREATE INDEX idx_client_tel      ON client(telephone);

-- Paires (= produit vendu à un client) ---------------------------------------
-- modele_id référence le catalogue ; modele_libelle conserve le libellé au
-- moment de la vente (une paire vendue reste lisible si le modèle est retiré
-- du catalogue) et permet la saisie d'un modèle hors référentiel.
CREATE TABLE paire (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id          INTEGER NOT NULL REFERENCES client(id) ON DELETE CASCADE,
  boutique_vente_id  INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  modele_id          INTEGER REFERENCES modele(id) ON DELETE SET NULL,
  modele_libelle     TEXT    NOT NULL,
  collection         TEXT,
  couleur            TEXT,
  type_patine        TEXT,
  matiere            TEXT,
  pointure           TEXT,
  prix               REAL,
  date_achat         TEXT    NOT NULL,
  reference_shopify  TEXT,
  notes              TEXT,
  created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_paire_client   ON paire(client_id);
CREATE INDEX idx_paire_boutique ON paire(boutique_vente_id);
CREATE INDEX idx_paire_shopify  ON paire(reference_shopify);

-- Soins ----------------------------------------------------------------------
CREATE TABLE soin (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  paire_id       INTEGER NOT NULL REFERENCES paire(id) ON DELETE CASCADE,
  type_soin      TEXT    NOT NULL,
  date_realisee  TEXT    NOT NULL,
  boutique_id    INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  utilisateur_id INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  notes          TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_soin_paire ON soin(paire_id, date_realisee DESC);

-- Règles de relance ----------------------------------------------------------
-- MVP : une seule règle active, de portée 'global' (cf. DECISIONS.md #1).
-- Le scope est modélisé dès maintenant pour pouvoir ajouter plus tard des
-- règles par collection ou par type de patine sans migration structurelle :
-- la résolution prend la règle la plus spécifique qui matche.
CREATE TABLE regle_relance (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_type   TEXT    NOT NULL CHECK (scope_type IN ('global', 'collection', 'patine')),
  scope_valeur TEXT,
  delai_mois   INTEGER NOT NULL CHECK (delai_mois > 0),
  actif        INTEGER NOT NULL DEFAULT 1,
  updated_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK ((scope_type = 'global' AND scope_valeur IS NULL)
      OR (scope_type <> 'global' AND scope_valeur IS NOT NULL))
);
CREATE UNIQUE INDEX idx_regle_scope
  ON regle_relance(scope_type, IFNULL(scope_valeur, ''));

-- Rappels / todos ------------------------------------------------------------
-- statut : à traiter / traité / ignoré. Le « report » n'est pas un statut :
-- il décale date_echeance et incrémente nb_reports, le rappel restant ouvert.
CREATE TABLE rappel (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id           INTEGER NOT NULL REFERENCES client(id) ON DELETE CASCADE,
  paire_id            INTEGER REFERENCES paire(id) ON DELETE CASCADE,
  type                TEXT    NOT NULL CHECK (type IN ('soin', 'renouvellement', 'autre')),
  date_echeance       TEXT    NOT NULL,
  statut              TEXT    NOT NULL DEFAULT 'a_traiter'
                              CHECK (statut IN ('a_traiter', 'traite', 'ignore')),
  boutique_assignee_id INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  assigne_a           INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  origine             TEXT    NOT NULL DEFAULT 'auto' CHECK (origine IN ('auto', 'manuel')),
  commentaire         TEXT,
  nb_reports          INTEGER NOT NULL DEFAULT 0,
  cloture_le          TEXT,
  cloture_par         INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_rappel_file     ON rappel(statut, date_echeance);
CREATE INDEX idx_rappel_boutique ON rappel(boutique_assignee_id, statut, date_echeance);
CREATE INDEX idx_rappel_client   ON rappel(client_id);
CREATE INDEX idx_rappel_paire    ON rappel(paire_id);

-- Garde-fou d'idempotence : une paire ne peut pas avoir deux rappels « soin »
-- ouverts en même temps (rejeu du seed, double soumission de formulaire...).
CREATE UNIQUE INDEX idx_rappel_soin_unique_ouvert
  ON rappel(paire_id)
  WHERE type = 'soin' AND statut = 'a_traiter' AND paire_id IS NOT NULL;
