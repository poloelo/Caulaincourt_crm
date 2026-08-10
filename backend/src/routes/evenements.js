import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, dateObligatoire, dateOptionnelle, entierObligatoire,
  entierOptionnel,
} from '../utils/validation.js';
import { boutiqueDePortee, verifierEcritureBoutique, estAdmin } from '../middleware/auth.js';

const router = Router();

const SELECT_EVENEMENT = `
  SELECT e.*, b.nom AS boutique_nom, u.nom AS cree_par_nom,
         c.nom AS client_nom, c.prenom AS client_prenom
    FROM evenement e
    JOIN boutique b ON b.id = e.boutique_id
    LEFT JOIN utilisateur u ON u.id = e.cree_par
    LEFT JOIN client c      ON c.id = e.client_id
`;

function getEvenement(id) {
  const evenement = getDb().prepare(`${SELECT_EVENEMENT} WHERE e.id = ?`).get(id);
  if (!evenement) throw ApiError.notFound('Événement introuvable.');
  return evenement;
}

function verifierEcriture(req, evenement) {
  if (estAdmin(req)) return;
  if (evenement.boutique_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Cet événement appartient à une autre boutique.');
  }
}

// GET /api/evenements?du=&au=
router.get('/', asyncHandler(async (req, res) => {
  const boutiqueId = boutiqueDePortee(req);
  const du = dateOptionnelle(req.query.du, 'du');
  const au = dateOptionnelle(req.query.au, 'au');
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 500 }) ?? 200;

  const conditions = [];
  const params = { limite };
  if (boutiqueId !== null) { conditions.push('e.boutique_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (du) { conditions.push('e.date >= @du'); params.du = du; }
  if (au) { conditions.push('e.date <= @au'); params.au = au; }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  res.json({
    evenements: getDb().prepare(`
      ${SELECT_EVENEMENT} ${where} ORDER BY e.date ASC, IFNULL(e.heure, '99:99'), e.id LIMIT @limite
    `).all(params),
  });
}));

router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const boutiqueId = verifierEcritureBoutique(
    req,
    entierOptionnel(req.body?.boutique_id, 'boutique_id') ?? req.utilisateur.boutique_id,
  );
  if (boutiqueId === null || boutiqueId === undefined) {
    throw ApiError.badRequest('Le champ "boutique_id" est obligatoire.');
  }

  const clientId = entierOptionnel(req.body?.client_id, 'client_id');
  if (clientId !== null && !db.prepare('SELECT 1 FROM client WHERE id = ?').get(clientId)) {
    throw ApiError.badRequest('Client inconnu.');
  }

  const donnees = {
    titre: texteObligatoire(req.body?.titre, 'titre', { max: 160 }),
    date: dateObligatoire(req.body?.date, 'date'),
    heure: texteOptionnel(req.body?.heure, 'heure', { max: 5 }),
    note: texteOptionnel(req.body?.note, 'note'),
    boutique_id: boutiqueId,
    client_id: clientId,
    cree_par: req.utilisateur.id,
  };
  if (donnees.heure && !/^\d{2}:\d{2}$/.test(donnees.heure)) {
    throw ApiError.badRequest('Le champ "heure" doit être au format HH:MM.');
  }

  const info = db.prepare(`
    INSERT INTO evenement (titre, date, heure, note, boutique_id, client_id, cree_par)
    VALUES (@titre, @date, @heure, @note, @boutique_id, @client_id, @cree_par)
  `).run(donnees);

  res.status(201).json({ evenement: getEvenement(info.lastInsertRowid) });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const evenement = getEvenement(entierObligatoire(req.params.id, 'id'));
  verifierEcriture(req, evenement);

  const maj = {};
  if ('titre' in req.body) maj.titre = texteObligatoire(req.body.titre, 'titre', { max: 160 });
  if ('date' in req.body) maj.date = dateObligatoire(req.body.date, 'date');
  if ('heure' in req.body) maj.heure = texteOptionnel(req.body.heure, 'heure', { max: 5 });
  if ('note' in req.body) maj.note = texteOptionnel(req.body.note, 'note');
  if ('client_id' in req.body) maj.client_id = entierOptionnel(req.body.client_id, 'client_id');
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  getDb().prepare(`
    UPDATE evenement SET ${Object.keys(maj).map((k) => `${k} = @${k}`).join(', ')},
           updated_at = datetime('now')
     WHERE id = @id
  `).run({ ...maj, id: evenement.id });

  res.json({ evenement: getEvenement(evenement.id) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const evenement = getEvenement(entierObligatoire(req.params.id, 'id'));
  verifierEcriture(req, evenement);
  getDb().prepare('DELETE FROM evenement WHERE id = ?').run(evenement.id);
  res.json({ ok: true });
}));

export default router;
