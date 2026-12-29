import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('D-178 « Envies » in Planifier', () => {
  it('shows 5 of them, the others folded', () => {
    const ctx = makeCtx('2026-10-20T08:00:00.000Z');
    for (let i = 1; i <= 7; i++)
      D.createTask(ctx, { title: `Envie ${i}`, durationMin: 60, isExperience: true } as D.TaskCreate);
    const card = D.getPlanningPage(ctx, '2026-W43').groups.find((g) => g.key === 'envies')!.cards[0];
    expect([card.tasks.length, card.hiddenTasks.length]).toEqual([5, 2]);
  });
});
