// D-226: a task counts once, for the main domain of its project: the same total in the reports, on Ma semaine and
// for the guard-rails of the engine (CH-05). Fictional data.
import { describe, expect, it } from 'vitest';
import {
  buildEngineInput,
  completeTask,
  createProject,
  createTask,
  generateReport,
  weekDone,
} from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

describe('D-226: hours by domain', () => {
  it('a project in two domains counts once, for its main domain, everywhere', () => {
    const ctx = makeCtx('2026-10-20T08:00:00.000Z'); // Tuesday W43
    const { domain, group } = lookups(ctx);
    const [health, home] = [domain('Santé'), domain('Maison')];
    const p = createProject(ctx, {
      title: 'Garage',
      groupIds: [group('Travaux').id, group('Sport').id],
      primaryDomainId: home.id,
    });
    const t = createTask(ctx, { title: 'Ranger', durationMin: 60, projectId: p.id });
    completeTask(ctx, t.id);

    expect(weekDone(ctx, '2026-W43').mix).toEqual([{ domainId: home.id, minutes: 60 }]);
    ctx.setNow('2026-10-26T08:00:00.000Z'); // Monday W44
    const { payload } = generateReport(ctx, 'week', '2026-W43').report as unknown as {
      payload: { hoursByDomain: { name: string; minutes: number }[] };
    };
    expect(payload.hoursByDomain.filter((h) => h.minutes)).toMatchObject([{ name: 'Maison', minutes: 60 }]);
    const guard = buildEngineInput(ctx, '2026-W44').guardDomainMinutes;
    expect(guard[home.id]).toBe(60);
    expect(guard[health.id] ?? 0).toBe(0);
  });
});
