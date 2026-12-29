// D-234: a slow AI answer lasts longer than a minute; the ticks that fall meanwhile must not ask it again.
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, runMigrations } from '@memento/db';
import {
  createProject,
  listGroups,
  patchSettings,
  seed,
  setProjectMonth,
  setWeekItems,
} from '@memento/domain';
import { expect, it } from 'vitest';
import * as worker from '../src/tick.ts';

it('D-234: ticks during a slow answer do not run beside it: one call to the AI, one cap', async () => {
  let calls = 0;
  let answer = () => {};
  const slow = new Promise<void>((r) => {
    answer = r;
  });
  const ai = createServer((req, res) => {
    req.resume();
    calls++;
    void slow.then(() => {
      res.setHeader('content-type', 'application/json');
      const content = '{"items":[{"text":"Poser le toit","projectId":null}]}';
      res.end(JSON.stringify({ model: 'x', choices: [{ message: { content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => ai.listen(0, '127.0.0.1', r));
  const { db, sqlite } = openDb(':memory:');
  runMigrations(db);
  seed({ db, sqlite, actor: 'me' });
  const ctx = { db, sqlite, actor: 'me' as const, now: () => new Date('2026-12-14T06:30:00Z') }; // a Monday
  const baseUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}/v1`;
  patchSettings(ctx, { 'ai.provider': 'custom', 'ai.base_url': baseUrl, 'ai.model': 'x' });
  const p = createProject(ctx, {
    title: 'Cabane',
    groupIds: [listGroups(ctx)[0].id],
    successCriterion: 'debout',
    promote: true,
    tasks: [{ title: 'Toit', durationMin: 60 }],
  } as never);
  setProjectMonth(ctx, p.id, '2026-12');
  const task = sqlite.prepare('select id from task').get() as { id: string };
  setWeekItems(ctx, '2026-W51', [{ taskId: task.id, kind: 'week' }]);
  const dir = mkdtempSync(join(tmpdir(), 'memento-overlap-'));
  try {
    const next = worker.oneAtATime(() => worker.tick(ctx, dir, {}, () => {}));
    const first = next();
    const during = [next(), next()];
    await expect.poll(() => calls).toBeGreaterThan(0);
    during.push(next());
    await new Promise((r) => setTimeout(r, 100));
    answer();
    expect((await first)?.week_focus).toBe('done');
    expect(await Promise.all(during)).toEqual([null, null, null]);
    expect(calls).toBe(1);
    expect((await next())?.week_focus).toBe('skipped'); // the following minute runs again
  } finally {
    ai.close();
  }
});
