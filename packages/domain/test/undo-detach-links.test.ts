import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

const setup = () => {
  const ctx = makeCtx('2026-11-09T08:00:00.000Z');
  const o = D.createObjective(ctx, { title: 'Maison', deadline: '2026-12-31' } as D.ObjectiveCreate);
  const add = (title: string) =>
    D.createProject(ctx, {
      title,
      objectiveId: o.id,
      groupIds: [lookups(ctx).group('Travaux').id],
      successCriterion: 'Fait',
    } as D.ProjectCreate).id;
  const ids = [add('A'), add('B'), add('C')] as const; // A → B → C (DM-101)
  for (const id of ids) D.promoteProject(ctx, id);
  const deps = () => ids.map((id) => D.getProject(ctx, id).dependsOn);
  const undoLast = (id: string) => {
    const line = D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === id && c.undoable)!;
    return D.undoChange(ctx, line.id);
  };
  return { ctx, ids, deps, undoLast };
};

describe('D-197 the undo puts back the links a change removed, both ways', () => {
  it.each([
    ['detached', { objectiveId: null }],
    ['made free', { isFree: true }],
  ] as const)('a project %s, first, middle or last of its path', (_label, patch) => {
    for (const i of [0, 1, 2]) {
      const { ctx, ids, deps, undoLast } = setup();
      const before = deps();
      D.updateProject(ctx, ids[i], patch as D.ProjectPatch);
      expect(deps()).not.toEqual(before);
      undoLast(ids[i]);
      expect(deps()).toEqual(before);
    }
  });
  it('a link that would now make a loop refuses the undo, nothing is written', () => {
    const { ctx, ids, deps, undoLast } = setup();
    const [a, b, c] = ids;
    D.updateProject(ctx, b, { objectiveId: null });
    D.setProjectDependencies(ctx, a, [c]);
    const now = deps();
    expect(() => undoLast(b)).toThrow(/boucle|cycle/i);
    expect(deps()).toEqual(now);
    expect(D.getProject(ctx, b).objectiveId).toBeNull();
  });
});
