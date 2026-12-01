import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, dateObligatoire, entierObligatoire, entierOptionnel,
  decimalOptionnel,
} from '../utils/validation.js';
import { estAdmin, boutiqueDePortee, verifierEcritureBoutique } from '../middleware/auth.js';
import {
  genererRappelPaire, calculerEcheanceSoin, resynchroniserRappelPaire,
} from '../services/rappels.js';
import { aujourdhui } from '../utils/dates.js';

/** Une paire ne peut rejoindre qu'une commande du même client. */
export function verifierCommandeDuClient(db, commandeId, clientId) {
  if (commandeId === null) return;
  const commande = db.prepare('SELECT client_id FROM commande WHERE id = ?').get(commandeId);
  if (!commande) throw ApiError.badRequest('Commande inconnue.');
  if (commande.client_id !== clientId) {
    throw ApiError.badRequest('Cette commande appartient à un autre client.');
  }
}

const router = Router();

function getPaire(id) {
  const paire = getDb().prepare(`
    SELECT p.*, b.nom AS boutique_vente_nom,
           c.nom AS client_nom, c.prenom AS client_prenom,
           c.boutique_referente_id
      FROM paire p
      JOIN boutique b ON b.id = p.boutique_vente_id
      JOIN client c   ON c.id = p.client_id
     WHERE p.id = ?
  `).get(id);
  if (!paire) throw ApiError.notFound('Paire introuvable.');
  return paire;
}

/** Un vendeur ne touche qu'aux paires vendues par sa boutique. */
function verifierEcriturePaire(req, paire) {
  if (estAdmin(req)) return;
  if (paire.boutique_vente_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Cette paire a été vendue par une autre boutique.');
  }
}

/**
 * Normalise les champs d'une paire envoyés par le client HTTP.
 * Partagé entre POST /api/paires et POST /api/commandes (qui en crée plusieurs
 * d'un coup) pour que les deux chemins valident exactement la même chose.
 */
export function normaliserPaire(brut, { db = getDb() } = {}) {
  const modeleId = entierOptionnel(brut?.modele_id, 'modele_id');
  let modeleLibelle = texteOptionnel(brut?.modele_libelle, 'modele_libelle', { max: 200 });
  let collection = texteOptionnel(brut?.collection, 'collection', { max: 80 });

  // Le modèle vient du catalogue quand c'est possible ; le libellé libre reste
  // accepté pour les pièces hors référentiel (anciennes collections, collabs).
  if (modeleId !== null) {
    const modele = db.prepare(`
      SELECT m.nom, c.nom AS collection FROM modele m
        JOIN collection c ON c.id = m.collection_id
       WHERE m.id = ?
    `).get(modeleId);
    if (!modele) throw ApiError.badRequest('Modèle inconnu.');
    modeleLibelle = modeleLibelle ?? modele.nom;
    collection = collection ?? modele.collection;
  }
  if (!modeleLibelle) throw ApiError.badRequest('Indiquez un modèle (catalogue ou saisie libre).');

  return {
    modele_id: modeleId,
    modele_libelle: modeleLibelle,
    collection,
    forme: texteOptionnel(brut?.forme, 'forme', { max: 80 }),
    type_patine: texteOptionnel(brut?.type_patine, 'type_patine', { max: 80 }),
    matiere: texteOptionnel(brut?.matiere, 'matiere', { max: 80 }),
    pointure: texteOptionnel(brut?.pointure, 'pointure', { max: 10 }),
    prix: decimalOptionnel(brut?.prix, 'prix'),
    mto: brut?.mto ? 1 : 0,
    notes: texteOptionnel(brut?.notes, 'notes'),
  };
}

const INSERT_PAIRE = `
  INSERT INTO paire (client_id, boutique_vente_id, commande_id, modele_id, modele_libelle,
                     collection, forme, type_patine, matiere, pointure, prix, mto,
                     date_achat, reference_shopify, notes)
  VALUES (@client_id, @boutique_vente_id, @commande_id, @modele_id, @modele_libelle,
          @collection, @forme, @type_patine, @matiere, @pointure, @prix, @mto,
          @date_achat, @reference_shopify, @notes)
`;

/**
 * Insère une paire et son rappel associé (soin, ou fournisseur si MTO).
 * À appeler dans une transaction ouverte par l'appelant.
 */
export function creerPaireAvecRappel(donnees, boutiqueReferenteId, db = getDb()) {
  const info = db.prepare(INSERT_PAIRE).run(donnees);
  const paire = db.prepare('SELECT * FROM paire WHERE id = ?').get(info.lastInsertRowid);
  const { rappel } = genererRappelPaire({ ...paire, boutique_referente_id: boutiqueReferenteId });
  return { paire, rappel };
}

export { INSERT_PAIRE };

// GET /api/paires — liste transverse (filtres boutique / client / collection / forme)
router.get('/', asyncHandler(async (req, res) => {
  const boutiqueId = boutiqueDePortee(req);
  const clientId = entierOptionnel(req.query.client_id, 'client_id');
  const collection = texteOptionnel(req.query.collection, 'collection', { max: 80 });
  const forme = texteOptionnel(req.query.forme, 'forme', { max: 80 });
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 500 }) ?? 100;

  const conditions = [];
  const params = { limite };
  if (boutiqueId !== null) { conditions.push('p.boutique_vente_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (clientId !== null) { conditions.push('p.client_id = @client_id'); params.client_id = clientId; }
  if (collection !== null) { conditions.push('p.collection = @collection COLLATE NOCASE'); params.collection = collection; }
  if (forme !== null) { conditions.push('p.forme = @forme COLLATE NOCASE'); params.forme = forme; }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const paires = getDb().prepare(`
    SELECT p.*, b.nom AS boutique_vente_nom,
           c.nom AS client_nom, c.prenom AS client_prenom,
           (SELECT COUNT(*) FROM soin s WHERE s.paire_id = p.id) AS nb_soins
      FROM paire p
      JOIN boutique b ON b.id = p.boutique_vente_id
      JOIN client c   ON c.id = p.client_id
      ${where}
     ORDER BY p.date_achat DESC, p.id DESC
     LIMIT @limite
  `).all(params);

  res.json({ paires });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const paire = getPaire(entierObligatoire(req.params.id, 'id'));
  const soins = getDb().prepare(`
    SELECT s.*, b.nom AS boutique_nom, u.nom AS utilisateur_nom
      FROM soin s
      JOIN boutique b ON b.id = s.boutique_id
      LEFT JOIN utilisateur u ON u.id = s.utilisateur_id
     WHERE s.paire_id = ?
     ORDER BY s.date_realisee DESC, s.id DESC
  `).all(paire.id);
  res.json({ paire, soins });
}));

/**
 * POST /api/paires — ajout d'une paire isolée à un client.
 * Pour une vente de plusieurs paires, préférer POST /api/commandes.
 *
 * Effet de bord métier : création automatique du rappel associé — soin à
 * date_achat + délai, ou suivi fournisseur si la paire est en MTO.
 */
router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const clientId = entierObligatoire(req.body?.client_id, 'client_id');
  const client = db.prepare('SELECT * FROM client WHERE id = ?').get(clientId);
  if (!client) throw ApiError.badRequest('Client inconnu.');

  const boutiqueVenteId = verifierEcritureBoutique(
    req,
    entierOptionnel(req.body?.boutique_vente_id, 'boutique_vente_id') ?? req.utilisateur.boutique_id
      ?? client.boutique_referente_id,
  );

  const donnees = {
    ...normaliserPaire(req.body, { db }),
    client_id: client.id,
    boutique_vente_id: boutiqueVenteId,
    commande_id: entierOptionnel(req.body?.commande_id, 'commande_id'),
    date_achat: dateObligatoire(req.body?.date_achat ?? aujourdhui(), 'date_achat'),
    reference_shopify: texteOptionnel(req.body?.reference_shopify, 'reference_shopify', { max: 60 }),
  };

  verifierCommandeDuClient(db, donnees.commande_id, client.id);

  // Paire + rappel dans la même transaction : pas de paire sans son rappel.
  const { paireId, rappel } = db.transaction(() => {
    const cree = creerPaireAvecRappel(donnees, client.boutique_referente_id, db);
    return { paireId: cree.paire.id, rappel: cree.rappel };
  })();

  res.status(201).json({ paire: getPaire(paireId), rappel });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const paire = getPaire(entierObligatoire(req.params.id, 'id'));
  verifierEcriturePaire(req, paire);

  const maj = {};
  if ('modele_libelle' in req.body) maj.modele_libelle = texteObligatoire(req.body.modele_libelle, 'modele_libelle', { max: 200 });
  if ('modele_id' in req.body) {
    maj.modele_id = entierOptionnel(req.body.modele_id, 'modele_id');
    if (maj.modele_id !== null && !getDb().prepare('SELECT 1 FROM modele WHERE id = ?').get(maj.modele_id)) {
      throw ApiError.badRequest('Modèle inconnu.');
    }
  }
  if ('collection' in req.body) maj.collection = texteOptionnel(req.body.collection, 'collection', { max: 80 });
  if ('forme' in req.body) maj.forme = texteOptionnel(req.body.forme, 'forme', { max: 80 });
  if ('type_patine' in req.body) maj.type_patine = texteOptionnel(req.body.type_patine, 'type_patine', { max: 80 });
  if ('matiere' in req.body) maj.matiere = texteOptionnel(req.body.matiere, 'matiere', { max: 80 });
  if ('pointure' in req.body) maj.pointure = texteOptionnel(req.body.pointure, 'pointure', { max: 10 });
  if ('prix' in req.body) maj.prix = decimalOptionnel(req.body.prix, 'prix');
  if ('mto' in req.body) maj.mto = req.body.mto ? 1 : 0;
  if ('date_achat' in req.body) maj.date_achat = dateObligatoire(req.body.date_achat, 'date_achat');
  if ('reference_shopify' in req.body) maj.reference_shopify = texteOptionnel(req.body.reference_shopify, 'reference_shopify', { max: 60 });
  if ('notes' in req.body) maj.notes = texteOptionnel(req.body.notes, 'notes');
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  // Ce qui touche à la nature ou à la date de la paire touche à son rappel :
  // une paire MTO réceptionnée doit basculer du suivi fournisseur au suivi
  // d'entretien, et une date d'achat corrigée doit redater l'échéance.
  const mtoModifie = 'mto' in maj && maj.mto !== paire.mto;
  const dateAchatModifiee = 'date_achat' in maj && maj.date_achat !== paire.date_achat;

  const db = getDb();
  const affectations = Object.keys(maj).map((k) => `${k} = @${k}`).join(', ');

  // Paire et rappel dans la même transaction : la paire ne doit jamais être
  // enregistrée avec un rappel qui ne lui correspond plus.
  const rappels = db.transaction(() => {
    db.prepare(`
      UPDATE paire SET ${affectations}, updated_at = datetime('now') WHERE id = @id
    `).run({ ...maj, id: paire.id });

    return resynchroniserRappelPaire(getPaire(paire.id), {
      mtoModifie,
      dateAchatModifiee,
      utilisateurId: req.utilisateur.id,
    });
  })();

  res.json({ paire: getPaire(paire.id), rappels });
}));

/**
 * POST /api/paires/:id/reception — une paire MTO est arrivée et remise au
 * client. Acte métier explicite plutôt qu'une case décochée : il est daté, et
 * c'est cette date qui lance le compte à rebours du premier entretien.
 *
 * Effets, dans une transaction : la paire n'est plus MTO, `date_reception` est
 * renseignée, le suivi fournisseur ouvert est clôturé en « traité » et le
 * rappel de soin est créé à date_reception + délai de soin.
 */
router.post('/:id/reception', asyncHandler(async (req, res) => {
  const paire = getPaire(entierObligatoire(req.params.id, 'id'));
  verifierEcriturePaire(req, paire);
  if (!paire.mto) throw ApiError.badRequest('Cette paire n’est pas en fabrication sur commande (MTO).');

  const dateReception = dateObligatoire(req.body?.date_reception ?? aujourdhui(), 'date_reception');
  if (dateReception < paire.date_achat) {
    throw ApiError.badRequest('La date de réception ne peut pas précéder la date de commande.');
  }

  const db = getDb();
  const rappels = db.transaction(() => {
    db.prepare(`
      UPDATE paire SET mto = 0, date_reception = ?, updated_at = datetime('now') WHERE id = ?
    `).run(dateReception, paire.id);
    return resynchroniserRappelPaire(getPaire(paire.id), {
      mtoModifie: true, utilisateurId: req.utilisateur.id,
    });
  })();

  res.json({ paire: getPaire(paire.id), rappels });
}));

/** Échéance qui serait calculée pour une paire — utilisé par l'UI en aperçu. */
router.get('/:id/echeance', asyncHandler(async (req, res) => {
  const paire = getPaire(entierObligatoire(req.params.id, 'id'));
  res.json(calculerEcheanceSoin(paire));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const paire = getPaire(entierObligatoire(req.params.id, 'id'));
  verifierEcriturePaire(req, paire);
  getDb().prepare('DELETE FROM paire WHERE id = ?').run(paire.id);
  res.json({ ok: true });
}));

export default router;
