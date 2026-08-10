import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import { texteObligatoire } from '../utils/validation.js';
import { authentifier, signerToken } from '../middleware/auth.js';

const router = Router();

const profil = (u) => ({
  id: u.id,
  nom: u.nom,
  email: u.email,
  role: u.role,
  boutique_id: u.boutique_id,
  boutique_nom: u.boutique_nom ?? null,
});

router.post('/login', asyncHandler(async (req, res) => {
  const email = texteObligatoire(req.body?.email, 'email');
  const motDePasse = texteObligatoire(req.body?.mot_de_passe, 'mot_de_passe');

  const utilisateur = getDb().prepare(`
    SELECT u.*, b.nom AS boutique_nom
      FROM utilisateur u
      LEFT JOIN boutique b ON b.id = u.boutique_id
     WHERE u.email = ? COLLATE NOCASE
  `).get(email);

  // Message identique compte inconnu / mauvais mot de passe : pas d'énumération.
  if (!utilisateur || !utilisateur.actif
      || !bcrypt.compareSync(motDePasse, utilisateur.mot_de_passe_hash)) {
    throw ApiError.unauthorized('Email ou mot de passe incorrect.');
  }

  res.json({ token: signerToken(utilisateur), utilisateur: profil(utilisateur) });
}));

router.get('/moi', authentifier, (req, res) => {
  res.json({ utilisateur: profil(req.utilisateur) });
});

router.post('/mot-de-passe', authentifier, asyncHandler(async (req, res) => {
  const actuel = texteObligatoire(req.body?.mot_de_passe_actuel, 'mot_de_passe_actuel');
  const nouveau = texteObligatoire(req.body?.nouveau_mot_de_passe, 'nouveau_mot_de_passe');
  if (nouveau.length < 8) throw ApiError.badRequest('Le nouveau mot de passe doit faire au moins 8 caractères.');

  const db = getDb();
  const ligne = db.prepare('SELECT mot_de_passe_hash FROM utilisateur WHERE id = ?')
    .get(req.utilisateur.id);
  if (!bcrypt.compareSync(actuel, ligne.mot_de_passe_hash)) {
    throw ApiError.badRequest('Mot de passe actuel incorrect.');
  }

  db.prepare('UPDATE utilisateur SET mot_de_passe_hash = ? WHERE id = ?')
    .run(bcrypt.hashSync(nouveau, 10), req.utilisateur.id);
  res.json({ ok: true });
}));

export default router;
