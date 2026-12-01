import { expect } from '@playwright/test';

export const MOT_DE_PASSE = 'caulaincourt';

/**
 * Connexion ; attend que l'application soit chargée (tableau de bord), sauf
 * pour un compte qui doit d'abord changer son mot de passe.
 */
export async function seConnecter(page, email, { motDePasse = MOT_DE_PASSE, premiereConnexion = false } = {}) {
  await page.goto('/connexion');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(motDePasse);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  if (!premiereConnexion) await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
}

/** Ouvre la fiche d'un client depuis la liste, par recherche sur le nom. */
export async function ouvrirClient(page, nom) {
  await page.goto('/clients');
  await page.getByPlaceholder('Nom, prénom, email ou téléphone…').first().fill(nom);
  await page.getByRole('link', { name: new RegExp(nom) }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(nom);
}
