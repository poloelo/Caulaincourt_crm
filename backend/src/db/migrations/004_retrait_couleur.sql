-- ---------------------------------------------------------------------------
-- Migration 004 — retrait de « couleur », terminé
--
-- La décision #7 a remplacé la couleur par la forme. La migration 002 avait
-- conservé la colonne « pour ne pas détruire l'historique », mais le retrait
-- s'est arrêté là : plus aucune paire créée depuis ne peut porter de couleur
-- (l'API ne l'accepte plus), et pourtant les 13 valeurs de référence
-- continuaient d'être seedées et servies, et deux écrans continuaient de
-- l'afficher. Une donnée morte qui a l'air vivante finit par être « réparée »
-- par quelqu'un qui croit à un oubli, ce qui annulerait la décision #7.
--
-- La v1 du CRM permettait bien de saisir une couleur : les bases antérieures à
-- la migration 002 peuvent en contenir. On ne la perd donc pas, on la déplace
-- dans les notes de la paire — l'endroit où un vendeur ira la chercher — avant
-- de supprimer la colonne. Sur une base plus récente, l'UPDATE ne touche rien.
-- ---------------------------------------------------------------------------

UPDATE paire
   SET notes = TRIM(
         IFNULL(notes, '')
         || CASE WHEN IFNULL(TRIM(notes), '') = '' THEN '' ELSE ' · ' END
         || 'Couleur (archivée) : ' || TRIM(couleur)
       )
 WHERE couleur IS NOT NULL AND TRIM(couleur) <> '';

ALTER TABLE paire DROP COLUMN couleur;

-- `ref_valeur` porte un CHECK fermé sur ses axes : laisser 'couleur' parmi les
-- valeurs autorisées reviendrait à garder la porte ouverte à ce qu'on retire.
-- La table est petite et rien ne la référence, la reconstruction est sans
-- risque (procédure standard SQLite).
CREATE TABLE ref_valeur_v2 (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  axe    TEXT    NOT NULL CHECK (axe IN ('patine', 'matiere', 'type_soin')),
  valeur TEXT    NOT NULL,
  ordre  INTEGER NOT NULL DEFAULT 0,
  actif  INTEGER NOT NULL DEFAULT 1,
  UNIQUE (axe, valeur)
);

INSERT INTO ref_valeur_v2 (id, axe, valeur, ordre, actif)
SELECT id, axe, valeur, ordre, actif FROM ref_valeur WHERE axe <> 'couleur';

DROP TABLE ref_valeur;
ALTER TABLE ref_valeur_v2 RENAME TO ref_valeur;
