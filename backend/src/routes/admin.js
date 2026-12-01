import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, emailOptionnel, entierObligatoire, entierOptionnel,
  valeurParmi,
} from '../utils/validation.js';
import { exigerRole, estAdmin } from '../middleware/auth.js';
import { lireParametres, ecrireParametre } from '../services/parametres.js';
import { estJourMois } from '../utils/dates.js';
import { validerNouveauMotDePasse } from '../utils/motDePasse.js';

const router = Router();

const DOMAINES_RELANCE = ['soin', 'fournisseur'];

// --- Boutiques --------------------------------------------------------------
// Lecture ouverte à tous (les listes déroulantes en ont besoin), écriture admin.
// Les compteurs par boutique (clients, rappels ouverts) sont une donnée de
// pilotage : réservés aux admins, un vendeur ne reçoit que l'identité.

router.get('/boutiques', asyncHandler(async (req, res) => {
  const db = getDb();
  if (!estAdmin(req)) {
    return res.json({
      boutiques: db.prepare('SELECT id, nom, ville, actif FROM boutique ORDER BY nom').all(),
    });
  }
  return res.json({
    boutiques: db.prepare(`
      SELECT b.*,
             (SELECT COUNT(*) FROM client c WHERE c.boutique_referente_id = b.id) AS nb_clients,
             (SELECT COUNT(*) FROM rappel r
               WHERE r.boutique_assignee_id = b.id AND r.statut = 'a_traiter')     AS nb_rappels_ouverts
        FROM boutique b ORDER BY b.nom
    `).all(),
  });
}));

router.post('/boutiques', exigerRole('admin'), asyncHandler(async (req, res) => {
  const donnees = {
    nom: texteObligatoire(req.body?.nom, 'nom', { max: 120 }),
    adresse: texteOptionnel(req.body?.adresse, 'adresse', { max: 200 }),
    ville: texteOptionnel(req.body?.ville, 'ville', { max: 100 }),
  };
  const info = getDb().prepare(
    'INSERT INTO boutique (nom, adresse, ville) VALUES (@nom, @adresse, @ville)',
  ).run(donnees);
  res.status(201).json({ boutique: getDb().prepare('SELECT * FROM boutique WHERE id = ?').get(info.lastInsertRowid) });
}));

router.patch('/boutiques/:id', exigerRole('admin'), asyncHandler(async (req, res) => {
  const id = entierObligatoire(req.params.id, 'id');
  const db = getDb();
  if (!db.prepare('SELECT 1 FROM boutique WHERE id = ?').get(id)) throw ApiError.notFound('Boutique introuvable.');

  const maj = {};
  if ('nom' in req.body) maj.nom = texteObligatoire(req.body.nom, 'nom', { max: 120 });
  if ('adresse' in req.body) maj.adresse = texteOptionnel(req.body.adresse, 'adresse', { max: 200 });
  if ('ville' in req.body) maj.ville = texteOptionnel(req.body.ville, 'ville', { max: 100 });
  if ('actif' in req.body) maj.actif = req.body.actif ? 1 : 0;
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  db.prepare(`UPDATE boutique SET ${Object.keys(maj).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`)
    .run({ ...maj, id });
  res.json({ boutique: db.prepare('SELECT * FROM boutique WHERE id = ?').get(id) });
}));

// --- Utilisateurs -----------------------------------------------------------

router.get('/utilisateurs', asyncHandler(async (req, res) => {
  const db = getDb();
  // Un vendeur ne voit que ses collègues de boutique (pour l'assignation).
  const boutiqueId = estAdmin(req)
    ? entierOptionnel(req.query.boutique_id, 'boutique_id')
    : req.utilisateur.boutique_id;

  res.json({
    utilisateurs: db.prepare(`
      SELECT u.id, u.nom, u.email, u.role, u.boutique_id, u.actif, u.doit_changer_mdp, b.nom AS boutique_nom
        FROM utilisateur u LEFT JOIN boutique b ON b.id = u.boutique_id
       ${boutiqueId !== null && boutiqueId !== undefined ? 'WHERE u.boutique_id = ?' : ''}
       ORDER BY u.role, u.nom
    `).all(...(boutiqueId !== null && boutiqueId !== undefined ? [boutiqueId] : [])),
  });
}));

router.post('/utilisateurs', exigerRole('admin'), asyncHandler(async (req, res) => {
  const role = valeurParmi(req.body?.role, 'role', ['admin', 'vendeur']);
  const boutiqueId = role === 'vendeur'
    ? entierObligatoire(req.body?.boutique_id, 'boutique_id')
    : entierOptionnel(req.body?.boutique_id, 'boutique_id');
  const motDePasse = validerNouveauMotDePasse(req.body?.mot_de_passe);

  const db = getDb();
  if (boutiqueId !== null && !db.prepare('SELECT 1 FROM boutique WHERE id = ?').get(boutiqueId)) {
    throw ApiError.badRequest('Boutique inconnue.');
  }

  const donnees = {
    nom: texteObligatoire(req.body?.nom, 'nom', { max: 120 }),
    email: emailOptionnel(req.body?.email),
    role,
    boutique_id: boutiqueId,
    hash: bcrypt.hashSync(motDePasse, 10),
  };
  if (!donnees.email) throw ApiError.badRequest('Le champ "email" est obligatoire.');
  if (db.prepare('SELECT 1 FROM utilisateur WHERE email = ? COLLATE NOCASE').get(donnees.email)) {
    throw ApiError.conflict('Un utilisateur avec cet email existe déjà.');
  }

  const info = db.prepare(`
    INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, boutique_id, doit_changer_mdp)
    VALUES (@nom, @email, @hash, @role, @boutique_id, 1)
  `).run(donnees);

  res.status(201).json({
    utilisateur: db.prepare(`
      SELECT u.id, u.nom, u.email, u.role, u.boutique_id, u.actif, u.doit_changer_mdp, b.nom AS boutique_nom
        FROM utilisateur u LEFT JOIN boutique b ON b.id = u.boutique_id WHERE u.id = ?
    `).get(info.lastInsertRowid),
  });
}));

router.patch('/utilisateurs/:id', exigerRole('admin'), asyncHandler(async (req, res) => {
  const id = entierObligatoire(req.params.id, 'id');
  const db = getDb();
  const cible = db.prepare('SELECT * FROM utilisateur WHERE id = ?').get(id);
  if (!cible) throw ApiError.notFound('Utilisateur introuvable.');

  const maj = {};
  if ('nom' in req.body) maj.nom = texteObligatoire(req.body.nom, 'nom', { max: 120 });
  if ('role' in req.body) maj.role = valeurParmi(req.body.role, 'role', ['admin', 'vendeur']);
  if ('boutique_id' in req.body) maj.boutique_id = entierOptionnel(req.body.boutique_id, 'boutique_id');
  if ('actif' in req.body) maj.actif = req.body.actif ? 1 : 0;
  if ('mot_de_passe' in req.body) {
    // Mot de passe réinitialisé par un admin : il le connaît, l'utilisateur
    // devra donc le changer à sa prochaine connexion.
    maj.mot_de_passe_hash = bcrypt.hashSync(validerNouveauMotDePasse(req.body.mot_de_passe), 10);
    maj.doit_changer_mdp = 1;
  }
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  // Filet de sécurité : ne pas se retirer soi-même le dernier accès admin.
  const futurRole = maj.role ?? cible.role;
  const futurActif = 'actif' in maj ? maj.actif : cible.actif;
  if (cible.role === 'admin' && (futurRole !== 'admin' || !futurActif)) {
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM utilisateur WHERE role = 'admin' AND actif = 1 AND id <> ?").get(id);
    if (n === 0) throw ApiError.badRequest('Impossible : ce compte est le dernier administrateur actif.');
  }

  db.prepare(`UPDATE utilisateur SET ${Object.keys(maj).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`)
    .run({ ...maj, id });

  res.json({
    utilisateur: db.prepare(`
      SELECT u.id, u.nom, u.email, u.role, u.boutique_id, u.actif, u.doit_changer_mdp, b.nom AS boutique_nom
        FROM utilisateur u LEFT JOIN boutique b ON b.id = u.boutique_id WHERE u.id = ?
    `).get(id),
  });
}));

// --- Règles de relance ------------------------------------------------------

router.get('/regles-relance', asyncHandler(async (_req, res) => {
  res.json({
    regles: getDb().prepare(`
      SELECT * FROM regle_relance
       ORDER BY domaine,
                CASE scope_type WHEN 'patine' THEN 1 WHEN 'collection' THEN 2 ELSE 3 END,
                scope_valeur
    `).all(),
  });
}));

/**
 * PUT /api/admin/regles-relance/global — modifie le délai global d'un domaine
 * (`soin` par défaut, ou `fournisseur` pour le suivi des commandes MTO).
 *
 * Ne recalcule pas les rappels déjà ouverts : ils ont été créés avec le délai
 * en vigueur au moment de la vente, les redater après coup fausserait le suivi.
 * Le nouveau délai s'applique aux paires enregistrées ensuite.
 */
router.put('/regles-relance/global', exigerRole('admin'), asyncHandler(async (req, res) => {
  const delai = entierObligatoire(req.body?.delai_mois, 'delai_mois', { min: 1, max: 120 });
  const domaine = valeurParmi(req.body?.domaine, 'domaine', DOMAINES_RELANCE,
    { obligatoire: false, defaut: 'soin' });

  const db = getDb();
  db.prepare(`
    INSERT INTO regle_relance (domaine, scope_type, scope_valeur, delai_mois)
    VALUES (@domaine, 'global', NULL, @delai)
    ON CONFLICT(domaine, scope_type, IFNULL(scope_valeur, ''))
      DO UPDATE SET delai_mois = @delai, actif = 1, updated_at = datetime('now')
  `).run({ delai, domaine });

  res.json({
    regle: db.prepare(
      "SELECT * FROM regle_relance WHERE domaine = ? AND scope_type = 'global'",
    ).get(domaine),
  });
}));

// --- Paramètres généraux ----------------------------------------------------

router.get('/parametres', asyncHandler(async (_req, res) => {
  res.json({ parametres: lireParametres() });
}));

/**
 * PUT /api/admin/parametres — dates des relances de collection des VIP.
 * Les rappels annuels déjà ouverts ne sont pas redatés, comme pour les délais
 * de relance : la nouvelle date s'appliquera à la reconduction suivante.
 */
router.put('/parametres', exigerRole('admin'), asyncHandler(async (req, res) => {
  const modifiables = ['collection_hiver_jour', 'collection_ete_jour'];
  const aEcrire = modifiables.filter((cle) => cle in (req.body ?? {}));
  if (aEcrire.length === 0) throw ApiError.badRequest('Aucun paramètre modifiable fourni.');

  for (const cle of aEcrire) {
    const valeur = texteObligatoire(req.body[cle], cle, { max: 5 });
    if (!estJourMois(valeur)) {
      throw ApiError.badRequest(`Le paramètre "${cle}" doit être une date au format MM-JJ.`);
    }
    ecrireParametre(cle, valeur);
  }

  res.json({ parametres: lireParametres() });
}));

export default router;
