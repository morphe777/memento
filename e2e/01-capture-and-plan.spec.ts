// Scenario 1: capture a task into the Inbox, add it to the week plan, see it in « Ma semaine ».
import { expect, type Page, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

test('a captured task reaches the Inbox, then the week plan', async ({ page }) => {
  await login(page);
  const title = unique('Appeler le plombier');

  // Capture from anywhere (sidebar button).
  await page.getByRole('button', { name: 'Capturer dans l’Inbox' }).first().click();
  const sheet = page.getByRole('textbox', { name: 'Titre' });
  await sheet.fill(title);
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText('Ajouté à l’Inbox.')).toBeVisible();

  // It is in the Inbox.
  await page.goto('/inbox');
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();

  // Planifier › Semaine (the current week, whatever the weekday): « + Semaine » on the task.
  const { currentWeek } = await me(page.request);
  await page.goto(`/planifier?semaine=${currentWeek}`);
  await expect(page.getByRole('heading', { name: 'Planifier la semaine' })).toBeVisible();
  const row = page
    .locator('.row-line')
    .filter({ has: page.getByRole('button', { name: title, exact: true }) });
  await row.getByRole('button', { name: '+ Semaine' }).click();
  await expect(row.getByRole('button', { name: '✓ Semaine' })).toBeVisible();

  // « Ma semaine » lists it.
  await page.goto('/semaine');
  await expect(page.getByRole('heading', { name: 'Ma semaine', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
});

const closePanel = (page: Page) =>
  page.getByRole('dialog').first().getByRole('button', { name: 'Fermer', exact: true }).last().click();
const newTask = (page: Page, title: string, more: object = {}) =>
  api<{ id: string }>(page.request, 'POST', '/tasks', { title, durationMin: 30, ...more });
const readTask = (page: Page, id: string) =>
  api<{ title: string; durationMin: number }>(page.request, 'GET', `/tasks/${id}`);

test('D-40 a panel reopened after a save shows and keeps what was saved', async ({ page }) => {
  await login(page);
  const before = unique('Appeler le plombier');
  const after = unique('Appeler le chauffagiste');
  const task = await newTask(page, before);
  await page.goto('/inbox');
  await page.getByRole('button', { name: before, exact: true }).click();
  const title = page.getByRole('dialog').getByRole('textbox', { name: 'Titre' });
  await title.fill(after);
  await closePanel(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: after, exact: true }).click();
  await expect(title).toHaveValue(after);
  await page.getByRole('dialog').getByLabel('Durée').selectOption('60');
  await closePanel(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await readTask(page, task.id)).toMatchObject({ title: after, durationMin: 60 });
});

test('D-40 a refused save keeps the panel and what was typed; Escape still cancels', async ({ page }) => {
  await login(page);
  const before = unique('Trier les cartons');
  const task = await newTask(page, before);
  await page.goto('/inbox');
  await page.getByRole('button', { name: before, exact: true }).click();
  const title = page.getByRole('dialog').getByRole('textbox', { name: 'Titre' });
  await page.route(`**/api/v1/tasks/${task.id}`, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 422, json: { code: 'X', message: 'Refus inventé' } })
      : route.fallback(),
  );
  await title.fill('Trier et porter les cartons');
  await closePanel(page);
  await expect(page.getByText('Refus inventé')).toBeVisible();
  await expect(title).toHaveValue('Trier et porter les cartons');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await readTask(page, task.id)).title).toBe(before);
});

test('D-40 Enter in the title saves and closes the panel', async ({ page }) => {
  await login(page);
  const before = unique('Ranger');
  const after = unique('Ranger le garage');
  const task = await newTask(page, before);
  await page.goto('/inbox');
  await page.getByRole('button', { name: before, exact: true }).click();
  const title = page.getByRole('dialog').getByRole('textbox', { name: 'Titre' });
  // Nothing changed: it only closes, and the key press does not open it again.
  await title.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: before, exact: true }).click();
  await title.fill(after);
  await title.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await readTask(page, task.id)).title).toBe(after);
});

test('the keyboard enters the open panel, stays in it and goes back', async ({ page }) => {
  await login(page);
  const title = unique('Arroser');
  await newTask(page, title);
  await page.goto('/inbox');
  const opener = page.getByRole('button', { name: title, exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveAccessibleName(/.+/);
  const inside = () => dialog.evaluate((d) => d.contains(document.activeElement));
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect(await inside(), `TAB ${i + 1}`).toBe(true);
  }
  await dialog.getByRole('textbox', { name: 'Titre' }).focus();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('a deleted task says so, a task moves to a ready project', async ({ page }) => {
  await login(page);
  const gone = await newTask(page, unique('Effacée'));
  await api(page.request, 'DELETE', `/tasks/${gone.id}`);
  await page.goto(`/inbox?tache=${gone.id}`);
  await expect(page.getByRole('dialog').getByText('Tâche introuvable')).toBeVisible();

  const group = (await api<{ id: string }[]>(page.request, 'GET', '/groups'))[0];
  const name = unique('Terrasse');
  const project = await api<{ id: string }>(page.request, 'POST', '/projects', {
    title: name,
    groupIds: [group.id],
    successCriterion: 'Terrasse posée',
  });
  await newTask(page, unique('Mesurer'), { projectId: project.id });
  await api(page.request, 'POST', `/projects/${project.id}/promote`, {});
  const task = await newTask(page, unique('Acheter des lames'));
  await page.goto(`/inbox?tache=${task.id}`);
  const box = page.getByRole('combobox', { name: 'Déplacer vers' });
  await box.click();
  await box.fill(name);
  await expect(page.getByRole('option', { name })).toBeVisible();
});

test('Enter pressed again during a slow save adds nothing', async ({ page }) => {
  await login(page);
  const { today } = await me(page.request);
  const objective = await api<{ id: string }>(page.request, 'POST', '/objectives', {
    title: unique('Potager'),
    deadline: today,
  });
  const task = await newTask(page, unique('Lire la notice'));
  await page.route('**/api/v1/**', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 700));
    await route.fallback();
  });
  const twice = async () => {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1800);
  };

  // A project on the path of an objective.
  await page.goto(`/objectifs/${objective.id}`);
  const field = page.getByLabel('Nouveau projet sur ce chemin');
  await field.fill('Monter les bacs');
  const group = page.locator('form').filter({ has: field }).locator('select');
  if (!(await group.inputValue())) await group.selectOption({ index: 1 });
  await field.focus();
  await twice();
  const path = await api<unknown[]>(page.request, 'GET', `/objectives/${objective.id}/path`);
  expect(path).toHaveLength(1);

  // A link on a task.
  await page.goto(`/inbox?tache=${task.id}`);
  await page.getByLabel('Lien', { exact: true }).fill('https://example.org/notice');
  await twice();
  const { resources } = await api<{ resources: unknown[] }>(page.request, 'GET', `/tasks/${task.id}`);
  expect(resources).toHaveLength(1);
});

test('D-61 the time of an unplanned task is read as written, or refused', async ({ page }) => {
  await login(page);
  const title = unique('Déboucher l’évier');
  await page.goto('/semaine');
  await page
    .getByRole('button', { name: /hors plan/i })
    .first()
    .click();
  await page.getByText('Sans projet (Inbox)').click();
  await page.getByPlaceholder("Ce que j'ai fait…").fill(title);
  const time = page.getByPlaceholder('ex. 1h30, 45min');
  const done = page.getByRole('dialog').getByRole('button', { name: '✓ Fait' });
  await time.fill('bientôt');
  await done.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await time.fill('1h30');
  await done.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const tasks = await api<{ title: string; actualMin: number }[]>(page.request, 'GET', '/tasks');
  expect(tasks.find((t) => t.title === title)?.actualMin).toBe(90);
});
