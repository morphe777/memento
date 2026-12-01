// D-197: « Annuler » a change of the journal: the values before it come back through the normal rules.
import { describe, expect, it } from 'vitest';
import { listChanges, undoChange } from '../src/services/changes.ts';
import { applyPlanChanges } from '../src/services/plan.ts';
import {
  completeProject,
  createProject,
  getProject,
  promoteProject,
  setProjectMonth,
  updateProject,
} from '../src/services/projects.ts';
import { createObjective, getObjective, updateObjective } from '../src/services/referential.ts';
import { completeTask, createTask, getTaskRow as getTask, updateTask } from '../src/services/tasks.ts';
import { lookups, makeCtx } from './helpers.ts';

const NOV = '2026-11-09T08:00:00.000Z';
type TestCtx = ReturnType<typeof makeCtx>;

const errCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).name;
  }
  return null;
};
/** The latest journal line of an entity (newest first). */
const lineOf = (ctx: TestCtx, entityId: string, action?: string) =>
  listChanges(ctx, { includeReviewed: true }).find(
    (c) => c.entityId === entityId && (!action || c.action === action),
  )!;
const ai = (ctx: TestCtx) => ({ ...ctx, actor: 'ai:claude' as const });

function project(ctx: TestCtx, title = 'Salle de bain') {
  const p = createProject(ctx, {
    title,
    groupIds: [lookups(ctx).group('Sport').id],
    successCriterion: 'Fait',
  });
  createTask(ctx, { projectId: p.id, title: `${title} 1`, durationMin: 60 });
  promoteProject(ctx, p.id);
  return p;
}

describe('D-197 undo a change from the journal', () => {
  it('an update: the fields come back, the undo is in the journal, the line says « annulé »', () => {
    const ctx = makeCtx(NOV);
    const p = project(ctx);
    updateProject(ai(ctx), p.id, { title: 'Cuisine', dueDate: '2026-12-01' });
    const line = lineOf(ctx, p.id);
    expect(line.undoable).toBe(true);
    undoChange(ctx, line.id);
    expect(getProject(ctx, p.id)).toMatchObject({ title: 'Salle de bain', dueDate: null });
    const after = listChanges(ctx, { includeReviewed: true });
    expect(after.find((c) => c.id === line.id)).toMatchObject({ undoable: false });
    expect(after.find((c) => c.id === line.id)?.undoneAt).toBeTruthy();
    expect(after[0]).toMatchObject({ entityId: p.id, actor: 'me', undoOf: line.id, undoable: false });
    expect(errCode(() => undoChange(ctx, line.id))).toBe('UNDO_DONE');
  });

  it('only the latest change of an element; once the newer one is undone, the older one can be', () => {
    const ctx = makeCtx(NOV);
    const p = project(ctx);
    updateProject(ctx, p.id, { title: 'A' });
    const first = lineOf(ctx, p.id);
    updateProject(ctx, p.id, { title: 'B' });
    const second = lineOf(ctx, p.id);
    expect(lineOf(ctx, p.id, 'update').id).toBe(second.id);
    expect(listChanges(ctx, { includeReviewed: true }).find((c) => c.id === first.id)?.undoable).toBe(false);
    expect(errCode(() => undoChange(ctx, first.id))).toBe('UNDO_NOT_LATEST');
    undoChange(ctx, second.id);
    undoChange(ctx, first.id);
    expect(getProject(ctx, p.id).title).toBe('Salle de bain');
  });

  it('a creation is undone by deleting; a deletion cannot be undone', () => {
    const ctx = makeCtx(NOV);
    const t = createTask(ai(ctx), { title: 'Appeler le plombier' });
    undoChange(ctx, lineOf(ctx, t.id, 'create').id);
    expect(errCode(() => getTask(ctx, t.id))).toBe('NotFoundError');
    const del = lineOf(ctx, t.id, 'delete');
    expect(del.undoable).toBe(false);
    expect(errCode(() => undoChange(ctx, del.id))).toBe('UNDO_NOT_POSSIBLE');
  });

  it('a finished project goes back to its month; a checked task is unchecked', () => {
    const ctx = makeCtx(NOV);
    const p = project(ctx);
    setProjectMonth(ctx, p.id, '2026-11');
    completeProject(ctx, p.id, true);
    undoChange(ctx, lineOf(ctx, p.id, 'complete').id);
    expect(getProject(ctx, p.id)).toMatchObject({ status: 'active', monthFlag: '2026-11', success: null });
    const t = createTask(ctx, { title: 'Courses' });
    completeTask(ctx, t.id);
    undoChange(ctx, lineOf(ctx, t.id, 'complete').id);
    expect(getTask(ctx, t.id).status).toBe('todo');
    updateTask(ctx, t.id, { status: 'cancelled' });
    undoChange(ctx, lineOf(ctx, t.id).id);
    expect(getTask(ctx, t.id).status).toBe('todo');
  });

  it('a closed objective reopens; its quarter and deadline come back', () => {
    const ctx = makeCtx(NOV);
    const o = createObjective(ctx, { title: 'Courir', deadline: '2026-12-15' });
    updateObjective(ctx, o.id, { deadline: '2027-02-10' });
    undoChange(ctx, lineOf(ctx, o.id).id);
    expect(getObjective(ctx, o.id)).toMatchObject({ deadline: '2026-12-15', quarter: '2026-Q4' });
    updateObjective(ctx, o.id, { status: 'achieved' });
    undoChange(ctx, lineOf(ctx, o.id).id);
    expect(getObjective(ctx, o.id).status).toBe('active');
  });

  it('an applied plan draft is undone as a whole', () => {
    const ctx = makeCtx(NOV);
    const o = createObjective(ctx, { title: 'Courir', deadline: '2026-12-15' });
    const a = project(ctx, 'A');
    const b = project(ctx, 'B');
    applyPlanChanges(ai(ctx), {
      ops: [
        { op: 'attachProject', projectId: a.id, objectiveId: o.id },
        { op: 'attachProject', projectId: b.id, objectiveId: o.id },
        { op: 'setDependencies', projectId: b.id, dependsOn: [a.id] },
      ],
    });
    expect(getProject(ctx, b.id)).toMatchObject({ objectiveId: o.id, dependsOn: [a.id] });
    undoChange(ctx, lineOf(ctx, a.id).id);
    expect(getProject(ctx, a.id).objectiveId).toBeNull();
    expect(getProject(ctx, b.id)).toMatchObject({ objectiveId: null, dependsOn: [] });
  });
});
