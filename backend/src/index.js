import { creerApp } from './app.js';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { getDb, closeDb } from './db/index.js';
import { planifierSauvegardes } from './db/sauvegarde.js';

// Migrations au démarrage : le conteneur doit être utilisable sans étape
// manuelle. Le seed n'est joué automatiquement que sur une base vierge (premier
// `docker compose up`), sans quoi personne ne pourrait se connecter : il crée
// le référentiel produit, les 4 boutiques et les comptes initiaux. Il est
// idempotent, mais on évite de le rejouer inutilement à chaque redémarrage.
runMigrations();

if (getDb().prepare('SELECT COUNT(*) AS n FROM boutique').get().n === 0) {
  console.log('[api] base vierge détectée — initialisation du référentiel…');
  runSeed();
}

const arreterSauvegardes = planifierSauvegardes();

const serveur = creerApp().listen(config.port, () => {
  console.log(`[api] Caulaincourt CRM à l'écoute sur http://localhost:${config.port} (${config.env})`);
  console.log(`[api] base SQLite : ${config.dbFile}`);
});

// Arrêt propre (docker compose stop / restart) : fermer la base fait un
// checkpoint du journal WAL et le supprime. Sans cela, un fichier -wal reste à
// côté de la base, ce qui complique une restauration.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    console.log(`[api] ${signal} reçu — arrêt`);
    arreterSauvegardes();
    serveur.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => { closeDb(); process.exit(0); }, 5000).unref();
  });
}
