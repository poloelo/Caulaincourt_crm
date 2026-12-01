import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getDb } from './index.js';
import { runMigrations } from './migrate.js';
import { config, BACKEND_ROOT } from '../config.js';
import { parseCsv, parsePrix } from '../utils/csv.js';
import { seedDemo, MARQUEURS_DEMO } from './demo.js';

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
  // Pas d'axe « couleur » : remplacé par la forme (DECISIONS.md #7), retiré
  // pour de bon par la migration 004.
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
    INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, boutique_id, doit_changer_mdp)
    VALUES (@nom, @email, @hash, @role, @boutique_id, 1)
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

  // La migration 002 crée la règle fournisseur avec un délai de 3 mois codé en
  // dur, avant que le seed ne passe : DELAI_FOURNISSEUR_MOIS était donc
  // ignoré, même sur une installation neuve. Tant qu'aucune paire n'a été
  // saisie (installation initiale), les délais globaux suivent la
  // configuration ; ensuite, l'écran Paramètres fait foi.
  if (db.prepare('SELECT COUNT(*) AS n FROM paire').get().n === 0) {
    const aligner = db.prepare(`
      UPDATE regle_relance SET delai_mois = ?, updated_at = datetime('now')
       WHERE domaine = ? AND scope_type = 'global' AND delai_mois <> ?
    `);
    aligner.run(config.delaiSoinMoisParDefaut, 'soin', config.delaiSoinMoisParDefaut);
    aligner.run(config.delaiFournisseurMoisParDefaut, 'fournisseur', config.delaiFournisseurMoisParDefaut);
  }

  return Object.fromEntries(db.prepare(`
    SELECT domaine, delai_mois FROM regle_relance WHERE scope_type = 'global'
  `).all().map((r) => [r.domaine, r.delai_mois]));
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
    const demo = config.seed.jeuDeDonnees ? seedDemo(db, REFERENTIELS) : { ignore: true };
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
    console.log('[seed] démo          :', resultat.demo.ignore === true ? 'désactivée' : resultat.demo);
    if (!resultat.demo.ignore) {
      console.log(`[seed] connexion     : admin@caulaincourt.paris / ${config.seed.motDePasseDemo}`);
    }

    // Le seed n'écrit que des INSERT : désactiver la démo n'enlève pas ce qui a
    // été créé par un seed précédent. Sans ce rappel, on relance le seed en
    // s'attendant à ce que les clients fictifs disparaissent, et on ne comprend
    // pas pourquoi ils sont toujours là.
    if (!config.seed.jeuDeDonnees) {
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM client WHERE email LIKE ?')
        .get(`%${MARQUEURS_DEMO.SUFFIXE_EMAIL}`);
      if (n > 0) {
        console.log(`[seed] ⚠ ${n} client(s) de démonstration sont déjà en base.`);
        console.log('[seed]   Le seed n’en crée plus, mais il ne supprime rien.');
        console.log('[seed]   Pour les retirer : npm run demo:purge');
      }
    }
  }
  return resultat;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeed();
}
