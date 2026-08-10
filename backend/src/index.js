import { creerApp } from './app.js';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { getDb } from './db/index.js';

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

creerApp().listen(config.port, () => {
  console.log(`[api] Caulaincourt CRM à l'écoute sur http://localhost:${config.port} (${config.env})`);
  console.log(`[api] base SQLite : ${config.dbFile}`);
});
