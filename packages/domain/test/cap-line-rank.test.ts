import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

describe('D-214 the lines of the cap written by hand keep the rank of their focus', () => {
  it('week and month: an emptied first line does not take the text of the second one', () => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    const week = '2026-W46';
    const items = ['Cuisine', 'Garage'].map((title, i) => {
      const o = D.createObjective(ctx, { title, deadline: '2026-12-31' } as D.ObjectiveCreate);
      const p = D.createProject(ctx, {
        title,
        groupIds: [lookups(ctx).group('Travaux').id],
        successCriterion: 'Fait',
        objectiveId: o.id,
      } as D.ProjectCreate);
      const t = D.createTask(ctx, { projectId: p.id, title, durationMin: 120 - i * 60 } as D.TaskCreate);
      D.promoteProject(ctx, p.id);
      return { taskId: t.id, kind: 'week' as const };
    });
    D.setWeekItems(ctx, week, items);
    expect(D.setWeekFocus(ctx, week, ['', 'Vider le garage', '']).items.map((i) => i.text)).toEqual([
      'Vider le garage',
    ]);
    const board = D.getWeekFocusBoard(ctx, week);
    expect(board.entries.map((e) => e.capLine)).toEqual([null, 'Vider le garage']);
    expect(board.cap?.items.map((i) => i.text)).toEqual(['Vider le garage']);
    expect(D.getWeekFocus(ctx, week)?.items).toHaveLength(1);
    D.setMonthFocus(ctx, '2026-11', [' ', 'Ranger']);
    const month = D.getMonthFocusBoard(ctx, '2026-11');
    expect(month.entries.slice(0, 2).map((e) => e.capLine)).toEqual([null, 'Ranger']);
    expect(month.cap?.items).toHaveLength(1);
  });
});
