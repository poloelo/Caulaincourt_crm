const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function estDateIso(valeur) {
  if (typeof valeur !== 'string' || !ISO_DATE.test(valeur)) return false;
  const [a, m, j] = valeur.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

// Fuseau des boutiques. La date « du jour » décide de ce qui est en retard :
// calculée en UTC, elle restait sur la veille entre minuit et 1 h (2 h l'été)
// à Paris. Lu directement dans l'environnement pour ne pas créer de
// dépendance de ce module utilitaire vers la configuration.
const FUSEAU = process.env.FUSEAU_HORAIRE || 'Europe/Paris';
// Le format suédois produit nativement « AAAA-MM-JJ ».
const formatteurIso = new Intl.DateTimeFormat('sv-SE', {
  timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Date du jour (AAAA-MM-JJ) dans le fuseau des boutiques. */
export function aujourdhui(maintenant = new Date()) {
  return formatteurIso.format(maintenant);
}

/**
 * Ajoute un nombre de mois à une date ISO 'YYYY-MM-DD'.
 * Le jour est ramené au dernier jour du mois cible s'il n'existe pas
 * (31 janvier + 1 mois => 28/29 février, et non le 2/3 mars).
 */
export function ajouterMois(dateIso, mois) {
  if (!estDateIso(dateIso)) throw new TypeError(`Date ISO attendue, reçu: ${dateIso}`);
  const [a, m, j] = dateIso.split('-').map(Number);
  const totalMois = (a * 12) + (m - 1) + mois;
  const anneeCible = Math.floor(totalMois / 12);
  const moisCible = totalMois % 12;
  const dernierJour = new Date(Date.UTC(anneeCible, moisCible + 1, 0)).getUTCDate();
  const jourCible = Math.min(j, dernierJour);
  return [
    String(anneeCible).padStart(4, '0'),
    String(moisCible + 1).padStart(2, '0'),
    String(jourCible).padStart(2, '0'),
  ].join('-');
}

const JOUR_MOIS = /^\d{2}-\d{2}$/;

export function estJourMois(valeur) {
  if (typeof valeur !== 'string' || !JOUR_MOIS.test(valeur)) return false;
  const [m, j] = valeur.split('-').map(Number);
  return m >= 1 && m <= 12 && j >= 1 && j <= 31;
}

/**
 * Date 'YYYY-MM-DD' pour un jour/mois donné dans une année donnée, en ramenant
 * le jour au dernier jour du mois s'il n'existe pas : un anniversaire au 29
 * février tombe le 28 les années non bissextiles.
 */
export function dateDansAnnee(annee, jourMois) {
  const [mois, jour] = jourMois.split('-').map(Number);
  const dernierJour = new Date(Date.UTC(annee, mois, 0)).getUTCDate();
  return [
    String(annee).padStart(4, '0'),
    String(mois).padStart(2, '0'),
    String(Math.min(jour, dernierJour)).padStart(2, '0'),
  ].join('-');
}

/**
 * Prochaine occurrence d'un jour/mois ('MM-DD') à partir d'une date de
 * référence incluse : l'année en cours si la date n'est pas encore passée,
 * l'année suivante sinon.
 */
export function prochaineOccurrenceAnnuelle(jourMois, depuis) {
  if (!estJourMois(jourMois)) throw new TypeError(`Jour/mois MM-JJ attendu, reçu: ${jourMois}`);
  const reference = depuis ?? aujourdhui();
  const annee = Number(reference.slice(0, 4));
  const candidat = dateDansAnnee(annee, jourMois);
  return candidat >= reference ? candidat : dateDansAnnee(annee + 1, jourMois);
}

/** Ajoute (ou retire, si négatif) un nombre de jours à une date ISO. */
export function ajouterJours(dateIso, jours) {
  return new Date(Date.parse(`${dateIso}T00:00:00Z`) + (jours * 86_400_000))
    .toISOString().slice(0, 10);
}

/** Le lendemain d'une date ISO. */
export const jourSuivant = (dateIso) => ajouterJours(dateIso, 1);

/** Nombre de jours entre deux dates ISO (b - a). Négatif si b est antérieure. */
export function diffJours(a, b) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}
