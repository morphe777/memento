// v1.7: D-192 « Prolonger au mois prochain » : a month project not finished keeps going next month.
import { describe, expect, it } from 'vitest';
import { proposeWithAi } from '../src/ai/propose.ts';
import { getMonthPlanningPage } from '../src/services/month.ts';
import {
  completeProject,
  createProject,
  extendProject,
  getProject,
  promoteProject,
  rollMonth,
  setProjectMonth,
  updateProject,
} from '../src/services/projects.ts';
import { createTask } from '../src/services/tasks.ts';
import { lookups, makeCtx } from './helpers.ts';

const errCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? null;
  }
  return null;
};

const NOV = '2026-11-09T08:00:00.000Z';

function project(ctx: ReturnType<typeof makeCtx>, title: string, month: string | null = '2026-11') {
  const { group } = lookups(ctx);
  const p = createProject(ctx, { title, groupIds: [group('Sport').id], successCriterion: 'Fait' });
  createTask(ctx, { projectId: p.id, title: `${title} 1`, durationMin: 60 });
  promoteProject(ctx, p.id);
  if (month) setProjectMonth(ctx, p.id, month);
  return p;
}

describe('D-192 extend a month project to the next month', () => {
  it('only a project of the current month; nothing changes this month', () => {
    const ctx = makeCtx(NOV);
    const p = project(ctx, 'Salon');
    const r = extendProject(ctx, p.id, true);
    expect(r).toMatchObject({ status: 'active', monthFlag: '2026-11', extendNextMonth: true });
    const ready = project(ctx, 'Prêt', null);
    expect(errCode(() => extendProject(ctx, ready.id, true))).toBe('NOT_MONTH_PROJECT');
    expect(extendProject(ctx, p.id, false).extendNextMonth).toBe(false);
  });

  it('the month roll keeps it active in the new month; the others go back to « prêt »', () => {
    const ctx = makeCtx(NOV);
    const kept = project(ctx, 'Prolongé');
    const other = project(ctx, 'Pas prolongé');
    extendProject(ctx, kept.id, true);
    ctx.setNow('2026-12-01T06:00:00.000Z');
    rollMonth(ctx, '2026-12');
    expect(getProject(ctx, kept.id)).toMatchObject({
      status: 'active',
      monthFlag: '2026-12',
      previousMonthFlag: '2026-11',
      extendNextMonth: false,
    });
    expect(getProject(ctx, other.id)).toMatchObject({ status: 'ready', monthFlag: null });
  });

  it('next month plan: extended among the chosen ones, the running ones offered', () => {
    const ctx = makeCtx(NOV);
    const kept = project(ctx, 'Prolongé');
    const running = project(ctx, 'En cours');
    extendProject(ctx, kept.id, true);
    const page = getMonthPlanningPage(ctx, '2026-12');
    expect(page.chosen.map((p) => [p.title, p.extended])).toEqual([['Prolongé', true]]);
    expect(page.budget.plannedMin).toBe(60);
    const offered = page.candidates.find((p) => p.id === running.id);
    expect(offered?.running).toBe(true);
    // The current month's page is unchanged.
    expect(
      getMonthPlanningPage(ctx, '2026-11')
        .chosen.map((p) => p.title)
        .sort(),
    ).toEqual(['En cours', 'Prolongé']);
  });

  it('finished or out of the month: the extension falls', () => {
    const ctx = makeCtx(NOV);
    const a = project(ctx, 'A');
    const b = project(ctx, 'B');
    extendProject(ctx, a.id, true);
    extendProject(ctx, b.id, true);
    expect(completeProject(ctx, a.id).extendNextMonth).toBe(false);
    expect(setProjectMonth(ctx, b.id, null).extendNextMonth).toBe(false);
    const c = project(ctx, 'C');
    extendProject(ctx, c.id, true);
    expect(updateProject(ctx, c.id, { status: 'paused' }).extendNextMonth).toBe(false);
  });

  it('the AI proposal of next month extends a running project, it does not move it', async () => {
    const ctx = makeCtx(NOV);
    const running = project(ctx, 'Salon');
    const ready = project(ctx, 'Terrasse', null);
    const llm = async () => ({
      text: JSON.stringify({
        summary: 's',
        projects: [running, ready].map((p) => ({ id: p.id, reason: 'r' })),
      }),
      model: 'fake',
    });
    const { changes } = await proposeWithAi(ctx, 'month', '2026-12', llm as never);
    const of = (id: string) => changes.find((c) => c.id === id);
    expect(of(running.id)).toMatchObject({ extend: true });
    expect(of(ready.id)?.extend).toBeUndefined();
  });
});
