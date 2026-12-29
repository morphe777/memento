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

describe('D-113 « Prévues sans jour »', () => {
  it('leaves out the tasks of an abandoned project, keeps the Inbox', () => {
    const ctx = makeCtx('2026-10-20T08:00:00.000Z');
    const p = mk(ctx, 'Lâché', {}, 1);
    const inbox = D.createTask(ctx, { title: 'Garage', durationMin: 15 } as D.TaskCreate);
    D.setWeekItems(ctx, '2026-W43', [
      { taskId: p.tasks[0].id, kind: 'week' },
      { taskId: inbox.id, kind: 'week' },
    ]);
    D.updateProject(ctx, p.id, { status: 'abandoned' });
    const weeks = D.getCalendar(ctx, '2026-10-19', '2026-10-25').planned;
    expect(weeks.flatMap((w) => w.tasks.map((t) => t.title))).toEqual(['Garage']);
  });
});
