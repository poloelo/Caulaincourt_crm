/**
 * RGPD : consentement marketing, export des données d'un client,
 * anonymisation en conservant les ventes.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let admin;
let vendeur1;
let vendeur2;

before(async () => {
  srv = await demarrerServeurDeTest();
  admin = await srv.connexion('admin@caulaincourt.paris');
  vendeur1 = await srv.connexion('vendeur1@caulaincourt.paris');
  vendeur2 = await srv.connexion('vendeur2@caulaincourt.paris');
});

after(async () => { await srv.arreter(); });

const clientComplet = async () => {
  const { corps } = await srv.appel('POST', '/clients', {
    token: vendeur1,
    corps: {
      nom: 'Fontaine', prenom: 'Camille', email: 'camille@exemple.fr', telephone: '06 11 22 33 44',
      date_anniversaire: '1980-05-12', vip: true, notes: 'Préfère être appelée le matin',
      consentement_marketing: true,
    },
  });
  const client = corps.client;
  await srv.appel('POST', '/commandes', {
    token: vendeur1,
    corps: {
      client_id: client.id, date_achat: '2026-03-01', notes: 'Cadeau',
      paires: [{ modele_libelle: 'Boston', prix: 590, notes: 'Pied gauche plus large' }],
    },
  });
  return client;
};

test('le consentement est daté à la création et seulement quand il change', async () => {
  const client = await clientComplet();
  assert.equal(client.consentement_marketing, 1);
  assert.ok(client.consentement_le);

  const db = srv.getDb();
  db.prepare("UPDATE client SET consentement_le = '2026-01-01' WHERE id = ?").run(client.id);
  const sansChangement = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: vendeur1, corps: { consentement_marketing: true, notes: 'x' },
  });
  assert.equal(sansChangement.corps.client.consentement_le, '2026-01-01');

  const retrait = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: vendeur1, corps: { consentement_marketing: false },
  });
  assert.equal(retrait.corps.client.consentement_marketing, 0);
  assert.notEqual(retrait.corps.client.consentement_le, '2026-01-01');

  const filtre = await srv.appel('GET', '/clients?consentement=false', { token: vendeur1 });
  assert.ok(filtre.corps.clients.every((c) => c.consentement_marketing === 0));
});

test('l’export contient toutes les données du client, réservé à sa boutique', async () => {
  const client = await clientComplet();
  const { status, corps } = await srv.appel('GET', `/clients/${client.id}/export`, { token: vendeur1 });
  assert.equal(status, 200);
  assert.equal(corps.client.email, 'camille@exemple.fr');
  assert.equal(corps.paires.length, 1);
  assert.equal(corps.commandes.length, 1);
  assert.ok(corps.rappels.length >= 3); // soin + relances VIP

  const autreBoutique = await srv.appel('GET', `/clients/${client.id}/export`, { token: vendeur2 });
  assert.equal(autreBoutique.status, 403);
});

test('l’anonymisation efface l’identité et les notes mais garde les ventes', async () => {
  const client = await clientComplet();

  const parVendeur = await srv.appel('POST', `/clients/${client.id}/anonymiser`, { token: vendeur1 });
  assert.equal(parVendeur.status, 403);

  const { status, corps } = await srv.appel('POST', `/clients/${client.id}/anonymiser`, { token: admin });
  assert.equal(status, 200, JSON.stringify(corps));
  const c = corps.client;
  assert.equal(c.nom, 'Client anonymisé');
  for (const champ of ['prenom', 'email', 'telephone', 'notes', 'date_anniversaire']) {
    assert.equal(c[champ], null, champ);
  }
  assert.equal(c.vip, 0);
  assert.ok(c.anonymise_le);

  const fiche = await srv.appel('GET', `/clients/${client.id}`, { token: admin });
  assert.equal(fiche.corps.paires.length, 1);
  assert.equal(fiche.corps.paires[0].prix, 590);
  assert.equal(fiche.corps.paires[0].notes, null);
  assert.equal(fiche.corps.commandes[0].notes, null);
  assert.equal(fiche.corps.rappels.length, 0);

  const modif = await srv.appel('PATCH', `/clients/${client.id}`, { token: admin, corps: { nom: 'Retour' } });
  assert.equal(modif.status, 400);
  const encore = await srv.appel('POST', `/clients/${client.id}/anonymiser`, { token: admin });
  assert.equal(encore.status, 400);
});

// --- Écran Commandes transverse (même fichier : il a déjà des commandes) ----

test('la liste des commandes se filtre par recherche, période et MTO en cours', async () => {
  const { corps: cl } = await srv.appel('POST', '/clients', { token: vendeur1, corps: { nom: 'Dubois' } });
  await srv.appel('POST', '/commandes', {
    token: vendeur1,
    corps: {
      client_id: cl.client.id, date_achat: '2026-06-15', reference_shopify: '#CAUL-9001',
      paires: [{ modele_libelle: 'Dorian', mto: true }, { modele_libelle: 'Lion' }],
    },
  });

  const parNom = await srv.appel('GET', '/commandes?q=dubois', { token: vendeur1 });
  assert.equal(parNom.corps.total, 1);
  assert.equal(parNom.corps.commandes[0].modeles, 'Dorian · Lion');
  assert.equal(parNom.corps.commandes[0].nb_mto_en_cours, 1);

  const parRef = await srv.appel('GET', '/commandes?q=CAUL-9001', { token: vendeur1 });
  assert.equal(parRef.corps.total, 1);

  const periode = await srv.appel('GET', '/commandes?du=2026-06-01&au=2026-06-30', { token: vendeur1 });
  assert.ok(periode.corps.commandes.every((c) => c.date_achat.startsWith('2026-06')));

  const mto = await srv.appel('GET', '/commandes?mto=en_cours', { token: vendeur1 });
  assert.ok(mto.corps.commandes.every((c) => c.nb_mto_en_cours > 0));

  // Un vendeur d'une autre boutique ne la voit qu'en portée « toutes ».
  const marais = await srv.appel('GET', '/commandes?q=dubois', { token: vendeur2 });
  assert.equal(marais.corps.total, 0);
  const maraisToutes = await srv.appel('GET', '/commandes?q=dubois&portee=toutes', { token: vendeur2 });
  assert.equal(maraisToutes.corps.total, 1);
});
