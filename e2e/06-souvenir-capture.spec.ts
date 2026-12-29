// Scenario 6 (D-158, D-173): « + Souvenir » with a photo opens the check screen; « Enregistrer » gives the souvenir
// sheet with its photo; « Modifier » opens the panel, a click beside it saves; « ‹ Retour » goes back to the
// journal; « Supprimer » removes it.
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { login, unique } from './helpers.ts';

const sharp = createRequire(new URL('../packages/domain/package.json', import.meta.url))('sharp');

test('a photo becomes a souvenir through the check screen', async ({ page }) => {
  await login(page);
  const photo = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#1F8A9C' } })
    .jpeg({ quality: 85 })
    .toBuffer();
  const phrase = unique('Goûter au bord du lac');

  // D-170: /souvenirs leads to the « Vécues » tab of Expériences.
  await page.goto('/souvenirs');
  await expect(page.getByRole('heading', { name: 'Expériences', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Vécues/ })).toHaveAttribute('aria-selected', 'true');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '+ Souvenir' }).first().click();
  await (await chooser).setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });

  // The check screen: no place, so no title (« Sortie du … » only as a hint, D-173); the photo arrives later.
  await expect(page.getByText('Nouveau souvenir')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Titre' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Titre' })).toHaveAttribute('placeholder', /^Sortie du /);
  await expect(page.getByRole('button', { name: 'Photo à la une' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Une phrase' }).fill(phrase);
  await page.getByRole('button', { name: 'À refaire' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();

  // The sheet, titled after the date.
  await expect(page.getByText(`« ${phrase} »`)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /^Sortie du / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Voir les photos en grand' })).toBeVisible();

  // D-40: « Modifier » opens the panel; a click beside it saves.
  const edited = `${phrase} !`;
  await page.getByRole('button', { name: 'Modifier' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Une phrase' }).fill(edited);
  await page
    .getByRole('button', { name: 'Fermer' })
    .first()
    .click({ position: { x: 20, y: 200 } });
  await expect(page.getByText(`« ${edited} »`)).toBeVisible();

  // A photo is removed only once confirmed.
  const remove = page.getByRole('button', { name: 'Retirer la photo' });
  await remove.first().click();
  const ask = page.getByRole('dialog').filter({ hasText: 'effacée définitivement' });
  await ask.last().getByRole('button', { name: 'Annuler' }).click();
  await expect(remove).toHaveCount(1);
  await remove.first().click();
  await ask.last().getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(remove).toHaveCount(0);

  // In the journal; the sheet's « ‹ Retour » comes back to it; then deleted.
  await page.goto('/experiences');
  await expect(page.getByText(`« ${edited} »`)).toBeVisible();
  await page.getByText(`« ${edited} »`).click();
  await page.getByRole('button', { name: '‹ Retour' }).click();
  await expect(page).toHaveURL(/\/experiences/);
  await page.getByText(`« ${edited} »`).click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page).toHaveURL(/onglet=vecues/);
  await expect(page.getByText(`« ${edited} »`)).toHaveCount(0);
});
