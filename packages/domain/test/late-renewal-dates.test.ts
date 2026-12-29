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

describe('D-62 a recurring project finished late', () => {
  it('its next occurrence has its dates moved as far as its month', () => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    const p = mk(ctx, 'Compta', { recurrence: 'monthly', startDate: '2026-11-01', dueDate: '2026-11-28' });
    const free = mk(ctx, 'Sans date', { recurrence: 'monthly' });
    for (const x of [p, free]) {
      D.setProjectMonth(ctx, x.id, '2026-11');
      ctx.db.update(schema.project).set({ status: 'paused' }).where(eq(schema.project.id, x.id)).run();
    }
    ctx.setNow('2027-01-10T08:00:00.000Z');
    const next = (id: string) => {
      ctx.db.update(schema.project).set({ status: 'active' }).where(eq(schema.project.id, id)).run();
      return D.getProject(ctx, D.completeProject(ctx, id).nextOccurrenceId!);
    };
    expect(next(p.id)).toMatchObject({
      monthFlag: '2027-02',
      startDate: '2027-02-01',
      dueDate: '2027-02-28',
    });
    expect(next(free.id)).toMatchObject({ monthFlag: '2027-02', startDate: null, dueDate: null });
  });
});
