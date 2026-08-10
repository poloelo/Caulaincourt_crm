const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function estDateIso(valeur) {
  if (typeof valeur !== 'string' || !ISO_DATE.test(valeur)) return false;
  const [a, m, j] = valeur.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

export function aujourdhui() {
  return new Date().toISOString().slice(0, 10);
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

/** Nombre de jours entre deux dates ISO (b - a). Négatif si b est antérieure. */
export function diffJours(a, b) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}
