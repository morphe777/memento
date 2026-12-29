import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

const mk = (ctx: ReturnType<typeof makeCtx>, title: string, extra: Record<string, unknown> = {}, n = 2) => {
  const { recurrence, ...rest } = extra;
  const p = D.createProject(ctx, {
    title,
    groupIds: [lookups(ctx).group('Travaux').id],
    successCriterion: 'Fait',
    ...rest,
  } as D.ProjectCreate);
  const tasks = Array.from({ length: n }, (_, i) =>
    D.createTask(ctx, { projectId: p.id, title: `${title} ${i + 1}`, durationMin: 60 } as D.TaskCreate),
  );
  D.promoteProject(ctx, p.id);
  if (recurrence) D.updateProject(ctx, p.id, { recurrence } as D.ProjectPatch);
  return { id: p.id, tasks };
};

describe('H-07 the report of a straddling week judges its projects in its own month', () => {
  it.each([false, true])(
    'a December project late on 31/12 is still late once rolled (extended: %s)',
    (extended) => {
      const ctx = makeCtx('2026-12-21T09:00:00.000Z');
      const p = mk(ctx, 'Compta');
      D.setProjectMonth(ctx, p.id, '2026-12');
      D.completeTask(ctx, p.tasks[0].id);
      if (extended) D.extendProject(ctx, p.id, true);
      const delta = () =>
        D.buildWeekPayload(ctx, '2026-W53').delays.find((d) => d.projectId === p.id)?.deltaMin;
      ctx.setNow('2026-12-31T20:00:00.000Z');
      expect(delta()).toBe(-60);
      ctx.setNow('2027-01-03T19:30:00.000Z');
      D.rollMonth(ctx, '2027-01');
      expect(delta()).toBe(-60);
    },
  );
});
