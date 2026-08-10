import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler } from '../utils/erreurs.js';
import { boutiqueDePortee, estAdmin } from '../middleware/auth.js';
import { statistiquesRappels } from '../services/rappels.js';
import { aujourdhui, ajouterMois } from '../utils/dates.js';

const router = Router();

/**
 * GET /api/dashboard
 * Un seul appel alimente les deux écrans : le dashboard boutique est le même
 * que le dashboard admin restreint à une boutique. `par_boutique` n'est
 * renseigné que pour un admin — c'est ce qui donne la vue consolidée.
 */
router.get('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const boutiqueId = boutiqueDePortee(req);
  const today = aujourdhui();
  const debutPeriode = ajouterMois(today, -12);

  const filtre = (colonne) => (boutiqueId !== null ? `WHERE ${colonne} = @boutique_id` : '');
  const params = boutiqueId !== null ? { boutique_id: boutiqueId } : {};

  const volumes = {
    clients: db.prepare(`SELECT COUNT(*) AS n FROM client ${filtre('boutique_referente_id')}`).get(params).n,
    paires: db.prepare(`SELECT COUNT(*) AS n FROM paire ${filtre('boutique_vente_id')}`).get(params).n,
    soins: db.prepare(`SELECT COUNT(*) AS n FROM soin ${filtre('boutique_id')}`).get(params).n,
  };

  const rappelsUrgents = db.prepare(`
    SELECT r.id, r.date_echeance, r.type, r.nb_reports,
           c.id AS client_id, c.nom AS client_nom, c.prenom AS client_prenom,
           c.telephone AS client_telephone,
           p.modele_libelle, b.nom AS boutique_assignee_nom
      FROM rappel r
      JOIN client c   ON c.id = r.client_id
      JOIN boutique b ON b.id = r.boutique_assignee_id
      LEFT JOIN paire p ON p.id = r.paire_id
     WHERE r.statut = 'a_traiter'
       ${boutiqueId !== null ? 'AND r.boutique_assignee_id = @boutique_id' : ''}
     ORDER BY r.date_echeance ASC, r.id ASC
     LIMIT 10
  `).all(params);

  const ventesParMois = db.prepare(`
    SELECT substr(p.date_achat, 1, 7) AS mois, COUNT(*) AS nb, IFNULL(SUM(p.prix), 0) AS ca
      FROM paire p
     WHERE p.date_achat >= @debut
       ${boutiqueId !== null ? 'AND p.boutique_vente_id = @boutique_id' : ''}
     GROUP BY mois ORDER BY mois
  `).all({ ...params, debut: debutPeriode });

  const parCollection = db.prepare(`
    SELECT IFNULL(p.collection, 'Non renseignée') AS collection, COUNT(*) AS nb
      FROM paire p
     ${boutiqueId !== null ? 'WHERE p.boutique_vente_id = @boutique_id' : ''}
     GROUP BY collection ORDER BY nb DESC
  `).all(params);

  const parBoutique = estAdmin(req) ? db.prepare(`
    SELECT b.id, b.nom,
           (SELECT COUNT(*) FROM client c WHERE c.boutique_referente_id = b.id) AS clients,
           (SELECT COUNT(*) FROM paire p WHERE p.boutique_vente_id = b.id)      AS paires,
           (SELECT COUNT(*) FROM soin s WHERE s.boutique_id = b.id)             AS soins,
           (SELECT COUNT(*) FROM rappel r
             WHERE r.boutique_assignee_id = b.id AND r.statut = 'a_traiter')    AS rappels_ouverts,
           (SELECT COUNT(*) FROM rappel r
             WHERE r.boutique_assignee_id = b.id AND r.statut = 'a_traiter'
               AND r.date_echeance < ?)                                          AS rappels_en_retard
      FROM boutique b WHERE b.actif = 1 ORDER BY b.nom
  `).all(today) : null;

  const delaiGlobal = db.prepare(
    "SELECT delai_mois FROM regle_relance WHERE scope_type = 'global' AND actif = 1",
  ).get()?.delai_mois ?? null;

  res.json({
    aujourdhui: today,
    portee: {
      boutique_id: boutiqueId,
      boutique_nom: boutiqueId !== null
        ? db.prepare('SELECT nom FROM boutique WHERE id = ?').get(boutiqueId)?.nom ?? null
        : null,
      globale: boutiqueId === null,
    },
    volumes,
    rappels: statistiquesRappels({ boutiqueId }),
    rappels_urgents: rappelsUrgents,
    ventes_par_mois: ventesParMois,
    par_collection: parCollection,
    par_boutique: parBoutique,
    delai_relance_mois: delaiGlobal,
  });
}));

export default router;
