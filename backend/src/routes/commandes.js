import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteOptionnel, dateObligatoire, dateOptionnelle, entierObligatoire, entierOptionnel,
} from '../utils/validation.js';
import { boutiqueDePortee, verifierEcritureBoutique, estAdmin } from '../middleware/auth.js';
import { normaliserPaire, creerPaireAvecRappel } from './paires.js';
import { aujourdhui } from '../utils/dates.js';

const router = Router();

const SELECT_COMMANDE = `
  SELECT co.*, b.nom AS boutique_vente_nom,
         c.nom AS client_nom, c.prenom AS client_prenom,
         (SELECT COUNT(*) FROM paire p WHERE p.commande_id = co.id) AS nb_paires,
         (SELECT IFNULL(SUM(p.prix), 0) FROM paire p WHERE p.commande_id = co.id) AS total,
         (SELECT COUNT(*) FROM paire p WHERE p.commande_id = co.id AND p.mto = 1) AS nb_mto_en_cours,
         (SELECT GROUP_CONCAT(p.modele_libelle, ' · ') FROM paire p WHERE p.commande_id = co.id) AS modeles
    FROM commande co
    JOIN boutique b ON b.id = co.boutique_vente_id
    JOIN client c   ON c.id = co.client_id
`;

function getCommande(id) {
  const commande = getDb().prepare(`${SELECT_COMMANDE} WHERE co.id = ?`).get(id);
  if (!commande) throw ApiError.notFound('Commande introuvable.');
  return commande;
}

function pairesDeLaCommande(commandeId) {
  return getDb().prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM soin s WHERE s.paire_id = p.id) AS nb_soins
      FROM paire p WHERE p.commande_id = ? ORDER BY p.id
  `).all(commandeId);
}

// GET /api/commandes — écran transverse « je cherche une vente, pas un client »
//   q          : nom / prénom du client, référence Shopify ou modèle
//   du / au    : période d'achat
//   mto        : 'en_cours' → commandes ayant au moins une paire MTO non reçue
//   portee     : 'toutes' pour un vendeur (lecture des ventes ouverte, DECISIONS #4)
router.get('/', asyncHandler(async (req, res) => {
  let boutiqueId = boutiqueDePortee(req);
  if (!estAdmin(req) && req.query.portee === 'toutes') boutiqueId = null;
  const clientId = entierOptionnel(req.query.client_id, 'client_id');
  const recherche = texteOptionnel(req.query.q, 'q', { max: 100 });
  const du = dateOptionnelle(req.query.du, 'du');
  const au = dateOptionnelle(req.query.au, 'au');
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 200 }) ?? 100;
  const offset = entierOptionnel(req.query.offset, 'offset', { min: 0, max: 100_000 }) ?? 0;

  const conditions = [];
  const params = {};
  if (boutiqueId !== null) { conditions.push('co.boutique_vente_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (clientId !== null) { conditions.push('co.client_id = @client_id'); params.client_id = clientId; }
  if (du) { conditions.push('co.date_achat >= @du'); params.du = du; }
  if (au) { conditions.push('co.date_achat <= @au'); params.au = au; }
  if (req.query.mto === 'en_cours') {
    conditions.push('EXISTS (SELECT 1 FROM paire p WHERE p.commande_id = co.id AND p.mto = 1)');
  }
  if (recherche) {
    conditions.push(`(
         c.nom LIKE @like COLLATE NOCASE
      OR c.prenom LIKE @like COLLATE NOCASE
      OR (IFNULL(c.prenom, '') || ' ' || c.nom) LIKE @like COLLATE NOCASE
      OR co.reference_shopify LIKE @like COLLATE NOCASE
      OR EXISTS (SELECT 1 FROM paire p WHERE p.commande_id = co.id
                   AND p.modele_libelle LIKE @like COLLATE NOCASE)
    )`);
    params.like = `%${recherche}%`;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const db = getDb();
  const { total } = db.prepare(`
    SELECT COUNT(*) AS total FROM commande co JOIN client c ON c.id = co.client_id ${where}
  `).get(params);

  res.json({
    commandes: db.prepare(`
      ${SELECT_COMMANDE} ${where} ORDER BY co.date_achat DESC, co.id DESC LIMIT @limite OFFSET @offset
    `).all({ ...params, limite, offset }),
    total,
    limite,
    offset,
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const commande = getCommande(entierObligatoire(req.params.id, 'id'));
  res.json({ commande, paires: pairesDeLaCommande(commande.id) });
}));

/**
 * POST /api/commandes — enregistre une vente de une ou plusieurs paires.
 *
 * Tout ce qui est commun au bon de commande (client, date, boutique, référence
 * Shopify) est porté par la commande ; chaque paire garde ses caractéristiques
 * propres et déclenche son rappel (soin, ou fournisseur si MTO).
 *
 * L'ensemble — commande, paires, rappels — est écrit dans une seule
 * transaction : une commande partiellement enregistrée n'a aucun sens en
 * boutique, et une paire sans son rappel casserait l'invariant du CRM.
 */
router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();

  const clientId = entierObligatoire(req.body?.client_id, 'client_id');
  const client = db.prepare('SELECT * FROM client WHERE id = ?').get(clientId);
  if (!client) throw ApiError.badRequest('Client inconnu.');

  const boutiqueVenteId = verifierEcritureBoutique(
    req,
    entierOptionnel(req.body?.boutique_vente_id, 'boutique_vente_id')
      ?? req.utilisateur.boutique_id ?? client.boutique_referente_id,
  );

  const paires = req.body?.paires;
  if (!Array.isArray(paires) || paires.length === 0) {
    throw ApiError.badRequest('Une commande doit contenir au moins une paire.');
  }
  if (paires.length > 20) {
    throw ApiError.badRequest('Une commande est limitée à 20 paires.');
  }

  const enTete = {
    client_id: client.id,
    boutique_vente_id: boutiqueVenteId,
    date_achat: dateObligatoire(req.body?.date_achat ?? aujourdhui(), 'date_achat'),
    reference_shopify: texteOptionnel(req.body?.reference_shopify, 'reference_shopify', { max: 60 }),
    notes: texteOptionnel(req.body?.notes, 'notes'),
    cree_par: req.utilisateur.id,
  };

  // Validation de toutes les paires avant la moindre écriture : une erreur sur
  // la troisième paire ne doit pas laisser les deux premières en base.
  const lignes = paires.map((p) => normaliserPaire(p, { db }));

  const { commandeId, rappels } = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO commande (client_id, boutique_vente_id, date_achat, reference_shopify,
                            notes, cree_par)
      VALUES (@client_id, @boutique_vente_id, @date_achat, @reference_shopify,
              @notes, @cree_par)
    `).run(enTete);

    const rappelsCrees = lignes.map((ligne) => creerPaireAvecRappel({
      ...ligne,
      client_id: client.id,
      boutique_vente_id: boutiqueVenteId,
      commande_id: info.lastInsertRowid,
      date_achat: enTete.date_achat,
      reference_shopify: enTete.reference_shopify,
    }, client.boutique_referente_id, db).rappel);

    return { commandeId: info.lastInsertRowid, rappels: rappelsCrees };
  })();

  res.status(201).json({
    commande: getCommande(commandeId),
    paires: pairesDeLaCommande(commandeId),
    rappels,
  });
}));

export default router;
