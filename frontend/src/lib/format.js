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
  fournisseur: 'Fournisseur',
  renouvellement: 'Renouvellement',
  anniversaire: 'Anniversaire',
  collection_hiver: 'Collection hiver',
  collection_ete: 'Collection été',
  libre: 'Personnalisé',
  autre: 'Autre',
};

/** Couleur d'accent d'un type de rappel, partagée par le calendrier et les listes. */
export const TON_TYPE_RAPPEL = {
  soin: 'soin',
  fournisseur: 'fournisseur',
  renouvellement: 'soin',
  anniversaire: 'vip',
  collection_hiver: 'vip',
  collection_ete: 'vip',
  libre: 'libre',
  autre: 'libre',
};

/** Intitulé affiché d'un rappel : son libellé s'il en a un, sinon son type. */
export function titreRappel(rappel) {
  return rappel.libelle || LIBELLE_TYPE_RAPPEL[rappel.type] || 'Rappel';
}

export const LIBELLE_VISIBILITE = {
  perso: 'Perso',
  boutique: 'Boutique',
  globale: 'Globale',
};

export const AIDE_VISIBILITE = {
  perso: 'Visible de vous seul, y compris des administrateurs.',
  boutique: 'Visible de toute l’équipe de la boutique, et des administrateurs.',
  globale: 'Visible de toutes les boutiques.',
};

const formatteurJourMois = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'long' });

/** Affiche un anniversaire sans l'année : « 22 novembre ». */
export function formatAnniversaire(iso) {
  if (!iso) return null;
  return formatteurJourMois.format(new Date(`${iso.slice(0, 10)}T12:00:00`));
}

/**
 * Date locale du poste (AAAA-MM-JJ). Pas `toISOString()`, qui donne la date
 * UTC : entre minuit et 1 h à Paris, elle valait encore la veille.
 */
export const dateLocaleIso = (d) => [
  d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'),
].join('-');

export const dateDuJour = () => dateLocaleIso(new Date());
