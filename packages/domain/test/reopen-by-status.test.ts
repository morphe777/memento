import { eq, schema } from '@memento/db';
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

describe('D-202, D-99 a « Fait hors plan » task reopened through its status', () => {
  it.each(['todo', 'cancelled'] as const)(
    'to %s: a normal task again, out of the plan of the week',
    (status) => {
      const ctx = makeCtx('2026-11-10T09:00:00.000Z');
      const p = mk(ctx, 'Garage', {}, 1);
      const t = D.logDoneTask(ctx, { title: 'Peinture', durationMin: 60, projectId: p.id } as D.TaskCreate);
      expect(D.getExecution(ctx, '2026-W46').tasks).toHaveLength(1);
      D.updateTask(ctx, t.id, { status });
      const row = ctx.db.select().from(schema.task).where(eq(schema.task.id, t.id)).get();
      expect(row).toMatchObject({ status, doneAt: null, loggedDone: false });
      expect(D.getExecution(ctx, '2026-W46').tasks).toHaveLength(0);
      const items = ctx.db.select().from(schema.weekPlanItem).where(eq(schema.weekPlanItem.taskId, t.id));
      expect(items.all()).toEqual([]);
    },
  );
});
