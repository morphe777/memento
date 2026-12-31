// Scenario 13: Ma semaine on iPhone keeps the tasks high on the screen (D-262), and the sidebar can be made wider or
// narrower with the mouse (D-263).
import { expect, test } from '@playwright/test';
import { api, login, unique } from './helpers.ts';

test.describe('iPhone', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('D-262: the focus is folded and opens, « Fait » and « Expé. » are under the tasks', async ({
    page,
  }) => {
    await login(page); // the login helper looks for the sidebar
    await page.setViewportSize({ width: 375, height: 760 });
    const r = page.request;
    const group = (await api<{ id: string }[]>(r, 'GET', '/groups'))[0]!;
    const project = await api<{ id: string }>(r, 'POST', '/projects', {
      title: unique('Pergola'),
      groupIds: [group.id],
      successCriterion: 'Posée',
    });
    const title = unique('Percer');
    const task = await api<{ id: string }>(r, 'POST', '/tasks', {
      title,
      projectId: project.id,
      durationMin: 30,
    });
    await api(r, 'POST', `/projects/${project.id}/promote`);
    await api(r, 'PUT', `/tasks/${task.id}/current-week`, { inWeek: true });
    await page.goto('/semaine');
    await expect(page.locator('.row-line', { hasText: title })).toBeVisible();
    const fold = page.getByRole('button', { name: /^Focus/ });
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect((await fold.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const card = page.getByText(/tâches? cette semaine$/).first();
    await expect(card).toHaveCount(0);
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(card).toBeVisible();
    await fold.click();
    await expect(card).toHaveCount(0);
    const bonus = (await page.getByRole('button', { name: /^Bonus/ }).boundingBox())!;
    const done = (await page.getByText('Expé.', { exact: true }).boundingBox())!;
    expect(done.y).toBeGreaterThan(bonus.y + bonus.height);
  });
});

test('D-263: the edge of the sidebar changes its width, kept after a reload, double click resets it', async ({
  page,
}) => {
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  const edge = page.getByRole('separator', { name: 'Largeur du menu' });
  const width = async () => Math.round((await nav.boundingBox())!.width);
  const drag = async (to: number) => {
    await page.mouse.move((await width()) - 1, 300);
    await page.mouse.down();
    await page.mouse.move(to - 30, 300);
    await page.mouse.move(to, 300);
    await page.mouse.up();
  };
  expect(await width()).toBe(232);
  await drag(340);
  await expect.poll(width).toBeGreaterThan(335);
  expect(await width()).toBeLessThan(345);
  const wide = await width();
  await page.reload();
  await expect(nav).toBeVisible();
  expect(await width()).toBe(wide);
  await drag(900);
  await expect.poll(width).toBe(420);
  await drag(40);
  await expect.poll(width).toBe(216);
  await edge.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(width).toBe(248);
  await edge.dblclick();
  await expect.poll(width).toBe(232);
});

test.describe('iPad', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } });
  test('D-263: the sidebar keeps its width', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('separator', { name: 'Largeur du menu' })).toHaveCount(0);
  });
});
