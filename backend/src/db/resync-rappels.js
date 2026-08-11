/**
 * Rattrapage des rappels désynchronisés (`npm run rappels:resync`).
 *
 * Jusqu'à la correction du `PATCH /api/paires/:id`, modifier une paire ne
 * touchait pas à son rappel. Une base déjà en service peut donc contenir des
 * paires dont le rappel ouvert ne correspond plus à leur nature — typiquement
 * une paire MTO réceptionnée qui a gardé son suivi fournisseur et n'a jamais
 * obtenu de rappel de soin. Ce script les retrouve et les répare.
 *
 * Par défaut il ne fait que **constater** : rien n'est écrit sans `--appliquer`.
 *
 *   npm run rappels:resync              # diagnostic seul
 *   npm run rappels:resync -- --appliquer
 *
 * Deux familles de constats, traitées différemment :
 *
 *   1. Rappel du mauvais type — non ambigu, réparé par `--appliquer` : le
 *      rappel qui ne correspond plus est clos, celui qui manque est créé.
 *
 *   2. Échéance qui ne correspond pas à `date_achat + délai courant` — signalé,
 *      jamais corrigé automatiquement. L'écart peut venir d'une date d'achat
 *      modifiée (à corriger) comme d'un délai global changé depuis la vente
 *      (à ne surtout pas toucher : `DECISIONS.md` #1 pose que changer le délai
 *      ne redate pas les rappels ouverts). Les deux sont indiscernables après
 *      coup, donc c'est à un humain de trancher, paire par paire.
 */
import { getDb, closeDb } from './index.js';
import {
  resynchroniserRappelPaire, calculerEcheancePaire, typeRappelAttendu,
} from '../services/rappels.js';

const SELECT_PAIRE = `
  SELECT p.*, c.boutique_referente_id,
         c.nom AS client_nom, c.prenom AS client_prenom,
         b.nom AS boutique_nom
    FROM paire p
    JOIN client c   ON c.id = p.client_id
    JOIN boutique b ON b.id = p.boutique_vente_id
`;

const etiquette = (p) => `#${p.id} ${p.modele_libelle} — `
  + `${[p.client_prenom, p.client_nom].filter(Boolean).join(' ')} (${p.boutique_nom})`;

/**
 * Paires dont un rappel ouvert contredit leur nature : rappel `soin` sur une
 * paire MTO, ou `fournisseur` sur une paire en stock.
 */
export function detecterTypesIncoherents(db = getDb()) {
  return db.prepare(`
    ${SELECT_PAIRE}
    JOIN rappel r ON r.paire_id = p.id
   WHERE r.statut = 'a_traiter'
     AND r.type IN ('soin', 'fournisseur')
     AND r.type <> (CASE WHEN p.mto = 1 THEN 'fournisseur' ELSE 'soin' END)
   ORDER BY p.id
  `).all();
}

/**
 * Paires dont le rappel ouvert n'est pas à `date_achat + délai courant`.
 *
 * Les rappels reportés à la main sont exclus : leur échéance a été décalée
 * volontairement, la recalculer effacerait une décision de l'équipe.
 */
export function detecterEcheancesSuspectes(db = getDb()) {
  const lignes = db.prepare(`
    ${SELECT_PAIRE}
    JOIN rappel r ON r.paire_id = p.id
   WHERE r.statut = 'a_traiter'
     AND r.nb_reports = 0
     AND r.type = (CASE WHEN p.mto = 1 THEN 'fournisseur' ELSE 'soin' END)
   ORDER BY p.id
  `).all();

  const suspectes = [];
  for (const ligne of lignes) {
    const { dateEcheance } = calculerEcheancePaire(ligne);
    const ouvert = db.prepare(`
      SELECT id, date_echeance FROM rappel
       WHERE paire_id = ? AND type = ? AND statut = 'a_traiter'
    `).get(ligne.id, typeRappelAttendu(ligne));
    if (ouvert && ouvert.date_echeance !== dateEcheance) {
      suspectes.push({ ...ligne, echeance_actuelle: ouvert.date_echeance, echeance_calculee: dateEcheance });
    }
  }
  return suspectes;
}

export function rattraper({ appliquer = false, silencieux = false } = {}) {
  const db = getDb();
  const log = (...a) => { if (!silencieux) console.log(...a); };

  const incoherents = detecterTypesIncoherents(db);
  const suspectes = detecterEcheancesSuspectes(db);

  log(`[resync] paires examinées      : ${db.prepare('SELECT COUNT(*) AS n FROM paire').get().n}`);
  log(`[resync] rappels du mauvais type : ${incoherents.length}`);
  log(`[resync] échéances à vérifier    : ${suspectes.length}`);

  const repares = [];

  if (incoherents.length > 0) {
    log('\n— Rappels du mauvais type —');
    for (const p of incoherents) {
      const attendu = typeRappelAttendu(p);
      log(`  ${etiquette(p)}`);
      log(`      MTO=${p.mto} → attendu « ${attendu} », ouvert « ${attendu === 'soin' ? 'fournisseur' : 'soin'} »`);

      if (appliquer) {
        // Même chemin que le PATCH d'une paire : une seule implémentation de la
        // règle, pour que le rattrapage ne puisse pas diverger du flux normal.
        const resultat = db.transaction(
          () => resynchroniserRappelPaire(p, { mtoModifie: true }),
        )();
        log(`      → « ${resultat.clos?.type} » clos en ${resultat.clos?.statut}`
          + `, « ${resultat.cree?.type} » créé au ${resultat.cree?.date_echeance}`);
        repares.push({ paire_id: p.id, ...resultat });
      }
    }
  }

  if (suspectes.length > 0) {
    log('\n— Échéances à vérifier à la main (non modifiées) —');
    for (const p of suspectes) {
      log(`  ${etiquette(p)}`);
      log(`      achat ${p.date_achat} · échéance ${p.echeance_actuelle}`
        + ` · calcul actuel ${p.echeance_calculee}`);
    }
    log('\n  Un écart peut venir d’une date d’achat corrigée (à réaligner) ou d’un');
    log('  délai global modifié depuis la vente (à laisser tel quel). Le script ne');
    log('  tranche pas : corrigez depuis la fiche client les cas qui le méritent.');
  }

  if (!appliquer && incoherents.length > 0) {
    log('\n[resync] diagnostic seul. Relancez avec « -- --appliquer » pour réparer.');
  }
  if (incoherents.length === 0 && suspectes.length === 0) {
    log('\n[resync] rien à signaler : tous les rappels correspondent à leur paire.');
  }

  return { incoherents, suspectes, repares };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  rattraper({ appliquer: process.argv.includes('--appliquer') });
  closeDb();
}
