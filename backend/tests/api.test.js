import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let tokenAdmin;
let tokenVendeur1;
let tokenVendeur2;

before(async () => {
  srv = await demarrerServeurDeTest();
  tokenAdmin = await srv.connexion('admin@caulaincourt.paris');
  tokenVendeur1 = await srv.connexion('vendeur1@caulaincourt.paris');
  tokenVendeur2 = await srv.connexion('vendeur2@caulaincourt.paris');
});

after(async () => { await srv.arreter(); });

test('le seed importe les 160 modèles du CSV et les 5 collections', async () => {
  const { corps } = await srv.appel('GET', '/referentiel/modeles', { token: tokenAdmin });
  assert.equal(corps.modeles.length, 160);

  const cols = await srv.appel('GET', '/referentiel/collections', { token: tokenAdmin });
  assert.equal(cols.corps.collections.length, 5);
  const dressed = cols.corps.collections.find((c) => c.nom === 'Dressed Shoes');
  assert.deepEqual(dressed.types, ['Derbies', 'Loafers', 'Monkstraps', 'Richelieus']);
  assert.ok(dressed.formes.includes('Bonaparte'));
});

test('login refusé avec un mauvais mot de passe, sans révéler si le compte existe', async () => {
  const inconnu = await srv.appel('POST', '/auth/login', {
    corps: { email: 'personne@caulaincourt.paris', mot_de_passe: 'motdepassetest' },
  });
  const mauvais = await srv.appel('POST', '/auth/login', {
    corps: { email: 'admin@caulaincourt.paris', mot_de_passe: 'faux' },
  });
  assert.equal(inconnu.status, 401);
  assert.equal(mauvais.status, 401);
  assert.equal(inconnu.corps.erreur, mauvais.corps.erreur);
});

test('une route protégée refuse un appel sans jeton', async () => {
  const { status } = await srv.appel('GET', '/clients');
  assert.equal(status, 401);
});

test('ajouter une paire crée automatiquement le rappel de soin à date_achat + délai', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1,
    corps: { nom: 'Durand', prenom: 'Léa', telephone: '06 11 22 33 44' },
  });
  assert.equal(client.status, 201);

  const modeles = await srv.appel('GET', '/referentiel/modeles?q=Boston', { token: tokenVendeur1 });
  const modele = modeles.corps.modeles[0];

  const paire = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: {
      client_id: client.corps.client.id,
      modele_id: modele.id,
      date_achat: '2026-01-31',
      type_patine: 'Patine dégradée',
    },
  });

  assert.equal(paire.status, 201);
  assert.equal(paire.corps.paire.collection, 'Dressed Shoes');
  assert.equal(paire.corps.rappel.type, 'soin');
  assert.equal(paire.corps.rappel.statut, 'a_traiter');
  assert.equal(paire.corps.rappel.origine, 'auto');
  // 31 janvier + 3 mois = 30 avril (le 31 avril n'existe pas).
  assert.equal(paire.corps.rappel.date_echeance, '2026-04-30');
  // Le rappel est assigné à la boutique référente du client.
  assert.equal(paire.corps.rappel.boutique_assignee_id, 1);
});

test('enregistrer un soin clôture le rappel ouvert de la paire', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Petit', prenom: 'Marc' },
  });
  const paire = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Bandit', date_achat: '2026-05-10' },
  });

  const soin = await srv.appel('POST', '/soins', {
    token: tokenVendeur1,
    corps: { paire_id: paire.corps.paire.id, type_soin: 'Nettoyage', date_realisee: '2026-06-01' },
  });

  assert.equal(soin.status, 201);
  assert.equal(soin.corps.rappel_cloture.id, paire.corps.rappel.id);
  assert.equal(soin.corps.rappel_cloture.statut, 'traite');
  assert.equal(soin.corps.rappel_cloture.cloture_le, '2026-06-01');

  // Décision produit : aucun rappel suivant n'est régénéré automatiquement.
  const rappels = await srv.appel(
    `GET`, `/rappels?statut=a_traiter&client_id=${client.corps.client.id}`, { token: tokenVendeur1 },
  );
  assert.equal(rappels.corps.rappels.length, 0);
});

test('un second rappel de soin ouvert sur la même paire est refusé (409)', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Doublon', prenom: 'Test' },
  });
  const paire = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Tokyo', date_achat: '2026-06-01' },
  });

  const doublon = await srv.appel('POST', '/rappels', {
    token: tokenVendeur1,
    corps: {
      client_id: client.corps.client.id,
      paire_id: paire.corps.paire.id,
      type: 'soin',
      date_echeance: '2027-01-01',
    },
  });

  assert.equal(doublon.status, 409);
  assert.equal(doublon.corps.details.rappel_id, paire.corps.rappel.id);
});

test('reporter un rappel en retard part d’aujourd’hui, pas de l’échéance dépassée', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Retard', prenom: 'Test' },
  });
  const paire = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Riva', date_achat: '2020-01-01' },
  });

  const report = await srv.appel('POST', `/rappels/${paire.corps.rappel.id}/reporter`, {
    token: tokenVendeur1, corps: { jours: 10 },
  });

  const attendu = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  assert.equal(report.corps.rappel.date_echeance, attendu);
  assert.equal(report.corps.rappel.nb_reports, 1);
  assert.equal(report.corps.rappel.statut, 'a_traiter');
});

test('changer le délai global n’affecte que les paires enregistrées ensuite', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Regle', prenom: 'Test' },
  });
  const avant = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Orion', date_achat: '2026-01-10' },
  });
  assert.equal(avant.corps.rappel.date_echeance, '2026-04-10');

  const maj = await srv.appel('PUT', '/admin/regles-relance/global', {
    token: tokenAdmin, corps: { delai_mois: 6 },
  });
  assert.equal(maj.status, 200);

  const apres = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Pandore', date_achat: '2026-01-10' },
  });
  assert.equal(apres.corps.rappel.date_echeance, '2026-07-10');

  // L'ancien rappel garde son échéance d'origine.
  const inchange = await srv.appel('GET', `/rappels?client_id=${client.corps.client.id}`, { token: tokenVendeur1 });
  const ancien = inchange.corps.rappels.find((r) => r.id === avant.corps.rappel.id);
  assert.equal(ancien.date_echeance, '2026-04-10');

  await srv.appel('PUT', '/admin/regles-relance/global', { token: tokenAdmin, corps: { delai_mois: 3 } });
});

test('un vendeur ne modifie pas les données d’une autre boutique', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Cloisonne', prenom: 'Test' },
  });
  const paire = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Caesar', date_achat: '2026-03-01' },
  });

  // Lecture autorisée (le client peut passer dans une autre boutique)…
  const lecture = await srv.appel('GET', `/clients/${client.corps.client.id}`, { token: tokenVendeur2 });
  assert.equal(lecture.status, 200);
  assert.equal(lecture.corps.droits.modifiable, false);

  // …mais pas la modification de la fiche, ni le traitement du rappel.
  const edition = await srv.appel('PATCH', `/clients/${client.corps.client.id}`, {
    token: tokenVendeur2, corps: { nom: 'Pirate' },
  });
  assert.equal(edition.status, 403);

  const traitement = await srv.appel('PATCH', `/rappels/${paire.corps.rappel.id}`, {
    token: tokenVendeur2, corps: { statut: 'traite' },
  });
  assert.equal(traitement.status, 403);
});

test('un vendeur ne peut pas élargir sa portée via boutique_id', async () => {
  const { corps } = await srv.appel('GET', '/dashboard?boutique_id=2', { token: tokenVendeur1 });
  assert.equal(corps.portee.boutique_id, 1);
  assert.equal(corps.portee.globale, false);
});

test('la vue admin est consolidée et filtrable par boutique', async () => {
  const global = await srv.appel('GET', '/dashboard', { token: tokenAdmin });
  assert.equal(global.corps.portee.globale, true);
  assert.equal(global.corps.par_boutique.length, 4);

  const filtre = await srv.appel('GET', '/dashboard?boutique_id=2', { token: tokenAdmin });
  assert.equal(filtre.corps.portee.boutique_id, 2);
  assert.ok(filtre.corps.volumes.paires <= global.corps.volumes.paires);
});

test('un vendeur ne peut pas créer d’utilisateur', async () => {
  const { status } = await srv.appel('POST', '/admin/utilisateurs', {
    token: tokenVendeur1,
    corps: { nom: 'X', email: 'x@y.fr', role: 'admin', mot_de_passe: 'motdepasse123' },
  });
  assert.equal(status, 403);
});

test('la recherche client retrouve un téléphone saisi avec ou sans espaces', async () => {
  await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Telephone', prenom: 'Test', telephone: '06 98 76 54 32' },
  });
  const brut = await srv.appel('GET', '/clients?q=0698765432', { token: tokenVendeur1 });
  const espace = await srv.appel('GET', '/clients?q=06 98 76', { token: tokenVendeur1 });
  assert.equal(brut.corps.clients.length, 1);
  assert.equal(espace.corps.clients.length, 1);
});

test('une date d’achat invalide est refusée', async () => {
  const client = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom: 'Validation', prenom: 'Test' },
  });
  const { status, corps } = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.corps.client.id, modele_libelle: 'Riva', date_achat: '31/01/2026' },
  });
  assert.equal(status, 400);
  assert.match(corps.erreur, /AAAA-MM-JJ/);
});
