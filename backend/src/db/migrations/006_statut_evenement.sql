-- ---------------------------------------------------------------------------
-- Migration 006 — cycle de vie des événements
--
-- Un rendez-vous honoré, annulé ou oublié restaient trois lignes identiques
-- une fois la date passée, et le seul moyen de solder un RDV était de le
-- supprimer, ce qui effaçait la trace. Statut minimal :
--   prevu  : à venir, ou passé sans avoir été soldé ;
--   honore : le rendez-vous a eu lieu ;
--   annule : il n'aura pas lieu (conservé pour l'historique).
-- Les événements existants passent en « prevu » : rien ne dit ce qu'il est
-- advenu des anciens, c'est à l'équipe de les solder.
-- ---------------------------------------------------------------------------

ALTER TABLE evenement ADD COLUMN statut TEXT NOT NULL DEFAULT 'prevu'
  CHECK (statut IN ('prevu', 'honore', 'annule'));
