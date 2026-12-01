/**
 * Modification d'une paire existante et resynchronisation de son rappel.
 *
 * Les tests d'origine ne couvraient que la *création* d'une paire, ce qui a
 * laissé passer le défaut le plus coûteux du CRM : une paire MTO réceptionnée
 * gardait son rappel fournisseur et n'obtenait jamais de rappel de soin, donc
 * sortait silencieusement du suivi d'entretien. Ce fichier couvre le cycle de
 * vie complet — création puis modification — plutôt que la seule création.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let tokenVendeur1;

before(async () => {
  srv = await demarrerServeurDeTest();
  tokenVendeur1 = await srv.connexion('vendeur1@caulaincourt.paris');
});

after(async () => { await srv.arreter(); });

const creerClient = async (nom) => {
  const { corps } = await srv.appel('POST', '/clients', {
    token: tokenVendeur1, corps: { nom },
  });
  return corps.client;
};

const creerPaire = async (clientId, corps) => {
  const { corps: reponse, status } = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: clientId, modele_libelle: 'Boston', date_achat: '2026-01-10', ...corps },
  });
  assert.equal(status, 201, JSON.stringify(reponse));
  return reponse;
};

const modifierPaire = async (paireId, corps) => {
  const { corps: reponse, status } = await srv.appel('PATCH', `/paires/${paireId}`, {
    token: tokenVendeur1, corps,
  });
  assert.equal(status, 200, JSON.stringify(reponse));
  return reponse;
};

/** Tous les rappels d'une paire, quel que soit leur statut. */
const rappelsDeLaPaire = async (clientId, paireId) => {
  const { corps } = await srv.appel('GET', `/rappels?statut=tous&client_id=${clientId}`, {
    token: tokenVendeur1,
  });
  return corps.rappels.filter((r) => r.paire_id === paireId);
};

// --- Scénario 1 : la paire MTO est réceptionnée -----------------------------

test('décocher MTO clôt le suivi fournisseur et ouvre le rappel de soin', async () => {
  const client = await creerClient('Reception');
  const { paire, rappel } = await creerPaire(client.id, { mto: true });
  assert.equal(rappel.type, 'fournisseur');

  const { rappels } = await modifierPaire(paire.id, { mto: false });

  // Le suivi fournisseur a atteint son but : il est traité, pas supprimé.
  assert.equal(rappels.clos.type, 'fournisseur');
  assert.equal(rappels.clos.statut, 'traite');
  assert.match(rappels.clos.commentaire, /réceptionnée/);

  // Et le suivi d'entretien démarre — c'est tout l'objet du CRM.
  assert.equal(rappels.cree.type, 'soin');
  assert.equal(rappels.cree.statut, 'a_traiter');
  assert.equal(rappels.cree.date_echeance, '2026-04-10'); // date_achat + 3 mois

  const tous = await rappelsDeLaPaire(client.id, paire.id);
  assert.equal(tous.length, 2);
  assert.equal(tous.filter((r) => r.statut === 'a_traiter').length, 1);
});

// --- Scénario 2 : la paire était en fabrication depuis le début -------------

test('cocher MTO ignore le rappel de soin et ouvre le suivi fournisseur', async () => {
  const client = await creerClient('Correction');
  const { paire, rappel } = await creerPaire(client.id);
  assert.equal(rappel.type, 'soin');

  const { rappels } = await modifierPaire(paire.id, { mto: true });

  // Le rappel de soin n'avait pas lieu d'être : ignoré, et non traité.
  assert.equal(rappels.clos.type, 'soin');
  assert.equal(rappels.clos.statut, 'ignore');

  assert.equal(rappels.cree.type, 'fournisseur');
  assert.equal(rappels.cree.date_echeance, '2026-04-10');

  const ouverts = (await rappelsDeLaPaire(client.id, paire.id))
    .filter((r) => r.statut === 'a_traiter');
  assert.equal(ouverts.length, 1);
  assert.equal(ouverts[0].type, 'fournisseur');
});

// --- Scénario 3 : la date d'achat est corrigée ------------------------------

test('corriger la date d’achat redate le rappel ouvert', async () => {
  const client = await creerClient('Redate');
  const { paire, rappel } = await creerPaire(client.id);
  assert.equal(rappel.date_echeance, '2026-04-10');

  const { rappels } = await modifierPaire(paire.id, { date_achat: '2025-06-01' });

  assert.equal(rappels.redate.date_echeance, '2025-09-01');
  assert.equal(rappels.redate.type, 'soin');
  assert.equal(rappels.redate.statut, 'a_traiter');
  // Redater n'est ni une clôture ni une création.
  assert.equal(rappels.clos, null);
  assert.equal(rappels.cree, null);
});

test('corriger la date d’achat d’une paire MTO redate le suivi fournisseur', async () => {
  const client = await creerClient('RedateMto');
  const { paire } = await creerPaire(client.id, { mto: true });

  const { rappels } = await modifierPaire(paire.id, { date_achat: '2026-03-10' });

  assert.equal(rappels.redate.type, 'fournisseur');
  assert.equal(rappels.redate.date_echeance, '2026-06-10');
});

// --- Garde-fous -------------------------------------------------------------

test('corriger la date d’achat ne ressuscite pas un rappel déjà traité', async () => {
  const client = await creerClient('DejaTraite');
  const { paire } = await creerPaire(client.id);

  // Le soin est fait : le rappel se clôture.
  const soin = await srv.appel('POST', '/soins', {
    token: tokenVendeur1,
    corps: { paire_id: paire.id, type_soin: 'Nettoyage', date_realisee: '2026-02-01' },
  });
  assert.equal(soin.status, 201);

  const { rappels } = await modifierPaire(paire.id, { date_achat: '2025-06-01' });
  assert.equal(rappels.cree, null, 'aucun rappel ne doit être recréé');
  assert.equal(rappels.redate, null);

  const tous = await rappelsDeLaPaire(client.id, paire.id);
  assert.equal(tous.length, 1);
  assert.equal(tous[0].statut, 'traite');
});

test('modifier un champ sans effet sur le suivi ne touche à aucun rappel', async () => {
  const client = await creerClient('Neutre');
  const { paire, rappel } = await creerPaire(client.id);

  const { rappels } = await modifierPaire(paire.id, { pointure: '43', notes: 'Cuir à surveiller' });
  assert.deepEqual(rappels, { clos: null, cree: null, redate: null });

  const tous = await rappelsDeLaPaire(client.id, paire.id);
  assert.equal(tous.length, 1);
  assert.equal(tous[0].id, rappel.id);
  assert.equal(tous[0].date_echeance, '2026-04-10');
});

test('renvoyer la même valeur de MTO ne crée pas de second rappel', async () => {
  const client = await creerClient('Idempotent');
  const { paire } = await creerPaire(client.id, { mto: true });

  // Le formulaire renvoie tout le formulaire : mto=true est réémis à l'identique.
  const { rappels } = await modifierPaire(paire.id, { mto: true, pointure: '42' });
  assert.deepEqual(rappels, { clos: null, cree: null, redate: null });

  const ouverts = (await rappelsDeLaPaire(client.id, paire.id))
    .filter((r) => r.statut === 'a_traiter');
  assert.equal(ouverts.length, 1);
});

test('basculer MTO puis revenir laisse un seul rappel ouvert, du bon type', async () => {
  const client = await creerClient('AllerRetour');
  const { paire } = await creerPaire(client.id);

  await modifierPaire(paire.id, { mto: true });
  await modifierPaire(paire.id, { mto: false });

  const tous = await rappelsDeLaPaire(client.id, paire.id);
  const ouverts = tous.filter((r) => r.statut === 'a_traiter');
  assert.equal(ouverts.length, 1, JSON.stringify(tous.map((r) => `${r.type}/${r.statut}`)));
  assert.equal(ouverts[0].type, 'soin');
});

// --- Scénario : réception explicite d'une paire MTO -------------------------

test('« paire reçue » date la réception et lance le soin depuis cette date', async () => {
  const client = await creerClient('ReceptionExplicite');
  const { paire } = await creerPaire(client.id, { mto: true, date_achat: '2026-01-10' });

  const { status, corps } = await srv.appel('POST', `/paires/${paire.id}/reception`, {
    token: tokenVendeur1, corps: { date_reception: '2026-05-20' },
  });
  assert.equal(status, 200, JSON.stringify(corps));
  assert.equal(corps.paire.mto, 0);
  assert.equal(corps.paire.date_reception, '2026-05-20');
  assert.equal(corps.rappels.clos.type, 'fournisseur');
  assert.equal(corps.rappels.clos.statut, 'traite');
  assert.equal(corps.rappels.cree.type, 'soin');
  // Délai de soin par défaut : 3 mois après la réception, pas après la commande.
  assert.equal(corps.rappels.cree.date_echeance, '2026-08-20');

  // Corriger ensuite la date d'achat ne redate pas un soin calé sur la réception.
  const apres = await modifierPaire(paire.id, { date_achat: '2026-01-05' });
  assert.equal(apres.rappels.redate.date_echeance, '2026-08-20');
});

test('la réception est refusée sur une paire non MTO ou avant la commande', async () => {
  const client = await creerClient('ReceptionRefusee');
  const { paire } = await creerPaire(client.id, {});
  const nonMto = await srv.appel('POST', `/paires/${paire.id}/reception`, { token: tokenVendeur1, corps: {} });
  assert.equal(nonMto.status, 400);

  const { paire: mto } = await creerPaire(client.id, { mto: true, date_achat: '2026-03-01' });
  const tropTot = await srv.appel('POST', `/paires/${mto.id}/reception`, {
    token: tokenVendeur1, corps: { date_reception: '2026-02-01' },
  });
  assert.equal(tropTot.status, 400);
});

test('une paire ne peut pas rejoindre la commande d’un autre client', async () => {
  const a = await creerClient('CommandeA');
  const b = await creerClient('CommandeB');
  const { corps } = await srv.appel('POST', '/commandes', {
    token: tokenVendeur1,
    corps: { client_id: a.id, date_achat: '2026-02-01', paires: [{ modele_libelle: 'Boston' }] },
  });
  const { status } = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: b.id, commande_id: corps.commande.id, modele_libelle: 'Intrus' },
  });
  assert.equal(status, 400);
});
