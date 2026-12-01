import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Chaque fichier de test travaille sur sa propre base SQLite jetable.
 * DB_FILE doit être posé AVANT le premier import de src/config.js, d'où les
 * imports dynamiques ci-dessous.
 */
export async function demarrerServeurDeTest() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'caulaincourt-test-'));
  process.env.DB_FILE = path.join(dossier, 'test.sqlite');
  process.env.NODE_ENV = 'test';
  process.env.SEED_DEMO = 'false';
  process.env.SEED_PASSWORD = 'motdepassetest';

  const { runSeed } = await import('../src/db/seed.js');
  const { creerApp } = await import('../src/app.js');
  const { closeDb, getDb } = await import('../src/db/index.js');

  runSeed({ silencieux: true });

  const serveur = await new Promise((resolve) => {
    const s = creerApp().listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${serveur.address().port}/api`;

  const appel = async (methode, chemin, { corps, token } = {}) => {
    const reponse = await fetch(`${base}${chemin}`, {
      method: methode,
      headers: {
        ...(corps ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    const contenu = await reponse.json().catch(() => null);
    return { status: reponse.status, corps: contenu };
  };

  /**
   * Connexion d'un compte de test. Le seed (et la création par un admin) lève
   * le drapeau « mot de passe à changer » ; les tests métier n'ont pas à
   * rejouer ce parcours, couvert par son propre fichier, d'où `pret`.
   */
  const connexion = async (email, { motDePasse = 'motdepassetest', pret = true } = {}) => {
    if (pret) {
      getDb().prepare('UPDATE utilisateur SET doit_changer_mdp = 0 WHERE email = ? COLLATE NOCASE')
        .run(email);
    }
    const { corps } = await appel('POST', '/auth/login', {
      corps: { email, mot_de_passe: motDePasse },
    });
    return corps.token;
  };

  const arreter = async () => {
    await new Promise((resolve) => serveur.close(resolve));
    closeDb();
    fs.rmSync(dossier, { recursive: true, force: true });
  };

  return { appel, connexion, arreter, getDb };
}
