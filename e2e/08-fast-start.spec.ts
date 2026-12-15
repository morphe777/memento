// Scenario 8 (D-212): the first screen loads only what it needs, the app's files stay on the device, every page
// still opens, and an app left open during an update reloads by itself.
import { expect, test } from '@playwright/test';
import { login } from './helpers.ts';

const HEAVY = /souvenir-map|markdown-render|full\.esm|\/admin-|\/projects-|\/plan-|\/reports-/;

test('only the first screen is loaded, then the files are kept on the device', async ({ page }) => {
  await login(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open('memento-assets')).keys()).length))
    .toBeGreaterThan(15);
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto('/semaine');
  await expect(page.getByRole('heading', { name: 'Ma semaine', level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((u) => HEAVY.test(u))).toEqual([]);
  expect(asked.filter((u) => u.includes('/photos/'))).toEqual([]);
  expect(asked.filter((u) => u === '/api/v1/auth/me')).toHaveLength(1);
});

test('every page opens, the map included', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  for (const [url, title] of [
    ['/planifier', 'Planifier la semaine'],
    ['/planifier?vue=mois', 'Planifier le mois'],
    ['/inbox', 'Inbox'],
    ['/objectifs', 'Objectifs'],
    ['/projets', 'Projets'],
    ['/idees', 'Idées'],
    ['/taches', 'Tâches'],
    ['/experiences', 'Expériences'],
    ['/rapports', 'Rapports'],
    ['/journal', 'Journal'],
    ['/configuration/general', 'Configuration'],
  ]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: title, level: 1 }), url).toBeVisible();
  }
  await page.goto('/experiences?onglet=vecues&vue=carte');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('an update while the app is open', () => {
  test.use({ serviceWorkers: 'block' });
  test('a file of the older version is gone: the page reloads once and opens', async ({ page }) => {
    await login(page);
    let missing = 0;
    await page.route(/\/assets\/reports-.*\.js/, (route) =>
      missing++ === 0 ? route.fulfill({ status: 404, body: '' }) : route.continue(),
    );
    await page.getByRole('link', { name: 'Rapports' }).first().click();
    await expect(page.getByRole('heading', { name: 'Rapports', level: 1 })).toBeVisible();
    expect(missing).toBe(2);
  });
});
