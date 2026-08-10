-- ---------------------------------------------------------------------------
-- Migration 003 — niveaux de visibilité des événements / RDV
--
-- Trois niveaux :
--   perso    — visible du seul créateur (y compris masqué aux admins)
--   boutique — visible de toute l'équipe de la boutique, plus l'admin
--   globale  — visible de tous, quelle que soit la boutique
--
-- Les événements créés avant cette migration étaient de fait des événements
-- d'équipe : ils basculent en 'boutique', ce que produit le DEFAULT.
-- ---------------------------------------------------------------------------

ALTER TABLE evenement ADD COLUMN visibilite TEXT NOT NULL DEFAULT 'boutique'
  CHECK (visibilite IN ('perso', 'boutique', 'globale'));

-- La lecture filtre systématiquement sur (visibilite, créateur, boutique) :
-- deux index couvrent les deux branches coûteuses du prédicat.
CREATE INDEX idx_evenement_visibilite ON evenement(visibilite, date);
CREATE INDEX idx_evenement_createur   ON evenement(cree_par, date);
