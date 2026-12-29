// Scenario 3: create an API token in Configuration › Sécurité, use it, revoke it in the UI, it stops working.
import { expect, test } from '@playwright/test';
import { api, login, unique } from './helpers.ts';

test('a token works until it is revoked', async ({ page, request }) => {
  await login(page);
  const name = unique('e2e').replace(' ', '-'); // a token name has no space

  await page.goto('/configuration/securite');
  await expect(page.getByText('Jetons API / MCP')).toBeVisible();
  await page.getByPlaceholder('Nom (ex. claude, n8n)').fill(name);
  await page.getByRole('button', { name: 'Créer un jeton' }).click();
  await expect(page.getByText('Copie ce jeton maintenant')).toBeVisible();
  const token = (await page.locator('code').filter({ hasText: /^mem_/ }).textContent())?.trim();
  expect(token).toMatch(/^mem_/);

  // `request` has no session cookie: only the token authenticates it.
  const headers = { Authorization: `Bearer ${token}` };
  expect((await request.get('/api/v1/domains')).status()).toBe(401);
  expect((await request.get('/api/v1/domains', { headers })).status()).toBe(200);

  // Revoke it from the list.
  const row = page.locator('.row-line').filter({ hasText: `ai:${name}` });
  await row.getByRole('button', { name: 'Révoquer' }).click();
  await expect(page.getByText('Jeton révoqué.')).toBeVisible();
  await expect(row).toContainText('révoqué');

  expect((await request.get('/api/v1/domains', { headers })).status()).toBe(401);

  // Its line is erased only once confirmed.
  await row.getByRole('button', { name: 'Supprimer' }).click();
  await expect(row).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(row).toHaveCount(0);
});

test('D-203 leaving a tab with unsaved settings asks first', async ({ page }) => {
  await login(page);
  await page.goto('/configuration/organisation');
  const name = page.getByLabel('Nom', { exact: true }).first();
  const before = await name.inputValue();
  await name.fill(`${before} bis`);

  // A creation elsewhere in the tab reloads the lists: what is typed stays.
  const group = page.getByLabel('Nom du nouveau groupe');
  await group.fill(unique('Jardinage'));
  const form = page.locator('form').filter({ has: group });
  await form.locator('select').selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Créer' }).click();
  await expect(group).toHaveValue('');
  await page.waitForLoadState('networkidle');
  await expect(name).toHaveValue(`${before} bis`);

  const asked: string[] = [];
  page.once('dialog', (d) => {
    asked.push(d.message());
    return d.dismiss();
  });
  await page.getByRole('link', { name: 'Ma semaine' }).first().click();
  await expect.poll(() => asked.length).toBe(1);
  await expect(page).toHaveURL(/organisation/);
  await expect(name).toHaveValue(`${before} bis`);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('link', { name: 'Ma semaine' }).first().click();
  await expect(page).toHaveURL(/semaine/);
  const domains = await api<{ name: string }[]>(page.request, 'GET', '/domains');
  expect(domains.some((d) => d.name === before)).toBe(true);
});

test('« Enregistrer » is above the tab bar of the iPhone', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/configuration/general');
  const save = page.getByRole('button', { name: 'Enregistrer' });
  await expect(save).toBeVisible();
  const box = (await save.boundingBox())!;
  const nav = (await page.locator('nav').last().boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
});
