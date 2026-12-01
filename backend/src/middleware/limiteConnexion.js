import { config } from '../config.js';
import { ApiError } from '../utils/erreurs.js';

/**
 * Limitation des tentatives de connexion, en mémoire.
 *
 * Deux compteurs d'échecs sur une fenêtre glissante :
 *   - par couple (IP, email) : protège un compte contre la devinette du mot
 *     de passe sans permettre à un tiers de verrouiller le compte de quelqu'un
 *     depuis une autre IP ;
 *   - par IP seule, plus large : freine le balayage de plusieurs comptes.
 *
 * En mémoire suffit : une seule instance d'API (SQLite mono-fichier), et un
 * redémarrage qui remet les compteurs à zéro n'ouvre rien d'exploitable.
 */
const echecs = new Map(); // clé -> tableau d'horodatages (ms)

const fenetreMs = () => config.connexion.fenetreMinutes * 60_000;

function recents(cle, maintenant) {
  const liste = (echecs.get(cle) ?? []).filter((t) => maintenant - t < fenetreMs());
  if (liste.length === 0) echecs.delete(cle);
  else echecs.set(cle, liste);
  return liste;
}

const cles = (ip, email) => ({
  compte: `c:${ip}|${String(email ?? '').trim().toLowerCase()}`,
  ip: `i:${ip}`,
});

/** Lève un 429 si l'une des deux limites est atteinte. */
export function verifierTentativesAutorisees(ip, email, maintenant = Date.now()) {
  const { compte, ip: cleIp } = cles(ip, email);
  const parCompte = recents(compte, maintenant);
  const parIp = recents(cleIp, maintenant);

  const bloquant = parCompte.length >= config.connexion.maxEchecsCompte ? parCompte
    : parIp.length >= config.connexion.maxEchecsIp ? parIp
      : null;
  if (!bloquant) return;

  const attenteMin = Math.max(1, Math.ceil((bloquant[0] + fenetreMs() - maintenant) / 60_000));
  throw ApiError.tropDeTentatives(
    `Trop de tentatives de connexion. Réessayez dans ${attenteMin} minute${attenteMin > 1 ? 's' : ''}.`,
    { attente_minutes: attenteMin },
  );
}

export function enregistrerEchec(ip, email, maintenant = Date.now()) {
  const { compte, ip: cleIp } = cles(ip, email);
  for (const cle of [compte, cleIp]) echecs.set(cle, [...recents(cle, maintenant), maintenant]);

  // Ménage occasionnel pour que la table ne grossisse pas indéfiniment.
  if (echecs.size > 10_000) for (const cle of echecs.keys()) recents(cle, maintenant);
}

/** Une connexion réussie efface les échecs du couple (IP, email). */
export function enregistrerSucces(ip, email) {
  echecs.delete(cles(ip, email).compte);
}

export function reinitialiserLimites() {
  echecs.clear();
}
