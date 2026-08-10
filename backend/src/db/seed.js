import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getDb } from './index.js';
import { runMigrations } from './migrate.js';
import { config, BACKEND_ROOT } from '../config.js';
import { parseCsv, parsePrix } from '../utils/csv.js';
import { ajouterMois, aujourdhui } from '../utils/dates.js';
import { genererRappelPaire, genererRappelsVip } from '../services/rappels.js';

const DATA_DIR = path.join(BACKEND_ROOT, 'data');

const BOUTIQUES = [
  { nom: 'Caulaincourt Montmartre', adresse: '9 rue Caulaincourt', ville: 'Paris' },
  { nom: 'Caulaincourt Marais', adresse: '18 rue de Turenne', ville: 'Paris' },
  { nom: 'Caulaincourt Saint-Germain', adresse: '42 rue de Sèvres', ville: 'Paris' },
  { nom: 'Caulaincourt Lyon', adresse: '5 rue Auguste Comte', ville: 'Lyon' },
];

// Référentiels proposés à la saisie. Volontairement ouverts : la boutique peut
// saisir une valeur hors liste (cf. DECISIONS.md #3).
const REFERENTIELS = {
  patine: ['Aucune', 'Patine unie', 'Patine dégradée', 'Patine ombrée', 'Patine vernie',
    'Patine sur mesure', 'Glaçage', 'Patine antique'],
  matiere: ['Box calf', 'Veau velours', 'Daim', 'Cuir grainé', 'Cervo', 'Nubuck', 'Deer',
    'Suède', 'Bookbinder', 'Toile', 'Cuir tressé'],
  type_soin: ['Nettoyage', 'Nourrissage / crème', 'Cirage / glaçage', 'Reprise de patine',
    'Imperméabilisation', 'Ressemelage', 'Réparation', 'Entretien complet'],
  couleur: ['Noir', 'Marron', 'Dark brown', 'Cognac', 'Sigaro', 'Navy', 'Taupe', 'Bordeaux',
    'Whisky', 'Gris', 'Blanc', 'Écru', 'Vert militaire'],
};

function upsertCollections(db, catalogue) {
  const insertCollection = db.prepare(`
    INSERT INTO collection (nom, slug, url, ordre) VALUES (?, ?, ?, ?)
    ON CONFLICT(nom) DO UPDATE SET slug = excluded.slug, url = excluded.url, ordre = excluded.ordre
  `);
  const insertTaxo = db.prepare(`
    INSERT OR IGNORE INTO collection_taxonomie (collection_id, axe, valeur) VALUES (?, ?, ?)
  `);
  const getId = db.prepare('SELECT id FROM collection WHERE nom = ?');

  const axeParCle = { types: 'type', lasts: 'forme', constructions: 'construction' };
  let nbTaxo = 0;

  catalogue.collections.forEach((col, index) => {
    insertCollection.run(col.name, col.slug, col.url ?? null, index);
    const { id } = getId.get(col.name);
    for (const [cle, axe] of Object.entries(axeParCle)) {
      for (const valeur of col[cle] ?? []) {
        insertTaxo.run(id, axe, valeur);
        nbTaxo += 1;
      }
    }
  });

  return { collections: catalogue.collections.length, taxonomie: nbTaxo };
}

function upsertModeles(db, lignesCsv) {
  // Le CSV peut contenir une collection absente du JSON : on la crée à la volée
  // pour ne jamais perdre de modèle à l'import.
  const getCollection = db.prepare('SELECT id FROM collection WHERE nom = ?');
  const insertCollection = db.prepare(
    'INSERT INTO collection (nom, slug, url, ordre) VALUES (?, ?, ?, 99)',
  );
  const insertModele = db.prepare(`
    INSERT INTO modele (nom, collection_id, prix_indicatif_min, prix_indicatif_max,
                        nb_variantes_patine, statut)
    VALUES (@nom, @collection_id, @prix_min, @prix_max, @variantes, @statut)
    ON CONFLICT(collection_id, nom) DO UPDATE SET
      prix_indicatif_min  = excluded.prix_indicatif_min,
      prix_indicatif_max  = excluded.prix_indicatif_max,
      nb_variantes_patine = excluded.nb_variantes_patine,
      statut              = excluded.statut,
      actif               = 1
  `);

  let nb = 0;
  for (const ligne of lignesCsv) {
    const nomCollection = ligne.collection?.trim();
    const nomModele = ligne.modele?.trim();
    if (!nomCollection || !nomModele) continue;

    let collection = getCollection.get(nomCollection);
    if (!collection) {
      const slug = nomCollection.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      insertCollection.run(nomCollection, slug, ligne.url_collection || null);
      collection = getCollection.get(nomCollection);
    }

    const prix = parsePrix(ligne.prix);
    insertModele.run({
      nom: nomModele,
      collection_id: collection.id,
      prix_min: prix.min,
      prix_max: prix.max,
      variantes: Number(ligne.nb_variantes_patine) || 0,
      statut: ligne.statut?.trim() || null,
    });
    nb += 1;
  }
  return nb;
}

function upsertReferentiels(db) {
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO ref_valeur (axe, valeur, ordre) VALUES (?, ?, ?)',
  );
  let nb = 0;
  for (const [axe, valeurs] of Object.entries(REFERENTIELS)) {
    valeurs.forEach((valeur, i) => { stmt.run(axe, valeur, i); nb += 1; });
  }
  return nb;
}

function upsertBoutiquesEtUtilisateurs(db) {
  const insertBoutique = db.prepare(`
    INSERT INTO boutique (nom, adresse, ville) VALUES (?, ?, ?)
    ON CONFLICT(nom) DO UPDATE SET adresse = excluded.adresse, ville = excluded.ville
  `);
  for (const b of BOUTIQUES) insertBoutique.run(b.nom, b.adresse, b.ville);

  const boutiques = db.prepare('SELECT id, nom FROM boutique ORDER BY id').all();
  const hash = bcrypt.hashSync(config.seed.motDePasseDemo, 10);

  const comptes = [
    { nom: 'Admin Caulaincourt', email: 'admin@caulaincourt.paris', role: 'admin', boutique_id: null },
    ...boutiques.map((b, i) => ({
      nom: `Vendeur ${b.nom.replace('Caulaincourt ', '')}`,
      email: `vendeur${i + 1}@caulaincourt.paris`,
      role: 'vendeur',
      boutique_id: b.id,
    })),
  ];

  const insertUser = db.prepare(`
    INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, boutique_id)
    VALUES (@nom, @email, @hash, @role, @boutique_id)
    ON CONFLICT(email) DO NOTHING
  `);
  for (const c of comptes) insertUser.run({ ...c, hash });

  return { boutiques: boutiques.length, utilisateurs: comptes.length };
}

function upsertRegleRelance(db) {
  // Une règle globale par domaine : le délai de soin et le délai fournisseur
  // (commandes MTO) se règlent indépendamment.
  const inserer = db.prepare(`
    INSERT INTO regle_relance (domaine, scope_type, scope_valeur, delai_mois)
    VALUES (?, 'global', NULL, ?)
    ON CONFLICT(domaine, scope_type, IFNULL(scope_valeur, '')) DO NOTHING
  `);
  inserer.run('soin', config.delaiSoinMoisParDefaut);
  inserer.run('fournisseur', config.delaiFournisseurMoisParDefaut);

  return Object.fromEntries(db.prepare(`
    SELECT domaine, delai_mois FROM regle_relance WHERE scope_type = 'global'
  `).all().map((r) => [r.domaine, r.delai_mois]));
}

/**
 * Jeu de démonstration : quelques clients par boutique, avec des paires dont
 * les dates d'achat produisent des rappels en retard, du jour et à venir —
 * pour que les dashboards ne soient pas vides à la première ouverture.
 */
function seedDemo(db) {
  const dejaDesClients = db.prepare('SELECT COUNT(*) AS n FROM client').get().n > 0;
  if (dejaDesClients) return { ignore: true };

  const boutiques = db.prepare('SELECT id, nom FROM boutique ORDER BY id').all();
  const modeles = db.prepare(`
    SELECT m.id, m.nom, m.prix_indicatif_min, c.nom AS collection
      FROM modele m JOIN collection c ON c.id = m.collection_id
     WHERE m.prix_indicatif_min IS NOT NULL
     ORDER BY m.id
  `).all();
  const delai = db.prepare(
    "SELECT delai_mois FROM regle_relance WHERE domaine = 'soin' AND scope_type = 'global'",
  ).get().delai_mois;

  const clients = [
    { nom: 'Marchand', prenom: 'Julien', email: 'julien.marchand@example.com', telephone: '06 12 34 56 78', notes: 'Fidèle depuis 2019, aime les patines foncées.', vip: 1, date_anniversaire: '1984-11-22' },
    { nom: 'Nguyen', prenom: 'Camille', email: 'camille.nguyen@example.com', telephone: '06 22 11 90 34', notes: 'Pointure 39, sensible aux séries limitées.' },
    { nom: 'Da Silva', prenom: 'Antoine', email: 'a.dasilva@example.com', telephone: '07 45 67 12 09', notes: '' },
    { nom: 'Berthier', prenom: 'Claire', email: 'claire.berthier@example.com', telephone: '06 78 45 23 11', notes: 'Achète souvent en fin d’année.', vip: 1, date_anniversaire: '1979-03-08' },
    { nom: 'Okonkwo', prenom: 'Samuel', email: 's.okonkwo@example.com', telephone: '07 11 22 33 44', notes: 'Demande systématiquement un entretien complet.' },
    { nom: 'Rossi', prenom: 'Elena', email: 'elena.rossi@example.com', telephone: '06 90 12 45 67', notes: '' },
    { nom: 'Lefèvre', prenom: 'Paul', email: 'paul.lefevre@example.com', telephone: '06 33 21 44 55', notes: 'Client corporate, facture au nom de sa société.' },
    { nom: 'Haddad', prenom: 'Nora', email: 'nora.haddad@example.com', telephone: '07 88 99 00 12', notes: '', vip: 1 },
  ];

  const insertClient = db.prepare(`
    INSERT INTO client (nom, prenom, email, telephone, boutique_referente_id, notes,
                        vip, date_anniversaire)
    VALUES (@nom, @prenom, @email, @telephone, @boutique_id, @notes,
            @vip, @date_anniversaire)
  `);
  const insertPaire = db.prepare(`
    INSERT INTO paire (client_id, boutique_vente_id, commande_id, modele_id, modele_libelle,
                       collection, couleur, forme, type_patine, matiere, pointure, prix, mto,
                       date_achat, reference_shopify)
    VALUES (@client_id, @boutique_id, @commande_id, @modele_id, @modele_libelle,
            @collection, @couleur, @forme, @type_patine, @matiere, @pointure, @prix, @mto,
            @date_achat, @ref)
  `);
  const insertCommande = db.prepare(`
    INSERT INTO commande (client_id, boutique_vente_id, date_achat, reference_shopify)
    VALUES (?, ?, ?, ?)
  `);
  // Formes disponibles par collection, pour donner de la matière au filtre.
  const formesParCollection = new Map();
  for (const ligne of db.prepare(`
    SELECT c.nom AS collection, t.valeur
      FROM collection_taxonomie t JOIN collection c ON c.id = t.collection_id
     WHERE t.axe = 'forme' ORDER BY t.valeur
  `).all()) {
    if (!formesParCollection.has(ligne.collection)) formesParCollection.set(ligne.collection, []);
    formesParCollection.get(ligne.collection).push(ligne.valeur);
  }
  const insertSoin = db.prepare(`
    INSERT INTO soin (paire_id, type_soin, date_realisee, boutique_id, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  // Décalages en mois par rapport à aujourd'hui : une paire achetée il y a
  // (delai + 2) mois est en retard, une paire achetée aujourd'hui est à venir.
  const decalages = [-(delai + 2), -(delai + 1), -delai, -(delai - 1), -1, -6, -12, -3];
  const today = aujourdhui();
  let nbPaires = 0;
  let nbSoins = 0;
  let nbRappels = 0;

  let nbCommandes = 0;
  let nbVip = 0;

  clients.forEach((c, i) => {
    const boutique = boutiques[i % boutiques.length];
    const clientId = insertClient.run({
      ...c,
      boutique_id: boutique.id,
      notes: c.notes || null,
      vip: c.vip ?? 0,
      date_anniversaire: c.date_anniversaire ?? null,
    }).lastInsertRowid;

    // Une commande par client, qui regroupe ses paires : c'est le chemin
    // nominal depuis l'écran « Nouvelle commande ».
    const nbPairesClient = 1 + (i % 3);
    const dateCommande = ajouterMois(today, decalages[i % decalages.length]);
    const reference = `#CAUL-${1000 + i}`;
    const commandeId = insertCommande.run(clientId, boutique.id, dateCommande, reference)
      .lastInsertRowid;
    nbCommandes += 1;

    for (let p = 0; p < nbPairesClient; p += 1) {
      const modele = modeles[(i * 7 + p * 13) % modeles.length];
      const dateAchat = ajouterMois(today, decalages[(i + p) % decalages.length]);
      const formes = formesParCollection.get(modele.collection) ?? [];
      // Une paire sur sept est une commande spéciale (MTO) : elle déclenche un
      // rappel fournisseur au lieu d'un rappel de soin.
      const mto = (i + p) % 7 === 6 ? 1 : 0;
      const paireId = insertPaire.run({
        client_id: clientId,
        boutique_id: boutique.id,
        commande_id: dateAchat === dateCommande ? commandeId : null,
        modele_id: modele.id,
        modele_libelle: modele.nom,
        collection: modele.collection,
        couleur: REFERENTIELS.couleur[(i + p) % REFERENTIELS.couleur.length],
        forme: formes.length ? formes[(i + p) % formes.length] : null,
        type_patine: REFERENTIELS.patine[(i + p) % REFERENTIELS.patine.length],
        matiere: REFERENTIELS.matiere[(i + p * 2) % REFERENTIELS.matiere.length],
        pointure: String(39 + ((i + p) % 6)),
        prix: modele.prix_indicatif_min,
        mto,
        date_achat: dateAchat,
        ref: `#CAUL-${1000 + nbPaires}`,
      }).lastInsertRowid;
      nbPaires += 1;

      const paire = db.prepare('SELECT * FROM paire WHERE id = ?').get(paireId);

      // Une paire sur quatre a déjà reçu un soin : le rappel correspondant est
      // clôturé, ce qui illustre l'historique dans la fiche client.
      if (!mto && (i + p) % 4 === 0) {
        insertSoin.run(paireId, REFERENTIELS.type_soin[(i + p) % REFERENTIELS.type_soin.length],
          ajouterMois(dateAchat, 1), boutique.id, 'Soin réalisé en boutique.');
        nbSoins += 1;
        db.prepare(`
          INSERT INTO rappel (client_id, paire_id, type, date_echeance, statut,
                              boutique_assignee_id, origine, commentaire, cloture_le)
          VALUES (?, ?, 'soin', ?, 'traite', ?, 'auto', 'Soin de suivi', ?)
        `).run(clientId, paireId, ajouterMois(dateAchat, delai), boutique.id,
          ajouterMois(dateAchat, 1));
        nbRappels += 1;
      } else {
        genererRappelPaire({ ...paire, boutique_referente_id: boutique.id });
        nbRappels += 1;
      }
    }

    // Rappels annuels des clients VIP (anniversaire + deux collections).
    if (c.vip) {
      const cree = db.prepare('SELECT * FROM client WHERE id = ?').get(clientId);
      const { crees } = genererRappelsVip(cree);
      nbRappels += crees.length;
      nbVip += 1;
    }
  });

  // Stock d'atelier et quelques rendez-vous, pour que les nouveaux écrans ne
  // soient pas vides à la première ouverture.
  const insertStock = db.prepare(`
    INSERT INTO stock_article (nom, categorie, quantite, unite, seuil_alerte, boutique_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const articles = [
    ['Teinture alcool marron', 'teinture', 6, 'flacon', 3],
    ['Teinture alcool noir', 'teinture', 2, 'flacon', 3],
    ['Crème surfine cognac', 'creme', 12, 'pot', 4],
    ['Crème surfine incolore', 'creme', 3, 'pot', 4],
    ['Cirage pâte noir', 'cirage', 9, 'boîte', 4],
    ['Lacets cirés 80 cm', 'accessoire', 24, 'paire', 10],
    ['Embauchoirs cèdre', 'accessoire', 5, 'paire', 6],
  ];
  let nbStock = 0;
  for (const boutique of boutiques) {
    articles.forEach(([nom, categorie, quantite, unite, seuil], i) => {
      // Quantités légèrement décalées d'une boutique à l'autre : certaines
      // passent sous le seuil, d'autres non.
      insertStock.run(nom, categorie, Math.max(0, quantite - (i % 3)), unite, seuil, boutique.id);
      nbStock += 1;
    });
  }

  const insertEvenement = db.prepare(`
    INSERT INTO evenement (titre, date, heure, note, boutique_id) VALUES (?, ?, ?, ?, ?)
  `);
  const evenements = [
    ['Journée patine sur mesure', 4, '10:00', 'Atelier avec le patineur, sur rendez-vous.'],
    ['Inventaire consommables', 11, '09:00', null],
    ['Présentation collection hiver', 21, '18:30', 'Soirée clients VIP.'],
  ];
  let nbEvenements = 0;
  boutiques.forEach((boutique, b) => {
    evenements.forEach(([titre, jour, heure, note], e) => {
      if ((b + e) % 2 === 1) return; // pas le même agenda dans toutes les boutiques
      const date = `${today.slice(0, 7)}-${String(jour + b).padStart(2, '0')}`;
      insertEvenement.run(titre, date, heure, note, boutique.id);
      nbEvenements += 1;
    });
  });

  return {
    clients: clients.length,
    vip: nbVip,
    commandes: nbCommandes,
    paires: nbPaires,
    soins: nbSoins,
    rappels: nbRappels,
    stock: nbStock,
    evenements: nbEvenements,
  };
}

export function runSeed({ silencieux = false } = {}) {
  runMigrations({ silencieux });
  const db = getDb();

  const catalogue = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'caulaincourt-catalogue.json'), 'utf8'),
  );
  const lignesCsv = parseCsv(
    fs.readFileSync(path.join(DATA_DIR, 'caulaincourt-modeles.csv'), 'utf8'),
  );

  const resultat = db.transaction(() => {
    const cols = upsertCollections(db, catalogue);
    const nbModeles = upsertModeles(db, lignesCsv);
    const nbRefs = upsertReferentiels(db);
    const orga = upsertBoutiquesEtUtilisateurs(db);
    const delais = upsertRegleRelance(db);
    const demo = config.seed.jeuDeDonnees ? seedDemo(db) : { ignore: true };
    return { ...cols, modeles: nbModeles, referentiels: nbRefs, ...orga, delais, demo };
  })();

  if (!silencieux) {
    console.log('[seed] collections   :', resultat.collections);
    console.log('[seed] taxonomie     :', resultat.taxonomie);
    console.log('[seed] modèles CSV   :', resultat.modeles);
    console.log('[seed] référentiels  :', resultat.referentiels);
    console.log('[seed] boutiques     :', resultat.boutiques);
    console.log('[seed] utilisateurs  :', resultat.utilisateurs);
    console.log('[seed] délai soin    :', resultat.delais.soin, 'mois');
    console.log('[seed] délai fourn.  :', resultat.delais.fournisseur, 'mois');
    console.log('[seed] démo          :', resultat.demo.ignore ? 'ignorée (données existantes)' : resultat.demo);
    if (!resultat.demo.ignore) {
      console.log(`[seed] connexion     : admin@caulaincourt.paris / ${config.seed.motDePasseDemo}`);
    }
  }
  return resultat;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeed();
}
