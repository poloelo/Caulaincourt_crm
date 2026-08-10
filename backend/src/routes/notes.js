import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import { texteOptionnel, entierOptionnel } from '../utils/validation.js';
import { estAdmin, verifierEcritureBoutique } from '../middleware/auth.js';

const router = Router();

/**
 * Bloc-notes d'organisation interne, une entrée par boutique.
 *
 * Un admin doit désigner la boutique (`?boutique_id`) : contrairement aux
 * autres écrans, il n'existe pas de note « toutes boutiques » — une note
 * d'organisation appartient toujours à un point de vente.
 */
function boutiqueDeLaNote(req) {
  if (!estAdmin(req)) return req.utilisateur.boutique_id;
  const id = entierOptionnel(req.query.boutique_id ?? req.body?.boutique_id, 'boutique_id');
  if (id === null) throw ApiError.badRequest('Précisez la boutique ("boutique_id").');
  return id;
}

function lireNote(boutiqueId) {
  const ligne = getDb().prepare(`
    SELECT n.*, b.nom AS boutique_nom, u.nom AS updated_par_nom
      FROM note_boutique n
      JOIN boutique b ON b.id = n.boutique_id
      LEFT JOIN utilisateur u ON u.id = n.updated_par
     WHERE n.boutique_id = ?
  `).get(boutiqueId);

  if (ligne) return ligne;

  const boutique = getDb().prepare('SELECT nom FROM boutique WHERE id = ?').get(boutiqueId);
  if (!boutique) throw ApiError.notFound('Boutique introuvable.');
  return {
    boutique_id: boutiqueId,
    boutique_nom: boutique.nom,
    contenu: '',
    updated_at: null,
    updated_par_nom: null,
  };
}

router.get('/', asyncHandler(async (req, res) => {
  res.json({ note: lireNote(boutiqueDeLaNote(req)) });
}));

router.put('/', asyncHandler(async (req, res) => {
  const boutiqueId = verifierEcritureBoutique(req, boutiqueDeLaNote(req));
  const contenu = texteOptionnel(req.body?.contenu, 'contenu', { max: 20_000 }) ?? '';

  getDb().prepare(`
    INSERT INTO note_boutique (boutique_id, contenu, updated_par)
    VALUES (@boutique_id, @contenu, @updated_par)
    ON CONFLICT(boutique_id) DO UPDATE SET
      contenu = excluded.contenu,
      updated_par = excluded.updated_par,
      updated_at = datetime('now')
  `).run({ boutique_id: boutiqueId, contenu, updated_par: req.utilisateur.id });

  res.json({ note: lireNote(boutiqueId) });
}));

export default router;
