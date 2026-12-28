// Scenario 11: a pasted list gives as many tasks (D-228), an existing project joins an objective from its page
// (D-229), and the message of a creation opens what was created (D-230).
import { expect, type Locator, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

const paste = (field: Locator, text: string) =>
  field.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text', t);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test('a pasted list is checked, then added to the Inbox', async ({ page }) => {
  await login(page);
  await page.goto('/inbox');
  const [a, b, c] = [unique('Colis'), unique('Banque'), unique('Vernis')];
  await paste(page.getByLabel('Capturer une tâche (Entrée)…'), `- ${a} 5 min\n- ${b}\n\n- ${c}`);
  const list = page.getByLabel('Une tâche par ligne');
  await expect(list).toBeFocused();
  await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveText('Ajouter 3 tâches');
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByText('3 tâches ajoutées.')).toBeVisible();
  for (const t of [a, b, c]) await expect(page.getByText(t, { exact: true })).toBeVisible();
  await expect(list).toHaveCount(0);
});

test('a project without objective joins the path; a captured task opens from its message', async ({
  page,
}) => {
  await login(page);
  const r = page.request;
  const { today } = await me(r);
  const groups = await api<{ id: string }[]>(r, 'GET', '/groups');
  const title = unique('Garage');
  const project = await api<{ id: string }>(r, 'POST', '/projects', { title, groupIds: [groups[0]!.id] });
  const objective = await api<{ id: string }>(r, 'POST', '/objectives', {
    title: unique('Maison en ordre'),
    deadline: today,
  });
  await page.goto(`/objectifs/${objective.id}`);
  const search = page.getByRole('combobox', { name: 'Rattacher un projet existant' });
  await search.click();
  await search.fill(title);
  await page.getByRole('option', { name: title }).click();
  await expect(page.getByText(`« ${title} » rattaché, en fin de chemin.`)).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: title }).first()).toBeVisible();
  const after = await api<{ objectiveId: string }>(r, 'GET', `/projects/${project.id}`);
  expect(after.objectiveId).toBe(objective.id);

  const task = unique('Clés');
  await page.getByRole('button', { name: 'Capturer dans l’Inbox' }).click();
  await page.getByLabel('Titre', { exact: true }).fill(task);
  await page.getByLabel('Titre', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Ouvrir', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Titre' })).toHaveValue(task);
});
