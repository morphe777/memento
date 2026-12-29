import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('D-113 occurrences of a daily task', () => {
  it('fill the whole range asked, even far from its deadline', () => {
    const ctx = makeCtx('2026-12-29T09:00:00.000Z');
    D.createTask(ctx, {
      title: 'Étirements',
      durationMin: 5,
      dueDate: '2026-12-29',
      recurrenceRule: 'FREQ=DAILY',
    } as D.TaskCreate);
    expect(D.getCalendar(ctx, '2027-01-01', '2027-03-31').entries).toHaveLength(90);
    expect(D.getCalendar(ctx, '2027-04-01', '2027-04-30').entries).toHaveLength(30);
  });
});
