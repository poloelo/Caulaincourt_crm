/**
 * Jeu de démonstration (SEED_DEMO=true).
 *
 * Objectif : que la première ouverture ressemble à une vraie boutique après
 * quelques mois d'usage — pas à une base de test. Chaque client porte un
 * `scenario` explicite qui décide de l'état de son rappel, plutôt qu'un calcul
 * modulo illisible : on veut pouvoir dire « Mme Fontaine est en retard de deux
 * mois » en lisant la donnée.
 *
 * Chaque bloc est idempotent indépendamment : rejouer `npm run seed` ne
 * duplique rien et complète ce qui manque.
 */
import { ajouterJours, ajouterMois, aujourdhui } from '../utils/dates.js';
import { genererRappelPaire, genererRappelsVip } from '../services/rappels.js';

/**
 * Scénarios d'échéance. Chacun renvoie la date d'achat à poser pour que le
 * rappel généré (achat + délai) tombe où on le souhaite.
 */
const SCENARIOS = {
  retard_lourd: (today, delai) => ajouterMois(today, -(delai + 7)),
  retard: (today, delai) => ajouterMois(today, -(delai + 2)),
  aujourdhui: (today, delai) => ajouterMois(today, -delai),
  cette_semaine: (today, delai) => ajouterJours(ajouterMois(today, -delai), 4),
  ce_mois: (today, delai) => ajouterJours(ajouterMois(today, -delai), 18),
  trimestre: (today, delai) => ajouterMois(today, -delai + 3),
  futur: (today) => ajouterMois(today, -1),
  // États terminaux : la date d'achat est ancienne, le rappel est clôturé.
  traite: (today, delai) => ajouterMois(today, -(delai + 4)),
  ignore: (today, delai) => ajouterMois(today, -(delai + 3)),
  reporte: (today, delai) => ajouterMois(today, -(delai + 5)),
};

const sansAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '');
const email = (prenom, nom) => `${sansAccent(prenom)}.${sansAccent(nom)}`
  .toLowerCase().replace(/\s+/g, '-').concat('@example.com');

/**
 * 30 clients répartis volontairement de façon inégale : Montmartre est la
 * boutique historique (12 clients), Lyon la plus récente (4).
 * `b` = index de boutique, `paires` = nombre de paires de la commande.
 */
const CLIENTS = [
  // --- Montmartre (boutique historique) -------------------------------------
  { b: 0, nom: 'Marchand', prenom: 'Julien', tel: '06 12 34 56 78', vip: '1984-11-22', paires: 2, scenario: 'retard', notes: 'Fidèle depuis 2019, aime les patines foncées.' },
  { b: 0, nom: 'Fontaine', prenom: 'Isabelle', tel: '06 45 78 12 90', paires: 1, scenario: 'retard_lourd', notes: 'Injoignable au fixe, préfère les SMS.' },
  { b: 0, nom: 'Delaunay', prenom: 'Pierre', tel: '06 33 21 44 55', vip: '1971-02-14', paires: 3, scenario: 'aujourdhui', notes: 'Achète pour lui et pour son fils.' },
  { b: 0, nom: 'Nguyen', prenom: 'Camille', tel: '06 22 11 90 34', paires: 1, scenario: 'cette_semaine', notes: 'Pointure 39, sensible aux séries limitées.' },
  { b: 0, nom: 'Barbier', prenom: 'Thomas', tel: '07 61 22 08 43', paires: 2, scenario: 'traite', notes: '' },
  { b: 0, nom: 'Roussel', prenom: 'Anne-Sophie', tel: '06 88 45 12 03', vip: '1988-07-30', paires: 1, scenario: 'ce_mois', notes: 'Vient toujours accompagnée, bonne prescriptrice.' },
  { b: 0, nom: 'Meunier', prenom: 'Grégoire', tel: '07 12 45 66 09', paires: 1, scenario: 'reporte', notes: 'Trois relances sans réponse.' },
  { b: 0, nom: 'Chevallier', prenom: 'Louis', tel: '06 74 03 55 21', paires: 2, scenario: 'trimestre', mto: true, notes: 'Commande spéciale en cours à l’atelier.' },
  { b: 0, nom: 'Perrin', prenom: 'Mathilde', tel: '06 09 87 65 43', paires: 1, scenario: 'ignore', notes: 'A demandé à ne plus être relancée par téléphone.' },
  { b: 0, nom: 'Girard', prenom: 'Étienne', tel: '07 55 41 23 87', paires: 2, scenario: 'futur', notes: 'Collectionne les one-cut.' },
  { b: 0, nom: 'Lambert', prenom: 'Sarah', tel: '06 41 78 90 22', paires: 1, scenario: 'ce_mois', notes: '' },
  { b: 0, nom: 'Da Silva', prenom: 'Antoine', tel: '07 45 67 12 09', paires: 1, scenario: 'trimestre', notes: '' },

  // --- Marais ---------------------------------------------------------------
  { b: 1, nom: 'Berthier', prenom: 'Claire', tel: '06 78 45 23 11', vip: '1979-03-08', paires: 2, scenario: 'retard', notes: 'Achète souvent en fin d’année.' },
  { b: 1, nom: 'Okonkwo', prenom: 'Samuel', tel: '07 11 22 33 44', paires: 1, scenario: 'aujourdhui', notes: 'Demande systématiquement un entretien complet.' },
  { b: 1, nom: 'Rossi', prenom: 'Elena', tel: '06 90 12 45 67', paires: 3, scenario: 'cette_semaine', notes: '' },
  { b: 1, nom: 'Caron', prenom: 'Vincent', tel: '06 55 09 87 32', paires: 1, scenario: 'traite', notes: 'Jeune client, très actif sur les nouveautés.' },
  { b: 1, nom: 'Amrani', prenom: 'Yasmine', tel: '07 88 99 00 12', paires: 2, scenario: 'ce_mois', mto: true, notes: 'Paire MTO commandée pour un mariage.' },
  { b: 1, nom: 'Leclercq', prenom: 'Hugo', tel: '06 27 64 11 58', paires: 1, scenario: 'futur', notes: '' },
  { b: 1, nom: 'Baptiste', prenom: 'Marion', tel: '06 13 46 79 25', paires: 1, scenario: 'retard', notes: 'A déménagé, coordonnées à confirmer.' },
  { b: 1, nom: 'Tavernier', prenom: 'Alexandre', tel: '07 34 12 90 66', vip: '1975-12-03', paires: 2, scenario: 'trimestre', notes: 'Client corporate, facture au nom de sa société.' },

  // --- Saint-Germain --------------------------------------------------------
  { b: 2, nom: 'Lefèvre', prenom: 'Paul', tel: '06 33 90 44 55', paires: 1, scenario: 'aujourdhui', notes: '' },
  { b: 2, nom: 'Bonnet', prenom: 'Hélène', tel: '06 71 25 38 04', vip: '1983-08-27', paires: 2, scenario: 'ce_mois', notes: 'Aime les modèles à boucles.' },
  { b: 2, nom: 'Marchetti', prenom: 'Luca', tel: '07 09 55 12 76', paires: 1, scenario: 'retard_lourd', notes: 'Numéro souvent sur répondeur.' },
  { b: 2, nom: 'Duval', prenom: 'Christophe', tel: '06 82 47 30 19', paires: 3, scenario: 'futur', mto: true, notes: 'Trois paires commandées ensemble.' },
  { b: 2, nom: 'Sarr', prenom: 'Awa', tel: '07 46 82 11 90', paires: 1, scenario: 'cette_semaine', notes: '' },
  { b: 2, nom: 'Renaud', prenom: 'Béatrice', tel: '06 18 73 22 41', paires: 1, scenario: 'traite', notes: 'Entretien annuel systématique.' },

  // --- Lyon (ouverture récente) --------------------------------------------
  { b: 3, nom: 'Haddad', prenom: 'Nora', tel: '07 88 12 45 03', vip: '1990-01-16', paires: 1, scenario: 'aujourdhui', notes: '' },
  { b: 3, nom: 'Vasseur', prenom: 'Guillaume', tel: '06 62 04 88 17', paires: 2, scenario: 'ce_mois', notes: '' },
  { b: 3, nom: 'Poirier', prenom: 'Léa', tel: '06 95 31 07 24', paires: 1, scenario: 'reporte', notes: 'Deux rendez-vous manqués.' },
  { b: 3, nom: 'Schmitt', prenom: 'Nicolas', tel: '07 20 59 63 88', vip: '1981-06-11', paires: 2, scenario: 'trimestre', mto: true, notes: 'Première commande MTO à Lyon.' },
];

const ARTICLES_STOCK = [
  ['Teinture alcool marron', 'teinture', 'flacon', 3],
  ['Teinture alcool noir', 'teinture', 'flacon', 3],
  ['Teinture alcool acajou', 'teinture', 'flacon', 2],
  ['Crème surfine cognac', 'creme', 'pot', 4],
  ['Crème surfine incolore', 'creme', 'pot', 4],
  ['Crème surfine noir', 'creme', 'pot', 3],
  ['Cirage pâte noir', 'cirage', 'boîte', 4],
  ['Cirage pâte marron', 'cirage', 'boîte', 4],
  ['Lacets cirés 80 cm', 'accessoire', 'paire', 10],
  ['Embauchoirs cèdre', 'accessoire', 'paire', 6],
  ['Chiffons de lustrage', 'accessoire', 'lot', 5],
];

// Quantités par boutique, calées pour laisser une ou deux références sous leur
// seuil dans chaque boutique : assez pour voir l'alerte, pas assez pour que le
// tableau de bord ait l'air en panne de tout.
const QUANTITES_STOCK = [
  [8, 2, 5, 12, 7, 7, 9, 6, 24, 9, 11],
  [6, 5, 4, 9, 4, 5, 3, 8, 18, 8, 7],
  [7, 3, 6, 7, 5, 4, 6, 3, 14, 8, 9],
  [5, 4, 3, 6, 4, 5, 7, 6, 12, 4, 6],
];

const EVENEMENTS = [
  { titre: 'Journée patine sur mesure', jour: 6, heure: '10:00', visibilite: 'boutique', note: 'Atelier avec le patineur, sur rendez-vous.' },
  { titre: 'Inventaire consommables', jour: 12, heure: '09:00', visibilite: 'boutique', note: 'Avant réassort de fin de mois.' },
  { titre: 'Lancement collection hiver', jour: 22, heure: '18:30', visibilite: 'globale', note: 'Toutes boutiques — soirée clients VIP.' },
  { titre: 'Formation nouveaux vendeurs', jour: 27, heure: '14:00', visibilite: 'globale', note: 'Présentation du référentiel patines.' },
  { titre: 'Rappeler le fournisseur de semelles', jour: 9, heure: null, visibilite: 'perso', note: 'Relancer sur le retard de livraison.' },
  { titre: 'Préparer le brief d’équipe', jour: 18, heure: '08:30', visibilite: 'perso', note: null },
];

const NOTES_BOUTIQUE = [
  'À faire cette semaine :\n- Recompter le stock cirage avant le réassort\n- Briefer le nouveau vendeur sur les patines sur mesure\n- Remettre en vitrine les modèles Boston',
  'Organisation :\n- Prendre rendez-vous avec le cordonnier pour les ressemelages en attente\n- Vérifier les embauchoirs, il en manque en 44\n- Préparer la vitrine collection hiver',
  'Points ouverts :\n- Commander de la crème incolore, il n’en reste presque plus\n- Rappeler les clients dont la commande MTO a du retard\n- Ranger la réserve avant l’inventaire',
  'Ouverture Lyon :\n- Finaliser l’aménagement de l’atelier\n- Constituer le stock de teintures de base\n- Prévoir une matinée de formation entretien',
];

/** Modèles regroupés par collection, pour varier les achats sur tout le catalogue. */
function modelesParCollection(db) {
  const lignes = db.prepare(`
    SELECT m.id, m.nom, m.prix_indicatif_min, c.nom AS collection
      FROM modele m JOIN collection c ON c.id = m.collection_id
     WHERE m.prix_indicatif_min IS NOT NULL
     ORDER BY c.ordre, m.id
  `).all();

  const parCollection = new Map();
  for (const m of lignes) {
    if (!parCollection.has(m.collection)) parCollection.set(m.collection, []);
    parCollection.get(m.collection).push(m);
  }
  return parCollection;
}

function formesParCollection(db) {
  const carte = new Map();
  for (const l of db.prepare(`
    SELECT c.nom AS collection, t.valeur
      FROM collection_taxonomie t JOIN collection c ON c.id = t.collection_id
     WHERE t.axe = 'forme' ORDER BY t.valeur
  `).all()) {
    if (!carte.has(l.collection)) carte.set(l.collection, []);
    carte.get(l.collection).push(l.valeur);
  }
  return carte;
}

function seedClients(db, boutiques, referentiels) {
  if (db.prepare('SELECT COUNT(*) AS n FROM client').get().n > 0) return null;

  const today = aujourdhui();
  const delaiSoin = db.prepare(
    "SELECT delai_mois FROM regle_relance WHERE domaine = 'soin' AND scope_type = 'global'",
  ).get().delai_mois;

  const collections = [...modelesParCollection(db).entries()];
  const formes = formesParCollection(db);

  const insertClient = db.prepare(`
    INSERT INTO client (nom, prenom, email, telephone, boutique_referente_id, notes,
                        vip, date_anniversaire)
    VALUES (@nom, @prenom, @email, @telephone, @boutique_id, @notes, @vip, @date_anniversaire)
  `);
  const insertCommande = db.prepare(`
    INSERT INTO commande (client_id, boutique_vente_id, date_achat, reference_shopify, cree_par)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertPaire = db.prepare(`
    INSERT INTO paire (client_id, boutique_vente_id, commande_id, modele_id, modele_libelle,
                       collection, forme, type_patine, matiere, pointure, prix, mto,
                       date_achat, reference_shopify)
    VALUES (@client_id, @boutique_id, @commande_id, @modele_id, @modele_libelle,
            @collection, @forme, @type_patine, @matiere, @pointure, @prix, @mto,
            @date_achat, @reference_shopify)
  `);
  const insertSoin = db.prepare(`
    INSERT INTO soin (paire_id, type_soin, date_realisee, boutique_id, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  const vendeurs = db.prepare("SELECT id, boutique_id FROM utilisateur WHERE role = 'vendeur'").all();
  const vendeurDe = (boutiqueId) => vendeurs.find((v) => v.boutique_id === boutiqueId)?.id ?? null;

  const bilan = {
    clients: 0, vip: 0, commandes: 0, paires: 0, mto: 0, soins: 0, rappels: 0, reportes: 0,
  };

  CLIENTS.forEach((c, index) => {
    const boutique = boutiques[c.b];
    const dateAchat = SCENARIOS[c.scenario](today, delaiSoin);

    const clientId = insertClient.run({
      nom: c.nom,
      prenom: c.prenom,
      email: email(c.prenom, c.nom),
      telephone: c.tel,
      boutique_id: boutique.id,
      notes: c.notes || null,
      vip: c.vip ? 1 : 0,
      date_anniversaire: c.vip || null,
    }).lastInsertRowid;
    bilan.clients += 1;

    const reference = `#CAUL-${2400 + index}`;
    const commandeId = insertCommande.run(
      clientId, boutique.id, dateAchat, reference, vendeurDe(boutique.id),
    ).lastInsertRowid;
    bilan.commandes += 1;

    for (let p = 0; p < c.paires; p += 1) {
      // On tourne sur les collections pour que la démo ne soit pas uniquement
      // composée de Dressed Shoes.
      const [nomCollection, modeles] = collections[(index + p) % collections.length];
      const modele = modeles[(index * 3 + p * 5) % modeles.length];
      const formesDispo = formes.get(nomCollection) ?? [];
      // Seule la dernière paire d'une commande MTO est en fabrication : le
      // client repart avec les autres.
      const mto = c.mto && p === c.paires - 1;

      const paireId = insertPaire.run({
        client_id: clientId,
        boutique_id: boutique.id,
        commande_id: commandeId,
        modele_id: modele.id,
        modele_libelle: modele.nom,
        collection: nomCollection,
        forme: formesDispo.length ? formesDispo[(index + p) % formesDispo.length] : null,
        type_patine: referentiels.patine[(index + p) % referentiels.patine.length],
        matiere: referentiels.matiere[(index + p * 2) % referentiels.matiere.length],
        pointure: String(39 + ((index + p) % 6)),
        prix: modele.prix_indicatif_min,
        mto: mto ? 1 : 0,
        date_achat: dateAchat,
        reference_shopify: reference,
      }).lastInsertRowid;
      bilan.paires += 1;
      if (mto) bilan.mto += 1;

      const paire = db.prepare('SELECT * FROM paire WHERE id = ?').get(paireId);
      const { rappel } = genererRappelPaire({ ...paire, boutique_referente_id: boutique.id });
      bilan.rappels += 1;

      // Les scénarios terminaux ne s'appliquent qu'à la première paire, pour
      // qu'un même client puisse avoir un rappel clos et un rappel ouvert.
      if (p === 0 && c.scenario === 'traite') {
        // Un premier passage peu après l'achat, puis l'entretien qui clôture le
        // rappel : la fiche client montre un historique, pas un événement isolé.
        insertSoin.run(
          paireId, 'Nettoyage', ajouterMois(dateAchat, 1), boutique.id,
          'Premier nettoyage après rodage.',
        );
        bilan.soins += 1;

        const dateSoin = ajouterMois(dateAchat, delaiSoin);
        insertSoin.run(
          paireId,
          referentiels.type_soin[index % referentiels.type_soin.length],
          dateSoin, boutique.id, 'Entretien réalisé en boutique.',
        );
        bilan.soins += 1;
        db.prepare(`
          UPDATE rappel
             SET statut = 'traite', cloture_le = ?,
                 commentaire = commentaire || ' — clôturé par le soin du ' || ?
           WHERE id = ?
        `).run(dateSoin, dateSoin, rappel.id);
      }

      if (p === 0 && c.scenario === 'ignore') {
        db.prepare(`
          UPDATE rappel SET statut = 'ignore', cloture_le = ?,
                 commentaire = commentaire || ' — client ne souhaite plus être relancé'
           WHERE id = ?
        `).run(ajouterMois(dateAchat, delaiSoin), rappel.id);
      }

      // Rappel reporté plusieurs fois : c'est le signal « client injoignable »
      // que l'interface met en évidence.
      if (p === 0 && c.scenario === 'reporte') {
        db.prepare(`
          UPDATE rappel SET nb_reports = 3, date_echeance = ? WHERE id = ?
        `).run(ajouterJours(today, -9), rappel.id);
        bilan.reportes += 1;
      }
    }

    if (c.vip) {
      const cree = db.prepare('SELECT * FROM client WHERE id = ?').get(clientId);
      bilan.rappels += genererRappelsVip(cree).crees.length;
      bilan.vip += 1;
    }
  });

  return bilan;
}

/** Stock : l'unicité (boutique, nom) rend l'insertion naturellement idempotente. */
function seedStock(db, boutiques) {
  const inserer = db.prepare(`
    INSERT OR IGNORE INTO stock_article (nom, categorie, quantite, unite, seuil_alerte, boutique_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  let nb = 0;
  boutiques.forEach((boutique, b) => {
    ARTICLES_STOCK.forEach(([nom, categorie, unite, seuil], i) => {
      const quantite = QUANTITES_STOCK[b % QUANTITES_STOCK.length][i];
      nb += inserer.run(nom, categorie, quantite, unite, seuil, boutique.id).changes;
    });
  });
  return nb;
}

/**
 * Événements : un jeu par boutique couvrant les trois niveaux de visibilité,
 * les « perso » étant attribués au vendeur de la boutique pour qu'on puisse
 * vérifier à l'écran qu'un admin ne les voit pas.
 */
function seedEvenements(db, boutiques) {
  if (db.prepare('SELECT COUNT(*) AS n FROM evenement').get().n > 0) return 0;

  const inserer = db.prepare(`
    INSERT INTO evenement (titre, date, heure, note, visibilite, boutique_id, cree_par)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const vendeurs = db.prepare("SELECT id, boutique_id FROM utilisateur WHERE role = 'vendeur'").all();
  const admin = db.prepare("SELECT id FROM utilisateur WHERE role = 'admin' ORDER BY id").get();
  const mois = aujourdhui().slice(0, 7);

  let nb = 0;
  boutiques.forEach((boutique, b) => {
    const vendeur = vendeurs.find((v) => v.boutique_id === boutique.id)?.id ?? admin?.id ?? null;
    EVENEMENTS.forEach((e, i) => {
      // Toutes les boutiques n'ont pas le même agenda : on en saute une sur deux
      // pour les événements d'équipe, les événements globaux restent partout.
      if (e.visibilite !== 'globale' && (b + i) % 2 === 1) return;
      // Les événements globaux ne sont saisis qu'une fois, par l'admin.
      if (e.visibilite === 'globale' && b > 0) return;

      const jour = Math.min(28, e.jour + b);
      inserer.run(
        e.titre,
        `${mois}-${String(jour).padStart(2, '0')}`,
        e.heure,
        e.note,
        e.visibilite,
        boutique.id,
        e.visibilite === 'globale' ? (admin?.id ?? vendeur) : vendeur,
      );
      nb += 1;
    });
  });
  return nb;
}

function seedNotes(db, boutiques) {
  const inserer = db.prepare(`
    INSERT INTO note_boutique (boutique_id, contenu) VALUES (?, ?)
    ON CONFLICT(boutique_id) DO NOTHING
  `);
  let nb = 0;
  boutiques.forEach((boutique, b) => {
    nb += inserer.run(boutique.id, NOTES_BOUTIQUE[b % NOTES_BOUTIQUE.length]).changes;
  });
  return nb;
}

/**
 * Exposé pour le nettoyage (`purge-demo.js`), qui doit pouvoir reconnaître ce
 * que ce fichier a écrit. Une seule source de vérité : ajouter un article ou un
 * événement ici le rend automatiquement reconnaissable par la purge.
 *
 * `SUFFIXE_EMAIL_DEMO` est le marqueur des clients de démonstration.
 * `example.com` est réservé par la RFC 2606 : aucun vrai client ne peut en
 * avoir un, ce qui en fait un critère sûr.
 */
export const MARQUEURS_DEMO = {
  SUFFIXE_EMAIL: '@example.com',
  ARTICLES_STOCK,
  QUANTITES_STOCK,
  EVENEMENTS,
  NOTES_BOUTIQUE,
};

export function seedDemo(db, referentiels) {
  const boutiques = db.prepare('SELECT id, nom FROM boutique ORDER BY id').all();
  const clients = seedClients(db, boutiques, referentiels);

  return {
    ...(clients ?? { clients: 0, ignore: 'clients déjà présents' }),
    stock: seedStock(db, boutiques),
    evenements: seedEvenements(db, boutiques),
    notes: seedNotes(db, boutiques),
  };
}
