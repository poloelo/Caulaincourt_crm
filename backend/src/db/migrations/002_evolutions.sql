-- ---------------------------------------------------------------------------
-- Migration 002 — lot d'évolutions
--
--   * client   : anniversaire, statut VIP
--   * commande : regroupement de plusieurs paires achetées ensemble
--   * paire    : forme (last), MTO, rattachement à une commande
--   * rappel   : nouveaux types (fournisseur, VIP annuels, libre) + récurrence
--   * relance  : règles distinctes par domaine (soin / fournisseur)
--   * nouveaux objets : paramètres, événements/RDV, stock d'atelier, notes
--
-- La migration 001 n'est pas modifiée. La table `rappel` est reconstruite
-- (procédure standard SQLite) car son CHECK sur `type` ne peut pas être élargi
-- par ALTER TABLE ; aucune autre table ne la référence, la reconstruction est
-- donc sans effet de bord.
-- ---------------------------------------------------------------------------

-- --- Client -----------------------------------------------------------------

ALTER TABLE client ADD COLUMN date_anniversaire TEXT;
ALTER TABLE client ADD COLUMN vip INTEGER NOT NULL DEFAULT 0;

-- Index partiel : les VIP sont une petite minorité, on n'indexe qu'eux.
CREATE INDEX idx_client_vip ON client(vip) WHERE vip = 1;

-- --- Commandes --------------------------------------------------------------
-- Une commande regroupe les paires achetées ensemble par un client. Elle porte
-- ce qui est commun au bon de commande (date, boutique, référence Shopify) ;
-- la paire reste l'unité suivie dans le temps (soins, rappels).

CREATE TABLE commande (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id         INTEGER NOT NULL REFERENCES client(id) ON DELETE CASCADE,
  boutique_vente_id INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  date_achat        TEXT    NOT NULL,
  reference_shopify TEXT,
  notes             TEXT,
  cree_par          INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_commande_client  ON commande(client_id, date_achat DESC);
CREATE INDEX idx_commande_shopify ON commande(reference_shopify);

-- commande_id est nullable : les paires saisies avant cette migration n'ont pas
-- de commande, et l'ajout d'une paire isolée reste possible.
ALTER TABLE paire ADD COLUMN commande_id INTEGER REFERENCES commande(id) ON DELETE SET NULL;
CREATE INDEX idx_paire_commande ON paire(commande_id);

-- --- Paire : forme et MTO ---------------------------------------------------
-- `forme` reprend l'axe « lasts » de collection_taxonomie, déjà seedé depuis le
-- catalogue JSON (cf. « Évolutions prévues » de ARCHITECTURE.md).
-- La colonne `couleur` est conservée : elle n'est plus saisie mais les paires
-- existantes la portent, et la supprimer détruirait cette donnée.

ALTER TABLE paire ADD COLUMN forme TEXT;
ALTER TABLE paire ADD COLUMN mto INTEGER NOT NULL DEFAULT 0;

-- --- Règles de relance par domaine ------------------------------------------
-- Le délai fournisseur (MTO) se règle indépendamment du délai de soin.

ALTER TABLE regle_relance ADD COLUMN domaine TEXT NOT NULL DEFAULT 'soin';

DROP INDEX idx_regle_scope;
CREATE UNIQUE INDEX idx_regle_scope
  ON regle_relance(domaine, scope_type, IFNULL(scope_valeur, ''));

INSERT INTO regle_relance (domaine, scope_type, scope_valeur, delai_mois)
VALUES ('fournisseur', 'global', NULL, 3);

-- --- Paramètres généraux ----------------------------------------------------
-- Clé/valeur pour les réglages qui ne méritent pas une table : dates des
-- relances de collection, etc. Les valeurs sont du texte, interprétées par le
-- code qui les lit.

CREATE TABLE parametre (
  cle        TEXT PRIMARY KEY,
  valeur     TEXT NOT NULL,
  libelle    TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO parametre (cle, valeur, libelle) VALUES
  ('collection_hiver_jour', '09-01', 'Date (MM-JJ) de la relance collection hiver des clients VIP'),
  ('collection_ete_jour',   '03-01', 'Date (MM-JJ) de la relance collection été des clients VIP');

-- --- Événements / RDV -------------------------------------------------------

CREATE TABLE evenement (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  titre       TEXT    NOT NULL,
  date        TEXT    NOT NULL,
  heure       TEXT,
  note        TEXT,
  boutique_id INTEGER NOT NULL REFERENCES boutique(id) ON DELETE CASCADE,
  client_id   INTEGER REFERENCES client(id) ON DELETE SET NULL,
  cree_par    INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_evenement_agenda ON evenement(boutique_id, date);
CREATE INDEX idx_evenement_date   ON evenement(date);

-- --- Stock d'atelier --------------------------------------------------------
-- Consommables (teintures, crèmes, cirages, accessoires) — sans mouvements
-- détaillés au MVP : une quantité éditable et un seuil d'alerte facultatif.

CREATE TABLE stock_article (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nom            TEXT    NOT NULL,
  categorie      TEXT    NOT NULL CHECK (categorie IN ('teinture', 'creme', 'cirage', 'accessoire')),
  quantite       INTEGER NOT NULL DEFAULT 0 CHECK (quantite >= 0),
  unite          TEXT,
  seuil_alerte   INTEGER CHECK (seuil_alerte IS NULL OR seuil_alerte >= 0),
  boutique_id    INTEGER NOT NULL REFERENCES boutique(id) ON DELETE CASCADE,
  note           TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (boutique_id, nom)
);
CREATE INDEX idx_stock_boutique ON stock_article(boutique_id, categorie);

-- --- Notes libres par boutique ----------------------------------------------
-- Une seule note par boutique (bloc-notes d'organisation interne).

CREATE TABLE note_boutique (
  boutique_id INTEGER PRIMARY KEY REFERENCES boutique(id) ON DELETE CASCADE,
  contenu     TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_par INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL
);

-- --- Reconstruction de `rappel` ---------------------------------------------
-- Nouveaux types :
--   fournisseur       — suivi d'une commande MTO auprès du fournisseur
--   anniversaire      — VIP, annuel
--   collection_hiver  — VIP, annuel
--   collection_ete    — VIP, annuel
--   libre             — rappel personnalisé saisi par l'équipe (avec libelle)
-- Nouvelles colonnes :
--   libelle    — intitulé libre, obligatoire côté API pour le type « libre »
--   recurrence — 'aucune' | 'annuelle' ; les rappels annuels sont régénérés
--                pour l'année suivante au moment de leur clôture.

CREATE TABLE rappel_v2 (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id            INTEGER NOT NULL REFERENCES client(id) ON DELETE CASCADE,
  paire_id             INTEGER REFERENCES paire(id) ON DELETE CASCADE,
  type                 TEXT    NOT NULL CHECK (type IN (
                                 'soin', 'renouvellement', 'fournisseur',
                                 'anniversaire', 'collection_hiver', 'collection_ete',
                                 'libre', 'autre')),
  libelle              TEXT,
  date_echeance        TEXT    NOT NULL,
  statut               TEXT    NOT NULL DEFAULT 'a_traiter'
                               CHECK (statut IN ('a_traiter', 'traite', 'ignore')),
  recurrence           TEXT    NOT NULL DEFAULT 'aucune'
                               CHECK (recurrence IN ('aucune', 'annuelle')),
  boutique_assignee_id INTEGER NOT NULL REFERENCES boutique(id) ON DELETE RESTRICT,
  assigne_a            INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  origine              TEXT    NOT NULL DEFAULT 'auto' CHECK (origine IN ('auto', 'manuel')),
  commentaire          TEXT,
  nb_reports           INTEGER NOT NULL DEFAULT 0,
  cloture_le           TEXT,
  cloture_par          INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
  created_at           TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT    NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO rappel_v2 (
  id, client_id, paire_id, type, libelle, date_echeance, statut, recurrence,
  boutique_assignee_id, assigne_a, origine, commentaire, nb_reports,
  cloture_le, cloture_par, created_at, updated_at
)
SELECT
  id, client_id, paire_id, type, NULL, date_echeance, statut, 'aucune',
  boutique_assignee_id, assigne_a, origine, commentaire, nb_reports,
  cloture_le, cloture_par, created_at, updated_at
FROM rappel;

DROP TABLE rappel;
ALTER TABLE rappel_v2 RENAME TO rappel;

CREATE INDEX idx_rappel_file     ON rappel(statut, date_echeance);
CREATE INDEX idx_rappel_boutique ON rappel(boutique_assignee_id, statut, date_echeance);
CREATE INDEX idx_rappel_client   ON rappel(client_id);
CREATE INDEX idx_rappel_paire    ON rappel(paire_id);

-- Un seul rappel ouvert « attaché à une paire » par paire et par type : vaut
-- pour le soin (invariant de la 001) comme pour le suivi fournisseur.
CREATE UNIQUE INDEX idx_rappel_paire_unique_ouvert
  ON rappel(paire_id, type)
  WHERE statut = 'a_traiter' AND paire_id IS NOT NULL AND type IN ('soin', 'fournisseur');

-- Un seul rappel annuel ouvert par client et par type : basculer un client
-- VIP → non VIP → VIP ne doit pas empiler les rappels d'anniversaire.
CREATE UNIQUE INDEX idx_rappel_annuel_unique_ouvert
  ON rappel(client_id, type)
  WHERE statut = 'a_traiter'
    AND type IN ('anniversaire', 'collection_hiver', 'collection_ete');
