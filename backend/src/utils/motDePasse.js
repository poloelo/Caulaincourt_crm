import { ApiError } from './erreurs.js';
import { texteObligatoire } from './validation.js';

export const LONGUEUR_MIN_MOT_DE_PASSE = 10;

/**
 * Politique de mot de passe, commune au changement par l'utilisateur et à la
 * création / réinitialisation par un admin : 10 caractères minimum, au moins
 * une lettre et un chiffre, et pas le mot de passe de démonstration.
 */
export function validerNouveauMotDePasse(brut, champ = 'mot_de_passe') {
  const mdp = texteObligatoire(brut, champ, { max: 200 });
  if (mdp.length < LONGUEUR_MIN_MOT_DE_PASSE) {
    throw ApiError.badRequest(`Le mot de passe doit faire au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.`);
  }
  if (!/\p{L}/u.test(mdp) || !/\d/.test(mdp)) {
    throw ApiError.badRequest('Le mot de passe doit contenir au moins une lettre et un chiffre.');
  }
  if (mdp.toLowerCase().includes('caulaincourt')) {
    throw ApiError.badRequest('Le mot de passe ne doit pas contenir « caulaincourt ».');
  }
  return mdp;
}
