// Scenario 10 (D-220): choose a task of the week for today (☀) on Ma semaine, then take it back.
import { expect, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

test("a task of the week goes to « Aujourd'hui » and back", async ({ page }) => {
  await login(page);
  const r = page.request;
  await me(r);
  const title = unique('Colis');
  const other = unique('Banque');
  for (const t of [other, title]) {
    const { id } = await api<{ id: string }>(r, 'POST', '/tasks', { title: t, durationMin: 30 });
    await api(r, 'PUT', `/tasks/${id}/current-week`, { inWeek: true });
  }
  await page.goto('/semaine');
  const row = page.locator('.row-line', { hasText: title });
  const label = page.getByText("Aujourd'hui · 1 tâche · 30 min");
  await expect(row).toBeVisible();
  await expect(label).toHaveCount(0);

  await row.getByRole('button', { name: "Faire aujourd'hui" }).click();
  await expect(label).toBeVisible();
  await expect(page.locator('.row-line').first()).toContainText(title);

  await row.getByRole('button', { name: "Retirer d'aujourd'hui" }).click();
  await expect(label).toHaveCount(0);
});

test('Ma semaine: a checked task leaves the list, comes back with « Tâches terminées » and is reopened', async ({
  page,
}) => {
  await login(page);
  const title = unique('Vitres');
  const { id } = await api<{ id: string }>(page.request, 'POST', '/tasks', { title, durationMin: 30 });
  await api(page.request, 'PUT', `/tasks/${id}/current-week`, { inWeek: true });
  await page.goto('/semaine');
  const row = page.locator('.row-line', { hasText: title });
  await row.locator('.task-check').click();
  await expect(row).toHaveCount(0);
  await page.getByLabel('Tâches terminées').first().check();
  await expect(row).toBeVisible();
  await row.locator('.task-check').click();
  await page.getByLabel('Tâches terminées').first().uncheck();
  await expect(row).toBeVisible();
  const task = await api<{ status: string }>(page.request, 'GET', `/tasks/${id}`);
  expect(task.status).toBe('todo');
});
