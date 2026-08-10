import { Router } from 'express';
import { getDb } from '../db/index.js';
import { ApiError, asyncHandler } from '../utils/erreurs.js';
import {
  texteObligatoire, texteOptionnel, entierObligatoire, entierOptionnel, valeurParmi,
} from '../utils/validation.js';
import { boutiqueDePortee, verifierEcritureBoutique, estAdmin } from '../middleware/auth.js';

const router = Router();

export const CATEGORIES = ['teinture', 'creme', 'cirage', 'accessoire'];

const SELECT_ARTICLE = `
  SELECT a.*, b.nom AS boutique_nom,
         CASE WHEN a.seuil_alerte IS NOT NULL AND a.quantite <= a.seuil_alerte
              THEN 1 ELSE 0 END AS sous_seuil
    FROM stock_article a
    JOIN boutique b ON b.id = a.boutique_id
`;

function getArticle(id) {
  const article = getDb().prepare(`${SELECT_ARTICLE} WHERE a.id = ?`).get(id);
  if (!article) throw ApiError.notFound('Article introuvable.');
  return article;
}

function verifierEcriture(req, article) {
  if (estAdmin(req)) return;
  if (article.boutique_id !== req.utilisateur.boutique_id) {
    throw ApiError.forbidden('Cet article appartient au stock d’une autre boutique.');
  }
}

// GET /api/stock
router.get('/', asyncHandler(async (req, res) => {
  const boutiqueId = boutiqueDePortee(req);
  const categorie = valeurParmi(req.query.categorie, 'categorie', CATEGORIES, { obligatoire: false });
  const sousSeuil = req.query.sous_seuil === 'true';

  const conditions = [];
  const params = {};
  if (boutiqueId !== null) { conditions.push('a.boutique_id = @boutique_id'); params.boutique_id = boutiqueId; }
  if (categorie) { conditions.push('a.categorie = @categorie'); params.categorie = categorie; }
  if (sousSeuil) conditions.push('a.seuil_alerte IS NOT NULL AND a.quantite <= a.seuil_alerte');
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const articles = getDb().prepare(`
    ${SELECT_ARTICLE} ${where}
     ORDER BY sous_seuil DESC, a.categorie, a.nom COLLATE NOCASE
  `).all(params);

  res.json({
    articles,
    categories: CATEGORIES,
    nb_alertes: articles.filter((a) => a.sous_seuil).length,
  });
}));

router.post('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const boutiqueId = verifierEcritureBoutique(
    req,
    entierOptionnel(req.body?.boutique_id, 'boutique_id') ?? req.utilisateur.boutique_id,
  );
  if (boutiqueId === null || boutiqueId === undefined) {
    throw ApiError.badRequest('Le champ "boutique_id" est obligatoire.');
  }

  const donnees = {
    nom: texteObligatoire(req.body?.nom, 'nom', { max: 120 }),
    categorie: valeurParmi(req.body?.categorie, 'categorie', CATEGORIES),
    quantite: entierOptionnel(req.body?.quantite, 'quantite', { min: 0, max: 100_000 }) ?? 0,
    unite: texteOptionnel(req.body?.unite, 'unite', { max: 20 }),
    seuil_alerte: entierOptionnel(req.body?.seuil_alerte, 'seuil_alerte', { min: 0, max: 100_000 }),
    boutique_id: boutiqueId,
    note: texteOptionnel(req.body?.note, 'note'),
  };

  if (db.prepare('SELECT 1 FROM stock_article WHERE boutique_id = ? AND nom = ? COLLATE NOCASE')
    .get(boutiqueId, donnees.nom)) {
    throw ApiError.conflict('Cet article existe déjà dans le stock de cette boutique.');
  }

  const info = db.prepare(`
    INSERT INTO stock_article (nom, categorie, quantite, unite, seuil_alerte, boutique_id, note)
    VALUES (@nom, @categorie, @quantite, @unite, @seuil_alerte, @boutique_id, @note)
  `).run(donnees);

  res.status(201).json({ article: getArticle(info.lastInsertRowid) });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const article = getArticle(entierObligatoire(req.params.id, 'id'));
  verifierEcriture(req, article);

  const maj = {};
  if ('nom' in req.body) maj.nom = texteObligatoire(req.body.nom, 'nom', { max: 120 });
  if ('categorie' in req.body) maj.categorie = valeurParmi(req.body.categorie, 'categorie', CATEGORIES);
  if ('quantite' in req.body) maj.quantite = entierObligatoire(req.body.quantite, 'quantite', { min: 0, max: 100_000 });
  if ('unite' in req.body) maj.unite = texteOptionnel(req.body.unite, 'unite', { max: 20 });
  if ('seuil_alerte' in req.body) {
    maj.seuil_alerte = entierOptionnel(req.body.seuil_alerte, 'seuil_alerte', { min: 0, max: 100_000 });
  }
  if ('note' in req.body) maj.note = texteOptionnel(req.body.note, 'note');
  if (Object.keys(maj).length === 0) throw ApiError.badRequest('Aucun champ à mettre à jour.');

  getDb().prepare(`
    UPDATE stock_article SET ${Object.keys(maj).map((k) => `${k} = @${k}`).join(', ')},
           updated_at = datetime('now')
     WHERE id = @id
  `).run({ ...maj, id: article.id });

  res.json({ article: getArticle(article.id) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const article = getArticle(entierObligatoire(req.params.id, 'id'));
  verifierEcriture(req, article);
  getDb().prepare('DELETE FROM stock_article WHERE id = ?').run(article.id);
  res.json({ ok: true });
}));

export default router;
