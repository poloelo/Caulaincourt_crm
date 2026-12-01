const CLE_TOKEN = 'caulaincourt_crm_token';

export const stockageToken = {
  lire: () => localStorage.getItem(CLE_TOKEN),
  ecrire: (token) => localStorage.setItem(CLE_TOKEN, token),
  effacer: () => localStorage.removeItem(CLE_TOKEN),
};

export class ErreurApi extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Déclenché sur 401 : l'AuthProvider écoute et déconnecte proprement. */
const EVENEMENT_SESSION_EXPIREE = 'crm:session-expiree';
export const surSessionExpiree = (handler) => {
  window.addEventListener(EVENEMENT_SESSION_EXPIREE, handler);
  return () => window.removeEventListener(EVENEMENT_SESSION_EXPIREE, handler);
};

/** Déclenché quand l'API exige un changement de mot de passe (réinitialisé par un admin en cours de session). */
const EVENEMENT_MDP_A_CHANGER = 'crm:mot-de-passe-a-changer';
export const surMotDePasseAChanger = (handler) => {
  window.addEventListener(EVENEMENT_MDP_A_CHANGER, handler);
  return () => window.removeEventListener(EVENEMENT_MDP_A_CHANGER, handler);
};

async function requete(methode, chemin, corps, { silencieuxSi401 = false } = {}) {
  const token = stockageToken.lire();
  const reponse = await fetch(`/api${chemin}`, {
    method: methode,
    headers: {
      ...(corps ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
  });

  if (reponse.status === 401 && !silencieuxSi401) {
    window.dispatchEvent(new CustomEvent(EVENEMENT_SESSION_EXPIREE));
  }

  const contenu = reponse.status === 204 ? null : await reponse.json().catch(() => null);
  if (reponse.status === 403 && contenu?.details?.code === 'MOT_DE_PASSE_A_CHANGER') {
    window.dispatchEvent(new CustomEvent(EVENEMENT_MDP_A_CHANGER));
  }
  if (!reponse.ok) {
    throw new ErreurApi(reponse.status, contenu?.erreur ?? `Erreur ${reponse.status}`, contenu?.details);
  }
  return contenu;
}

const qs = (params = {}) => {
  const usp = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(params)) {
    if (valeur !== undefined && valeur !== null && valeur !== '') usp.set(cle, valeur);
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
};

export const api = {
  login: (email, motDePasse) =>
    requete('POST', '/auth/login', { email, mot_de_passe: motDePasse }, { silencieuxSi401: true }),
  moi: () => requete('GET', '/auth/moi', null, { silencieuxSi401: true }),
  changerMotDePasse: (actuel, nouveau) =>
    requete('POST', '/auth/mot-de-passe', { mot_de_passe_actuel: actuel, nouveau_mot_de_passe: nouveau }),

  dashboard: (params) => requete('GET', `/dashboard${qs(params)}`),
  calendrier: (params) => requete('GET', `/dashboard/calendrier${qs(params)}`),

  clients: (params) => requete('GET', `/clients${qs(params)}`),
  client: (id) => requete('GET', `/clients/${id}`),
  creerClient: (donnees) => requete('POST', '/clients', donnees),
  majClient: (id, donnees) => requete('PATCH', `/clients/${id}`, donnees),
  supprimerClient: (id) => requete('DELETE', `/clients/${id}`),
  exporterClient: (id) => requete('GET', `/clients/${id}/export`),
  anonymiserClient: (id) => requete('POST', `/clients/${id}/anonymiser`),

  commandes: (params) => requete('GET', `/commandes${qs(params)}`),
  creerCommande: (donnees) => requete('POST', '/commandes', donnees),

  paires: (params) => requete('GET', `/paires${qs(params)}`),
  creerPaire: (donnees) => requete('POST', '/paires', donnees),
  majPaire: (id, donnees) => requete('PATCH', `/paires/${id}`, donnees),
  supprimerPaire: (id) => requete('DELETE', `/paires/${id}`),
  receptionnerPaire: (id, dateReception) =>
    requete('POST', `/paires/${id}/reception`, { date_reception: dateReception }),

  soins: (params) => requete('GET', `/soins${qs(params)}`),
  creerSoin: (donnees) => requete('POST', '/soins', donnees),
  supprimerSoin: (id) => requete('DELETE', `/soins/${id}`),

  rappels: (params) => requete('GET', `/rappels${qs(params)}`),
  creerRappel: (donnees) => requete('POST', '/rappels', donnees),
  majRappel: (id, donnees) => requete('PATCH', `/rappels/${id}`, donnees),
  reporterRappel: (id, donnees) => requete('POST', `/rappels/${id}/reporter`, donnees),
  supprimerRappel: (id) => requete('DELETE', `/rappels/${id}`),

  evenements: (params) => requete('GET', `/evenements${qs(params)}`),
  creerEvenement: (donnees) => requete('POST', '/evenements', donnees),
  majEvenement: (id, donnees) => requete('PATCH', `/evenements/${id}`, donnees),
  supprimerEvenement: (id) => requete('DELETE', `/evenements/${id}`),

  stock: (params) => requete('GET', `/stock${qs(params)}`),
  creerArticle: (donnees) => requete('POST', '/stock', donnees),
  majArticle: (id, donnees) => requete('PATCH', `/stock/${id}`, donnees),
  supprimerArticle: (id) => requete('DELETE', `/stock/${id}`),

  note: (params) => requete('GET', `/notes${qs(params)}`),
  ecrireNote: (donnees) => requete('PUT', '/notes', donnees),

  modeles: (params) => requete('GET', `/referentiel/modeles${qs(params)}`),
  collections: () => requete('GET', '/referentiel/collections'),
  valeurs: () => requete('GET', '/referentiel/valeurs'),

  boutiques: () => requete('GET', '/admin/boutiques'),
  creerBoutique: (donnees) => requete('POST', '/admin/boutiques', donnees),
  majBoutique: (id, donnees) => requete('PATCH', `/admin/boutiques/${id}`, donnees),
  utilisateurs: (params) => requete('GET', `/admin/utilisateurs${qs(params)}`),
  creerUtilisateur: (donnees) => requete('POST', '/admin/utilisateurs', donnees),
  majUtilisateur: (id, donnees) => requete('PATCH', `/admin/utilisateurs/${id}`, donnees),
  reglesRelance: () => requete('GET', '/admin/regles-relance'),
  majRegleGlobale: (delaiMois, domaine = 'soin') =>
    requete('PUT', '/admin/regles-relance/global', { delai_mois: delaiMois, domaine }),
  parametres: () => requete('GET', '/admin/parametres'),
  majParametres: (donnees) => requete('PUT', '/admin/parametres', donnees),
};
