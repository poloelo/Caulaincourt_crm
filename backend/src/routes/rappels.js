import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteOptionnel, texteObligatoire, dateObligatoire, dateOptionnelle, entierObligatoire,
  entierOptionnel, valeurParmi,
} from '../utils/validation.js';
import { estAdmin, boutiqueDePortee, verifierEcritureBoutique } from '../middleware/auth.js';
import {
  statistiquesRappels, reconduireRappelAnnuel, TYPES_RAPPEL, TYPES_PAIRE, TYPES_VIP,
} from '../services/rappels.js';
import { aujourdhui } from '../utils/dates.js';

const router = Router();

const STATUTS = ['a_traiter', 'traite', 'ignore'];

// Types que l'équipe peut créer à la main. Les rappels VIP naissent du statut
// du client, pas d'une saisie ; les rappels fournisseur naissent d'une commande
// MTO — les proposer ici créerait des doublons difficiles à expliquer.
const TYPES_MANUELS = ['soin', 'renouvellement', 'libre', 'autre'];

const SELECT_RAPPEL = `
  SELECT r.*,
         b.nom AS boutique_assignee_nom,
         c.nom AS client_nom, c.prenom AS client_prenom, c.vip AS client_vip,
         c.telephone AS client_telephone, c.email AS client_email,
         p.modele_libelle, p.collection, p.type_patine, p.forme, p.mto, p.date_achat,
         u.nom AS assigne_a_nom,
         (SELECT MAX(s.date_realisee) FROM soin s WHERE s.paire_id = r.paire_id) AS dernier_soin
    FROM rappel r
    JOIN client c   ON c.id = r.client_id
    JOIN boutique b ON b.id = r.boutique_assignee_id
    LEFT JOIN paire p       ON p.id = r.paire_id
    LEFT JOIN utilisateur u ON u.id = r.assigne_a
`;

function chargerRappel(id) {
  const rappel = getDb().prepare(`${SELECT_RAPPEL} WHERE r.id = ?`).get(id);
  if (!rappel) throw ApiError.notFound('Rappel introuvable.');
  return rappel;
}

/** Un vendeur ne traite que les rappels assignés à sa boutique. */
function verifierEcritureRappel(req, rappel) {
  if (estAdmin(req)) return;
  if (rappel.boutique_assignee_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Ce rappel est assigné à une autre boutique.');
  }
}

// GET /api/rappels — file de travail, triée par échéance croissante
router.get('/', asyncHandler(async (req, res) => {
  const boutiqueId = boutiqueDePortee(req);
  const statut = valeurParmi(req.query.statut, 'statut', [...STATUTS, 'tous'],
    { obligatoire: false, defaut: 'a_traiter' });
  const type = valeurParmi(req.query.type, 'type', TYPES_RAPPEL, { obligatoire: false });
  const echeanceAvant = dateOptionnelle(req.query.echeance_avant, 'echeance_avant');
  const recherche = texteOptionnel(req.query.q, 'q', { max: 100 });
  const clientId = entierOptionnel(req.query.client_id, 'client_id');
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 500 }) ?? 200;

  const conditions = [];
  const params = { limite };
  if (boutiqueId !== null) { conditions.push('r.boutique_assignee_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (statut !== 'tous') { conditions.push('r.statut = @statut'); params.statut = statut; }
  if (type) { conditions.push('r.type = @type'); params.type = type; }
  if (echeanceAvant) { conditions.push('r.date_echeance <= @echeance_avant'); params.echeance_avant = echeanceAvant; }
  if (clientId !== null) { conditions.push('r.client_id = @client_id'); params.client_id = clientId; }
  if (recherche) {
    conditions.push(`(c.nom LIKE @like COLLATE NOCASE
                   OR c.prenom LIKE @like COLLATE NOCASE
                   OR r.libelle LIKE @like COLLATE NOCASE
                   OR p.modele_libelle LIKE @like COLLATE NOCASE)`);
    params.like = `%${recherche}%`;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const rappels = getDb().prepare(`
    ${SELECT_RAPPEL} ${where}
     ORDER BY CASE r.statut WHEN 'a_traiter' THEN 0 ELSE 1 END,
              r.date_echeance ASC, r.id ASC
     LIMIT @limite
  `).all(params);

  res.json({
    rappels,
    aujourdhui: aujourdhui(),
    stats: statistiquesRappels({ boutiqueId }),
  });
}));

// GET /api/rappels/stats — compteurs seuls (dashboard)
router.get('/stats', asyncHandler(async (req, res) => {
  res.json({ stats: statistiquesRappels({ boutiqueId: boutiqueDePortee(req) }), aujourdhui: aujourdhui() });
}));

// POST /api/rappels — création manuelle (soin suivant, renouvellement, libre…)
router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const clientId = entierObligatoire(req.body?.client_id, 'client_id');
  const client = db.prepare('SELECT * FROM client WHERE id = ?').get(clientId);
  if (!client) throw ApiError.badRequest('Client inconnu.');

  const paireId = entierOptionnel(req.body?.paire_id, 'paire_id');
  if (paireId !== null) {
    const paire = db.prepare('SELECT id, client_id FROM paire WHERE id = ?').get(paireId);
    if (!paire) throw ApiError.badRequest('Paire inconnue.');
    if (paire.client_id !== client.id) throw ApiError.badRequest('Cette paire appartient à un autre client.');
  }

  const type = valeurParmi(req.body?.type, 'type', TYPES_MANUELS, { obligatoire: false, defaut: 'soin' });
  // Un rappel « libre » n'a de sens que s'il porte son intitulé : c'est la
  // seule chose qui dira à l'équipe pourquoi elle doit rappeler ce client.
  const libelle = type === 'libre'
    ? texteObligatoire(req.body?.libelle, 'libelle', { max: 120 })
    : texteOptionnel(req.body?.libelle, 'libelle', { max: 120 });

  const boutiqueAssignee = estAdmin(req)
    ? entierOptionnel(req.body?.boutique_assignee_id, 'boutique_assignee_id') ?? client.boutique_referente_id
    : verifierEcritureBoutique(req, entierOptionnel(req.body?.boutique_assignee_id, 'boutique_assignee_id')
      ?? req.utilisateur.boutique_id);

  const donnees = {
    client_id: client.id,
    paire_id: paireId,
    type,
    libelle,
    date_echeance: dateObligatoire(req.body?.date_echeance, 'date_echeance'),
    boutique_assignee_id: boutiqueAssignee,
    assigne_a: entierOptionnel(req.body?.assigne_a, 'assigne_a'),
    commentaire: texteOptionnel(req.body?.commentaire, 'commentaire'),
  };

  // Les index uniques partiels refusent un second rappel ouvert du même type
  // sur une paire (soin/fournisseur) ou sur un client (rappels annuels VIP).
  // On renvoie un 409 explicite plutôt qu'une erreur SQLite brute.
  if (TYPES_PAIRE.includes(type) && paireId !== null) {
    const ouvert = db.prepare(`
      SELECT id FROM rappel WHERE paire_id = ? AND type = ? AND statut = 'a_traiter'
    `).get(paireId, type);
    if (ouvert) {
      throw ApiError.conflict(`Un rappel « ${type} » est déjà ouvert pour cette paire.`, { rappel_id: ouvert.id });
    }
  }
  if (TYPES_VIP.includes(type)) {
    const ouvert = db.prepare(`
      SELECT id FROM rappel WHERE client_id = ? AND type = ? AND statut = 'a_traiter'
    `).get(client.id, type);
    if (ouvert) {
      throw ApiError.conflict('Un rappel annuel de ce type est déjà ouvert pour ce client.', { rappel_id: ouvert.id });
    }
  }

  const info = db.prepare(`
    INSERT INTO rappel (client_id, paire_id, type, libelle, date_echeance,
                        boutique_assignee_id, assigne_a, origine, commentaire)
    VALUES (@client_id, @paire_id, @type, @libelle, @date_echeance,
            @boutique_assignee_id, @assigne_a, 'manuel', @commentaire)
  `).run(donnees);

  res.status(201).json({ rappel: chargerRappel(info.lastInsertRowid) });
}));

/**
 * PATCH /api/rappels/:id — traiter / ignorer / rouvrir / assigner.
 * Le report est une action à part (POST .../reporter) : il ne change pas le
 * statut mais décale l'échéance, et on veut garder le compteur de reports.
 *
 * Clôturer un rappel annuel (VIP) crée aussitôt celui de l'année suivante.
 */
router.patch('/:id', asyncHandler(async (req, res) => {
  const db = getDb();
  const rappel = chargerRappel(entierObligatoire(req.params.id, 'id'));
  verifierEcritureRappel(req, rappel);

  const maj = {};
  if ('statut' in req.body) {
    maj.statut = valeurParmi(req.body.statut, 'statut', STATUTS);
    maj.cloture_le = maj.statut === 'a_traiter' ? null : aujourdhui();
    maj.cloture_par = maj.statut === 'a_traiter' ? null : req.utilisateur.id;
  }
  if ('date_echeance' in req.body) maj.date_echeance = dateObligatoire(req.body.date_echeance, 'date_echeance');
  if ('libelle' in req.body) maj.libelle = texteOptionnel(req.body.libelle, 'libelle', { max: 120 });
  if ('commentaire' in req.body) maj.commentaire = texteOptionnel(req.body.commentaire, 'commentaire');
  if ('assigne_a' in req.body) maj.assigne_a = entierOptionnel(req.body.assigne_a, 'assigne_a');
  if ('boutique_assignee_id' in req.body) {
    if (!estAdmin(req)) throw ApiError.forbidden('Seul un admin peut réassigner un rappel à une autre boutique.');
    maj.boutique_assignee_id = entierObligatoire(req.body.boutique_assignee_id, 'boutique_assignee_id');
  }
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  const affectations = Object.keys(maj).map((k) => `${k} = @${k}`).join(', ');
  const cloture = maj.statut === 'traite' || maj.statut === 'ignore';

  const suivant = db.transaction(() => {
    db.prepare(`
      UPDATE rappel SET ${affectations}, updated_at = datetime('now') WHERE id = @id
    `).run({ ...maj, id: rappel.id });
    return cloture ? reconduireRappelAnnuel({ ...rappel, ...maj }) : null;
  })();

  res.json({ rappel: chargerRappel(rappel.id), rappel_suivant: suivant });
}));

// POST /api/rappels/:id/reporter — décale l'échéance, le rappel reste ouvert
router.post('/:id/reporter', asyncHandler(async (req, res) => {
  const rappel = chargerRappel(entierObligatoire(req.params.id, 'id'));
  verifierEcritureRappel(req, rappel);
  if (rappel.statut !== 'a_traiter') throw ApiError.badRequest('Seul un rappel à traiter peut être reporté.');

  const jours = entierOptionnel(req.body?.jours, 'jours', { min: 1, max: 3650 });
  const dateExplicite = dateOptionnelle(req.body?.date_echeance, 'date_echeance');
  if (jours === null && dateExplicite === null) {
    throw ApiError.badRequest('Indiquez "jours" ou "date_echeance".');
  }

  // Le report part de la date la plus tardive entre l'échéance et aujourd'hui :
  // reporter de 7 jours un rappel en retard de 2 mois doit donner J+7, pas une
  // date encore dans le passé.
  const base = rappel.date_echeance > aujourdhui() ? rappel.date_echeance : aujourdhui();
  const nouvelle = dateExplicite
    ?? new Date(Date.parse(`${base}T00:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);

  getDb().prepare(`
    UPDATE rappel
       SET date_echeance = ?, nb_reports = nb_reports + 1, updated_at = datetime('now')
     WHERE id = ?
  `).run(nouvelle, rappel.id);

  res.json({ rappel: chargerRappel(rappel.id) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const rappel = chargerRappel(entierObligatoire(req.params.id, 'id'));
  verifierEcritureRappel(req, rappel);
  getDb().prepare('DELETE FROM rappel WHERE id = ?').run(rappel.id);
  res.json({ ok: true });
}));

export default router;
