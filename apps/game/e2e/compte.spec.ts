import { expect, test } from './fixtures';

/** Sans compte, la page de garde est floutée derrière le formulaire, et le jeu y renvoie. */
test.describe('sans session', () => {
  test.use({ connecte: false, locale: 'fr-FR' });

  test('la landing accueille, le formulaire vient ensuite', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Alkébulan/ })).toBeVisible();
    await expect(page.locator('#compte')).toHaveCount(0);
    await page.getByRole('link', { name: 'Jouer gratuitement' }).click();
    await expect(page.getByRole('dialog', { name: 'Créer un compte' })).toBeVisible();
    await page.goto('/');
    await page.getByRole('link', { name: 'Se connecter' }).click();
    await expect(page.getByRole('dialog', { name: 'Connexion' })).toBeVisible();
  });

  test('le formulaire bloque la page de garde', async ({ page }) => {
    await page.goto('/portail.html');
    const form = page.getByRole('dialog', { name: 'Connexion' });
    await expect(form).toBeVisible();
    await expect(page.locator('.garde')).toHaveClass(/garde--verrouillee/);
    // Échap ne ferme pas le formulaire.
    await page.keyboard.press('Escape');
    await expect(form).toBeVisible();
    await page.getByRole('tab', { name: 'Créer un compte' }).click();
    await expect(page.getByRole('dialog', { name: 'Créer un compte' })).toBeVisible();
    await expect(page.getByLabel('Pseudo')).toBeVisible();
  });

  test('le jeu renvoie à la page de garde', async ({ page }) => {
    await page.goto('/jeu.html?mode=deux');
    await expect(page).toHaveURL(/\/portail\.html$/);
  });

  test('connexion réussie : accès au menu', async ({ page }) => {
    await page.route('**/api/connexion', (route) =>
      route.fulfill({ json: { joueur: { id: 'a', pseudo: 'Amina', email: 'a@ex.org' } } }),
    );
    await page.goto('/portail.html');
    await page.getByLabel('Email').fill('a@ex.org');
    await page.getByLabel('Mot de passe').fill('motdepasse');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('dialog', { name: 'Connexion' })).toBeHidden();
    await expect(page.getByText('Amina')).toBeVisible();
    await expect(page.getByRole('button', { name: /Battle/ })).toBeFocused();
  });
});
