// The schemas sent to the AI pass strict structured outputs: a field the AI may leave empty is nullable, never
// optional (an optional one makes the provider refuse the schema, and the call falls back to plain JSON).
// Fictional data only.
import { describe, expect, it } from 'vitest';
import { createTask, fillWeekWithAi, fillWithAi, patchWeek } from '../src/index.ts';
import { makeCtx, strictProblems } from './helpers.ts';

type Req = { schema: Record<string, unknown> };

describe('AI schemas are strict', () => {
  it('« Compléter » a form: every field present, null when not proposed', async () => {
    const ctx = makeCtx('2026-10-26T08:00:00.000Z');
    let schema: Record<string, unknown> = {};
    const p = await fillWithAi(
      ctx,
      { kind: 'project', values: { title: 'Refaire la cuisine' } },
      async (r: Req) => {
        schema = r.schema;
        return {
          model: 'fake',
          text: JSON.stringify({
            titles: ['Cuisine neuve'],
            fields: { description: 'Plans, devis, travaux.', successCriterion: null, motive: null },
            comment: null,
          }),
        };
      },
    );
    expect(strictProblems(schema)).toEqual([]);
    expect(p.titles).toEqual(['Cuisine neuve']);
    expect(p.fields).toEqual({ description: 'Plans, devis, travaux.' });
    expect(p.comment).toBeNull();
  });

  it('« Compléter le budget »: the key may be null', async () => {
    const ctx = makeCtx('2026-10-26T08:00:00.000Z');
    const a = createTask(ctx, { title: 'Courrier', durationMin: 30 });
    patchWeek(ctx, '2026-W44', 60);
    let schema: Record<string, unknown> = {};
    const p = await fillWeekWithAi(ctx, '2026-W44', async (r: Req) => {
      schema = r.schema;
      return {
        model: 'fake',
        text: JSON.stringify({
          summary: 'ok',
          items: [{ id: a.id, angle: 'deadline', reason: 'À poster.', key: null }],
        }),
      };
    });
    expect(strictProblems(schema)).toEqual([]);
    expect(p.items.map((i) => [i.title, i.key])).toEqual([['Courrier', null]]);
  });
});
