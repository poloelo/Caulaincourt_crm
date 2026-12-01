/**
 * Base jetable pour les tests de bout en bout : référentiel + jeu de démo,
 * puis comptes « prêts » (mot de passe déjà changé), sauf vendeur3 qui sert
 * au parcours de première connexion. Lancé par playwright.config.js avant
 * l'API, avec DB_FILE pointant vers un fichier temporaire.
 */
import fs from 'node:fs';

for (const suffixe of ['', '-wal', '-shm']) fs.rmSync(`${process.env.DB_FILE}${suffixe}`, { force: true });

const { runSeed } = await import('../backend/src/db/seed.js');
const { getDb, closeDb } = await import('../backend/src/db/index.js');

runSeed({ silencieux: true });
getDb().prepare("UPDATE utilisateur SET doit_changer_mdp = 0 WHERE email <> 'vendeur3@caulaincourt.paris'").run();
closeDb();
console.log('[e2e] base prête :', process.env.DB_FILE);
