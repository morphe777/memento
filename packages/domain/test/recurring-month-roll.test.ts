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

const month = (ctx: ReturnType<typeof makeCtx>, id: string, m: string) => D.setProjectMonth(ctx, id, m);
const successor = (ctx: ReturnType<typeof makeCtx>, id: string) =>
  D.listObjectives(ctx).find((o) => o.previousId === id)!;

describe('D-192 a recurring project extended to the next month', () => {
  it('stays active in the new month, without a new occurrence', () => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    const p = mk(ctx, 'Compta', { recurrence: 'monthly' });
    month(ctx, p.id, '2026-11');
    D.extendProject(ctx, p.id, true);
    ctx.setNow('2026-12-01T06:00:00.000Z');
    D.rollMonth(ctx, '2026-12');
    expect(D.getProject(ctx, p.id)).toMatchObject({ status: 'active', monthFlag: '2026-12' });
    expect(D.listProjects(ctx, {})).toHaveLength(1);
    const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
    expect(D.getProject(ctx, next).monthFlag).toBe('2027-01');
  });
});

describe('D-62 a recurring project in a recurring objective, on the first day of a quarter', () => {
  const setup = () => {
    const ctx = makeCtx('2026-12-21T09:00:00.000Z');
    const o = D.createObjective(ctx, { title: 'Budget', deadline: '2026-12-31' } as D.ObjectiveCreate);
    D.updateObjective(ctx, o.id, { recurrence: 'quarterly' });
    const p = mk(ctx, 'Compta', { recurrence: 'monthly', objectiveId: o.id });
    month(ctx, p.id, '2026-12');
    return { ctx, o, p };
  };
  const newYear = (ctx: ReturnType<typeof makeCtx>) => {
    ctx.setNow('2027-01-01T09:00:00.000Z');
    expect(Object.values(D.runDueJobs(ctx))).not.toContain('failed');
  };

  it('finished: the objective is achieved, the January occurrence goes to the next one', () => {
    const { ctx, o, p } = setup();
    const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
    newYear(ctx);
    expect(D.getObjective(ctx, o.id)).toMatchObject({ status: 'achieved', progressPct: 100 });
    expect(D.getProject(ctx, next)).toMatchObject({
      status: 'active',
      monthFlag: '2027-01',
      objectiveId: successor(ctx, o.id).id,
      dependsOn: [p.id],
    });
  });
  it('missed: the new occurrence goes to the next objective', () => {
    const { ctx, o, p } = setup();
    newYear(ctx);
    expect(D.getObjective(ctx, o.id).status).toBe('failed');
    const next = D.listProjects(ctx, {}).find((x) => x.previousId === p.id)!;
    expect(next).toMatchObject({ status: 'active', objectiveId: successor(ctx, o.id).id });
  });
  it('extended: it goes on as the unfinished work of its objective, its next occurrence follows the next one', () => {
    const { ctx, o, p } = setup();
    D.extendProject(ctx, p.id, true);
    newYear(ctx);
    expect(D.getProject(ctx, p.id)).toMatchObject({
      status: 'active',
      monthFlag: '2027-01',
      objectiveId: o.id,
    });
    expect(D.getObjective(ctx, o.id).status).toBe('failed');
    const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
    expect(D.getProject(ctx, next)).toMatchObject({
      monthFlag: '2027-02',
      objectiveId: successor(ctx, o.id).id,
    });
  });
  it('objective closed by hand before the end of its quarter: same move', () => {
    const { ctx, o, p } = setup();
    const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
    D.updateObjective(ctx, o.id, { status: 'achieved' });
    expect(D.getProject(ctx, next).objectiveId).toBe(successor(ctx, o.id).id);
  });
});
