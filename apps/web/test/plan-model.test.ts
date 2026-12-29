// Draft of the Plan view (DM-101): what « Appliquer » sends is what the draft shows.

import { applyPlanChanges, createObjective, createProject, getPlanGraph, getProject } from '@memento/domain';
import { describe, expect, it } from 'vitest';
import { lookups, makeCtx } from '../../../packages/domain/test/helpers.ts';
import { diff, draftFromGraph, placeAfter, placeBefore, placeInObjective } from '../src/lib/plan-model.ts';

function setup() {
  const ctx = makeCtx('2026-11-03T08:00:00.000Z');
  const objective = createObjective(ctx, { title: 'Potager', deadline: '2026-12-15' });
  const idea = (title: string, objectiveId?: string) =>
    createProject(ctx, { title, groupIds: [lookups(ctx).group('Sport').id], objectiveId }).id;
  const draft = () => draftFromGraph(getPlanGraph(ctx, { includeReserve: 'true' }) as never);
  return { ctx, objective, idea, draft };
}

describe('Plan draft', () => {
  it('an idea put before a project of the path: no loop, the project waits for it', () => {
    const { ctx, objective, idea, draft } = setup();
    const inPlan = idea('Bacs', objective.id);
    const loose = idea('Terre');
    const base = draft();
    applyPlanChanges(ctx, { ops: diff(base, placeBefore(base, loose, inPlan)).ops } as never);
    expect(getProject(ctx, inPlan).dependsOn).toEqual([loose]);
    expect(getProject(ctx, loose)).toMatchObject({ objectiveId: objective.id, dependsOn: [] });
  });

  it('two ideas put in an empty objective, the second before the first', () => {
    const { ctx, objective, idea, draft } = setup();
    const a = idea('A');
    const b = idea('B');
    const base = draft();
    const d = placeBefore(placeInObjective(base, a, objective.id), b, a);
    applyPlanChanges(ctx, { ops: diff(base, d).ops } as never);
    expect([getProject(ctx, a).dependsOn, getProject(ctx, b).dependsOn]).toEqual([[b], []]);
  });

  it('an idea put after a project keeps its link', () => {
    const { ctx, objective, idea, draft } = setup();
    const inPlan = idea('Bacs', objective.id);
    const loose = idea('Semis');
    const base = draft();
    applyPlanChanges(ctx, { ops: diff(base, placeAfter(base, loose, inPlan)).ops } as never);
    expect(getProject(ctx, loose).dependsOn).toEqual([inPlan]);
  });
});
