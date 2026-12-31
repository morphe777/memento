// Scenario 12: the task row on iPhone (D-256), « Semaine prochaine » (D-251), a deadline of today (D-259), the right
// click in the search (D-260), « Nouveautés » (D-258) and the Kanban with a finger (D-255).
import { expect, type Page, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

const week = async (page: Page, title: string, more: object = {}) => {
  const { id } = await api<{ id: string }>(page.request, 'POST', '/tasks', {
    title,
    durationMin: 30,
    ...more,
  });
  await api(page.request, 'PUT', `/tasks/${id}/current-week`, { inWeek: true });
  return id;
};

test.describe('iPhone', () => {
  test.use({ hasTouch: true, isMobile: true });
  const phone = async (page: Page) => {
    await login(page); // the login helper looks for the sidebar
    await page.setViewportSize({ width: 375, height: 760 });
  };

  test('the title has the first line for itself, everything else is under it', async ({ page }) => {
    await phone(page);
    const { today } = await me(page.request);
    const title = `${unique('Vérifier')} le contrat du chauffage avant la fin de la saison`;
    await week(page, title, { dueDate: today });
    await page.goto('/semaine');
    const row = page.locator('.row-line', { hasText: title });
    const name = (await row.getByRole('button', { name: title, exact: true }).boundingBox())!;
    const check = (await row.locator('.task-check').boundingBox())!;
    const box = (await row.boundingBox())!;
    const sun = (await row.getByRole('button', { name: "Retirer d'aujourd'hui" }).boundingBox())!;
    const late = (await row.getByText("Aujourd'hui", { exact: true }).boundingBox())!;
    expect(name.x + name.width).toBeGreaterThan(box.x + box.width - 60); // up to the edge of the card
    expect(Math.abs(name.y - check.y)).toBeLessThan(8); // on the line of the checkbox
    expect(late.y).toBeGreaterThanOrEqual(name.y + name.height - 2);
    expect(sun.y + sun.height / 2).toBeGreaterThan(name.y + name.height);
    expect(sun.x + sun.width).toBeGreaterThan(box.x + box.width - 30); // the sun alone at the right
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  test('Kanban: a long press moves a card, a swipe scrolls the page', async ({ page }) => {
    await phone(page);
    const title = unique('Vitres');
    const { id } = await api<{ id: string }>(page.request, 'POST', '/tasks', { title, durationMin: 30 });
    await page.goto('/taches');
    const card = page.locator('[data-ctx-task]', { hasText: title });
    // The column folds its last cards when the shared database holds many tasks.
    const todo = page.locator('section', {
      has: page.getByRole('heading', { name: 'À faire', exact: true }),
    });
    const more = todo.getByRole('button', { name: /^\+ \d+ autres$/ });
    await expect(card.or(more).first()).toBeVisible();
    if (!(await card.isVisible())) await more.click();
    await card.scrollIntoViewIfNeeded();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
    const at = (await card.boundingBox())!;
    const [x, y] = [at.x + 12, at.y + at.height - 8];
    const scroll = () =>
      page.evaluate(() => window.scrollY + (document.querySelector('main')?.scrollTop ?? 0));
    // A swipe: the card stays where it is.
    const from = await scroll();
    await touch('touchStart', x, y);
    for (let i = 1; i <= 6; i++) await touch('touchMove', x, y - 25 * i);
    await touch('touchEnd', x, y);
    await expect.poll(scroll).not.toBe(from);
    expect((await api<{ inPlan: boolean }>(page.request, 'GET', `/tasks/${id}`)).inPlan).toBe(false);
    // A long press: the card follows the finger, here to « Cette semaine ».
    const target = page.locator('section', { has: page.getByRole('heading', { name: 'Cette semaine' }) });
    await target.scrollIntoViewIfNeeded();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const a = (await card.boundingBox())!;
    const b = (await target.boundingBox())!;
    const [ax, ay] = [a.x + 12, a.y + a.height - 8];
    await touch('touchStart', ax, ay);
    await page.waitForTimeout(450);
    const [bx, by] = [b.x + b.width / 2, Math.min(b.y + 60, 700)];
    for (let i = 1; i <= 10; i++)
      await touch('touchMove', ax + ((bx - ax) * i) / 10, ay + ((by - ay) * i) / 10);
    await touch('touchEnd', bx, by);
    await expect
      .poll(async () => (await api<{ inPlan: boolean }>(page.request, 'GET', `/tasks/${id}`)).inPlan)
      .toBe(true);
  });
});

test('« Semaine prochaine » from the right click', async ({ page }) => {
  await login(page);
  const title = unique('Banque');
  await week(page, title);
  await page.goto('/semaine');
  const row = page.locator('.row-line', { hasText: title });
  await row.click({ button: 'right', position: { x: 300, y: 6 } });
  await page.getByRole('menuitem', { name: 'Semaine prochaine' }).click();
  await expect(page.getByText('Reportée à la semaine prochaine.')).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("« aujourd'hui » typed in the Inbox chooses the task for today", async ({ page }) => {
  await login(page);
  await page.goto('/inbox');
  const title = unique('Garagiste');
  const field = page.getByLabel('Capturer une tâche (Entrée)…');
  await field.fill(`${title} #aujourd'hui`);
  await field.press('Enter');
  await expect(page.getByText(title).first()).toBeVisible();
  await page.goto('/semaine');
  const row = page.locator('.row-line', { hasText: title });
  await expect(row.getByRole('button', { name: "Retirer d'aujourd'hui" })).toBeVisible();
});

test('search: right click on a result opens its actions, the search stays open', async ({ page }) => {
  await login(page);
  const title = unique('Compteur');
  const id = await week(page, title);
  await page.goto('/semaine');
  await expect(page.locator('.row-line', { hasText: title })).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Recherche' });
  await search.getByLabel('Rechercher').fill(title);
  const result = search.getByRole('button', { name: title });
  await result.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Retirer de la semaine' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect((await api<{ inPlan: boolean }>(page.request, 'GET', `/tasks/${id}`)).inPlan).toBe(false);
  // The deletion asks first, above the search.
  await result.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Supprimer…' }).click();
  await page
    .getByRole('dialog', { name: 'Supprimer la tâche ?' })
    .getByRole('button', { name: 'Supprimer' })
    .click();
  await expect(search.getByText('Rien trouvé.')).toBeVisible();
  await search.getByLabel('Rechercher').press('Escape');
  await expect(search).toHaveCount(0);
});

test('a click on the version shows what is new', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: /voir les nouveautés/ }).click();
  const panel = page.getByRole('dialog', { name: 'Nouveautés' });
  await expect(panel.getByRole('heading').nth(1)).toContainText(/^\d+\.\d+\.\d+/);
  await panel.getByRole('button', { name: /Voir tout l’historique/ }).click();
  await expect(panel.getByRole('heading', { name: /^1\.0\.0/ })).toBeVisible();
});
