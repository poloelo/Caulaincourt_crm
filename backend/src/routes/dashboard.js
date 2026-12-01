import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import { texteOptionnel } from '../utils/validation.js';
import { boutiqueDePortee, estAdmin } from '../middleware/auth.js';
import { statistiquesRappels } from '../services/rappels.js';
import { predicatVisibilite } from '../services/evenements.js';
import { aujourdhui, ajouterMois } from '../utils/dates.js';

const router = Router();

/** Premier et dernier jour d'un mois 'YYYY-MM'. */
function bornesDuMois(mois) {
  const [annee, m] = mois.split('-').map(Number);
  const dernier = new Date(Date.UTC(annee, m, 0)).getUTCDate();
  return { debut: `${mois}-01`, fin: `${mois}-${String(dernier).padStart(2, '0')}` };
}

/**
 * GET /api/dashboard/calendrier?mois=YYYY-MM
 * Rappels (tous types) et événements/RDV d'un mois, pour la vue calendrier.
 */
router.get('/calendrier', asyncHandler(async (req, res) => {
  const db = getDb();
  const boutiqueId = boutiqueDePortee(req);
  const mois = texteOptionnel(req.query.mois, 'mois', { max: 7 }) ?? aujourdhui().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mois)) throw ApiError.badRequest('Le mois doit être au format AAAA-MM.');

  const { debut, fin } = bornesDuMois(mois);
  const params = { debut, fin };
  if (boutiqueId !== null) params.boutique_id = boutiqueId;

  const rappels = db.prepare(`
    SELECT r.id, r.type, r.libelle, r.date_echeance AS date, r.statut,
           c.id AS client_id, c.nom AS client_nom, c.prenom AS client_prenom, c.vip AS client_vip,
           p.modele_libelle, b.nom AS boutique_assignee_nom
      FROM rappel r
      JOIN client c   ON c.id = r.client_id
      JOIN boutique b ON b.id = r.boutique_assignee_id
      LEFT JOIN paire p ON p.id = r.paire_id
     WHERE r.date_echeance BETWEEN @debut AND @fin
       AND r.statut = 'a_traiter'
       ${boutiqueId !== null ? 'AND r.boutique_assignee_id = @boutique_id' : ''}
     ORDER BY r.date_echeance, r.id
  `).all(params);

  // Le calendrier applique exactement le même filtre de visibilité que l'écran
  // Événements : perso au seul auteur, boutique à son équipe, globale à tous.
  // La portée boutique ne s'y ajoute que pour un admin (cf. services/evenements.js).
  const droits = predicatVisibilite(req);
  const evenements = db.prepare(`
    SELECT e.id, e.titre, e.date, e.heure, e.note, e.visibilite, e.statut,
           b.nom AS boutique_nom, c.nom AS client_nom, c.prenom AS client_prenom
      FROM evenement e
      JOIN boutique b ON b.id = e.boutique_id
      LEFT JOIN client c ON c.id = e.client_id
     WHERE e.date BETWEEN @debut AND @fin
       AND ${droits.sql}
       ${estAdmin(req) && boutiqueId !== null ? 'AND e.boutique_id = @boutique_id' : ''}
     ORDER BY e.date, IFNULL(e.heure, '99:99'), e.id
  `).all({ ...params, ...droits.params });

  res.json({ mois, debut, fin, aujourdhui: aujourdhui(), rappels, evenements });
}));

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
    vip: db.prepare(`
      SELECT COUNT(*) AS n FROM client
       WHERE vip = 1 ${boutiqueId !== null ? 'AND boutique_referente_id = @boutique_id' : ''}
    `).get(params).n,
    paires: db.prepare(`SELECT COUNT(*) AS n FROM paire ${filtre('boutique_vente_id')}`).get(params).n,
    soins: db.prepare(`SELECT COUNT(*) AS n FROM soin ${filtre('boutique_id')}`).get(params).n,
  };

  // To-do « relances du jour » : tout ce qui est dû aujourd'hui ou en retard,
  // actionnable directement depuis le dashboard.
  const relancesDuJour = db.prepare(`
    SELECT r.id, r.date_echeance, r.type, r.libelle, r.nb_reports, r.recurrence,
           c.id AS client_id, c.nom AS client_nom, c.prenom AS client_prenom,
           c.telephone AS client_telephone, c.email AS client_email, c.vip AS client_vip,
           p.modele_libelle, b.nom AS boutique_assignee_nom
      FROM rappel r
      JOIN client c   ON c.id = r.client_id
      JOIN boutique b ON b.id = r.boutique_assignee_id
      LEFT JOIN paire p ON p.id = r.paire_id
     WHERE r.statut = 'a_traiter'
       AND r.date_echeance <= @today
       ${boutiqueId !== null ? 'AND r.boutique_assignee_id = @boutique_id' : ''}
     ORDER BY r.date_echeance ASC, r.id ASC
     LIMIT 50
  `).all({ ...params, today });

  const alertesStock = db.prepare(`
    SELECT COUNT(*) AS n FROM stock_article
     WHERE seuil_alerte IS NOT NULL AND quantite <= seuil_alerte
       ${boutiqueId !== null ? 'AND boutique_id = @boutique_id' : ''}
  `).get(params).n;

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
           (SELECT COUNT(*) FROM client c WHERE c.boutique_referente_id = b.id AND c.vip = 1) AS vip,
           (SELECT COUNT(*) FROM paire p WHERE p.boutique_vente_id = b.id)      AS paires,
           (SELECT COUNT(*) FROM soin s WHERE s.boutique_id = b.id)             AS soins,
           (SELECT COUNT(*) FROM rappel r
             WHERE r.boutique_assignee_id = b.id AND r.statut = 'a_traiter')    AS rappels_ouverts,
           (SELECT COUNT(*) FROM rappel r
             WHERE r.boutique_assignee_id = b.id AND r.statut = 'a_traiter'
               AND r.date_echeance < ?)                                          AS rappels_en_retard
      FROM boutique b WHERE b.actif = 1 ORDER BY b.nom
  `).all(today) : null;

  const delais = Object.fromEntries(db.prepare(`
    SELECT domaine, delai_mois FROM regle_relance WHERE scope_type = 'global' AND actif = 1
  `).all().map((r) => [r.domaine, r.delai_mois]));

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
    relances_du_jour: relancesDuJour,
    alertes_stock: alertesStock,
    ventes_par_mois: ventesParMois,
    par_collection: parCollection,
    par_boutique: parBoutique,
    delai_relance_mois: delais.soin ?? null,
    delai_fournisseur_mois: delais.fournisseur ?? null,
  });
}));

export default router;
