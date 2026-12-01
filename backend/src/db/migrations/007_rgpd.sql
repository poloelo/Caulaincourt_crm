-- ---------------------------------------------------------------------------
-- Migration 007 — RGPD : consentement marketing et anonymisation
--
-- consentement_marketing : le client accepte d'être sollicité (invitations,
--   sorties de collection). Les relances de service (entretien d'une paire
--   achetée) relèvent de l'exécution du contrat, pas de ce consentement.
--   Les clients existants passent à 0 : un consentement ne se présume pas.
-- consentement_le        : date du recueil ou du retrait (preuve).
-- anonymise_le           : date d'anonymisation (droit à l'effacement), les
--   ventes restant comptées dans les statistiques.
-- ---------------------------------------------------------------------------

ALTER TABLE client ADD COLUMN consentement_marketing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE client ADD COLUMN consentement_le TEXT;
ALTER TABLE client ADD COLUMN anonymise_le TEXT;
