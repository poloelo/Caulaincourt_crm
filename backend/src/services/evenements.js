import { ApiError } from '../utils/erreurs.js';
import { estAdmin } from '../middleware/auth.js';

export const VISIBILITES = ['perso', 'boutique', 'globale'];
export const STATUTS_EVENEMENT = ['prevu', 'honore', 'annule'];

/**
 * Prédicat SQL « cet utilisateur a-t-il le droit de voir cet événement ».
 *
 * Il est volontairement séparé du filtre de portée boutique (`boutiqueDePortee`)
 * qui, lui, sert à *restreindre* volontairement l'affichage. Confondre les deux
 * serait une erreur : un événement `globale` créé au Marais doit rester visible
 * depuis Lyon, alors que le filtre de portée d'un vendeur le ramènerait à sa
 * seule boutique.
 *
 * @param {string} alias alias de la table evenement dans la requête
 * @returns {{ sql: string, params: object }}
 */
export function predicatVisibilite(req, alias = 'e') {
  const params = { vis_utilisateur: req.utilisateur.id };

  // Un admin voit tous les événements d'équipe et globaux, mais jamais le
  // « perso » de quelqu'un d'autre — c'est le sens même du niveau perso.
  if (estAdmin(req)) {
    return {
      sql: `(${alias}.visibilite IN ('boutique', 'globale')
             OR (${alias}.visibilite = 'perso' AND ${alias}.cree_par = @vis_utilisateur))`,
      params,
    };
  }

  params.vis_boutique = req.utilisateur.boutique_id;
  return {
    sql: `(${alias}.visibilite = 'globale'
           OR (${alias}.visibilite = 'boutique' AND ${alias}.boutique_id = @vis_boutique)
           OR (${alias}.visibilite = 'perso'    AND ${alias}.cree_par = @vis_utilisateur))`,
    params,
  };
}

/**
 * Droits d'écriture sur un événement :
 *   - son créateur peut toujours le modifier ou le supprimer ;
 *   - un admin peut intervenir sur les événements `boutique` et `globale` ;
 *   - personne ne touche au `perso` d'un autre, admin compris.
 */
export function peutEcrireEvenement(req, evenement) {
  if (evenement.cree_par === req.utilisateur.id) return true;
  if (evenement.visibilite === 'perso') return false;
  if (estAdmin(req)) return true;
  // Un vendeur peut gérer les événements d'équipe de sa propre boutique.
  return evenement.visibilite === 'boutique'
    && evenement.boutique_id === req.utilisateur.boutique_id;
}

export function exigerEcritureEvenement(req, evenement) {
  if (peutEcrireEvenement(req, evenement)) return;
  throw ApiError.forbidden(
    evenement.visibilite === 'perso'
      ? 'Cet événement est personnel : seul son auteur peut le modifier.'
      : 'Cet événement appartient à une autre boutique.',
  );
}
