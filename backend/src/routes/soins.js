import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, dateObligatoire, entierObligatoire, entierOptionnel,
} from '../utils/validation.js';
import { boutiqueDePortee, verifierEcritureBoutique, estAdmin } from '../middleware/auth.js';
import { cloturerRappelApresSoin } from '../services/rappels.js';
import { aujourdhui } from '../utils/dates.js';

const router = Router();

const SELECT_SOIN = `
  SELECT s.*, b.nom AS boutique_nom, u.nom AS utilisateur_nom,
         p.modele_libelle, p.client_id,
         c.nom AS client_nom, c.prenom AS client_prenom
    FROM soin s
    JOIN paire p    ON p.id = s.paire_id
    JOIN client c   ON c.id = p.client_id
    JOIN boutique b ON b.id = s.boutique_id
    LEFT JOIN utilisateur u ON u.id = s.utilisateur_id
`;

// GET /api/soins — historique transverse
router.get('/', asyncHandler(async (req, res) => {
  const boutiqueId = boutiqueDePortee(req);
  const paireId = entierOptionnel(req.query.paire_id, 'paire_id');
  const clientId = entierOptionnel(req.query.client_id, 'client_id');
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 500 }) ?? 100;

  const conditions = [];
  const params = { limite };
  if (boutiqueId !== null) { conditions.push('s.boutique_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (paireId !== null) { conditions.push('s.paire_id = @paire_id'); params.paire_id = paireId; }
  if (clientId !== null) { conditions.push('p.client_id = @client_id'); params.client_id = clientId; }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  res.json({
    soins: getDb().prepare(`
      ${SELECT_SOIN} ${where} ORDER BY s.date_realisee DESC, s.id DESC LIMIT @limite
    `).all(params),
  });
}));

/**
 * POST /api/soins — enregistrement d'un soin réalisé.
 * Effet de bord métier : le rappel « soin » ouvert de la paire est clôturé
 * (statut « traité »). Aucun rappel suivant n'est régénéré automatiquement,
 * cf. DECISIONS.md #2 — la réponse renvoie `prochaine_echeance_suggeree` pour
 * que l'UI puisse en proposer un en un clic.
 */
router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const paireId = entierObligatoire(req.body?.paire_id, 'paire_id');
  const paire = db.prepare(`
    SELECT p.*, c.boutique_referente_id
      FROM paire p JOIN client c ON c.id = p.client_id
     WHERE p.id = ?
  `).get(paireId);
  if (!paire) throw ApiError.badRequest('Paire inconnue.');

  const boutiqueId = verifierEcritureBoutique(
    req,
    entierOptionnel(req.body?.boutique_id, 'boutique_id')
      ?? req.utilisateur.boutique_id ?? paire.boutique_vente_id,
  );

  const donnees = {
    paire_id: paire.id,
    type_soin: texteObligatoire(req.body?.type_soin, 'type_soin', { max: 120 }),
    date_realisee: dateObligatoire(req.body?.date_realisee ?? aujourdhui(), 'date_realisee'),
    boutique_id: boutiqueId,
    utilisateur_id: req.utilisateur.id,
    notes: texteOptionnel(req.body?.notes, 'notes'),
  };

  const { soinId, rappelClos } = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO soin (paire_id, type_soin, date_realisee, boutique_id, utilisateur_id, notes)
      VALUES (@paire_id, @type_soin, @date_realisee, @boutique_id, @utilisateur_id, @notes)
    `).run(donnees);
    const soin = db.prepare('SELECT * FROM soin WHERE id = ?').get(info.lastInsertRowid);
    return { soinId: soin.id, rappelClos: cloturerRappelApresSoin(soin, req.utilisateur.id) };
  })();

  const soin = db.prepare(`${SELECT_SOIN} WHERE s.id = ?`).get(soinId);
  res.status(201).json({ soin, rappel_cloture: rappelClos });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = entierObligatoire(req.params.id, 'id');
  const soin = getDb().prepare('SELECT * FROM soin WHERE id = ?').get(id);
  if (!soin) throw ApiError.notFound('Soin introuvable.');
  if (!estAdmin(req) && soin.boutique_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Ce soin a été réalisé par une autre boutique.');
  }
  getDb().prepare('DELETE FROM soin WHERE id = ?').run(id);
  res.json({ ok: true });
}));

export default router;
