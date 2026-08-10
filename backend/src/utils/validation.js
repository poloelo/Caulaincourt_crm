import { ApiError } from './erreurs.js';
import { estDateIso } from './dates.js';

export function texteObligatoire(valeur, champ, { max = 255 } = {}) {
  if (typeof valeur !== 'string' || valeur.trim() === '') {
    throw ApiError.badRequest(`Le champ "${champ}" est obligatoire.`);
  }
  const propre = valeur.trim();
  if (propre.length > max) {
    throw ApiError.badRequest(`Le champ "${champ}" dépasse ${max} caractères.`);
  }
  return propre;
}

export function texteOptionnel(valeur, champ, { max = 2000 } = {}) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  if (typeof valeur !== 'string') throw ApiError.badRequest(`Le champ "${champ}" doit être du texte.`);
  const propre = valeur.trim();
  if (propre === '') return null;
  if (propre.length > max) throw ApiError.badRequest(`Le champ "${champ}" dépasse ${max} caractères.`);
  return propre;
}

export function dateObligatoire(valeur, champ) {
  if (!estDateIso(valeur)) {
    throw ApiError.badRequest(`Le champ "${champ}" doit être une date au format AAAA-MM-JJ.`);
  }
  return valeur;
}

export function dateOptionnelle(valeur, champ) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  return dateObligatoire(valeur, champ);
}

export function entierOptionnel(valeur, champ, { min = -Infinity, max = Infinity } = {}) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  const n = Number(valeur);
  if (!Number.isInteger(n)) throw ApiError.badRequest(`Le champ "${champ}" doit être un entier.`);
  if (n < min || n > max) throw ApiError.badRequest(`Le champ "${champ}" doit être entre ${min} et ${max}.`);
  return n;
}

export function entierObligatoire(valeur, champ, options) {
  const n = entierOptionnel(valeur, champ, options);
  if (n === null) throw ApiError.badRequest(`Le champ "${champ}" est obligatoire.`);
  return n;
}

export function decimalOptionnel(valeur, champ, { min = 0, max = 1_000_000 } = {}) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  const n = Number(valeur);
  if (!Number.isFinite(n)) throw ApiError.badRequest(`Le champ "${champ}" doit être un nombre.`);
  if (n < min || n > max) throw ApiError.badRequest(`Le champ "${champ}" doit être entre ${min} et ${max}.`);
  return n;
}

export function emailOptionnel(valeur, champ = 'email') {
  const propre = texteOptionnel(valeur, champ, { max: 255 });
  if (propre === null) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(propre)) {
    throw ApiError.badRequest(`Le champ "${champ}" n'est pas une adresse email valide.`);
  }
  return propre;
}

export function valeurParmi(valeur, champ, autorisees, { obligatoire = true, defaut = null } = {}) {
  if (valeur === undefined || valeur === null || valeur === '') {
    if (obligatoire && defaut === null) throw ApiError.badRequest(`Le champ "${champ}" est obligatoire.`);
    return defaut;
  }
  if (!autorisees.includes(valeur)) {
    throw ApiError.badRequest(`Le champ "${champ}" doit valoir : ${autorisees.join(', ')}.`);
  }
  return valeur;
}
