import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

const mk = (ctx: ReturnType<typeof makeCtx>, title: string, extra: Record<string, unknown> = {}, n = 2) => {
  const { recurrence, ...rest } = extra;
  const p = D.createProject(ctx, {
    title,
    groupIds: [lookups(ctx).group('Travaux').id],
    successCriterion: 'Fait',
    ...rest,
  } as D.ProjectCreate);
  const tasks = Array.from({ length: n }, (_, i) =>
    D.createTask(ctx, { projectId: p.id, title: `${title} ${i + 1}`, durationMin: 60 } as D.TaskCreate),
  );
  D.promoteProject(ctx, p.id);
  if (recurrence) D.updateProject(ctx, p.id, { recurrence } as D.ProjectPatch);
  return { id: p.id, tasks };
};

const undoLast = (ctx: ReturnType<typeof makeCtx>, id: string) =>
  D.undoChange(
    ctx,
    D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === id && c.undoable)!.id,
  );

describe('D-197 undo « Terminer » a project', () => {
  const finished = () => {
    const ctx = makeCtx('2026-11-20T08:00:00.000Z');
    const p = mk(ctx, 'Garage');
    D.setProjectMonth(ctx, p.id, '2026-11', true);
    D.completeProject(ctx, p.id);
    return { ctx, id: p.id };
  };
  it('its month is over: back to « prêt », without a month', () => {
    const { ctx, id } = finished();
    ctx.setNow('2026-12-02T08:00:00.000Z');
    undoLast(ctx, id);
    expect(D.getProject(ctx, id)).toMatchObject({ status: 'ready', monthFlag: null, monthBonus: false });
  });
  it('same month: active again, as before', () => {
    const { ctx, id } = finished();
    undoLast(ctx, id);
    expect(D.getProject(ctx, id)).toMatchObject({ status: 'active', monthFlag: '2026-11', monthBonus: true });
  });
});
