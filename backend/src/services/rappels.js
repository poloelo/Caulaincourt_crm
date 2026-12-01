import { getDb } from '../db/index.js';
import { config } from '../config.js';
import {
  ajouterMois, aujourdhui, prochaineOccurrenceAnnuelle, jourSuivant,
} from '../utils/dates.js';
import { lireParametre } from './parametres.js';

/** Types de rappel reconduits chaque année pour les clients VIP. */
export const TYPES_VIP = ['anniversaire', 'collection_hiver', 'collection_ete'];

/** Types rattachés à une paire, soumis à l'unicité « un ouvert par paire ». */
export const TYPES_PAIRE = ['soin', 'fournisseur'];

export const TYPES_RAPPEL = [
  'soin', 'fournisseur', 'renouvellement', ...TYPES_VIP, 'libre', 'autre',
];

/**
 * Résolution du délai de relance pour un domaine donné.
 *
 * Le MVP n'a qu'une règle 'global' par domaine (soin, fournisseur) mais la
 * résolution est déjà hiérarchique : patine > collection > global. Le jour où
 * l'admin voudra « Boots = 4 mois », il suffira d'insérer une ligne.
 */
export function resoudreDelaiMois({ domaine = 'soin', collection = null, typePatine = null } = {}) {
  const db = getDb();
  const regle = db.prepare(`
    SELECT delai_mois
      FROM regle_relance
     WHERE actif = 1
       AND domaine = ?
       AND (
            (scope_type = 'patine'     AND scope_valeur = ? COLLATE NOCASE)
         OR (scope_type = 'collection' AND scope_valeur = ? COLLATE NOCASE)
         OR  scope_type = 'global'
       )
     ORDER BY CASE scope_type WHEN 'patine' THEN 1 WHEN 'collection' THEN 2 ELSE 3 END
     LIMIT 1
  `).get(domaine, typePatine ?? '', collection ?? '');

  if (regle) return regle.delai_mois;
  // Aucune règle active pour ce domaine : défaut du domaine, et non le délai
  // de soin pour tout le monde.
  return domaine === 'fournisseur' ? config.delaiFournisseurMoisParDefaut : config.delaiSoinMoisParDefaut;
}

/** Date d'échéance du prochain soin pour une paire, à partir d'une date de référence. */
export function calculerEcheanceSoin(paire, dateReference = dateReferencePaire(paire)) {
  const delai = resoudreDelaiMois({
    domaine: 'soin',
    collection: paire.collection,
    typePatine: paire.type_patine,
  });
  return { dateEcheance: ajouterMois(dateReference, delai), delaiMois: delai };
}

/** Type de rappel qu'une paire doit porter, selon qu'elle est en stock ou MTO. */
export const typeRappelAttendu = (paire) => (paire.mto ? 'fournisseur' : 'soin');

/**
 * Échéance du rappel d'une paire, dans le domaine correspondant à sa nature.
 * Généralise `calculerEcheanceSoin` au suivi fournisseur des paires MTO.
 */
/**
 * Date à partir de laquelle court le délai du rappel d'une paire : la date de
 * réception pour une paire MTO arrivée (c'est la remise au client qui lance
 * le compte à rebours de l'entretien), la date d'achat sinon.
 */
export const dateReferencePaire = (paire) => (!paire.mto && paire.date_reception)
  || paire.date_achat;

export function calculerEcheancePaire(paire, dateReference = dateReferencePaire(paire)) {
  const delai = resoudreDelaiMois({
    domaine: typeRappelAttendu(paire),
    collection: paire.collection,
    typePatine: paire.type_patine,
  });
  return { dateEcheance: ajouterMois(dateReference, delai), delaiMois: delai };
}

export function rappelOuvertPourPaire(paireId, type = 'soin') {
  return getDb().prepare(`
    SELECT * FROM rappel WHERE paire_id = ? AND type = ? AND statut = 'a_traiter'
  `).get(paireId, type) ?? null;
}

export const rappelSoinOuvert = (paireId) => rappelOuvertPourPaire(paireId, 'soin');

export function getRappel(id) {
  return getDb().prepare('SELECT * FROM rappel WHERE id = ?').get(id) ?? null;
}

function insererRappel(donnees) {
  const info = getDb().prepare(`
    INSERT INTO rappel (client_id, paire_id, type, libelle, date_echeance, recurrence,
                        boutique_assignee_id, assigne_a, origine, commentaire)
    VALUES (@client_id, @paire_id, @type, @libelle, @date_echeance, @recurrence,
            @boutique_assignee_id, @assigne_a, @origine, @commentaire)
  `).run({
    paire_id: null,
    libelle: null,
    recurrence: 'aucune',
    assigne_a: null,
    origine: 'auto',
    commentaire: null,
    ...donnees,
  });
  return getRappel(info.lastInsertRowid);
}

/**
 * Crée le rappel attaché à une paire, selon qu'elle est en stock ou MTO :
 *   - paire normale → rappel « soin »        à date_achat + délai soin
 *   - paire MTO     → rappel « fournisseur » à date_achat + délai fournisseur
 *
 * Une commande MTO ne déclenche pas de rappel de soin : la paire n'est pas
 * encore au pied du client, la relance d'entretien n'aurait pas de sens. Le
 * rappel de soin sera créé à la main (ou par une future réception de commande).
 *
 * Idempotent : si un rappel du même type est déjà ouvert sur la paire, on ne
 * crée rien — l'index unique partiel garantit l'invariant même en cas de
 * double soumission concurrente.
 */
export function genererRappelPaire(paire, { origine = 'auto', dateReference } = {}) {
  const mto = Boolean(paire.mto);
  const type = mto ? 'fournisseur' : 'soin';

  const existant = rappelOuvertPourPaire(paire.id, type);
  if (existant) return { rappel: existant, cree: false };

  const delaiMois = resoudreDelaiMois({
    domaine: mto ? 'fournisseur' : 'soin',
    collection: paire.collection,
    typePatine: paire.type_patine,
  });
  const dateEcheance = ajouterMois(dateReference ?? dateReferencePaire(paire), delaiMois);

  const rappel = insererRappel({
    client_id: paire.client_id,
    paire_id: paire.id,
    type,
    date_echeance: dateEcheance,
    boutique_assignee_id: paire.boutique_referente_id ?? paire.boutique_vente_id,
    origine,
    commentaire: mto
      ? `Suivi fournisseur à ${delaiMois} mois — ${paire.modele_libelle} (MTO)`
      : `Soin à ${delaiMois} mois — ${paire.modele_libelle}`,
  });

  return { rappel, cree: true };
}

/** Conservé pour la compatibilité : délègue à genererRappelPaire. */
export const genererRappelSoin = genererRappelPaire;

/**
 * Enregistrement d'un soin : le rappel « soin » ouvert de la paire est clôturé.
 *
 * Décision produit (DECISIONS.md #2) : PAS de régénération automatique du
 * rappel suivant. La boutique recrée un rappel à la main si elle le souhaite
 * (POST /api/rappels), ce que l'UI propose juste après la saisie du soin.
 */
export function cloturerRappelApresSoin(soin, utilisateurId) {
  const ouvert = rappelSoinOuvert(soin.paire_id);
  if (!ouvert) return null;

  getDb().prepare(`
    UPDATE rappel
       SET statut = 'traite',
           cloture_le = ?,
           cloture_par = ?,
           commentaire = TRIM(IFNULL(commentaire, '') || ' — clôturé par le soin « ' || ? || ' » du ' || ?),
           updated_at = datetime('now')
     WHERE id = ?
  `).run(soin.date_realisee, utilisateurId ?? null, soin.type_soin, soin.date_realisee, ouvert.id);

  return getRappel(ouvert.id);
}

/** Clôt un rappel ouvert en journalisant la raison dans son commentaire. */
function cloturerRappel(rappel, statut, raison, utilisateurId = null) {
  getDb().prepare(`
    UPDATE rappel
       SET statut = ?,
           cloture_le = ?,
           cloture_par = ?,
           commentaire = TRIM(IFNULL(commentaire, '') || ' — ' || ?),
           updated_at = datetime('now')
     WHERE id = ?
  `).run(statut, aujourdhui(), utilisateurId, raison, rappel.id);
  return getRappel(rappel.id);
}

/**
 * Remet le rappel d'une paire en accord avec l'état de la paire, après une
 * modification.
 *
 * Créer une paire génère le bon rappel ; la *modifier* ne le faisait pas, si
 * bien qu'une paire MTO livrée gardait son rappel fournisseur et n'obtenait
 * jamais de rappel de soin — elle sortait définitivement du suivi d'entretien,
 * sans erreur ni trace. C'est ce trou que cette fonction ferme.
 *
 * Trois situations, distinguées par les drapeaux passés par l'appelant :
 *
 *   - `mto` bascule de vrai à faux (la paire commandée est arrivée et repart au
 *     pied du client) : le suivi fournisseur a atteint son but, il est clos en
 *     « traité » ; le rappel de soin est créé ;
 *   - `mto` bascule de faux à vrai (correction d'une saisie : la paire était en
 *     fabrication depuis le début) : le rappel de soin n'avait pas lieu d'être,
 *     il est clos en « ignoré » ; le suivi fournisseur est créé ;
 *   - `date_achat` corrigée : le rappel ouvert est redaté depuis la nouvelle
 *     date, sans changer de type ni de statut.
 *
 * Un rappel déjà clôturé n'est jamais rouvert : corriger la date d'achat d'une
 * paire dont le soin a été fait ne doit pas ressusciter une relance traitée.
 *
 * @param {object} paire      la paire APRÈS mise à jour, avec `boutique_referente_id`
 * @param {object} changement `{ mtoModifie, dateAchatModifiee, utilisateurId }`
 * @returns {{ clos: object|null, cree: object|null, redate: object|null }}
 */
export function resynchroniserRappelPaire(paire, {
  mtoModifie = false, dateAchatModifiee = false, utilisateurId = null,
} = {}) {
  const resultat = { clos: null, cree: null, redate: null };
  if (!mtoModifie && !dateAchatModifiee) return resultat;

  const attendu = typeRappelAttendu(paire);
  const obsolete = attendu === 'soin' ? 'fournisseur' : 'soin';

  if (mtoModifie) {
    const aClore = rappelOuvertPourPaire(paire.id, obsolete);
    if (aClore) {
      resultat.clos = obsolete === 'fournisseur'
        ? cloturerRappel(aClore, 'traite', 'clôturé : la paire MTO a été réceptionnée', utilisateurId)
        : cloturerRappel(aClore, 'ignore', 'ignoré : la paire est passée en fabrication sur commande (MTO)', utilisateurId);
    }
  }

  const ouvert = rappelOuvertPourPaire(paire.id, attendu);

  if (!ouvert) {
    // On ne crée un rappel que sur un changement de nature de la paire : une
    // simple correction de date ne doit pas en faire réapparaître un que
    // l'équipe a déjà traité ou ignoré.
    if (mtoModifie) resultat.cree = genererRappelPaire(paire).rappel;
    return resultat;
  }

  if (dateAchatModifiee) {
    const { dateEcheance } = calculerEcheancePaire(paire);
    getDb().prepare(`
      UPDATE rappel SET date_echeance = ?, updated_at = datetime('now') WHERE id = ?
    `).run(dateEcheance, ouvert.id);
    resultat.redate = getRappel(ouvert.id);
  }

  return resultat;
}

// --- Rappels annuels des clients VIP ---------------------------------------

const LIBELLE_VIP = {
  anniversaire: 'Anniversaire client',
  collection_hiver: 'Sortie collection hiver',
  collection_ete: 'Sortie collection été',
};

/** Jour/mois ('MM-JJ') qui pilote chaque rappel VIP, ou null s'il est impossible. */
function jourMoisVip(type, client) {
  if (type === 'anniversaire') {
    return client.date_anniversaire ? client.date_anniversaire.slice(5) : null;
  }
  return lireParametre(type === 'collection_hiver' ? 'collection_hiver_jour' : 'collection_ete_jour');
}

/**
 * Crée les rappels annuels manquants d'un client VIP.
 *
 * Le rappel d'anniversaire n'est créé que si `date_anniversaire` est renseignée ;
 * il le sera à la première édition qui la renseigne. Les deux rappels de
 * collection ne dépendent que des paramètres de dates, donc toujours créés.
 */
export function genererRappelsVip(client, { origine = 'auto' } = {}) {
  if (!client.vip) return { crees: [], ignores: TYPES_VIP };

  const db = getDb();
  const crees = [];
  const ignores = [];

  for (const type of TYPES_VIP) {
    const dejaOuvert = db.prepare(`
      SELECT id FROM rappel WHERE client_id = ? AND type = ? AND statut = 'a_traiter'
    `).get(client.id, type);
    if (dejaOuvert) { ignores.push(type); continue; }

    const jourMois = jourMoisVip(type, client);
    if (!jourMois) { ignores.push(type); continue; }

    crees.push(insererRappel({
      client_id: client.id,
      type,
      libelle: LIBELLE_VIP[type],
      date_echeance: prochaineOccurrenceAnnuelle(jourMois, aujourdhui()),
      recurrence: 'annuelle',
      boutique_assignee_id: client.boutique_referente_id,
      origine,
      commentaire: `Client VIP — ${LIBELLE_VIP[type]}`,
    }));
  }

  return { crees, ignores };
}

/**
 * Retrait du statut VIP : les rappels annuels encore ouverts et générés
 * automatiquement sont supprimés — sans quoi ils se reconduiraient
 * indéfiniment pour un client qui n'est plus VIP. Les rappels VIP déjà traités
 * restent dans l'historique, et ceux créés à la main sont conservés.
 */
export function annulerRappelsVip(clientId) {
  const info = getDb().prepare(`
    DELETE FROM rappel
     WHERE client_id = ?
       AND statut = 'a_traiter'
       AND origine = 'auto'
       AND type IN (${TYPES_VIP.map(() => '?').join(', ')})
  `).run(clientId, ...TYPES_VIP);
  return info.changes;
}

/**
 * Reconduction d'un rappel annuel au moment de sa clôture (DECISIONS.md #6) :
 * la prochaine occurrence est calculée strictement après l'échéance close, ce
 * qui donne l'année suivante et reste juste même si le rappel est traité en
 * retard ou par avance.
 *
 * Le client doit toujours être VIP : clôturer un vieux rappel d'un client
 * redevenu ordinaire ne doit pas relancer le cycle.
 */
export function reconduireRappelAnnuel(rappel) {
  if (rappel.recurrence !== 'annuelle') return null;

  const client = getDb().prepare('SELECT * FROM client WHERE id = ?').get(rappel.client_id);
  if (!client?.vip) return null;

  const jourMois = jourMoisVip(rappel.type, client);
  if (!jourMois) return null;

  const dejaOuvert = getDb().prepare(`
    SELECT id FROM rappel WHERE client_id = ? AND type = ? AND statut = 'a_traiter'
  `).get(rappel.client_id, rappel.type);
  if (dejaOuvert) return null;

  return insererRappel({
    client_id: rappel.client_id,
    type: rappel.type,
    libelle: rappel.libelle ?? LIBELLE_VIP[rappel.type] ?? null,
    date_echeance: prochaineOccurrenceAnnuelle(jourMois, jourSuivant(rappel.date_echeance)),
    recurrence: 'annuelle',
    boutique_assignee_id: rappel.boutique_assignee_id,
    origine: 'auto',
    commentaire: rappel.commentaire?.startsWith('Client VIP')
      ? rappel.commentaire
      : `Client VIP — ${LIBELLE_VIP[rappel.type] ?? 'relance annuelle'}`,
  });
}

export { insererRappel };

// --- Statistiques -----------------------------------------------------------

/** Compteurs de la file d'attente, utilisés par les deux dashboards. */
export function statistiquesRappels({ boutiqueId = null } = {}) {
  const db = getDb();
  const today = aujourdhui();
  const filtre = boutiqueId ? 'AND boutique_assignee_id = ?' : '';
  const params = boutiqueId ? [boutiqueId] : [];

  const ligne = db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE statut = 'a_traiter')                        AS ouverts,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance < ?)  AS en_retard,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance = ?)  AS aujourdhui,
      COUNT(*) FILTER (WHERE statut = 'a_traiter' AND date_echeance <= ?) AS a_traiter_maintenant,
      COUNT(*) FILTER (WHERE statut = 'traite')                           AS traites,
      COUNT(*) FILTER (WHERE statut = 'ignore')                           AS ignores
    FROM rappel
    WHERE 1 = 1 ${filtre}
  `).get(today, today, today, ...params);

  return {
    ouverts: ligne.ouverts,
    en_retard: ligne.en_retard,
    aujourdhui: ligne.aujourdhui,
    a_traiter_maintenant: ligne.a_traiter_maintenant,
    a_venir: ligne.ouverts - ligne.a_traiter_maintenant,
    traites: ligne.traites,
    ignores: ligne.ignores,
  };
}
