/**
 * Lot cohérence métier : validations des rappels, délai fournisseur, statut
 * des événements, compteurs de boutiques, filtre des rappels reportés.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let admin;
let vendeur1; // Montmartre (boutique 1)
let vendeur2; // Marais (boutique 2)

before(async () => {
  srv = await demarrerServeurDeTest();
  admin = await srv.connexion('admin@caulaincourt.paris');
  vendeur1 = await srv.connexion('vendeur1@caulaincourt.paris');
  vendeur2 = await srv.connexion('vendeur2@caulaincourt.paris');
});

after(async () => { await srv.arreter(); });

const creerClient = async (nom, token = vendeur1) => {
  const { corps } = await srv.appel('POST', '/clients', { token, corps: { nom } });
  return corps.client;
};
const idUtilisateur = (email) => srv.getDb()
  .prepare('SELECT id FROM utilisateur WHERE email = ?').get(email).id;

test('un rappel de soin sans paire est refusé ; « autre » ne se crée plus', async () => {
  const client = await creerClient('SoinSansPaire');
  const soin = await srv.appel('POST', '/rappels', {
    token: vendeur1, corps: { client_id: client.id, type: 'soin', date_echeance: '2027-01-10' },
  });
  assert.equal(soin.status, 400);
  assert.match(soin.corps.erreur, /paire/);

  const autre = await srv.appel('POST', '/rappels', {
    token: vendeur1, corps: { client_id: client.id, type: 'autre', libelle: 'x', date_echeance: '2027-01-10' },
  });
  assert.equal(autre.status, 400);
});

test('un rappel ne peut être assigné qu’à un vendeur de la boutique chargée', async () => {
  const client = await creerClient('Assignation');
  const corps = { client_id: client.id, type: 'libre', libelle: 'Rappeler', date_echeance: '2027-01-10' };

  const autreBoutique = await srv.appel('POST', '/rappels', {
    token: vendeur1, corps: { ...corps, assigne_a: idUtilisateur('vendeur2@caulaincourt.paris') },
  });
  assert.equal(autreBoutique.status, 400);

  const ok = await srv.appel('POST', '/rappels', {
    token: vendeur1, corps: { ...corps, assigne_a: idUtilisateur('vendeur1@caulaincourt.paris') },
  });
  assert.equal(ok.status, 201);

  const patch = await srv.appel('PATCH', `/rappels/${ok.corps.rappel.id}`, {
    token: vendeur1, corps: { assigne_a: idUtilisateur('vendeur3@caulaincourt.paris') },
  });
  assert.equal(patch.status, 400);

  // Un admin peut toujours être assigné.
  const versAdmin = await srv.appel('PATCH', `/rappels/${ok.corps.rappel.id}`, {
    token: vendeur1, corps: { assigne_a: idUtilisateur('admin@caulaincourt.paris') },
  });
  assert.equal(versAdmin.status, 200);
});

test('sans règle fournisseur active, le délai fournisseur retombe sur son propre défaut', async () => {
  const { resoudreDelaiMois } = await import('../src/services/rappels.js');
  const { config } = await import('../src/config.js');
  const db = srv.getDb();
  db.prepare("UPDATE regle_relance SET actif = 0 WHERE domaine = 'fournisseur'").run();
  const avant = config.delaiFournisseurMoisParDefaut;
  config.delaiFournisseurMoisParDefaut = 5;
  try {
    assert.equal(resoudreDelaiMois({ domaine: 'fournisseur' }), 5);
    assert.equal(resoudreDelaiMois({ domaine: 'soin' }), 3);
  } finally {
    config.delaiFournisseurMoisParDefaut = avant;
    db.prepare("UPDATE regle_relance SET actif = 1 WHERE domaine = 'fournisseur'").run();
  }
});

test('un événement se solde (honoré / annulé) et se filtre par statut', async () => {
  const cree = await srv.appel('POST', '/evenements', {
    token: vendeur1, corps: { titre: 'Essayage Mme Durand', date: '2026-11-15' },
  });
  assert.equal(cree.status, 201);
  assert.equal(cree.corps.evenement.statut, 'prevu');

  const honore = await srv.appel('PATCH', `/evenements/${cree.corps.evenement.id}`, {
    token: vendeur1, corps: { statut: 'honore' },
  });
  assert.equal(honore.status, 200);
  assert.equal(honore.corps.evenement.statut, 'honore');

  const invalide = await srv.appel('PATCH', `/evenements/${cree.corps.evenement.id}`, {
    token: vendeur1, corps: { statut: 'oublie' },
  });
  assert.equal(invalide.status, 400);

  const liste = await srv.appel('GET', '/evenements?statut=honore', { token: vendeur1 });
  assert.ok(liste.corps.evenements.every((e) => e.statut === 'honore'));
  assert.ok(liste.corps.evenements.some((e) => e.id === cree.corps.evenement.id));
});

test('les compteurs par boutique sont réservés aux admins', async () => {
  const vendeur = await srv.appel('GET', '/admin/boutiques', { token: vendeur2 });
  assert.equal(vendeur.status, 200);
  assert.equal(vendeur.corps.boutiques.length, 4);
  assert.equal(vendeur.corps.boutiques[0].nb_clients, undefined);
  assert.equal(vendeur.corps.boutiques[0].nb_rappels_ouverts, undefined);

  const adm = await srv.appel('GET', '/admin/boutiques', { token: admin });
  assert.equal(typeof adm.corps.boutiques[0].nb_clients, 'number');
});

test('le filtre reports_min isole les rappels reportés plusieurs fois', async () => {
  const client = await creerClient('Injoignable');
  const { corps } = await srv.appel('POST', '/rappels', {
    token: vendeur1, corps: { client_id: client.id, type: 'libre', libelle: 'Relance', date_echeance: '2027-02-01' },
  });
  for (let i = 0; i < 2; i += 1) {
    await srv.appel('POST', `/rappels/${corps.rappel.id}/reporter`, { token: vendeur1, corps: { jours: 7 } });
  }
  const { corps: filtre } = await srv.appel('GET', '/rappels?reports_min=2', { token: vendeur1 });
  assert.ok(filtre.rappels.length >= 1);
  assert.ok(filtre.rappels.every((r) => r.nb_reports >= 2));
  assert.ok(filtre.rappels.some((r) => r.id === corps.rappel.id));
});
