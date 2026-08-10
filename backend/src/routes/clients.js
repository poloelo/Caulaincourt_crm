import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, emailOptionnel, entierObligatoire, entierOptionnel,
} from '../utils/validation.js';
import { estAdmin, boutiqueDePortee } from '../middleware/auth.js';

const router = Router();

const CHAMPS_CLIENT = `
  c.id, c.nom, c.prenom, c.email, c.telephone, c.notes,
  c.boutique_referente_id, b.nom AS boutique_referente_nom,
  c.created_at, c.updated_at
`;

export function getClientOuErreur(id) {
  const client = getDb().prepare(`
    SELECT ${CHAMPS_CLIENT}
      FROM client c JOIN boutique b ON b.id = c.boutique_referente_id
     WHERE c.id = ?
  `).get(id);
  if (!client) throw ApiError.notFound('Client introuvable.');
  return client;
}

/**
 * Un vendeur peut consulter n'importe quel client (un client passe d'une
 * boutique à l'autre) mais ne modifie/supprime que ceux dont sa boutique est
 * référente. Cf. DECISIONS.md #4.
 */
function verifierEcritureClient(req, client) {
  if (estAdmin(req)) return;
  if (client.boutique_referente_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Ce client est rattaché à une autre boutique.');
  }
}

// GET /api/clients — liste + recherche (nom, prénom, email, téléphone)
router.get('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const recherche = texteOptionnel(req.query.q, 'q', { max: 100 });
  const portee = req.query.portee === 'toutes' ? 'toutes' : 'ma_boutique';
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 200 }) ?? 50;
  const offset = entierOptionnel(req.query.offset, 'offset', { min: 0, max: 100_000 }) ?? 0;

  // Portée : admin => filtre facultatif ; vendeur => sa boutique, sauf
  // recherche explicitement globale (lecture seule).
  let boutiqueId = boutiqueDePortee(req);
  if (!estAdmin(req) && portee === 'toutes') boutiqueId = null;

  const conditions = [];
  const params = {};
  if (boutiqueId !== null) {
    conditions.push('c.boutique_referente_id = @boutique_id');
    params.boutique_id = boutiqueId;
  }
  if (recherche) {
    // Le téléphone est comparé sans séparateurs : "0612345678" retrouve
    // "06 12 34 56 78".
    conditions.push(`(
         c.nom LIKE @like COLLATE NOCASE
      OR c.prenom LIKE @like COLLATE NOCASE
      OR (c.nom || ' ' || IFNULL(c.prenom, '')) LIKE @like COLLATE NOCASE
      OR (IFNULL(c.prenom, '') || ' ' || c.nom) LIKE @like COLLATE NOCASE
      OR c.email LIKE @like COLLATE NOCASE
      OR REPLACE(REPLACE(REPLACE(IFNULL(c.telephone, ''), ' ', ''), '.', ''), '-', '') LIKE @like_tel
    )`);
    params.like = `%${recherche}%`;
    params.like_tel = `%${recherche.replace(/[\s.-]/g, '')}%`;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const lignes = db.prepare(`
    SELECT ${CHAMPS_CLIENT},
           (SELECT COUNT(*) FROM paire p WHERE p.client_id = c.id) AS nb_paires,
           (SELECT COUNT(*) FROM rappel r
             WHERE r.client_id = c.id AND r.statut = 'a_traiter')  AS nb_rappels_ouverts
      FROM client c JOIN boutique b ON b.id = c.boutique_referente_id
      ${where}
     ORDER BY c.nom COLLATE NOCASE, c.prenom COLLATE NOCASE
     LIMIT @limite OFFSET @offset
  `).all({ ...params, limite, offset });

  const { total } = db.prepare(`
    SELECT COUNT(*) AS total FROM client c ${where}
  `).get(params);

  res.json({ clients: lignes, total, limite, offset });
}));

// GET /api/clients/:id — fiche complète : paires, soins, rappels
router.get('/:id', asyncHandler(async (req, res) => {
  const db = getDb();
  const client = getClientOuErreur(entierObligatoire(req.params.id, 'id'));

  const paires = db.prepare(`
    SELECT p.*, b.nom AS boutique_vente_nom,
           (SELECT COUNT(*) FROM soin s WHERE s.paire_id = p.id)          AS nb_soins,
           (SELECT MAX(s.date_realisee) FROM soin s WHERE s.paire_id = p.id) AS dernier_soin
      FROM paire p JOIN boutique b ON b.id = p.boutique_vente_id
     WHERE p.client_id = ?
     ORDER BY p.date_achat DESC, p.id DESC
  `).all(client.id);

  const soins = db.prepare(`
    SELECT s.*, b.nom AS boutique_nom, u.nom AS utilisateur_nom, p.modele_libelle
      FROM soin s
      JOIN paire p    ON p.id = s.paire_id
      JOIN boutique b ON b.id = s.boutique_id
      LEFT JOIN utilisateur u ON u.id = s.utilisateur_id
     WHERE p.client_id = ?
     ORDER BY s.date_realisee DESC, s.id DESC
  `).all(client.id);

  const rappels = db.prepare(`
    SELECT r.*, b.nom AS boutique_assignee_nom, p.modele_libelle, u.nom AS assigne_a_nom
      FROM rappel r
      JOIN boutique b ON b.id = r.boutique_assignee_id
      LEFT JOIN paire p       ON p.id = r.paire_id
      LEFT JOIN utilisateur u ON u.id = r.assigne_a
     WHERE r.client_id = ?
     ORDER BY CASE r.statut WHEN 'a_traiter' THEN 0 ELSE 1 END, r.date_echeance
  `).all(client.id);

  res.json({
    client,
    paires,
    soins,
    rappels,
    droits: { modifiable: estAdmin(req) || client.boutique_referente_id === req.utilisateur.boutique_id },
  });
}));

// POST /api/clients
router.post('/', asyncHandler(async (req, res) => {
  const boutiqueId = estAdmin(req)
    ? entierObligatoire(req.body?.boutique_referente_id ?? req.utilisateur.boutique_id,
      'boutique_referente_id')
    : req.utilisateur.boutique_id;

  const existe = getDb().prepare('SELECT 1 FROM boutique WHERE id = ?').get(boutiqueId);
  if (!existe) throw ApiError.badRequest('Boutique référente inconnue.');

  const donnees = {
    nom: texteObligatoire(req.body?.nom, 'nom', { max: 120 }),
    prenom: texteOptionnel(req.body?.prenom, 'prenom', { max: 120 }),
    email: emailOptionnel(req.body?.email),
    telephone: texteOptionnel(req.body?.telephone, 'telephone', { max: 40 }),
    notes: texteOptionnel(req.body?.notes, 'notes'),
    boutique_id: boutiqueId,
  };

  const info = getDb().prepare(`
    INSERT INTO client (nom, prenom, email, telephone, notes, boutique_referente_id)
    VALUES (@nom, @prenom, @email, @telephone, @notes, @boutique_id)
  `).run(donnees);

  res.status(201).json({ client: getClientOuErreur(info.lastInsertRowid) });
}));

// PATCH /api/clients/:id
router.patch('/:id', asyncHandler(async (req, res) => {
  const client = getClientOuErreur(entierObligatoire(req.params.id, 'id'));
  verifierEcritureClient(req, client);

  const maj = {};
  if ('nom' in req.body) maj.nom = texteObligatoire(req.body.nom, 'nom', { max: 120 });
  if ('prenom' in req.body) maj.prenom = texteOptionnel(req.body.prenom, 'prenom', { max: 120 });
  if ('email' in req.body) maj.email = emailOptionnel(req.body.email);
  if ('telephone' in req.body) maj.telephone = texteOptionnel(req.body.telephone, 'telephone', { max: 40 });
  if ('notes' in req.body) maj.notes = texteOptionnel(req.body.notes, 'notes');
  if ('boutique_referente_id' in req.body) {
    if (!estAdmin(req)) throw ApiError.forbidden('Seul un admin peut transférer un client.');
    maj.boutique_referente_id = entierObligatoire(req.body.boutique_referente_id, 'boutique_referente_id');
  }
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  const affectations = Object.keys(maj).map((k) => `${k} = @${k}`).join(', ');
  getDb().prepare(`
    UPDATE client SET ${affectations}, updated_at = datetime('now') WHERE id = @id
  `).run({ ...maj, id: client.id });

  res.json({ client: getClientOuErreur(client.id) });
}));

// DELETE /api/clients/:id — supprime en cascade paires, soins et rappels
router.delete('/:id', asyncHandler(async (req, res) => {
  const client = getClientOuErreur(entierObligatoire(req.params.id, 'id'));
  verifierEcritureClient(req, client);
  getDb().prepare('DELETE FROM client WHERE id = ?').run(client.id);
  res.json({ ok: true });
}));

export default router;
