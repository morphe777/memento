import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

type Drift = { plannedCount: number; plannedDone: number; unplannedCount: number; unplannedSharePct: number };
const drift = (ctx: ReturnType<typeof makeCtx>, kind: 'month' | 'quarter', key: string) =>
  (D.generateReport(ctx, kind, key).report.payload as unknown as { drift: Drift }).drift;

describe('D-142 the drift of a report follows the Thursday of its weeks', () => {
  it('a week from 30/11 to 06/12 counts in December', () => {
    const ctx = makeCtx('2026-11-30T08:00:00.000Z'); // Monday W49, Thursday 3 Dec
    const t = D.createTask(ctx, { title: 'Prévue', durationMin: 60 } as D.TaskCreate);
    D.setWeekItems(ctx, '2026-W49', [{ taskId: t.id, kind: 'week' }]);
    ctx.setNow('2026-12-01T08:00:00.000Z');
    expect(drift(ctx, 'month', '2026-11').plannedCount).toBe(0);
    ctx.setNow('2026-12-02T08:00:00.000Z');
    D.completeTask(ctx, t.id);
    ctx.setNow('2027-01-04T08:00:00.000Z');
    expect(drift(ctx, 'month', '2026-12')).toMatchObject({ plannedCount: 1, plannedDone: 1 });
    expect(drift(ctx, 'quarter', '2026-Q4')).toMatchObject({ plannedCount: 1, plannedDone: 1 });
  });
  it('the unplanned share never goes over 100 %', () => {
    const ctx = makeCtx('2026-11-30T09:00:00.000Z');
    const doneNow = (title: string) => D.logDoneTask(ctx, { title, durationMin: 60 } as D.TaskCreate);
    doneNow('a');
    doneNow('b');
    ctx.setNow('2026-12-02T09:00:00.000Z');
    doneNow('c');
    ctx.setNow('2027-01-04T09:00:00.000Z');
    expect(drift(ctx, 'month', '2026-11')).toMatchObject({ unplannedCount: 0, unplannedSharePct: 0 });
    expect(drift(ctx, 'month', '2026-12')).toMatchObject({ unplannedCount: 3, unplannedSharePct: 100 });
  });
});
