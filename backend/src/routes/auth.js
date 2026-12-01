import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import { texteObligatoire } from '../utils/validation.js';
import { authentifier, signerToken } from '../middleware/auth.js';
import {
  verifierTentativesAutorisees, enregistrerEchec, enregistrerSucces,
} from '../middleware/limiteConnexion.js';
import { validerNouveauMotDePasse } from '../utils/motDePasse.js';

const router = Router();

const profil = (u) => ({
  id: u.id,
  nom: u.nom,
  email: u.email,
  role: u.role,
  boutique_id: u.boutique_id,
  boutique_nom: u.boutique_nom ?? null,
  doit_changer_mdp: Boolean(u.doit_changer_mdp),
});

router.post('/login', asyncHandler(async (req, res) => {
  const email = texteObligatoire(req.body?.email, 'email');
  const motDePasse = texteObligatoire(req.body?.mot_de_passe, 'mot_de_passe');
  verifierTentativesAutorisees(req.ip, email);

  const utilisateur = getDb().prepare(`
    SELECT u.*, b.nom AS boutique_nom
      FROM utilisateur u
      LEFT JOIN boutique b ON b.id = u.boutique_id
     WHERE u.email = ? COLLATE NOCASE
  `).get(email);

  // Message identique compte inconnu / mauvais mot de passe : pas d'énumération.
  if (!utilisateur || !utilisateur.actif
      || !bcrypt.compareSync(motDePasse, utilisateur.mot_de_passe_hash)) {
    enregistrerEchec(req.ip, email);
    throw ApiError.unauthorized('Email ou mot de passe incorrect.');
  }
  enregistrerSucces(req.ip, email);

  res.json({ token: signerToken(utilisateur), utilisateur: profil(utilisateur) });
}));

router.get('/moi', authentifier, (req, res) => {
  res.json({ utilisateur: profil(req.utilisateur) });
});

router.post('/mot-de-passe', authentifier, asyncHandler(async (req, res) => {
  const actuel = texteObligatoire(req.body?.mot_de_passe_actuel, 'mot_de_passe_actuel');
  const nouveau = validerNouveauMotDePasse(req.body?.nouveau_mot_de_passe, 'nouveau_mot_de_passe');

  const db = getDb();
  const ligne = db.prepare('SELECT mot_de_passe_hash FROM utilisateur WHERE id = ?')
    .get(req.utilisateur.id);
  if (!bcrypt.compareSync(actuel, ligne.mot_de_passe_hash)) {
    throw ApiError.badRequest('Mot de passe actuel incorrect.');
  }
  if (actuel === nouveau) {
    throw ApiError.badRequest('Le nouveau mot de passe doit être différent de l’actuel.');
  }

  db.prepare('UPDATE utilisateur SET mot_de_passe_hash = ?, doit_changer_mdp = 0 WHERE id = ?')
    .run(bcrypt.hashSync(nouveau, 10), req.utilisateur.id);
  res.json({ ok: true, utilisateur: profil({ ...req.utilisateur, doit_changer_mdp: 0 }) });
}));

export default router;
