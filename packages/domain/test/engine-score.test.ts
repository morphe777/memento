// The score of the engine (§6), component by component, and what it selects.
import { describe, expect, it } from 'vitest';
import {
  buildPlanningPage,
  type EngineInput,
  type EngineProject,
  type EngineTask,
  propose,
  scoreCandidates,
} from '../src/index.ts';

const project = (o: Partial<EngineProject> = {}): EngineProject => ({
  id: 'p',
  title: 'Projet',
  status: 'active',
  objectiveId: null,
  objectiveTitle: null,
  objectiveCriticality: null,
  domainIds: ['main'],
  sequenceMode: 'parallel',
  monthFlag: null,
  startDate: null,
  dueDate: null,
  replannedAt: null,
  replanDoneMin: null,
  blocked: false,
  ...o,
});
const task = (o: Partial<EngineTask> = {}): EngineTask => ({
  id: 't',
  projectId: 'p',
  title: 'Tâche',
  durationMin: 60,
  position: 1,
  isFree: false,
  isExperience: false,
  status: 'todo',
  dueDate: null,
  domainId: null,
  postponeCount: 0,
  doneAt: null,
  ...o,
});
/** Week 45: Monday 2 November 2026, Sunday 8 November. */
const input = (o: Partial<EngineInput> = {}): EngineInput => ({
  isoWeek: '2026-W45',
  today: '2026-11-02',
  weights: { value: 1, urgency: 10, delay: 100, continuity: 1000, age: 10000 },
  bonusCount: 3,
  considerAlsoCount: 3,
  budgetMin: 360,
  experienceTarget: 2,
  experienceMonth: '2026-11',
  experiencesDone: 0,
  guardDomainMinutes: {},
  domains: [
    { id: 'main', name: 'Maison', priorityRank: 1, weight: 0.4 },
    { id: 'second', name: 'Loisirs', priorityRank: 2, weight: 0.2 },
  ],
  projects: [project()],
  tasks: [task()],
  taskDeps: [],
  ...o,
});
const only = (o: Partial<EngineInput>) => scoreCandidates(input(o)).find((s) => s.taskId === 't')!;

describe('§6 score of a task', () => {
  it('V: main domain + half of the others, × criticality / 3 (none: 1 / 3)', () => {
    const V = (p: Partial<EngineProject>) => only({ projects: [project(p)] }).parts.V;
    expect(V({ objectiveCriticality: 3 })).toBeCloseTo(0.4);
    expect(V({ objectiveCriticality: 3, domainIds: ['main', 'second'] })).toBeCloseTo(0.5);
    expect(V({ objectiveCriticality: 2 })).toBeCloseTo(0.4 * (2 / 3));
    expect(V({})).toBeCloseTo(0.4 / 3);
  });
  it.each([
    ['2026-11-09', 1], // 7 days after Monday
    ['2026-11-21', 11 / 23], // 19 days
    ['2026-12-02', 0], // 30 days
    [null, 0],
  ])('U: deadline %s → %d', (dueDate, u) => {
    expect(only({ tasks: [task({ dueDate })] }).parts.U).toBeCloseTo(u);
    expect(only({ projects: [project({ dueDate })] }).parts.U).toBeCloseTo(u);
  });
  it('R: share of the project late, month projects only', () => {
    const late = { startDate: '2026-10-01', dueDate: '2026-11-01', monthFlag: '2026-11' };
    const tasks = [task(), task({ id: 'done', status: 'done', doneAt: '2026-10-05T08:00:00.000Z' })];
    expect(only({ projects: [project(late)], tasks }).parts.R).toBeCloseTo(0.5);
    expect(only({ projects: [project({ ...late, monthFlag: null })], tasks }).parts.R).toBe(0);
  });
  it('C: a task of the project done in the 2 weeks before', () => {
    const C = (doneAt: string) =>
      only({ tasks: [task(), task({ id: 'done', status: 'done', doneAt })] }).parts.C;
    expect(C('2026-10-18T21:00:00.000Z')).toBe(0); // Sunday 18, 23:00 Paris
    expect(C('2026-10-18T22:30:00.000Z')).toBe(1); // Monday 19, 00:30 Paris
    expect(C('2026-11-01T22:00:00.000Z')).toBe(1); // Sunday 1, 23:00 Paris
    expect(C('2026-11-02T08:00:00.000Z')).toBe(0); // this week
  });
  it('A: postponed 3 times or more = 1', () => {
    const A = (postponeCount: number) => only({ tasks: [task({ postponeCount })] }).parts.A;
    expect([0, 1, 3, 5].map(A)).toEqual([0, 1 / 3, 1, 1]);
  });
  it('the weighted sum is divided by the hours, a waiting project counts 0.85', () => {
    const base = { objectiveCriticality: 3, dueDate: '2026-11-05' };
    const tasks = (durationMin: number | null) => [
      task({ postponeCount: 3, durationMin }),
      task({ id: 'done', status: 'done', doneAt: '2026-10-28T08:00:00.000Z' }),
    ];
    const score = (durationMin: number | null, p: Partial<EngineProject> = {}) =>
      only({ projects: [project({ ...base, ...p })], tasks: tasks(durationMin) }).score;
    expect(score(60)).toBeCloseTo(0.4 + 10 + 1000 + 10000);
    expect(score(null)).toBeCloseTo(score(60));
    expect(score(30)).toBeCloseTo(2 * score(60));
    expect(score(60, { waitingOn: [{ id: 'x', title: 'X' }] })).toBeCloseTo(0.85 * score(60));
  });
});

describe('§6 what the proposal takes', () => {
  it('in the week: due by Sunday included; in bonus: never an experience', () => {
    const r = propose(
      input({
        projects: [project({ monthFlag: '2026-11' }), project({ id: 'q', monthFlag: '2026-11' })],
        tasks: [
          task({ id: 'sunday', dueDate: '2026-11-08' }),
          task({ id: 'monday', dueDate: '2026-11-09', position: 2, durationMin: 30 }),
          task({ id: 'outing', projectId: 'q', isExperience: true }),
        ],
      }),
    );
    expect(r.week.map((x) => x.taskId)).toEqual(['sunday']);
    expect(r.bonus.map((x) => x.taskId)).toEqual(['monday']);
  });
  it('a month project shows 1 to 3 tasks, as many as its weekly share', () => {
    const shown = (count: number, durationMin: number) =>
      buildPlanningPage(
        input({
          projects: [project({ monthFlag: '2026-11' })],
          tasks: Array.from({ length: count }, (_, i) => task({ id: `t${i}`, position: i, durationMin })),
        }),
        new Map(),
      ).groups.find((g) => g.key === 'month')!.cards[0].tasks.length;
    expect(shown(12, 60)).toBe(2); // 12 h over the 5 weeks left: 2 h 24 a week
    expect(shown(2, 120)).toBe(1); // at least one
    expect(shown(30, 30)).toBe(3);
  });
  it('« À considérer aussi »: Santé and Famille first when nothing was done there lately', () => {
    const domains = [
      { id: 'main', name: 'Maison', priorityRank: 1, weight: 1 },
      { id: 'health', name: 'Santé', priorityRank: 2, weight: 0.1 },
    ];
    const projects = ['a', 'b', 'c', 'health'].map((id) =>
      project({ id, title: id, domainIds: [id === 'health' ? 'health' : 'main'] }),
    );
    const tasks = projects.map((p) => task({ id: `t-${p.id}`, projectId: p.id }));
    const first = (guardDomainMinutes: Record<string, number>) =>
      buildPlanningPage(input({ domains, projects, tasks, guardDomainMinutes }), new Map())
        .groups.find((g) => g.key === 'consider')!
        .cards.map((c) => c.projectId);
    expect(first({})).toEqual(['health', 'a', 'b']);
    expect(first({ health: 30 })).toEqual(['a', 'b', 'c']);
  });
  it('a task due this week left in « Bonus » is still announced', () => {
    const page = buildPlanningPage(
      input({ tasks: [task({ dueDate: '2026-11-06' })] }),
      new Map([['t', 'bonus']]),
    );
    expect(page.alerts.map((a) => a.code)).toContain('DUE_NOT_PLANNED');
  });
});
