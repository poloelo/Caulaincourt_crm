/**
 * Lot sécurité : changement de mot de passe obligatoire, politique de mot de
 * passe, limitation des tentatives de connexion, secret JWT en production.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let admin;

before(async () => {
  srv = await demarrerServeurDeTest();
  admin = await srv.connexion('admin@caulaincourt.paris');
});

after(async () => { await srv.arreter(); });

const login = (email, motDePasse) => srv.appel('POST', '/auth/login', {
  corps: { email, mot_de_passe: motDePasse },
});

test('un compte seedé doit changer son mot de passe avant tout accès métier', async () => {
  const { status, corps } = await login('vendeur3@caulaincourt.paris', 'motdepassetest');
  assert.equal(status, 200);
  assert.equal(corps.utilisateur.doit_changer_mdp, true);

  const bloque = await srv.appel('GET', '/clients', { token: corps.token });
  assert.equal(bloque.status, 403);
  assert.equal(bloque.corps.details.code, 'MOT_DE_PASSE_A_CHANGER');

  // /auth/moi reste accessible : le front en a besoin pour afficher l'écran.
  const moi = await srv.appel('GET', '/auth/moi', { token: corps.token });
  assert.equal(moi.status, 200);
  assert.equal(moi.corps.utilisateur.doit_changer_mdp, true);

  const change = await srv.appel('POST', '/auth/mot-de-passe', {
    token: corps.token,
    corps: { mot_de_passe_actuel: 'motdepassetest', nouveau_mot_de_passe: 'Boutique2026lyon' },
  });
  assert.equal(change.status, 200, JSON.stringify(change.corps));
  assert.equal(change.corps.utilisateur.doit_changer_mdp, false);

  // Le même jeton fonctionne aussitôt : le drapeau est relu en base.
  const libre = await srv.appel('GET', '/clients', { token: corps.token });
  assert.equal(libre.status, 200);
});

test('la politique de mot de passe refuse les mots de passe faibles', async () => {
  const { corps } = await login('vendeur4@caulaincourt.paris', 'motdepassetest');
  const essais = ['court1', 'sanschiffreaucun', '12345678901', 'caulaincourt2026', 'motdepassetest'];
  for (const nouveau of essais) {
    const { status } = await srv.appel('POST', '/auth/mot-de-passe', {
      token: corps.token,
      corps: { mot_de_passe_actuel: 'motdepassetest', nouveau_mot_de_passe: nouveau },
    });
    assert.equal(status, 400, `« ${nouveau} » aurait dû être refusé`);
  }
});

test('un mot de passe créé ou réinitialisé par un admin doit être changé', async () => {
  const cree = await srv.appel('POST', '/admin/utilisateurs', {
    token: admin,
    corps: {
      nom: 'Nouvelle recrue', email: 'recrue@caulaincourt.paris', role: 'vendeur',
      boutique_id: 2, mot_de_passe: 'Provisoire2026',
    },
  });
  assert.equal(cree.status, 201, JSON.stringify(cree.corps));
  assert.equal(cree.corps.utilisateur.doit_changer_mdp, 1);

  // L'utilisateur change son mot de passe…
  let session = await login('recrue@caulaincourt.paris', 'Provisoire2026');
  await srv.appel('POST', '/auth/mot-de-passe', {
    token: session.corps.token,
    corps: { mot_de_passe_actuel: 'Provisoire2026', nouveau_mot_de_passe: 'MonSecret2026' },
  });

  // … l'admin le réinitialise (oubli) : le drapeau revient.
  const reset = await srv.appel('PATCH', `/admin/utilisateurs/${cree.corps.utilisateur.id}`, {
    token: admin, corps: { mot_de_passe: 'Reinit2026abc' },
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.corps.utilisateur.doit_changer_mdp, 1);
  session = await login('recrue@caulaincourt.paris', 'Reinit2026abc');
  assert.equal(session.corps.utilisateur.doit_changer_mdp, true);
});

test('cinq échecs sur un compte bloquent les tentatives suivantes (429)', async () => {
  const email = 'vendeur2@caulaincourt.paris';
  for (let i = 0; i < 5; i += 1) {
    const { status } = await login(email, 'mauvais');
    assert.equal(status, 401);
  }
  const bloque = await login(email, 'motdepassetest');
  assert.equal(bloque.status, 429);
  assert.match(bloque.corps.erreur, /Réessayez dans \d+ minute/);

  // Un autre compte depuis la même IP n'est pas concerné (limite IP plus haute).
  const autre = await login('admin@caulaincourt.paris', 'motdepassetest');
  assert.equal(autre.status, 200);
});

test('en production, un secret JWT absent, d’exemple ou trop court est refusé', async () => {
  const { verifierSecretJwt } = await import('../src/config.js');
  const prod = { production: true };
  assert.throws(() => verifierSecretJwt(undefined, prod), /doit être défini/);
  assert.throws(() => verifierSecretJwt('changez-cette-valeur', prod), /valeur d’exemple/);
  assert.throws(() => verifierSecretJwt('trop-court', prod), /32 caractères/);
  assert.doesNotThrow(() => verifierSecretJwt('a'.repeat(64), prod));
  assert.doesNotThrow(() => verifierSecretJwt(undefined, { production: false }));
});
