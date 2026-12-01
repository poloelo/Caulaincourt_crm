import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';

let srv;
let admin;
let vendeur1;
let vendeur1bis;
let vendeur2;

before(async () => {
  srv = await demarrerServeurDeTest();
  admin = await srv.connexion('admin@caulaincourt.paris');
  vendeur1 = await srv.connexion('vendeur1@caulaincourt.paris');
  vendeur2 = await srv.connexion('vendeur2@caulaincourt.paris');

  // Un collègue du vendeur 1, dans la même boutique : c'est lui qui permet de
  // distinguer « perso » de « boutique ».
  const cree = await srv.appel('POST', '/admin/utilisateurs', {
    token: admin,
    corps: {
      nom: 'Collègue Montmartre', email: 'collegue@caulaincourt.paris',
      role: 'vendeur', boutique_id: 1, mot_de_passe: 'motdepasse2026',
    },
  });
  assert.equal(cree.status, 201, JSON.stringify(cree.corps));
  vendeur1bis = await srv.connexion('collegue@caulaincourt.paris', { motDePasse: 'motdepasse2026' });
});

after(async () => { await srv.arreter(); });

const creerEvenement = async (token, corps) => {
  const { status, corps: reponse } = await srv.appel('POST', '/evenements', { token, corps });
  assert.equal(status, 201, JSON.stringify(reponse));
  return reponse.evenement;
};

const titres = async (token, params = '') => {
  const { corps } = await srv.appel('GET', `/evenements${params}`, { token });
  return corps.evenements.map((e) => e.titre);
};

test('la visibilité par défaut est « boutique »', async () => {
  const e = await creerEvenement(vendeur1, { titre: 'Défaut', date: '2026-09-10' });
  assert.equal(e.visibilite, 'boutique');
});

test('un événement perso n’est visible que de son auteur, admin compris', async () => {
  const e = await creerEvenement(vendeur1, {
    titre: 'Perso V1', date: '2026-09-11', visibilite: 'perso',
  });

  assert.ok((await titres(vendeur1)).includes('Perso V1'), 'l’auteur doit le voir');
  assert.ok(!(await titres(vendeur1bis)).includes('Perso V1'), 'un collègue ne doit pas le voir');
  assert.ok(!(await titres(vendeur2)).includes('Perso V1'), 'une autre boutique ne doit pas le voir');
  assert.ok(!(await titres(admin)).includes('Perso V1'), 'un admin ne doit pas le voir');

  // Y compris en accès direct : 404 et non 403, pour ne pas révéler son existence.
  const lecture = await srv.appel('PATCH', `/evenements/${e.id}`, {
    token: admin, corps: { titre: 'Détourné' },
  });
  assert.equal(lecture.status, 404);
});

test('un événement boutique est visible de l’équipe et de l’admin, pas des autres boutiques', async () => {
  await creerEvenement(vendeur1, { titre: 'Équipe V1', date: '2026-09-12', visibilite: 'boutique' });

  assert.ok((await titres(vendeur1)).includes('Équipe V1'));
  assert.ok((await titres(vendeur1bis)).includes('Équipe V1'), 'le collègue de boutique doit le voir');
  assert.ok((await titres(admin)).includes('Équipe V1'), 'l’admin doit le voir');
  assert.ok(!(await titres(vendeur2)).includes('Équipe V1'), 'une autre boutique ne doit pas le voir');
});

test('un événement global est visible de toutes les boutiques', async () => {
  await creerEvenement(vendeur1, { titre: 'Global V1', date: '2026-09-13', visibilite: 'globale' });

  for (const [nom, token] of [['auteur', vendeur1], ['collègue', vendeur1bis],
    ['autre boutique', vendeur2], ['admin', admin]]) {
    assert.ok((await titres(token)).includes('Global V1'), `${nom} doit voir l’événement global`);
  }
});

test('le filtre boutique d’un admin ne masque pas les événements globaux d’ailleurs', async () => {
  await creerEvenement(vendeur2, { titre: 'Global V2', date: '2026-09-14', visibilite: 'globale' });
  // Vendeur 1 est en boutique 1 : l'événement global créé en boutique 2 doit
  // rester dans son agenda, sa portée ne l'écrase pas.
  assert.ok((await titres(vendeur1)).includes('Global V2'));
});

test('un admin peut gérer les événements boutique et globaux, mais pas le perso d’autrui', async () => {
  const equipe = await creerEvenement(vendeur1, {
    titre: 'Équipe modifiable', date: '2026-09-15', visibilite: 'boutique',
  });
  const perso = await creerEvenement(vendeur1, {
    titre: 'Perso protégé', date: '2026-09-16', visibilite: 'perso',
  });

  const surEquipe = await srv.appel('PATCH', `/evenements/${equipe.id}`, {
    token: admin, corps: { note: 'Ajouté par l’admin' },
  });
  assert.equal(surEquipe.status, 200);

  const surPerso = await srv.appel('DELETE', `/evenements/${perso.id}`, { token: admin });
  assert.equal(surPerso.status, 404);

  // L'auteur, lui, peut le supprimer.
  const parAuteur = await srv.appel('DELETE', `/evenements/${perso.id}`, { token: vendeur1 });
  assert.equal(parAuteur.status, 200);
});

test('seul l’auteur peut changer la visibilité d’un événement', async () => {
  const e = await creerEvenement(vendeur1, {
    titre: 'Visibilité verrouillée', date: '2026-09-17', visibilite: 'boutique',
  });

  const parAdmin = await srv.appel('PATCH', `/evenements/${e.id}`, {
    token: admin, corps: { visibilite: 'globale' },
  });
  assert.equal(parAdmin.status, 403);

  const parAuteur = await srv.appel('PATCH', `/evenements/${e.id}`, {
    token: vendeur1, corps: { visibilite: 'globale' },
  });
  assert.equal(parAuteur.status, 200);
  assert.equal(parAuteur.corps.evenement.visibilite, 'globale');
});

test('un vendeur d’une autre boutique ne peut pas modifier un événement d’équipe', async () => {
  const e = await creerEvenement(vendeur1, {
    titre: 'Équipe fermée', date: '2026-09-18', visibilite: 'boutique',
  });
  const { status } = await srv.appel('PATCH', `/evenements/${e.id}`, {
    token: vendeur2, corps: { titre: 'Détourné' },
  });
  assert.equal(status, 404, 'il ne le voit même pas');
});

test('le drapeau `modifiable` reflète les droits réels', async () => {
  await creerEvenement(vendeur1, {
    titre: 'Droits', date: '2026-09-19', visibilite: 'boutique',
  });
  const { corps } = await srv.appel('GET', '/evenements', { token: vendeur1bis });
  const ligne = corps.evenements.find((e) => e.titre === 'Droits');
  assert.equal(ligne.modifiable, true, 'un collègue de boutique peut gérer l’événement d’équipe');
});

test('un vendeur ne peut pas créer un événement pour une autre boutique', async () => {
  const { status } = await srv.appel('POST', '/evenements', {
    token: vendeur1,
    corps: { titre: 'Chez le voisin', date: '2026-09-21', boutique_id: 2 },
  });
  assert.equal(status, 403);
});

test('une visibilité inconnue est refusée', async () => {
  const { status } = await srv.appel('POST', '/evenements', {
    token: vendeur1, corps: { titre: 'X', date: '2026-09-20', visibilite: 'secrete' },
  });
  assert.equal(status, 400);
});

test('le calendrier applique le même filtre de visibilité que la liste', async () => {
  await creerEvenement(vendeur1, {
    titre: 'Perso calendrier', date: '2026-10-08', visibilite: 'perso',
  });
  await creerEvenement(vendeur1, {
    titre: 'Global calendrier', date: '2026-10-09', visibilite: 'globale',
  });

  const pourAuteur = await srv.appel('GET', '/dashboard/calendrier?mois=2026-10', { token: vendeur1 });
  const pourAutre = await srv.appel('GET', '/dashboard/calendrier?mois=2026-10', { token: vendeur2 });
  const pourAdmin = await srv.appel('GET', '/dashboard/calendrier?mois=2026-10', { token: admin });

  const titresDe = (r) => r.corps.evenements.map((e) => e.titre);
  assert.ok(titresDe(pourAuteur).includes('Perso calendrier'));
  assert.ok(!titresDe(pourAutre).includes('Perso calendrier'));
  assert.ok(!titresDe(pourAdmin).includes('Perso calendrier'));
  assert.ok(titresDe(pourAutre).includes('Global calendrier'));
});
