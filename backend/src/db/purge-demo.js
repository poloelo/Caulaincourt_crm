/**
 * Retrait du jeu de démonstration d'une base déjà en service
 * (`npm run demo:purge`).
 *
 * Le seed est **additif** : il n'écrit que des INSERT, jamais de DELETE. Passer
 * `SEED_DEMO` à false empêche d'en créer de nouveaux, mais ne retire pas ceux
 * déjà en base. Ce script est le chemin de sortie pour une base qui a été
 * seedée avec la démo activée et dans laquelle de vraies données ont commencé
 * à être saisies — cas où `npm run db:reset` n'est pas envisageable puisqu'il
 * détruit tout.
 *
 * Par défaut il ne fait que **constater** : rien n'est supprimé sans
 * `--appliquer`.
 *
 *   npm run demo:purge                # ce qui serait supprimé
 *   npm run demo:purge -- --appliquer
 *
 * Ce qui est reconnaissable, et ce qui ne l'est pas :
 *
 *   - Les **clients** de démo portent tous un email en `@example.com`, domaine
 *     réservé par la RFC 2606. Le critère est sûr. Les supprimer emporte en
 *     cascade leurs commandes, paires, soins et rappels (contraintes
 *     ON DELETE CASCADE du schéma) : c'est l'essentiel du volume.
 *
 *   - Le **stock**, les **événements** et les **notes** n'ont pas de marqueur.
 *     On ne retire donc que les lignes encore *rigoureusement identiques* à ce
 *     que le seed a écrit. Une ligne retouchée par l'équipe est considérée
 *     comme sienne : elle est signalée, jamais supprimée.
 */
import { getDb, closeDb } from './index.js';
import { MARQUEURS_DEMO } from './demo.js';

const {
  SUFFIXE_EMAIL, ARTICLES_STOCK, QUANTITES_STOCK, EVENEMENTS, NOTES_BOUTIQUE,
} = MARQUEURS_DEMO;

/** Clients de démonstration, avec le volume qu'emporterait leur suppression. */
export function detecterClients(db = getDb()) {
  return db.prepare(`
    SELECT c.id, c.nom, c.prenom, c.email, b.nom AS boutique_nom,
           (SELECT COUNT(*) FROM commande o WHERE o.client_id = c.id) AS commandes,
           (SELECT COUNT(*) FROM paire p    WHERE p.client_id = c.id) AS paires,
           (SELECT COUNT(*) FROM rappel r   WHERE r.client_id = c.id) AS rappels,
           (SELECT COUNT(*) FROM soin s JOIN paire p ON p.id = s.paire_id
             WHERE p.client_id = c.id)                                AS soins
      FROM client c
      JOIN boutique b ON b.id = c.boutique_referente_id
     WHERE c.email LIKE @motif
     ORDER BY b.nom, c.nom
  `).all({ motif: `%${SUFFIXE_EMAIL}` });
}

/**
 * Articles de stock issus de la démo, **quantité comprise dans le critère**.
 *
 * Un article dont la quantité a bougé est un article que l'équipe a adopté
 * comme son stock réel : le supprimer effacerait un inventaire. Il est signalé
 * (`ajustes`) et conservé. Même principe que pour les notes et les événements —
 * on ne retire que ce qui est resté rigoureusement tel que le seed l'a écrit.
 */
export function detecterStock(db = getDb()) {
  const boutiques = db.prepare('SELECT id, nom FROM boutique ORDER BY id').all();
  const stmt = db.prepare(`
    SELECT a.id, a.nom, a.quantite, b.nom AS boutique_nom
      FROM stock_article a JOIN boutique b ON b.id = a.boutique_id
     WHERE a.boutique_id = ? AND a.nom = ? AND a.categorie = ?
       AND IFNULL(a.unite, '') = ? AND IFNULL(a.seuil_alerte, -1) = ?
  `);

  const intacts = [];
  const ajustes = [];
  boutiques.forEach((boutique, b) => {
    ARTICLES_STOCK.forEach(([nom, categorie, unite, seuil], i) => {
      const attendue = QUANTITES_STOCK[b % QUANTITES_STOCK.length][i];
      for (const article of stmt.all(boutique.id, nom, categorie, unite, seuil)) {
        (article.quantite === attendue ? intacts : ajustes)
          .push({ ...article, quantite_seed: attendue });
      }
    });
  });
  return { intacts, ajustes };
}

/** Événements dont le titre, l'heure, la note et la visibilité sont ceux du seed. */
export function detecterEvenements(db = getDb()) {
  const stmt = db.prepare(`
    SELECT e.id, e.titre, e.date, e.visibilite, b.nom AS boutique_nom
      FROM evenement e JOIN boutique b ON b.id = e.boutique_id
     WHERE e.titre = ? AND e.visibilite = ?
       AND IFNULL(e.heure, '') = ? AND IFNULL(e.note, '') = ?
  `);
  return EVENEMENTS.flatMap((e) => stmt.all(e.titre, e.visibilite, e.heure ?? '', e.note ?? ''));
}

/** Notes d'organisation dont le contenu n'a pas été touché depuis le seed. */
export function detecterNotes(db = getDb()) {
  const stmt = db.prepare(`
    SELECT n.boutique_id, b.nom AS boutique_nom
      FROM note_boutique n JOIN boutique b ON b.id = n.boutique_id
     WHERE n.contenu = ?
  `);
  return NOTES_BOUTIQUE.flatMap((contenu) => stmt.all(contenu));
}

export function purger({ appliquer = false, silencieux = false } = {}) {
  const db = getDb();
  const log = (...a) => { if (!silencieux) console.log(...a); };

  const clients = detecterClients(db);
  const { intacts: stock, ajustes: stockAjuste } = detecterStock(db);
  const evenements = detecterEvenements(db);
  const notes = detecterNotes(db);

  const total = db.prepare('SELECT COUNT(*) AS n FROM client').get().n;
  const cumul = clients.reduce((acc, c) => ({
    commandes: acc.commandes + c.commandes,
    paires: acc.paires + c.paires,
    soins: acc.soins + c.soins,
    rappels: acc.rappels + c.rappels,
  }), { commandes: 0, paires: 0, soins: 0, rappels: 0 });

  log(`[purge] clients en base            : ${total}`);
  log(`[purge] dont clients de démo       : ${clients.length}`
    + ` (email en ${SUFFIXE_EMAIL})`);
  log(`[purge] emportés en cascade        : ${cumul.commandes} commandes,`
    + ` ${cumul.paires} paires, ${cumul.soins} soins, ${cumul.rappels} rappels`);
  log(`[purge] articles de stock de démo  : ${stock.length}`
    + (stockAjuste.length ? ` (+ ${stockAjuste.length} dont la quantité a bougé — conservés)` : ''));
  log(`[purge] événements de démo         : ${evenements.length}`);
  log(`[purge] notes de boutique de démo  : ${notes.length}`);

  if (stockAjuste.length > 0) {
    log('\n— Stock conservé : quantité ajustée depuis le seed —');
    for (const a of stockAjuste) {
      log(`  ${a.nom} (${a.boutique_nom}) · ${a.quantite} au lieu de ${a.quantite_seed}`);
    }
    log('  Ces articles servent de stock réel : à supprimer depuis l’écran Stock si besoin.');
  }

  if (clients.length > 0) {
    log('\n— Clients de démonstration —');
    for (const c of clients) {
      log(`  #${c.id} ${[c.prenom, c.nom].filter(Boolean).join(' ')} — ${c.boutique_nom}`
        + ` · ${c.email} · ${c.paires} paire(s), ${c.rappels} rappel(s)`);
    }
  }

  const restant = total - clients.length;
  if (clients.length > 0) {
    log(`\n  ${restant} client(s) ne portent pas ce marqueur et ne seront pas touchés.`);
  }

  if (!appliquer) {
    if (clients.length + stock.length + evenements.length + notes.length === 0) {
      log('\n[purge] aucune donnée de démonstration détectée.');
    } else {
      log('\n[purge] constat seul. Relancez avec « -- --appliquer » pour supprimer.');
    }
    return {
      clients, stock, stockAjuste, evenements, notes, cumul, supprime: false,
    };
  }

  db.transaction(() => {
    const delClient = db.prepare('DELETE FROM client WHERE id = ?');
    for (const c of clients) delClient.run(c.id);

    const delStock = db.prepare('DELETE FROM stock_article WHERE id = ?');
    for (const a of stock) delStock.run(a.id);

    const delEvt = db.prepare('DELETE FROM evenement WHERE id = ?');
    for (const e of evenements) delEvt.run(e.id);

    const delNote = db.prepare('DELETE FROM note_boutique WHERE boutique_id = ?');
    for (const n of notes) delNote.run(n.boutique_id);
  })();

  log(`\n[purge] supprimés : ${clients.length} clients (et leurs ${cumul.paires} paires,`
    + ` ${cumul.soins} soins, ${cumul.rappels} rappels), ${stock.length} articles,`
    + ` ${evenements.length} événements, ${notes.length} notes.`);
  log(`[purge] clients restants : ${db.prepare('SELECT COUNT(*) AS n FROM client').get().n}`);

  return {
    clients, stock, stockAjuste, evenements, notes, cumul, supprime: true,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  purger({ appliquer: process.argv.includes('--appliquer') });
  closeDb();
}
