import { schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';
import { souvenirCtx } from './souvenirs-helpers.ts';

const mk = (ctx: ReturnType<typeof makeCtx>, title: string, extra: Record<string, unknown> = {}, n = 1) => {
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

type Ctx = ReturnType<typeof makeCtx>;
const inWeek = (ctx: Ctx, w: string) =>
  D.getExecution(ctx, w)
    .tasks.map((t) => t.title)
    .sort();

it('D-197 the undo of an abandonment, offered by the journal, works', () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const p = mk(ctx, 'Garage');
  D.updateProject(ctx, p.id, { status: 'abandoned' });
  const line = D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === p.id)!;
  expect(line.undoable).toBe(true);
  D.undoChange(ctx, line.id);
  expect(D.getProject(ctx, p.id).status).toBe('ready');
});
it('D-17, RB-06 two chained tasks due this week both stay in it after the Monday proposal', () => {
  const ctx = makeCtx('2026-12-22T09:00:00.000Z');
  const p = mk(ctx, 'P', {}, 2);
  D.setProjectMonth(ctx, p.id, '2026-12');
  D.updateTask(ctx, p.tasks[0].id, { dueDate: '2026-12-30' });
  D.updateTask(ctx, p.tasks[1].id, { dueDate: '2026-12-31' });
  expect(inWeek(ctx, '2026-W53')).toEqual(['P 1', 'P 2']);
  ctx.setNow('2026-12-28T07:00:00.000Z');
  D.runDueJobs(ctx);
  expect(inWeek(ctx, '2026-W53')).toEqual(['P 1', 'P 2']);
});
it('D-192 a project extended to next month is « du mois » in its weeks', () => {
  const ctx = makeCtx('2027-01-29T08:00:00.000Z');
  const p = mk(ctx, 'Prolongé');
  D.setProjectMonth(ctx, p.id, '2027-01');
  D.extendProject(ctx, p.id, true);
  const groups = D.getPlanningPage(ctx, '2027-W05').groups;
  expect(groups.find((g) => g.cards.some((c) => c.projectId === p.id))?.key).toBe('month');
});
it('D-202 an experience lived off plan is not copied in the next occurrence', () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const p = mk(ctx, 'Tri', { recurrence: 'monthly' });
  D.setProjectMonth(ctx, p.id, '2026-11');
  D.completeTask(ctx, p.tasks[0].id);
  D.logExperience(ctx, { title: 'Goûter', projectId: p.id, durationMin: 60 } as Parameters<
    typeof D.logExperience
  >[1]);
  const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
  expect(D.listTasks(ctx, { projectId: next }).map((t) => t.title)).toEqual(['Tri 1']);
});
const memory = async (now: string, dates: string[]) => {
  const ctx = souvenirCtx(now);
  for (const d of dates)
    await D.createCapture(ctx, { photos: [{ takenAt: `${d}T10:00` }] } as Parameters<
      typeof D.createCapture
    >[1]);
  for (const s of D.listSouvenirs(ctx)) D.saveSouvenir(ctx, s.id, {});
  return D.onThisDay(ctx)?.startDate ?? null;
};
it('D-167 « Il y a un an »: the most recent year first, New Year included', async () => {
  expect(await memory('2026-11-17T10:00:00.000Z', ['2024-11-18', '2025-11-19'])).toBe('2025-11-19');
  expect(await memory('2027-01-01T10:00:00.000Z', ['2025-12-31'])).toBe('2025-12-31');
});
it('D-115 « 29 février » is the next real one', () => {
  expect(D.parseTaskText('Fête 29 février', { today: '2026-12-29' }).dueDate).toBe('2028-02-29');
});
it('D-167 the same day comes before a more recent neighbour; last week is not « a year ago »', async () => {
  expect(await memory('2026-11-17T10:00:00.000Z', ['2024-11-17', '2025-11-19'])).toBe('2024-11-17');
  expect(await memory('2027-01-01T10:00:00.000Z', ['2026-12-31'])).toBeNull();
});
it('D-115 a 29 February written with a year that has none is refused; in a leap year it is this one', () => {
  expect(D.parseTaskText('Fête 29/02/2027', { today: '2026-12-29' }).dueDate).toBeNull();
  expect(D.parseTaskText('Fête 29 février', { today: '2028-01-10' }).dueDate).toBe('2028-02-29');
  expect(D.parseTaskText('Fête 29 février', { today: '2028-03-01' }).dueDate).toBe('2032-02-29');
});
it('D-197 the undo of an abandonment gives back the month, the pause and the projects that waited for it', () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const o = D.createObjective(ctx, { title: 'O', deadline: '2026-12-31' } as D.ObjectiveCreate);
  const a = mk(ctx, 'A', { objectiveId: o.id });
  const b = mk(ctx, 'B', { objectiveId: o.id, dependsOn: [a.id] });
  D.setProjectMonth(ctx, a.id, '2026-11');
  const undoLast = () =>
    D.undoChange(ctx, D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === a.id)!.id);
  D.updateProject(ctx, a.id, { status: 'abandoned' });
  expect(D.getProject(ctx, b.id).dependsOn).toEqual([]);
  undoLast();
  expect(D.getProject(ctx, a.id)).toMatchObject({ status: 'active', monthFlag: '2026-11' });
  expect(D.getProject(ctx, b.id).dependsOn).toEqual([a.id]);
  D.updateProject(ctx, a.id, { status: 'paused' });
  D.updateProject(ctx, a.id, { status: 'abandoned' });
  undoLast();
  expect(D.getProject(ctx, a.id).status).toBe('paused');
});
it('D-17 the third task of the chain, without a deadline, is neither pre-checked nor suggested', () => {
  const ctx = makeCtx('2026-12-28T09:00:00.000Z');
  const p = mk(ctx, 'P', {}, 3);
  D.setProjectMonth(ctx, p.id, '2026-12');
  D.updateTask(ctx, p.tasks[0].id, { dueDate: '2026-12-30' });
  D.updateTask(ctx, p.tasks[1].id, { dueDate: '2026-12-31' });
  D.proposeWeek(ctx, '2026-W53');
  expect(D.getPlanningPage(ctx, '2026-W53').items.map((i) => [i.taskId, i.kind])).toEqual([
    [p.tasks[0].id, 'week'],
    [p.tasks[1].id, 'week'],
  ]);
});

describe('D-192 an extended project, once its month is over', () => {
  const project = (extra: Record<string, unknown> = {}) => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    const { id } = D.createProject(ctx, {
      title: 'Compta',
      groupIds: [lookups(ctx).group('Travaux').id],
      successCriterion: 'Fait',
      ...extra,
    } as D.ProjectCreate);
    D.createTask(ctx, { projectId: id, title: 'Trier', durationMin: 60 } as D.TaskCreate);
    D.promoteProject(ctx, id);
    D.setProjectMonth(ctx, id, '2026-11');
    D.extendProject(ctx, id, true);
    return { ctx, id };
  };

  it('D-197 paused in November, the undo of December brings it back « prêt », without a month', () => {
    const { ctx, id } = project();
    D.updateProject(ctx, id, { status: 'paused' });
    ctx.setNow('2026-12-02T09:00:00.000Z');
    const line = D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === id)!;
    D.undoChange(ctx, line.id);
    expect(D.getProject(ctx, id)).toMatchObject({ status: 'ready', monthFlag: null, extendNextMonth: false });
  });

  it('D-62 the dates of the next occurrence follow its month, not the month of origin', () => {
    const { ctx, id } = project({ startDate: '2026-11-02', dueDate: '2026-11-28' });
    D.updateProject(ctx, id, { recurrence: 'monthly' } as D.ProjectPatch);
    ctx.setNow('2026-12-01T06:00:00.000Z');
    D.rollMonth(ctx, '2026-12');
    const next = D.completeProject(ctx, id).nextOccurrenceId!;
    expect(D.getProject(ctx, next)).toMatchObject({
      monthFlag: '2027-01',
      startDate: '2027-01-02',
      dueDate: '2027-01-28',
    });
  });

  it('D-62 a date already put back in the new month moves by one period only', () => {
    const { ctx, id } = project({ dueDate: '2026-11-28' });
    D.updateProject(ctx, id, { recurrence: 'monthly' } as D.ProjectPatch);
    ctx.setNow('2026-12-01T06:00:00.000Z');
    D.rollMonth(ctx, '2026-12');
    D.updateProject(ctx, id, { dueDate: '2026-12-15' });
    const next = D.completeProject(ctx, id).nextOccurrenceId!;
    expect(D.getProject(ctx, next)).toMatchObject({ monthFlag: '2027-01', dueDate: '2027-01-15' });
  });
});

it('DM-90 undoing an abandonment is not one more idea promoted in the month report', () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const p = mk(ctx, 'Garage');
  D.updateProject(ctx, p.id, { status: 'abandoned' });
  D.undoChange(ctx, D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === p.id)!.id);
  ctx.setNow('2026-12-07T09:00:00.000Z');
  const { report } = D.generateReport(ctx, 'month', '2026-11');
  expect((report.payload as { ideas: { promoted: number } }).ideas.promoted).toBe(1);
});

it('D-17 the chained tasks change nothing to the bonus: a folded task is not unfolded for it', () => {
  const ctx = makeCtx('2026-12-22T09:00:00.000Z');
  const p = mk(ctx, 'P', {}, 5);
  D.setProjectMonth(ctx, p.id, '2026-12');
  for (const t of p.tasks.slice(0, 4)) D.updateTask(ctx, t.id, { dueDate: '2026-12-30' });
  D.updateTask(ctx, p.tasks[4].id, { isFree: true }); // waits for nothing, but folded under the four others
  ctx.setNow('2026-12-28T07:00:00.000Z');
  D.runDueJobs(ctx);
  const items = ctx.db.select().from(schema.weekPlanItem).all();
  expect(items.filter((i) => i.kind === 'week')).toHaveLength(4);
  expect(items.map((i) => i.taskId)).not.toContain(p.tasks[4].id);
});

it('D-48, RB-05 an objective entered with a deadline before its quarter can still be duplicated', () => {
  const ctx = makeCtx('2026-12-22T09:00:00.000Z');
  const o = D.createObjective(ctx, { title: 'O', deadline: '2027-03-31' } as D.ObjectiveCreate);
  ctx.db.update(schema.objective).set({ deadline: '2026-12-15' }).run();
  expect(D.duplicateObjective(ctx, o.id)).toMatchObject({ quarter: '2027-Q1', deadline: '2027-03-31' });
});

it('D-197 the undo of « prêt » → « idée », offered by the journal, works', () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const p = mk(ctx, 'Garage');
  D.updateProject(ctx, p.id, { status: 'idea' });
  D.undoChange(ctx, D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === p.id)!.id);
  expect(D.getProject(ctx, p.id).status).toBe('ready');
});
