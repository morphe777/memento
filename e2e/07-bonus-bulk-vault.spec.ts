// Scenario 7 (v1.10): vault fields and their link, one action on several tasks, a Bonus task planned, a project in
// bonus for the month, the projects of a domain listed from Configuration, a domain deleted.
import { expect, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

const shot = (name: string) =>
  process.env.E2E_SHOTS ? { path: `${process.env.E2E_SHOTS}/${name}.png` } : undefined;

test('vault page, bulk actions, bonus, domain deletion', async ({ page }) => {
  await login(page);
  const r = page.request;
  const { currentWeek, today } = await me(r);
  await api(r, 'PATCH', '/settings', { 'vault.name': 'Mes notes' });
  const domain = await api<{ id: string; name: string }>(r, 'POST', '/domains', {
    name: unique('Essai'),
    colorLight: '#336699',
    colorDark: '#6699CC',
  });
  const group = await api<{ id: string }>(r, 'POST', '/groups', {
    name: unique('Groupe'),
    domainId: domain.id,
  });
  const elsewhere = (await api<{ id: string }[]>(r, 'GET', '/groups')).find((g) => g.id !== group.id)!;
  const title = unique('Serre du jardin');
  const project = await api<{ id: string }>(r, 'POST', '/projects', {
    title,
    groupIds: [group.id],
    successCriterion: 'La serre est debout',
    sequenceMode: 'parallel',
  });
  const names = ['Mesurer', 'Commander', 'Monter'].map(unique);
  const taskIds: string[] = [];
  for (const t of names) {
    const body = { title: t, projectId: project.id, durationMin: 30 };
    taskIds.push((await api<{ id: string }>(r, 'POST', '/tasks', body)).id);
  }
  await api(r, 'POST', `/projects/${project.id}/promote`);

  // D-204, D-205: short name and page; the link to the page is there and can be clicked.
  await page.goto(`/projets/${project.id}`);
  await page.getByRole('button', { name: 'Modifier le projet' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Nom court').fill('Serre');
  await panel.getByLabel('Page du projet').fill('Maison/Serre/Serre.md');
  await page.screenshot(shot('edit'));
  await panel.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('link', { name: 'Page Obsidian' })).toHaveAttribute(
    'href',
    'obsidian://open?vault=Mes%20notes&file=Maison%2FSerre%2FSerre',
  );

  // D-210: two tasks in « Bonus » at once.
  await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
  await page.getByRole('checkbox', { name: `Sélectionner « ${names[0]} »` }).check();
  await page.getByRole('button', { name: names[1], exact: true }).click();
  await page.getByLabel('Action', { exact: true }).selectOption({ label: 'Mettre en bonus' });
  await page.screenshot(shot('bulk'));
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByText('2 tâches modifiées.')).toBeVisible();
  await expect(page.locator('.badge-bonus')).toHaveCount(2);

  // D-207: « + Semaine en cours » on a Bonus task puts it in the week instead of removing it.
  await page.getByText(names[0], { exact: true }).click();
  await page.getByRole('button', { name: '+ Semaine en cours' }).click();
  await expect(page.getByRole('button', { name: 'Retirer de la semaine' })).toBeVisible();
  const items = async () =>
    (await api<{ items: { kind: string; taskId: string }[] }>(r, 'GET', `/week-plans/${currentWeek}`)).items
      .filter((i) => taskIds.includes(i.taskId))
      .map((i) => i.kind);
  expect((await items()).sort()).toEqual(['bonus', 'week']);

  // D-208
  await page.goto('/planifier?vue=mois');
  await page.waitForLoadState('networkidle');
  await page.screenshot(shot('month-before'));
  await page.goto(`/projets/${project.id}`);
  await page.getByRole('button', { name: 'En bonus', exact: true }).click();
  await expect(page.getByRole('button', { name: '✓ En bonus' })).toBeVisible();
  await page.screenshot(shot('project'));
  const p = await api<{ monthBonus: boolean; monthFlag: string }>(r, 'GET', `/projects/${project.id}`);
  expect(p).toMatchObject({ monthBonus: true, monthFlag: today.slice(0, 7) });
  await page.goto('/planifier?vue=mois');
  await page.waitForLoadState('networkidle');
  await page.screenshot(shot('month'));
  await page.goto('/planifier');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ ...shot('week'), fullPage: true });
  await page.goto('/semaine');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ ...shot('home'), fullPage: true });

  // D-209: its projects in one click, then the domain can go.
  await page.goto('/configuration/organisation');
  await page.getByTitle(`Voir les projets de « ${domain.name} »`).click();
  const list = page.getByRole('dialog').filter({ hasText: `Projets · ${domain.name}` });
  await expect(list.getByText(title)).toBeVisible();
  await page.screenshot(shot('projects-of'));
  await list.getByText(title).click();
  await expect(page.getByRole('dialog').getByLabel('Nom court')).toHaveValue('Serre');
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await expect(list).toBeVisible();
  await api(r, 'PUT', `/projects/${project.id}/groups`, { groupIds: [elsewhere.id] });
  await page.reload();
  const row = page
    .locator('.row-wrap, .row-line')
    .filter({ has: page.locator(`input[aria-label="Nom"][value="${domain.name}"]`) });
  await expect(row.getByRole('button', { name: 'Supprimer' })).toBeEnabled();
  await page.screenshot({ ...shot('organisation'), fullPage: true });
  await row.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByText('Domaine supprimé.')).toBeVisible();
  expect((await api<{ id: string }[]>(r, 'GET', '/domains')).some((d) => d.id === domain.id)).toBe(false);
});
