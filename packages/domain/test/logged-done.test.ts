// D-202: a task logged with « Fait hors plan » (D-99) is a one-off trace, not a task of the project's model: a
// renewed recurring project (or a copy) does not bring it back; the project's own tasks still come back to do.
import { eq, schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import { duplicateProject } from '../src/services/duplicate.ts';
import { runDataMigrations } from '../src/services/migrations.ts';
import {
  completeProject,
  createProject,
  getProject,
  promoteProject,
  setProjectMonth,
} from '../src/services/projects.ts';
import {
  completeTask,
  createTask,
  getTaskRow,
  listTasks,
  logDoneTask,
  uncompleteTask,
} from '../src/services/tasks.ts';
import { lookups, makeCtx } from './helpers.ts';

function monthly(ctx: ReturnType<typeof makeCtx>) {
  const p = createProject(ctx, {
    title: 'Clôture du mois',
    groupIds: [lookups(ctx).group('Sport').id],
    successCriterion: 'Fait',
    recurrence: 'monthly',
    sequenceMode: 'parallel',
  });
  const model = createTask(ctx, { projectId: p.id, title: 'Clôturer le mois', durationMin: 5 });
  promoteProject(ctx, p.id);
  setProjectMonth(ctx, p.id, '2026-12');
  return { p, model };
}
const titles = (ctx: ReturnType<typeof makeCtx>, projectId: string) =>
  listTasks(ctx, { projectId }).map((t) => [t.title, t.status]);

describe('D-202 « Fait hors plan » is not copied', () => {
  it('the renewed occurrence brings back the model task (to do), not the logged one', () => {
    const ctx = makeCtx('2026-12-01T09:00:00.000Z');
    const { p, model } = monthly(ctx);
    const logged = logDoneTask(ctx, {
      projectId: p.id,
      title: 'Appel banque',
      durationMin: 15,
      actualMin: 10,
    });
    expect(getTaskRow(ctx, logged.id).loggedDone).toBe(true);
    completeTask(ctx, model.id); // a model task done the usual way still comes back
    const next = completeProject(ctx, p.id, true).nextOccurrenceId!;
    expect(titles(ctx, next)).toEqual([['Clôturer le mois', 'todo']]);
    expect(titles(ctx, duplicateProject(ctx, p.id).id)).toEqual([['Clôturer le mois', 'todo']]);
    expect(getProject(ctx, p.id).status).toBe('done');
  });

  it('migration: a task created and checked in the same moment is marked; one checked later is not', () => {
    const ctx = makeCtx('2026-12-01T09:00:00.000Z');
    const { p, model } = monthly(ctx);
    const trace = createTask(ctx, { projectId: p.id, title: 'Appel banque', durationMin: 15 });
    completeTask(ctx, trace.id);
    ctx.setNow('2026-12-01T10:00:00.000Z');
    completeTask(ctx, model.id);
    ctx.db.delete(schema.setting).where(eq(schema.setting.key, 'migration.d202_logged_done')).run();
    runDataMigrations(ctx);
    expect(getTaskRow(ctx, trace.id).loggedDone).toBe(true);
    expect(getTaskRow(ctx, model.id).loggedDone).toBe(false);
  });

  it('a logged task reopened becomes a task of the project again', () => {
    const ctx = makeCtx('2026-12-01T09:00:00.000Z');
    const { p } = monthly(ctx);
    const logged = logDoneTask(ctx, { projectId: p.id, title: 'Appel banque', durationMin: 15 });
    uncompleteTask(ctx, logged.id);
    expect(getTaskRow(ctx, logged.id).loggedDone).toBe(false);
    expect(titles(ctx, duplicateProject(ctx, p.id).id)).toEqual([
      ['Clôturer le mois', 'todo'],
      ['Appel banque', 'todo'],
    ]);
  });
});
