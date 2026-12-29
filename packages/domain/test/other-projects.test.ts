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

describe('D-79 « + Tâche d’un autre projet » lists every other project', () => {
  it('a project whose first task waits for another project keeps its free tasks', () => {
    const ctx = makeCtx('2026-10-20T08:00:00.000Z');
    const a = mk(ctx, 'Livraison', {}, 1);
    const b = mk(ctx, 'Cuisine', { sequenceMode: 'parallel' });
    D.addTaskDependency(ctx, b.tasks[0].id, a.tasks[0].id);
    const card = D.getPlanningPage(ctx, '2026-W43').more.find((c) => c.projectId === b.id);
    expect(card?.tasks.map((t) => [t.title, t.locked])).toEqual([
      ['Cuisine 1', true],
      ['Cuisine 2', false],
    ]);
  });
});
