const formatteurDate = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
const formatteurPrix = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export function formatDate(iso) {
  if (!iso) return '—';
  return formatteurDate.format(new Date(`${iso.slice(0, 10)}T12:00:00`));
}

export function formatPrix(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') return '—';
  return formatteurPrix.format(Number(valeur));
}

export function formatNomClient(client) {
  if (!client) return '—';
  const prenom = client.client_prenom ?? client.prenom ?? '';
  const nom = client.client_nom ?? client.nom ?? '';
  return `${prenom} ${nom}`.trim() || '—';
}

export function joursRestants(dateEcheance, aujourdhui) {
  const ms = Date.parse(`${dateEcheance}T00:00:00Z`) - Date.parse(`${aujourdhui}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Libellé + criticité d'une échéance, partagés par le dashboard et la file. */
export function echeanceLisible(dateEcheance, aujourdhui) {
  const jours = joursRestants(dateEcheance, aujourdhui);
  if (jours < 0) return { texte: `En retard de ${Math.abs(jours)} j`, niveau: 'retard' };
  if (jours === 0) return { texte: "Échéance aujourd'hui", niveau: 'aujourdhui' };
  if (jours <= 14) return { texte: `Dans ${jours} j`, niveau: 'proche' };
  return { texte: `Dans ${jours} j`, niveau: 'a_venir' };
}

export const LIBELLE_STATUT = {
  a_traiter: 'À traiter',
  traite: 'Traité',
  ignore: 'Ignoré',
};

export const LIBELLE_TYPE_RAPPEL = {
  soin: 'Soin',
  renouvellement: 'Renouvellement',
  autre: 'Autre',
};

export const dateDuJour = () => new Date().toISOString().slice(0, 10);
