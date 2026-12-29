// Scenario 8 (D-212): the first screen loads only what it needs, the app's files stay on the device, every page
// still opens, and an app left open during an update reloads by itself.
import { expect, test } from '@playwright/test';
import { api, login, unique } from './helpers.ts';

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

test('« ‹ Retour » of a detail page: where one came from, else its list (D-173)', async ({ page }) => {
  await login(page);
  const group = (await api<{ id: string }[]>(page.request, 'GET', '/groups'))[0];
  const title = unique('Abri de jardin');
  const project = await api<{ id: string }>(page.request, 'POST', '/projects', {
    title,
    groupIds: [group.id],
  });
  await page.goto('/idees');
  await page.getByRole('link', { name: title }).first().click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: '‹ Retour' }).click();
  await expect(page).toHaveURL(/\/idees/);
  const fresh = await page.context().newPage();
  await fresh.goto(`/projets/${project.id}`);
  await fresh.getByRole('button', { name: '‹ Retour' }).click();
  await expect(fresh).toHaveURL(/\/projets$/);
});

test('the task panel of a project: « Précédent » closes it, « ‹ Retour » of the page never opens it again', async ({
  page,
}) => {
  await login(page);
  const group = (await api<{ id: string }[]>(page.request, 'GET', '/groups'))[0];
  const title = unique('Abri à vélos');
  const task = unique('Creuser');
  const project = await api<{ id: string }>(page.request, 'POST', '/projects', {
    title,
    groupIds: [group.id],
  });
  await api(page.request, 'POST', '/tasks', { title: task, projectId: project.id, durationMin: 30 });
  await page.goto('/idees');
  await page.getByRole('link', { name: title }).first().click();
  const panel = page.getByRole('dialog');
  await page.getByText(task).first().click();
  await expect(panel).toBeVisible();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(project.id));
  await page.getByText(task).first().click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: '‹ Retour' }).click();
  await expect(page).toHaveURL(/\/idees/);

  // Opened by its address (a link in a message): closing it stays on the project.
  const [{ id }] = await api<{ id: string }[]>(page.request, 'GET', `/tasks?projectId=${project.id}`);
  await page.goto(`/projets/${project.id}?tache=${id}`);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(project.id));
});

test.describe('the server does not answer', () => {
  test.use({ serviceWorkers: 'block' });
  test('the page says so, never the login form, and « Réessayer » brings it back', async ({ page }) => {
    await login(page);
    await page.route('**/api/v1/**', (route) => route.abort());
    await page.goto('/projets');
    await expect(page.getByText('Mémento ne répond pas', { exact: false }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByLabel('Mot de passe')).toHaveCount(0);
    await page.unroute('**/api/v1/**');
    await page.getByRole('button', { name: 'Réessayer' }).first().click();
    await expect(page.getByRole('heading', { name: 'Projets', level: 1 })).toBeVisible();
  });
  test('an unknown address leads back to Ma semaine', async ({ page }) => {
    await login(page);
    await page.goto('/nimporte');
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    await page.locator('main').getByRole('link', { name: 'Ma semaine' }).click();
    await expect(page.getByRole('heading', { name: 'Ma semaine', level: 1 })).toBeVisible();
  });
});
