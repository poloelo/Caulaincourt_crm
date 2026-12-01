-- ---------------------------------------------------------------------------
-- Migration 005 — changement de mot de passe obligatoire, réception MTO datée
--
-- 1. `utilisateur.doit_changer_mdp` : tous les comptes créés par le seed
--    partagent le même mot de passe, et un compte créé ou réinitialisé par un
--    admin porte un mot de passe que l'admin connaît. Tant que le drapeau est
--    levé, l'API refuse toute requête métier : seul le changement de mot de
--    passe est possible. Sur une base existante, tous les comptes sont
--    concernés une fois : on ne peut pas savoir lesquels utilisent encore le
--    mot de passe initial.
--
-- 2. `paire.date_reception` : date à laquelle une paire MTO est arrivée en
--    boutique et a été remise au client. C'est elle, et non la date de
--    commande, qui lance le compte à rebours du premier entretien.
-- ---------------------------------------------------------------------------

ALTER TABLE utilisateur ADD COLUMN doit_changer_mdp INTEGER NOT NULL DEFAULT 0;
UPDATE utilisateur SET doit_changer_mdp = 1;

ALTER TABLE paire ADD COLUMN date_reception TEXT;
