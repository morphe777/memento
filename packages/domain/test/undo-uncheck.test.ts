import { eq, schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

const undoLast = (ctx: ReturnType<typeof makeCtx>, id: string) => {
  const line = D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === id)!;
  expect(line.undoable).toBe(true);
  D.undoChange(ctx, line.id);
  return ctx.db.select().from(schema.task).where(eq(schema.task.id, id)).get()!;
};

describe('D-197 the undo of a task brings back when it was done', () => {
  it('unchecked by mistake a week later: the exact date comes back, its week too', () => {
    const ctx = makeCtx('2026-11-03T08:00:12.345Z');
    const t = D.createTask(ctx, { title: 'Lire', durationMin: 60 } as D.TaskCreate);
    D.completeTask(ctx, t.id);
    ctx.setNow('2026-11-10T08:00:00.000Z');
    D.uncompleteTask(ctx, t.id);
    expect(undoLast(ctx, t.id)).toMatchObject({ status: 'done', doneAt: '2026-11-03T08:00:12.345Z' });
    expect(D.getExecution(ctx, '2026-W45').doneMin).toBe(60);
    expect(D.getExecution(ctx, '2026-W46').doneMin).toBe(0);
  });
  it('a « Fait hors plan » task keeps its mark (D-202)', () => {
    const ctx = makeCtx('2026-11-03T08:00:00.000Z');
    const t = D.logDoneTask(ctx, { title: 'Peinture', durationMin: 60 } as D.TaskCreate);
    D.uncompleteTask(ctx, t.id);
    expect(undoLast(ctx, t.id)).toMatchObject({ status: 'done', loggedDone: true });
    expect(D.getExecution(ctx, '2026-W45').tasks).toHaveLength(1);
  });
  it('a done date changed, alone or with the title, comes back', () => {
    const ctx = makeCtx('2026-11-03T08:00:00.000Z');
    const t = D.createTask(ctx, { title: 'Lire', durationMin: 60 } as D.TaskCreate);
    D.completeTask(ctx, t.id);
    ctx.setNow('2026-11-10T08:00:00.000Z');
    D.updateTask(ctx, t.id, { doneAt: '2026-11-09T10:00' });
    expect(undoLast(ctx, t.id).doneAt).toBe('2026-11-03T08:00:00.000Z');
    D.updateTask(ctx, t.id, { doneAt: '2026-11-09T10:00', title: 'Écrire' });
    expect(undoLast(ctx, t.id)).toMatchObject({ title: 'Lire', doneAt: '2026-11-03T08:00:00.000Z' });
  });
});
