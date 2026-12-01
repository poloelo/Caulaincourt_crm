/**
 * Parcours clés, joués dans un vrai navigateur contre l'API et le front :
 * première connexion, saisie d'une commande, réception d'une paire MTO,
 * traitement d'un rappel, export RGPD.
 */
import { test, expect } from '@playwright/test';
import { seConnecter, ouvrirClient } from './aide.js';

test('première connexion : le mot de passe initial doit être remplacé', async ({ page }) => {
  await seConnecter(page, 'vendeur3@caulaincourt.paris', { premiereConnexion: true });
  await expect(page.getByText('choisissez-en un personnel')).toBeVisible();

  await page.getByLabel('Mot de passe actuel').fill('caulaincourt');
  await page.getByLabel('Nouveau mot de passe').fill('SaintGermain2026');
  await page.getByLabel('Confirmation').fill('SaintGermain2026');
  await page.getByRole('button', { name: 'Enregistrer et continuer' }).click();

  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
});

test('l’écran de connexion n’affiche plus d’identifiants de démonstration', async ({ page }) => {
  await page.goto('/connexion');
  await expect(page.locator('body')).not.toContainText('caulaincourt</code>');
  await expect(page.getByText('mot de passe caulaincourt')).toHaveCount(0);
});

test('nouvelle commande de deux paires dont une MTO', async ({ page }) => {
  await seConnecter(page, 'vendeur1@caulaincourt.paris');
  await page.goto('/clients');
  await page.getByRole('button', { name: /Nouveau client/ }).click();
  const modaleClient = page.getByRole('dialog');
  await modaleClient.getByLabel('Nom *').fill('Testeur');
  await modaleClient.getByLabel('Prénom').fill('Paul');
  await modaleClient.getByRole('button', { name: 'Créer le client' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Paul Testeur');

  await page.getByRole('button', { name: '+ Nouvelle commande' }).click();
  const modale = page.getByRole('dialog');
  const modeles = modale.getByLabel('Modèle *');
  await modeles.first().selectOption({ index: 1 });
  await modale.getByRole('button', { name: '+ Ajouter une paire' }).click();
  await modeles.nth(1).selectOption({ index: 2 });
  await modale.getByLabel('MTO (fabrication sur commande)').nth(1).check();
  await modale.getByRole('button', { name: 'Enregistrer la commande' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Commande enregistrée' }))
    .toContainText('2 paires, 2 rappels créés (dont 1 fournisseur');
  await expect(page.getByText('Paires (2)')).toBeVisible();
});

test('« Paire reçue » clôt le suivi fournisseur et programme l’entretien', async ({ page }) => {
  await seConnecter(page, 'vendeur1@caulaincourt.paris');
  await ouvrirClient(page, 'Chevallier');

  await page.getByRole('button', { name: 'Paire reçue' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmer la réception' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Paire réceptionnée' }))
    .toContainText('rappel d’entretien prévu le');
  await expect(page.getByText(/reçue le/)).toBeVisible();
});

test('traiter un rappel le retire de la file', async ({ page }) => {
  await seConnecter(page, 'vendeur1@caulaincourt.paris');
  await page.goto('/rappels');
  const lignes = page.locator('tbody tr');
  await expect(lignes.first()).toBeVisible();
  const sousTitre = page.locator('.page__sous-titre');
  const avant = Number((await sousTitre.textContent()).match(/(\d+) ouverts/)[1]);

  await lignes.first().getByRole('button', { name: 'Traité' }).click();
  await expect(sousTitre).toContainText(`${avant - 1} ouverts`);
});

test('export RGPD d’une fiche client', async ({ page }) => {
  await seConnecter(page, 'vendeur1@caulaincourt.paris');
  await ouvrirClient(page, 'Chevallier');
  const telechargement = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toMatch(/^client-\d+-\d{4}-\d{2}-\d{2}\.json$/);
});
