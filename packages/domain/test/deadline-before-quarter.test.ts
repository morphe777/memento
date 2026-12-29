import { eq, schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('RB-05 the deadline of an objective is inside its quarter', () => {
  const setup = () => {
    const ctx = makeCtx('2026-12-10T08:00:00.000Z');
    return { ctx, o: D.createObjective(ctx, { title: 'O', deadline: '2026-12-31' } as D.ObjectiveCreate) };
  };
  it('a quarter moved past the deadline is refused, at creation too', () => {
    const { ctx, o } = setup();
    expect(() => D.updateObjective(ctx, o.id, { quarter: '2027-Q1' })).toThrow(/dans le trimestre/);
    expect(D.getObjective(ctx, o.id).quarter).toBe('2026-Q4');
    expect(() =>
      D.createObjective(ctx, { title: 'P', deadline: '2026-12-31', quarter: '2027-Q1' } as D.ObjectiveCreate),
    ).toThrow(/dans le trimestre/);
    expect(D.updateObjective(ctx, o.id, { deadline: '2027-02-10' }).quarter).toBe('2027-Q1');
  });
  it('an objective already out of the rule stays editable', () => {
    const { ctx, o } = setup();
    ctx.db.update(schema.objective).set({ quarter: '2027-Q1' }).where(eq(schema.objective.id, o.id)).run();
    expect(D.updateObjective(ctx, o.id, { title: 'Autre' }).title).toBe('Autre');
  });
});
