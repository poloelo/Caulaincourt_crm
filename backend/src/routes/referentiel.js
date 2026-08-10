import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler } from '../utils/erreurs.js';
import { texteOptionnel, entierOptionnel, valeurParmi } from '../utils/validation.js';

const router = Router();

// GET /api/referentiel/modeles?q=&collection_id=
router.get('/modeles', asyncHandler(async (req, res) => {
  const q = texteOptionnel(req.query.q, 'q', { max: 100 });
  const collectionId = entierOptionnel(req.query.collection_id, 'collection_id');
  const limite = entierOptionnel(req.query.limite, 'limite', { min: 1, max: 500 }) ?? 500;

  const conditions = ['m.actif = 1'];
  const params = { limite };
  if (q) { conditions.push('m.nom LIKE @like COLLATE NOCASE'); params.like = `%${q}%`; }
  if (collectionId !== null) { conditions.push('m.collection_id = @collection_id'); params.collection_id = collectionId; }

  res.json({
    modeles: getDb().prepare(`
      SELECT m.id, m.nom, m.collection_id, c.nom AS collection, m.prix_indicatif_min,
             m.prix_indicatif_max, m.nb_variantes_patine, m.statut
        FROM modele m JOIN collection c ON c.id = m.collection_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.ordre, m.nom COLLATE NOCASE
       LIMIT @limite
    `).all(params),
  });
}));

// GET /api/referentiel/collections — collections + taxonomie (types/formes/constructions)
router.get('/collections', asyncHandler(async (_req, res) => {
  const db = getDb();
  const collections = db.prepare(`
    SELECT c.id, c.nom, c.slug, c.url,
           (SELECT COUNT(*) FROM modele m WHERE m.collection_id = c.id AND m.actif = 1) AS nb_modeles
      FROM collection c ORDER BY c.ordre, c.nom
  `).all();
  const taxonomie = db.prepare('SELECT collection_id, axe, valeur FROM collection_taxonomie ORDER BY axe, valeur').all();

  res.json({
    collections: collections.map((c) => ({
      ...c,
      types: taxonomie.filter((t) => t.collection_id === c.id && t.axe === 'type').map((t) => t.valeur),
      formes: taxonomie.filter((t) => t.collection_id === c.id && t.axe === 'forme').map((t) => t.valeur),
      constructions: taxonomie.filter((t) => t.collection_id === c.id && t.axe === 'construction').map((t) => t.valeur),
    })),
  });
}));

// GET /api/referentiel/valeurs — patines, matières, types de soin, couleurs
router.get('/valeurs', asyncHandler(async (req, res) => {
  const axe = valeurParmi(req.query.axe, 'axe', ['patine', 'matiere', 'type_soin', 'couleur'],
    { obligatoire: false });
  const lignes = getDb().prepare(`
    SELECT axe, valeur FROM ref_valeur
     WHERE actif = 1 ${axe ? 'AND axe = ?' : ''}
     ORDER BY axe, ordre, valeur
  `).all(...(axe ? [axe] : []));

  const parAxe = {};
  for (const l of lignes) (parAxe[l.axe] ??= []).push(l.valeur);
  res.json({ valeurs: parAxe });
}));

export default router;
