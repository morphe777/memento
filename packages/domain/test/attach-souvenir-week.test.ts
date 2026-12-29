import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('CE-10 (D-159) attach a souvenir to the experience planned that week', () => {
  it('still offered the week after, once the task has been carried over', () => {
    const ctx = makeCtx('2026-11-10T08:00:00.000Z');
    const t = D.createTask(ctx, { title: 'Musée', isExperience: true, durationMin: 60 } as D.TaskCreate);
    D.setWeekItems(ctx, '2026-W46', [{ taskId: t.id, kind: 'week' }]);
    const outing = { id: 'x', taskId: 'y', startDate: '2026-11-15', endDate: null } as D.SouvenirView;
    ctx.setNow('2026-11-16T08:00:00.000Z');
    D.runDueJobs(ctx);
    expect(D.attachCandidates(ctx, outing)).toMatchObject([{ taskId: t.id, reason: 'week' }]);
    const next = { ...outing, startDate: '2026-11-25' } as D.SouvenirView;
    expect(D.attachCandidates(ctx, next)).toEqual([]);
  });
});
