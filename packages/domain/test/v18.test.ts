// v1.8: D-194 upcoming occurrences of recurring objectives and projects on the plan, D-195 « à découper »,
// D-196 « Ma méthode » for the AI clients.
import { describe, expect, it } from 'vitest';
import { tooLongWarnings } from '../src/rules/projects.ts';
import { upcomingPlanOccurrences } from '../src/rules/recurrence.ts';
import { getPlanGraph } from '../src/services/plan.ts';
import {
  completeProject,
  createProject,
  getProject,
  promoteProject,
  setProjectMonth,
} from '../src/services/projects.ts';
import { createObjective } from '../src/services/referential.ts';
import { createTask } from '../src/services/tasks.ts';
import { getSettings, guideWithMethod, patchSettings } from '../src/settings.ts';
import { lookups, makeCtx } from './helpers.ts';

const NOV = '2026-11-09T08:00:00.000Z';

describe('D-194 upcoming occurrences (rule)', () => {
  const objective = {
    id: 'O',
    quarter: '2026-Q4',
    deadline: '2026-12-15',
    recurrence: 'quarterly' as 'quarterly' | null,
    projects: true,
  };
  const p = (id: string, recurrence: 'monthly' | 'quarterly' | 'yearly', extra = {}) => ({
    id,
    objectiveId: 'O',
    recurrence,
    monthFlag: null,
    projects: true,
    loadMin: 120,
    ...extra,
  });
  const run = (projects: ReturnType<typeof p>[], objectives = [objective]) =>
    upcomingPlanOccurrences({ objectives, projects, currentMonth: '2026-11', lastQuarter: '2027-Q2' });

  it('a recurring objective repeats in every quarter shown', () => {
    expect(run([]).objectives).toEqual([
      { key: 'O@2027-Q1', sourceId: 'O', quarter: '2027-Q1', deadline: '2027-03-15' },
      { key: 'O@2027-Q2', sourceId: 'O', quarter: '2027-Q2', deadline: '2027-06-15' },
    ]);
  });

  it('a monthly project repeats in its quarter, then in the upcoming objectives, each waiting for the previous', () => {
    const r = run([p('P', 'monthly', { monthFlag: '2026-11' })]).projects;
    expect(r.map((x) => [x.month, x.objectiveKey, x.dependsOn])).toEqual([
      ['2026-12', 'O', 'P'],
      ['2027-01', 'O@2027-Q1', 'P@2026-12'],
      ['2027-02', 'O@2027-Q1', 'P@2027-01'],
      ['2027-03', 'O@2027-Q1', 'P@2027-02'],
      ['2027-04', 'O@2027-Q2', 'P@2027-03'],
      ['2027-05', 'O@2027-Q2', 'P@2027-04'],
      ['2027-06', 'O@2027-Q2', 'P@2027-05'],
    ]);
    expect(r[0].loadMin).toBe(120);
  });

  it('without a month, it starts from the current month (or its quarter, if later); quarterly = once a quarter', () => {
    expect(run([p('Q', 'quarterly')]).projects.map((x) => [x.month, x.objectiveKey])).toEqual([
      ['2027-02', 'O@2027-Q1'],
      ['2027-05', 'O@2027-Q2'],
    ]);
    expect(run([p('Y', 'yearly')]).projects).toEqual([]); // next one in 2027-Q4, beyond the plan
  });

  it('a non-recurring objective: only within its quarter; a renewed occurrence projects nothing', () => {
    const plain = { ...objective, recurrence: null };
    expect(run([p('P', 'monthly')], [plain]).projects.map((x) => x.month)).toEqual(['2026-12']);
    expect(run([p('P', 'monthly', { projects: false })]).projects).toEqual([]);
    expect(run([], [{ ...objective, projects: false }]).objectives).toEqual([]);
  });
});

function recurringSetup(ctx: ReturnType<typeof makeCtx>) {
  const o = createObjective(ctx, { title: 'Santé', deadline: '2026-12-15', recurrence: 'quarterly' });
  const p = createProject(ctx, {
    title: 'Bilan du mois',
    groupIds: [lookups(ctx).group('Sport').id],
    objectiveId: o.id,
    successCriterion: 'Fait',
    recurrence: 'monthly',
  });
  createTask(ctx, { projectId: p.id, title: 'Peser', durationMin: 120 });
  promoteProject(ctx, p.id);
  setProjectMonth(ctx, p.id, '2026-11');
  return { o, p };
}

describe('D-194 on the plan graph', () => {
  it('returns the upcoming objectives and projects, and counts their work in each quarter', () => {
    const ctx = makeCtx(NOV);
    const { o, p } = recurringSetup(ctx);
    const g = getPlanGraph(ctx);
    expect(g.upcoming.objectives.map((x) => x.quarter)).toEqual(['2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4']);
    expect(g.upcoming.objectives[0]).toMatchObject({ sourceId: o.id, title: 'Santé', seriesId: o.id });
    const ps = g.upcoming.projects;
    expect(ps[0]).toMatchObject({
      sourceId: p.id,
      title: 'Bilan du mois',
      month: '2026-12',
      objectiveKey: o.id,
    });
    expect(ps.filter((x) => x.objectiveKey === `${o.id}@2027-Q1`)).toHaveLength(3);
    const load = (q: string) => g.capacity.find((c) => c.quarter === q)!.loadMin;
    expect(load('2026-Q4')).toBe(120 + 120); // November (real) + December (upcoming)
    expect(load('2027-Q1')).toBe(3 * 120);
    expect(g.objectives.find((x) => x.id === o.id)?.seriesId).toBe(o.id);
    expect(g.projects.find((x) => x.id === p.id)?.seriesId).toBe(p.id);
  });

  it('a renewed occurrence follows the previous one (done or not) and keeps the series', () => {
    const ctx = makeCtx(NOV);
    const { p } = recurringSetup(ctx);
    const done = completeProject(ctx, p.id, true);
    const next = getProject(ctx, done.nextOccurrenceId!);
    expect(next.dependsOn).toEqual([p.id]);
    expect(next.waitingOn).toEqual([]);
    expect(getPlanGraph(ctx).projects.find((x) => x.id === next.id)?.seriesId).toBe(p.id);
  });
});

describe('D-195 « à découper »', () => {
  it('a project whose dates span more than a month', () => {
    expect(tooLongWarnings({ startDate: '2026-11-01', dueDate: '2026-12-01' })).toEqual([]);
    expect(tooLongWarnings({ startDate: '2026-11-01', dueDate: '2026-12-02' })).toEqual(['TOO_LONG']);
    expect(tooLongWarnings({ startDate: null, dueDate: '2027-06-01' })).toEqual([]);
    const ctx = makeCtx(NOV);
    const long = createProject(ctx, {
      title: 'Long',
      groupIds: [lookups(ctx).group('Sport').id],
      startDate: '2026-11-01',
      dueDate: '2027-01-15',
    });
    expect(getProject(ctx, long.id).warnings).toEqual(['TOO_LONG']);
  });
});

describe('D-196 « Ma méthode »', () => {
  it('an empty text by default; once written, it follows the guide', () => {
    const ctx = makeCtx();
    expect(getSettings(ctx)['method.text']).toBe('');
    expect(guideWithMethod(ctx, '# Guide\n')).toBe('# Guide\n');
    patchSettings(ctx, { 'method.text': 'Un projet tient en un mois.' });
    expect(guideWithMethod(ctx, '# Guide\n')).toMatch(
      /^# Guide\n\n## Ma méthode[^\n]*\n\n.*\n\nUn projet tient en un mois\.\n$/,
    );
  });
});
