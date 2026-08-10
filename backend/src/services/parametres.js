import { getDb } from '../db/index.js';

const DEFAUTS = {
  collection_hiver_jour: '09-01',
  collection_ete_jour: '03-01',
};

export function lireParametre(cle) {
  const ligne = getDb().prepare('SELECT valeur FROM parametre WHERE cle = ?').get(cle);
  return ligne?.valeur ?? DEFAUTS[cle] ?? null;
}

export function lireParametres() {
  const lignes = getDb().prepare('SELECT cle, valeur, libelle FROM parametre ORDER BY cle').all();
  return Object.fromEntries(lignes.map((l) => [l.cle, l.valeur]));
}

export function ecrireParametre(cle, valeur) {
  getDb().prepare(`
    INSERT INTO parametre (cle, valeur) VALUES (@cle, @valeur)
    ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur, updated_at = datetime('now')
  `).run({ cle, valeur });
  return lireParametre(cle);
}

export { DEFAUTS as PARAMETRES_PAR_DEFAUT };
