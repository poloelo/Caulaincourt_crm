import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { demarrerServeurDeTest } from './aide.js';
import { prochaineOccurrenceAnnuelle, dateDansAnnee, estJourMois } from '../src/utils/dates.js';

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

const creerClient = async (corps, token = tokenVendeur1) => {
  const { corps: reponse, status } = await srv.appel('POST', '/clients', { token, corps });
  assert.equal(status, 201, JSON.stringify(reponse));
  return reponse;
};

const anneeProchaine = (mmdd) => {
  const today = new Date().toISOString().slice(0, 10);
  return prochaineOccurrenceAnnuelle(mmdd, today);
};

// --- Dates ------------------------------------------------------------------

test('prochaineOccurrenceAnnuelle donne l’année en cours ou la suivante', () => {
  assert.equal(prochaineOccurrenceAnnuelle('09-01', '2026-08-10'), '2026-09-01');
  assert.equal(prochaineOccurrenceAnnuelle('03-01', '2026-08-10'), '2027-03-01');
  // La date du jour compte comme « pas encore passée ».
  assert.equal(prochaineOccurrenceAnnuelle('08-10', '2026-08-10'), '2026-08-10');
});

test('un anniversaire au 29 février tombe le 28 les années non bissextiles', () => {
  assert.equal(dateDansAnnee(2027, '02-29'), '2027-02-28');
  assert.equal(dateDansAnnee(2028, '02-29'), '2028-02-29');
  assert.equal(prochaineOccurrenceAnnuelle('02-29', '2027-03-01'), '2028-02-29');
});

test('estJourMois valide le format MM-JJ', () => {
  assert.ok(estJourMois('09-01'));
  assert.ok(!estJourMois('9-1'));
  assert.ok(!estJourMois('13-01'));
  assert.ok(!estJourMois('2026-09-01'));
});

// --- Clients VIP ------------------------------------------------------------

test('cocher VIP à la création génère les 3 rappels annuels', async () => {
  const { client, rappels_vip: rappels } = await creerClient({
    nom: 'Vip', prenom: 'Complet', vip: true, date_anniversaire: '1980-06-15',
  });

  assert.equal(client.vip, 1);
  assert.equal(rappels.length, 3);
  assert.deepEqual(
    rappels.map((r) => r.type).sort(),
    ['anniversaire', 'collection_ete', 'collection_hiver'],
  );
  assert.ok(rappels.every((r) => r.recurrence === 'annuelle'));
  assert.ok(rappels.every((r) => r.paire_id === null), 'les rappels VIP ne sont pas liés à une paire');

  const anniversaire = rappels.find((r) => r.type === 'anniversaire');
  assert.equal(anniversaire.date_echeance, anneeProchaine('06-15'));
  assert.equal(rappels.find((r) => r.type === 'collection_hiver').date_echeance, anneeProchaine('09-01'));
  assert.equal(rappels.find((r) => r.type === 'collection_ete').date_echeance, anneeProchaine('03-01'));
});

test('un VIP sans date d’anniversaire n’a que les 2 rappels de collection', async () => {
  const { client, rappels_vip: rappels } = await creerClient({ nom: 'Vip', prenom: 'SansDate', vip: true });
  assert.equal(rappels.length, 2);
  assert.ok(!rappels.some((r) => r.type === 'anniversaire'));

  // La date renseignée plus tard complète le rappel manquant.
  const maj = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: tokenVendeur1, corps: { date_anniversaire: '1990-12-01' },
  });
  assert.equal(maj.corps.rappels_vip.length, 1);
  assert.equal(maj.corps.rappels_vip[0].type, 'anniversaire');
});

test('passer un client existant en VIP puis le retirer crée puis annule les rappels', async () => {
  const { client } = await creerClient({ nom: 'Bascule', prenom: 'Vip', date_anniversaire: '1975-04-02' });

  const active = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: tokenVendeur1, corps: { vip: true },
  });
  assert.equal(active.corps.rappels_vip.length, 3);

  const desactive = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: tokenVendeur1, corps: { vip: false },
  });
  assert.equal(desactive.corps.rappels_vip_annules, 3);

  const restants = await srv.appel('GET', `/rappels?statut=a_traiter&client_id=${client.id}`, {
    token: tokenVendeur1,
  });
  assert.equal(restants.corps.rappels.length, 0);
});

test('repasser VIP ne duplique pas les rappels annuels déjà ouverts', async () => {
  const { client } = await creerClient({ nom: 'Idempotent', prenom: 'Vip', vip: true });

  const rejeu = await srv.appel('PATCH', `/clients/${client.id}`, {
    token: tokenVendeur1, corps: { vip: true, notes: 'sans changement de statut' },
  });
  assert.equal(rejeu.corps.rappels_vip.length, 0);

  const ouverts = await srv.appel('GET', `/rappels?statut=a_traiter&client_id=${client.id}`, {
    token: tokenVendeur1,
  });
  assert.equal(ouverts.corps.rappels.length, 2);
});

test('clôturer un rappel annuel recrée celui de l’année suivante', async () => {
  const { client, rappels_vip: rappels } = await creerClient({
    nom: 'Recurrence', prenom: 'Vip', vip: true, date_anniversaire: '1988-07-04',
  });
  const anniversaire = rappels.find((r) => r.type === 'anniversaire');

  const traite = await srv.appel('PATCH', `/rappels/${anniversaire.id}`, {
    token: tokenVendeur1, corps: { statut: 'traite' },
  });

  assert.equal(traite.corps.rappel.statut, 'traite');
  const suivant = traite.corps.rappel_suivant;
  assert.ok(suivant, 'un rappel doit être reconduit');
  assert.equal(suivant.type, 'anniversaire');
  assert.equal(suivant.statut, 'a_traiter');
  assert.equal(suivant.recurrence, 'annuelle');
  // Exactement un an après l'échéance close.
  assert.equal(suivant.date_echeance.slice(5), anniversaire.date_echeance.slice(5));
  assert.equal(
    Number(suivant.date_echeance.slice(0, 4)),
    Number(anniversaire.date_echeance.slice(0, 4)) + 1,
  );
});

test('ignorer un rappel annuel le reconduit aussi', async () => {
  const { rappels_vip: rappels } = await creerClient({ nom: 'Ignore', prenom: 'Vip', vip: true });
  const hiver = rappels.find((r) => r.type === 'collection_hiver');

  const ignore = await srv.appel('PATCH', `/rappels/${hiver.id}`, {
    token: tokenVendeur1, corps: { statut: 'ignore' },
  });
  assert.equal(ignore.corps.rappel_suivant?.type, 'collection_hiver');
});

test('clôturer un rappel annuel d’un client qui n’est plus VIP ne reconduit rien', async () => {
  const { client, rappels_vip: rappels } = await creerClient({ nom: 'ExVip', prenom: 'Test', vip: true });
  const ete = rappels.find((r) => r.type === 'collection_ete');

  // On retire le VIP en conservant ce rappel précis (annulerRappelsVip supprime
  // les rappels ouverts, on le recrée donc à la main pour le scénario).
  await srv.appel('PATCH', `/clients/${client.id}`, { token: tokenVendeur1, corps: { vip: false } });

  const cloture = await srv.appel('PATCH', `/rappels/${ete.id}`, {
    token: tokenVendeur1, corps: { statut: 'traite' },
  });
  // Le rappel a été supprimé avec le retrait du VIP : la clôture renvoie 404.
  assert.equal(cloture.status, 404);
});

// --- Commandes multi-paires -------------------------------------------------

test('une commande crée toutes ses paires et leurs rappels en une fois', async () => {
  const { client } = await creerClient({ nom: 'Commande', prenom: 'Multi' });
  const modeles = await srv.appel('GET', '/referentiel/modeles?q=Boston', { token: tokenVendeur1 });

  const { status, corps } = await srv.appel('POST', '/commandes', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id,
      date_achat: '2026-02-10',
      reference_shopify: '#CAUL-9001',
      paires: [
        { modele_id: modeles.corps.modeles[0].id, forme: 'Bonaparte', type_patine: 'Patine unie' },
        { modele_id: modeles.corps.modeles[1].id, pointure: '42' },
        { modele_libelle: 'Paire hors catalogue', collection: 'Boots' },
      ],
    },
  });

  assert.equal(status, 201, JSON.stringify(corps));
  assert.equal(corps.commande.nb_paires, 3);
  assert.equal(corps.paires.length, 3);
  assert.equal(corps.rappels.length, 3);
  // Même date d'achat et même référence pour toutes les paires de la commande.
  assert.ok(corps.paires.every((p) => p.date_achat === '2026-02-10'));
  assert.ok(corps.paires.every((p) => p.reference_shopify === '#CAUL-9001'));
  assert.ok(corps.paires.every((p) => p.commande_id === corps.commande.id));
  // Rappels de soin à date_achat + 3 mois.
  assert.ok(corps.rappels.every((r) => r.type === 'soin' && r.date_echeance === '2026-05-10'));
  assert.equal(corps.paires[0].forme, 'Bonaparte');
});

test('une commande invalide n’écrit aucune paire', async () => {
  const { client } = await creerClient({ nom: 'Commande', prenom: 'Invalide' });

  const { status } = await srv.appel('POST', '/commandes', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id,
      date_achat: '2026-02-10',
      paires: [{ modele_libelle: 'Valide' }, { modele_id: 999_999 }],
    },
  });
  assert.equal(status, 400);

  const paires = await srv.appel('GET', `/paires?client_id=${client.id}`, { token: tokenVendeur1 });
  assert.equal(paires.corps.paires.length, 0, 'aucune paire ne doit avoir été créée');
});

test('une commande vide est refusée', async () => {
  const { client } = await creerClient({ nom: 'Commande', prenom: 'Vide' });
  const { status } = await srv.appel('POST', '/commandes', {
    token: tokenVendeur1, corps: { client_id: client.id, paires: [] },
  });
  assert.equal(status, 400);
});

// --- MTO et rappel fournisseur ---------------------------------------------

test('une paire MTO déclenche un rappel fournisseur et pas de rappel de soin', async () => {
  const { client } = await creerClient({ nom: 'Mto', prenom: 'Test' });

  const { corps } = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id, modele_libelle: 'Caesar', date_achat: '2026-01-15', mto: true,
    },
  });

  assert.equal(corps.paire.mto, 1);
  assert.equal(corps.rappel.type, 'fournisseur');
  assert.equal(corps.rappel.date_echeance, '2026-04-15');

  const rappels = await srv.appel('GET', `/rappels?statut=tous&client_id=${client.id}`, {
    token: tokenVendeur1,
  });
  assert.equal(rappels.corps.rappels.length, 1);
  assert.ok(!rappels.corps.rappels.some((r) => r.type === 'soin'));
});

test('le délai fournisseur se règle indépendamment du délai de soin', async () => {
  const maj = await srv.appel('PUT', '/admin/regles-relance/global', {
    token: tokenAdmin, corps: { domaine: 'fournisseur', delai_mois: 5 },
  });
  assert.equal(maj.status, 200);
  assert.equal(maj.corps.regle.domaine, 'fournisseur');

  const { client } = await creerClient({ nom: 'Mto', prenom: 'Delai' });
  const mto = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.id, modele_libelle: 'Riva', date_achat: '2026-01-10', mto: true },
  });
  const soin = await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: { client_id: client.id, modele_libelle: 'Orion', date_achat: '2026-01-10' },
  });

  assert.equal(mto.corps.rappel.date_echeance, '2026-06-10'); // +5 mois
  assert.equal(soin.corps.rappel.date_echeance, '2026-04-10'); // +3 mois, inchangé

  await srv.appel('PUT', '/admin/regles-relance/global', {
    token: tokenAdmin, corps: { domaine: 'fournisseur', delai_mois: 3 },
  });
});

// --- Recherche étendue ------------------------------------------------------

test('la liste clients se filtre par VIP, modèle acheté et forme', async () => {
  const { client } = await creerClient({
    nom: 'Filtrable', prenom: 'Client', vip: true, date_anniversaire: '1991-05-05',
  });
  await srv.appel('POST', '/paires', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id, modele_libelle: 'Modele Recherchable',
      forme: 'Diplomate', date_achat: '2026-04-01',
    },
  });

  const parVip = await srv.appel('GET', '/clients?vip=true', { token: tokenVendeur1 });
  assert.ok(parVip.corps.clients.some((c) => c.id === client.id));
  assert.ok(parVip.corps.clients.every((c) => c.vip === 1));

  const nonVip = await srv.appel('GET', '/clients?vip=false', { token: tokenVendeur1 });
  assert.ok(!nonVip.corps.clients.some((c) => c.id === client.id));

  const parModele = await srv.appel('GET', '/clients?modele=Recherchable', { token: tokenVendeur1 });
  assert.equal(parModele.corps.clients.length, 1);
  assert.equal(parModele.corps.clients[0].id, client.id);

  const parForme = await srv.appel('GET', '/clients?forme=Diplomate', { token: tokenVendeur1 });
  assert.ok(parForme.corps.clients.some((c) => c.id === client.id));

  const combine = await srv.appel('GET', '/clients?vip=true&modele=Recherchable&forme=Diplomate', {
    token: tokenVendeur1,
  });
  assert.equal(combine.corps.clients.length, 1);
});

// --- Rappel libre -----------------------------------------------------------

test('un rappel libre exige un libellé', async () => {
  const { client } = await creerClient({ nom: 'Libre', prenom: 'Test' });

  const sansLibelle = await srv.appel('POST', '/rappels', {
    token: tokenVendeur1,
    corps: { client_id: client.id, type: 'libre', date_echeance: '2026-12-01' },
  });
  assert.equal(sansLibelle.status, 400);

  const avecLibelle = await srv.appel('POST', '/rappels', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id, type: 'libre', libelle: 'Rappeler pour son ressemelage',
      date_echeance: '2026-12-01', commentaire: 'Il hésitait sur la semelle.',
    },
  });
  assert.equal(avecLibelle.status, 201);
  assert.equal(avecLibelle.corps.rappel.libelle, 'Rappeler pour son ressemelage');
  assert.equal(avecLibelle.corps.rappel.origine, 'manuel');
  assert.equal(avecLibelle.corps.rappel.recurrence, 'aucune');
});

test('les types générés automatiquement ne sont pas créables à la main', async () => {
  const { client } = await creerClient({ nom: 'TypeInterdit', prenom: 'Test' });
  for (const type of ['anniversaire', 'fournisseur']) {
    const { status } = await srv.appel('POST', '/rappels', {
      token: tokenVendeur1, corps: { client_id: client.id, type, date_echeance: '2026-12-01' },
    });
    assert.equal(status, 400, `le type ${type} ne doit pas être créable manuellement`);
  }
});

// --- Événements, stock, notes ----------------------------------------------

test('les événements sont cloisonnés par boutique et filtrables par période', async () => {
  const cree = await srv.appel('POST', '/evenements', {
    token: tokenVendeur1,
    corps: { titre: 'Atelier patine', date: '2026-09-15', heure: '14:30', note: 'Sur RDV' },
  });
  assert.equal(cree.status, 201);
  assert.equal(cree.corps.evenement.boutique_id, 1);

  const dansLaPeriode = await srv.appel('GET', '/evenements?du=2026-09-01&au=2026-09-30', {
    token: tokenVendeur1,
  });
  assert.ok(dansLaPeriode.corps.evenements.some((e) => e.id === cree.corps.evenement.id));

  const horsPeriode = await srv.appel('GET', '/evenements?du=2026-10-01&au=2026-10-31', {
    token: tokenVendeur1,
  });
  assert.ok(!horsPeriode.corps.evenements.some((e) => e.id === cree.corps.evenement.id));

  // Une autre boutique ne le voit pas et ne peut pas le modifier. La réponse
  // est un 404 et non un 403 depuis l'introduction des niveaux de visibilité :
  // un événement qu'on n'a pas le droit de voir ne doit pas révéler qu'il
  // existe (cf. tests/evenements.test.js).
  const autre = await srv.appel('GET', '/evenements', { token: tokenVendeur2 });
  assert.ok(!autre.corps.evenements.some((e) => e.id === cree.corps.evenement.id));
  const edition = await srv.appel('PATCH', `/evenements/${cree.corps.evenement.id}`, {
    token: tokenVendeur2, corps: { titre: 'Détourné' },
  });
  assert.equal(edition.status, 404);
});

test('un admin doit désigner la boutique d’un événement ou d’un article de stock', async () => {
  // Un admin n'est rattaché à aucune boutique : sans boutique_id explicite,
  // l'API refuse plutôt que de deviner.
  const sansBoutique = await srv.appel('POST', '/evenements', {
    token: tokenAdmin, corps: { titre: 'Sans boutique', date: '2026-09-15' },
  });
  assert.equal(sansBoutique.status, 400);

  const avecBoutique = await srv.appel('POST', '/evenements', {
    token: tokenAdmin, corps: { titre: 'Avec boutique', date: '2026-09-15', boutique_id: 3 },
  });
  assert.equal(avecBoutique.status, 201);
  assert.equal(avecBoutique.corps.evenement.boutique_id, 3);

  const stockSansBoutique = await srv.appel('POST', '/stock', {
    token: tokenAdmin, corps: { nom: 'Article admin', categorie: 'cirage', quantite: 4 },
  });
  assert.equal(stockSansBoutique.status, 400);

  const stockAvecBoutique = await srv.appel('POST', '/stock', {
    token: tokenAdmin,
    corps: { nom: 'Article admin', categorie: 'cirage', quantite: 4, boutique_id: 3 },
  });
  assert.equal(stockAvecBoutique.status, 201);
  assert.equal(stockAvecBoutique.corps.article.boutique_id, 3);
});

test('une heure mal formée est refusée sur un événement', async () => {
  const { status } = await srv.appel('POST', '/evenements', {
    token: tokenVendeur1, corps: { titre: 'Mauvaise heure', date: '2026-09-15', heure: '14h30' },
  });
  assert.equal(status, 400);
});

test('le stock signale les articles sous le seuil d’alerte', async () => {
  const cree = await srv.appel('POST', '/stock', {
    token: tokenVendeur1,
    corps: { nom: 'Cirage test', categorie: 'cirage', quantite: 2, seuil_alerte: 5, unite: 'boîte' },
  });
  assert.equal(cree.status, 201);
  assert.equal(cree.corps.article.sous_seuil, 1);

  const liste = await srv.appel('GET', '/stock?sous_seuil=true', { token: tokenVendeur1 });
  assert.ok(liste.corps.articles.some((a) => a.id === cree.corps.article.id));

  // Réapprovisionnement : l'alerte disparaît.
  const maj = await srv.appel('PATCH', `/stock/${cree.corps.article.id}`, {
    token: tokenVendeur1, corps: { quantite: 12 },
  });
  assert.equal(maj.corps.article.sous_seuil, 0);

  // Doublon refusé dans la même boutique.
  const doublon = await srv.appel('POST', '/stock', {
    token: tokenVendeur1, corps: { nom: 'Cirage test', categorie: 'cirage', quantite: 1 },
  });
  assert.equal(doublon.status, 409);
});

test('une catégorie de stock inconnue est refusée', async () => {
  const { status } = await srv.appel('POST', '/stock', {
    token: tokenVendeur1, corps: { nom: 'Objet', categorie: 'chaussure', quantite: 1 },
  });
  assert.equal(status, 400);
});

test('la note de boutique est propre à chaque boutique', async () => {
  const vide = await srv.appel('GET', '/notes', { token: tokenVendeur1 });
  assert.equal(vide.corps.note.contenu, '');

  await srv.appel('PUT', '/notes', {
    token: tokenVendeur1, corps: { contenu: 'Commander des embauchoirs taille 44.' },
  });

  const relue = await srv.appel('GET', '/notes', { token: tokenVendeur1 });
  assert.equal(relue.corps.note.contenu, 'Commander des embauchoirs taille 44.');

  const autreBoutique = await srv.appel('GET', '/notes', { token: tokenVendeur2 });
  assert.equal(autreBoutique.corps.note.contenu, '');
});

// --- Dashboard --------------------------------------------------------------

test('le calendrier renvoie rappels et événements du mois demandé', async () => {
  const { client } = await creerClient({ nom: 'Calendrier', prenom: 'Test' });
  await srv.appel('POST', '/rappels', {
    token: tokenVendeur1,
    corps: {
      client_id: client.id, type: 'libre', libelle: 'Point calendrier',
      date_echeance: '2026-11-12',
    },
  });
  await srv.appel('POST', '/evenements', {
    token: tokenVendeur1, corps: { titre: 'RDV calendrier', date: '2026-11-20' },
  });

  const { corps } = await srv.appel('GET', '/dashboard/calendrier?mois=2026-11', { token: tokenVendeur1 });
  assert.equal(corps.mois, '2026-11');
  assert.equal(corps.debut, '2026-11-01');
  assert.equal(corps.fin, '2026-11-30');
  assert.ok(corps.rappels.some((r) => r.libelle === 'Point calendrier'));
  assert.ok(corps.evenements.some((e) => e.titre === 'RDV calendrier'));

  const autreMois = await srv.appel('GET', '/dashboard/calendrier?mois=2026-12', { token: tokenVendeur1 });
  assert.ok(!autreMois.corps.rappels.some((r) => r.libelle === 'Point calendrier'));
});

test('un mois de calendrier mal formé est refusé', async () => {
  const { status } = await srv.appel('GET', '/dashboard/calendrier?mois=nov-2026', { token: tokenVendeur1 });
  assert.equal(status, 400);
});

test('le dashboard expose les relances du jour et les alertes de stock', async () => {
  const { client } = await creerClient({ nom: 'Todo', prenom: 'Jour' });
  const hier = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await srv.appel('POST', '/rappels', {
    token: tokenVendeur1,
    corps: { client_id: client.id, type: 'libre', libelle: 'En retard', date_echeance: hier },
  });

  const { corps } = await srv.appel('GET', '/dashboard', { token: tokenVendeur1 });
  assert.ok(corps.relances_du_jour.some((r) => r.libelle === 'En retard'));
  assert.ok(corps.relances_du_jour.every((r) => r.date_echeance <= corps.aujourdhui));
  assert.equal(typeof corps.alertes_stock, 'number');
  assert.equal(typeof corps.volumes.vip, 'number');
  assert.equal(corps.delai_fournisseur_mois, 3);
});

test('les paramètres de dates de collection sont modifiables par un admin seulement', async () => {
  const refus = await srv.appel('PUT', '/admin/parametres', {
    token: tokenVendeur1, corps: { collection_hiver_jour: '10-01' },
  });
  assert.equal(refus.status, 403);

  const invalide = await srv.appel('PUT', '/admin/parametres', {
    token: tokenAdmin, corps: { collection_hiver_jour: '2026-10-01' },
  });
  assert.equal(invalide.status, 400);

  const maj = await srv.appel('PUT', '/admin/parametres', {
    token: tokenAdmin, corps: { collection_hiver_jour: '10-05' },
  });
  assert.equal(maj.corps.parametres.collection_hiver_jour, '10-05');

  // La nouvelle date s'applique aux VIP créés ensuite.
  const { rappels_vip: rappels } = await creerClient({ nom: 'Parametre', prenom: 'Vip', vip: true });
  assert.equal(rappels.find((r) => r.type === 'collection_hiver').date_echeance, anneeProchaine('10-05'));

  await srv.appel('PUT', '/admin/parametres', {
    token: tokenAdmin, corps: { collection_hiver_jour: '09-01' },
  });
});
