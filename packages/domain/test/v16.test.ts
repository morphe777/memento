// v1.6: D-191 (domain of a quarter objective in Planifier › Mois), D-186 (a deadline plans the task in its week), D-187 (everything done: finish the project / objective?).
import { schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import { allProjectsDone, allTasksDone } from '../src/rules/projects.ts';
import { deadlineWeek } from '../src/rules/tasks.ts';
import { getMonthPlanningPage } from '../src/services/month.ts';
import { getPlanningPage } from '../src/services/planning.ts';
import { completeProject, createProject, promoteProject, setProjectMonth } from '../src/services/projects.ts';
import { createMetaObjective, createObjective } from '../src/services/referential.ts';
import { completeTask, createTask, updateTask } from '../src/services/tasks.ts';
import { monthOf, parisDate } from '../src/time.ts';
import { lookups, makeCtx } from './helpers.ts';

const MONDAY = '2026-11-09T08:00:00.000Z'; // W46, Paris

function weekItems(ctx: ReturnType<typeof makeCtx>, isoWeek: string) {
  const plan = ctx.db
    .select()
    .from(schema.weekPlan)
    .all()
    .find((p) => p.isoWeek === isoWeek);
  if (!plan) return null;
  return ctx.db
    .select()
    .from(schema.weekPlanItem)
    .all()
    .filter((i) => i.weekPlanId === plan.id)
    .map((i) => ({ taskId: i.taskId, kind: i.kind }));
}

function monthProject(ctx: ReturnType<typeof makeCtx>, title: string, n = 2, objectiveId?: string) {
  const { group } = lookups(ctx);
  const p = createProject(ctx, {
    title,
    groupIds: [group('Sport').id],
    successCriterion: 'Fait',
    ...(objectiveId ? { objectiveId } : {}),
  });
  const tasks = Array.from({ length: n }, (_, i) =>
    createTask(ctx, { projectId: p.id, title: `${title} ${i + 1}`, durationMin: 60 }),
  );
  promoteProject(ctx, p.id);
  setProjectMonth(ctx, p.id, monthOf(parisDate(ctx.now!())));
  return { project: p, tasks };
}

describe('D-186 deadlineWeek', () => {
  it('the week of the deadline, the current week when it is past', () => {
    expect(deadlineWeek('2026-11-12', '2026-11-09')).toBe('2026-W46');
    expect(deadlineWeek('2026-11-18', '2026-11-09')).toBe('2026-W47');
    expect(deadlineWeek('2026-11-02', '2026-11-09')).toBe('2026-W46');
  });
});

describe('D-186 a task that gets a deadline goes into the plan of its week', () => {
  it('created with a deadline this week: in « Semaine », the plan is created', () => {
    const ctx = makeCtx(MONDAY);
    expect(weekItems(ctx, '2026-W46')).toBeNull();
    const t = createTask(ctx, { title: 'Impôts', durationMin: 30, dueDate: '2026-11-13' });
    expect(weekItems(ctx, '2026-W46')).toEqual([{ taskId: t.id, kind: 'week' }]);
  });

  it('a deadline set later, in a coming week: in that week; a past one: this week', () => {
    const ctx = makeCtx(MONDAY);
    const a = createTask(ctx, { title: 'A', durationMin: 30 });
    const b = createTask(ctx, { title: 'B', durationMin: 30 });
    expect(weekItems(ctx, '2026-W46')).toBeNull();
    updateTask(ctx, a.id, { dueDate: '2026-11-20' });
    expect(weekItems(ctx, '2026-W47')).toEqual([{ taskId: a.id, kind: 'week' }]);
    updateTask(ctx, b.id, { dueDate: '2026-11-01' });
    expect(weekItems(ctx, '2026-W46')).toEqual([{ taskId: b.id, kind: 'week' }]);
  });

  it('already planned (bonus or another week): left as it is', () => {
    const ctx = makeCtx(MONDAY);
    const t = createTask(ctx, { title: 'A', durationMin: 30, isoWeek: '2026-W46' });
    updateTask(ctx, t.id, { dueDate: '2026-11-20' });
    expect(weekItems(ctx, '2026-W47')).toBeNull();
    expect(weekItems(ctx, '2026-W46')).toEqual([{ taskId: t.id, kind: 'week' }]);
  });

  it('a task waiting for the previous one, an envie or a done task: not planned', () => {
    const ctx = makeCtx(MONDAY);
    const { tasks } = monthProject(ctx, 'Seq', 2);
    updateTask(ctx, tasks[1].id, { dueDate: '2026-11-12' });
    createTask(ctx, { title: 'Envie', isExperience: true, dueDate: '2026-11-12' });
    expect(weekItems(ctx, '2026-W46') ?? []).toEqual([]);
    updateTask(ctx, tasks[0].id, { dueDate: '2026-11-12' });
    expect(weekItems(ctx, '2026-W46')).toEqual([{ taskId: tasks[0].id, kind: 'week' }]);
    const page = getPlanningPage(ctx, '2026-W46');
    expect(page.items.map((i) => i.taskId)).toEqual([tasks[0].id]);
  });
});

describe('D-187 everything done: finish the project, close the objective?', () => {
  it('rules', () => {
    expect(allTasksDone([{ status: 'done' }, { status: 'cancelled' }])).toBe(true);
    expect(allTasksDone([{ status: 'done' }, { status: 'todo' }])).toBe(false);
    expect(allTasksDone([{ status: 'cancelled' }])).toBe(false);
    expect(allProjectsDone([{ status: 'done' }, { status: 'abandoned' }, { status: 'idea' }])).toBe(true);
    expect(allProjectsDone([{ status: 'done' }, { status: 'active' }])).toBe(false);
    expect(allProjectsDone([{ status: 'abandoned' }])).toBe(false);
  });

  it('the last task checked asks to finish its project; the last project finished asks to close the objective', () => {
    const ctx = makeCtx(MONDAY);
    const o = createObjective(ctx, { title: 'But', deadline: '2026-12-31' });
    const { project, tasks } = monthProject(ctx, 'P', 2, o.id);
    expect(completeTask(ctx, tasks[0].id).finishProject).toBeNull();
    expect(completeTask(ctx, tasks[1].id).finishProject).toEqual({ id: project.id, title: 'P' });
    expect(
      completeTask(ctx, createTask(ctx, { title: 'Inbox', durationMin: 5 }).id).finishProject,
    ).toBeNull();
    expect(completeProject(ctx, project.id).closeObjective).toEqual({ id: o.id, title: 'But' });
  });
});

describe('D-191 quarter objectives of Planifier › Mois carry their domain', () => {
  it('the domain most of its path serves, else the primary domain of its meta-objective', () => {
    const ctx = makeCtx(MONDAY);
    const { domain, group } = lookups(ctx);
    const meta = createMetaObjective(ctx, { title: 'Famille soudée', primaryDomainId: domain('Famille').id });
    const withPath = createObjective(ctx, {
      title: 'Avec projets',
      deadline: '2026-12-31',
      metaObjectiveId: meta.id,
    });
    const empty = createObjective(ctx, {
      title: 'Sans projet',
      deadline: '2026-12-31',
      metaObjectiveId: meta.id,
    });
    for (const t of ['A', 'B'])
      createProject(ctx, {
        title: t,
        groupIds: [group('Sport').id],
        successCriterion: 'Fait',
        objectiveId: withPath.id,
        tasks: [{ title: 'x', durationMin: 60 }],
        promote: true,
      });
    const rows = getMonthPlanningPage(ctx, '2026-12').objectives;
    expect(rows.find((o) => o.id === withPath.id)?.domainId).toBe(domain('Santé').id);
    expect(rows.find((o) => o.id === empty.id)?.domainId).toBe(domain('Famille').id);
  });
});
