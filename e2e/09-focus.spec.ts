// Scenario 9 (D-213, D-214): the focus of the week — two projects planned, the smaller one pinned (★) goes n°1,
// the cap follows, Ma semaine shows the focus cards and the focus tasks first.
import { expect, test } from '@playwright/test';
import { api, login, me, unique } from './helpers.ts';

test('pin a project in the focus of the week, see it on Ma semaine', async ({ page }) => {
  await login(page);
  const r = page.request;
  const { currentWeek } = await me(r);
  const group = (await api<{ id: string }[]>(r, 'GET', '/groups'))[0]!;
  const project = async (title: string, minutes: number) => {
    const p = await api<{ id: string }>(r, 'POST', '/projects', {
      title,
      groupIds: [group.id],
      successCriterion: 'Fait',
      sequenceMode: 'parallel',
    });
    const t = await api<{ id: string }>(r, 'POST', '/tasks', {
      title: unique(`Tâche de ${title}`),
      projectId: p.id,
      durationMin: minutes,
    });
    await api(r, 'POST', `/projects/${p.id}/promote`);
    return { id: p.id, taskId: t.id, title };
  };
  const big = await project(unique('Gros chantier'), 120);
  const small = await project(unique('Petit chantier'), 30);
  const plan = await api<{ items: { taskId: string; kind: 'week' | 'bonus' }[] }>(
    r,
    'GET',
    `/week-plans/${currentWeek}`,
  );
  await api(r, 'PUT', `/week-plans/${currentWeek}/items`, {
    items: [
      ...plan.items.map((i) => ({ taskId: i.taskId, kind: i.kind })),
      { taskId: big.taskId, kind: 'week' },
      { taskId: small.taskId, kind: 'week' },
    ],
  });
  await api(r, 'PUT', '/focus-counts', { week: 1 });

  // Planifier › Semaine: the biggest project is the focus; a star puts the small one first.
  await page.goto(`/planifier?semaine=${currentWeek}`);
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Focus de la semaine' }) });
  await block
    .locator('div.flex', { hasText: small.title })
    .last()
    .getByRole('button', { name: 'Épingler en n°1' })
    .click();
  await expect(block.getByText('★ Épinglé')).toBeVisible();
  await expect(block.getByText('sorti du focus')).toBeVisible();
  await expect(block.getByText(/Cap à jour/)).toBeVisible();
  const board = await api<{ board: { entries: { projectId: string; focus: boolean; pinned: boolean }[] } }>(
    r,
    'GET',
    `/week-plans/${currentWeek}/focus`,
  );
  const first = board.board.entries[0]!;
  expect(first).toMatchObject({ projectId: small.id, focus: true, pinned: true });

  // Ma semaine: one focus card, the focus tasks under « Focus ».
  await page.goto('/semaine');
  await expect(page.getByText('Focus', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/tâches? cette semaine/).first()).toBeVisible();

  await api(r, 'PUT', `/week-plans/${currentWeek}/focus/pins`, { id: first.projectId, pinned: false });
  await api(r, 'PUT', '/focus-counts', { week: 2 });
});
