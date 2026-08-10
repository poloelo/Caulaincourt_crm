import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { ajouterMois, aujourdhui } from '../utils/dates.js';

/**
 * Résolution du délai de relance.
 *
 * Le MVP n'a qu'une règle 'global' (cf. docs/DECISIONS.md #1) mais la
 * résolution est déjà hiérarchique : patine > collection > global. Le jour où
 * l'admin voudra « Boots = 4 mois », il suffira d'insérer une ligne.
 */
export function resoudreDelaiMois({ collection = null, typePatine = null } = {}) {
  const db = getDb();
  const regle = db.prepare(`
    SELECT delai_mois, scope_type, scope_valeur
      FROM regle_relance
     WHERE actif = 1
       AND (
            (scope_type = 'patine'     AND scope_valeur = ? COLLATE NOCASE)
         OR (scope_type = 'collection' AND scope_valeur = ? COLLATE NOCASE)
         OR  scope_type = 'global'
       )
     ORDER BY CASE scope_type WHEN 'patine' THEN 1 WHEN 'collection' THEN 2 ELSE 3 END
     LIMIT 1
  `).get(typePatine ?? '', collection ?? '');

  return regle?.delai_mois ?? config.delaiSoinMoisParDefaut;
}

/** Date d'échéance du prochain soin pour une paire, à partir d'une date de référence. */
export function calculerEcheanceSoin(paire, dateReference = paire.date_achat) {
  const delai = resoudreDelaiMois({
    collection: paire.collection,
    typePatine: paire.type_patine,
  });
  return { dateEcheance: ajouterMois(dateReference, delai), delaiMois: delai };
}

export function rappelSoinOuvert(paireId) {
  return getDb().prepare(`
    SELECT * FROM rappel
     WHERE paire_id = ? AND type = 'soin' AND statut = 'a_traiter'
  `).get(paireId) ?? null;
}

/**
 * Crée le rappel de soin d'une paire (date_achat + délai).
 * Idempotent : si un rappel « soin » est déjà ouvert sur la paire, on ne
 * crée rien et on renvoie l'existant — l'index unique partiel garantit
 * l'invariant même en cas de double soumission concurrente.
 */
export function genererRappelSoin(paire, { origine = 'auto', dateReference } = {}) {
  const existant = rappelSoinOuvert(paire.id);
  if (existant) return { rappel: existant, cree: false };

  const { dateEcheance, delaiMois } = calculerEcheanceSoin(paire, dateReference ?? paire.date_achat);
  const info = getDb().prepare(`
    INSERT INTO rappel (client_id, paire_id, type, date_echeance, statut,
                        boutique_assignee_id, origine, commentaire)
    VALUES (?, ?, 'soin', ?, 'a_traiter', ?, ?, ?)
  `).run(
    paire.client_id,
    paire.id,
    dateEcheance,
    paire.boutique_referente_id ?? paire.boutique_vente_id,
    origine,
    `Soin à ${delaiMois} mois — ${paire.modele_libelle}`,
  );

  return { rappel: getRappel(info.lastInsertRowid), cree: true };
}

/**
 * Enregistrement d'un soin : le rappel « soin » ouvert de la paire est clôturé.
 *
 * Décision produit (DECISIONS.md #2) : PAS de régénération automatique du
 * rappel suivant. La boutique recrée un rappel à la main si elle le souhaite
 * (POST /api/rappels), ce que l'UI propose juste après la saisie du soin.
 */
export function cloturerRappelApresSoin(soin, utilisateurId) {
  const ouvert = rappelSoinOuvert(soin.paire_id);
  if (!ouvert) return null;

  getDb().prepare(`
    UPDATE rappel
       SET statut = 'traite',
           cloture_le = ?,
           cloture_par = ?,
           commentaire = TRIM(IFNULL(commentaire, '') || ' — clôturé par le soin « ' || ? || ' » du ' || ?),
           updated_at = datetime('now')
     WHERE id = ?
  `).run(soin.date_realisee, utilisateurId ?? null, soin.type_soin, soin.date_realisee, ouvert.id);

  return getRappel(ouvert.id);
}

export function getRappel(id) {
  return getDb().prepare('SELECT * FROM rappel WHERE id = ?').get(id) ?? null;
}

/** Compteurs de la file d'attente, utilisés par les deux dashboards. */
export function statistiquesRappels({ boutiqueId = null } = {}) {
  const db = getDb();
  const today = aujourdhui();
  const filtre = boutiqueId ? 'AND boutique_assignee_id = ?' : '';
  const params = boutiqueId ? [boutiqueId] : [];

  const ligne = db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE statut = 'a_traiter')                        AS ouverts,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance < ?)  AS en_retard,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance = ?)  AS aujourdhui,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance <= ?) AS a_traiter_maintenant,
      COUNT(*) FILTER (WHERE statut = 'traite')                           AS traites,
      COUNT(*) FILTER (WHERE statut = 'ignore')                           AS ignores
    FROM rappel
    WHERE 1 = 1 ${filtre}
  `).get(today, today, today, ...params);

  return {
    ouverts: ligne.ouverts,
    en_retard: ligne.en_retard,
    aujourdhui: ligne.aujourdhui,
    a_traiter_maintenant: ligne.a_traiter_maintenant,
    a_venir: ligne.ouverts - ligne.a_traiter_maintenant,
    traites: ligne.traites,
    ignores: ligne.ignores,
  };
}
