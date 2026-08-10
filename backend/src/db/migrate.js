import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './index.js';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Migrations « à la main » : un dossier de fichiers .sql joués dans l'ordre
 * alphabétique, une table de suivi. Suffisant pour un mono-fichier SQLite, et
 * ça évite d'embarquer un ORM pour six tables.
 */
export function runMigrations({ silencieux = false } = {}) {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS _migration (
    nom        TEXT PRIMARY KEY,
    applique_le TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const dejaAppliquees = new Set(db.prepare('SELECT nom FROM _migration').all().map((r) => r.nom));
  const fichiers = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const appliquees = [];

  for (const fichier of fichiers) {
    if (dejaAppliquees.has(fichier)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, fichier), 'utf8');
    // Chaque migration est atomique : soit tout passe, soit rien n'est écrit.
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO _migration (nom) VALUES (?)').run(fichier);
    })();
    appliquees.push(fichier);
    if (!silencieux) console.log(`[migrate] ${fichier} appliquée`);
  }

  if (!silencieux && appliquees.length === 0) console.log('[migrate] schéma déjà à jour');
  return appliquees;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations();
}
