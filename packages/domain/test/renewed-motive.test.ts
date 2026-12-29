import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('D-143 (M-09) a renewed objective', () => {
  it('keeps its « Pourquoi (Cap) »', () => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    const o = D.createObjective(ctx, {
      title: 'Courir',
      deadline: '2026-12-31',
      motive: 'Garder le **souffle**',
    } as D.ObjectiveCreate);
    D.updateObjective(ctx, o.id, { recurrence: 'quarterly' });
    D.updateObjective(ctx, o.id, { status: 'achieved' });
    expect(D.listObjectives(ctx).find((x) => x.previousId === o.id)?.motive).toBe('Garder le **souffle**');
  });
});
