import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { ApiError } from '../utils/erreurs.js';

export function signerToken(utilisateur) {
  return jwt.sign(
    { sub: utilisateur.id, role: utilisateur.role, boutique_id: utilisateur.boutique_id },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn },
  );
}

/**
 * Vérifie le JWT et recharge l'utilisateur en base : un compte désactivé ou
 * supprimé doit perdre l'accès immédiatement, sans attendre l'expiration.
 */
export function authentifier(req, _res, next) {
  const entete = req.headers.authorization ?? '';
  const [schema, token] = entete.split(' ');
  if (schema !== 'Bearer' || !token) return next(ApiError.unauthorized());

  let charge;
  try {
    charge = jwt.verify(token, config.jwtSecret);
  } catch {
    return next(ApiError.unauthorized('Session expirée ou invalide'));
  }

  const utilisateur = getDb().prepare(`
    SELECT u.id, u.nom, u.email, u.role, u.boutique_id, u.actif, u.doit_changer_mdp,
           b.nom AS boutique_nom
      FROM utilisateur u
      LEFT JOIN boutique b ON b.id = u.boutique_id
     WHERE u.id = ?
  `).get(charge.sub);

  if (!utilisateur || !utilisateur.actif) return next(ApiError.unauthorized('Compte inactif'));

  req.utilisateur = utilisateur;
  return next();
}

/**
 * Tant qu'un compte porte un mot de passe initial ou réinitialisé par un admin,
 * il ne peut rien faire d'autre que le changer. Posé après `authentifier` sur
 * toutes les routes métier ; les routes /api/auth en sont exemptées.
 */
export function exigerMotDePasseAJour(req, _res, next) {
  if (req.utilisateur?.doit_changer_mdp) {
    return next(new ApiError(403, 'Vous devez changer votre mot de passe avant de continuer.', {
      code: 'MOT_DE_PASSE_A_CHANGER',
    }));
  }
  return next();
}

export function exigerRole(...roles) {
  return (req, _res, next) => {
    if (!req.utilisateur) return next(ApiError.unauthorized());
    if (!roles.includes(req.utilisateur.role)) {
      return next(ApiError.forbidden('Cette action est réservée aux administrateurs.'));
    }
    return next();
  };
}

export const estAdmin = (req) => req.utilisateur?.role === 'admin';

/**
 * Boutique de travail effective d'une requête.
 *
 * Cloisonnement (DECISIONS.md #4) : un vendeur est toujours ramené à SA
 * boutique, quel que soit le paramètre envoyé. Un admin peut filtrer sur
 * n'importe quelle boutique via ?boutique_id, ou tout voir s'il n'en passe pas.
 */
export function boutiqueDePortee(req) {
  if (!estAdmin(req)) return req.utilisateur.boutique_id;
  const brut = req.query.boutique_id;
  if (brut === undefined || brut === '' || brut === 'toutes') return null;
  const id = Number(brut);
  if (!Number.isInteger(id)) throw ApiError.badRequest('boutique_id invalide.');
  return id;
}

/** Un vendeur ne peut écrire que pour sa boutique ; un admin pour n'importe laquelle. */
export function verifierEcritureBoutique(req, boutiqueId) {
  if (estAdmin(req)) return boutiqueId;
  if (boutiqueId !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Vous ne pouvez agir que pour votre boutique.');
  }
  return boutiqueId;
}
