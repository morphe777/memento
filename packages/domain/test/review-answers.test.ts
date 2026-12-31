// D-241 to D-252: the user's answers (30/12/2026) to the points left open by the December review.
import { existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { eq, schema } from '@memento/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';
import { jpeg, souvenirCtx } from './souvenirs-helpers.ts';

type Ctx = ReturnType<typeof makeCtx>;
const mk = (ctx: Ctx, title: string, extra: Record<string, unknown> = {}, n = 1) => {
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
const lineOf = (ctx: Ctx, id: string, action: string) =>
  D.listChanges(ctx, { includeReviewed: true }).find((c) => c.entityId === id && c.action === action)!;

describe('D-241 « le 31 » is the last day of a short month', () => {
  const series = (rule: string, from: string, n: number) => {
    const out: string[] = [];
    let d: string | null = from;
    for (let i = 0; i < n && d; i++) {
      d = D.nextOccurrence(D.anchoredRule(rule, from), d);
      if (d) out.push(d);
    }
    return out;
  };
  it('no month is skipped, and the day comes back after a short month', () => {
    const want = ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'];
    expect(series('FREQ=MONTHLY;BYMONTHDAY=31', '2027-01-31', 4)).toEqual(want);
    expect(series('FREQ=MONTHLY', '2027-01-31', 4)).toEqual(want);
    expect(series('FREQ=MONTHLY;BYMONTHDAY=30', '2027-01-30', 2)).toEqual(['2027-02-28', '2027-03-30']);
    expect(series('FREQ=MONTHLY;INTERVAL=3', '2026-11-30', 2)).toEqual(['2027-02-28', '2027-05-30']);
    expect(series('FREQ=MONTHLY;BYMONTHDAY=15,31', '2027-02-01', 3)).toEqual([
      '2027-02-15',
      '2027-02-28',
      '2027-03-15',
    ]);
  });
  it('February 29th falls on the 28th outside leap years; other rules do not change', () => {
    expect(series('FREQ=YEARLY', '2028-02-29', 4)).toEqual([
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
    expect(series('FREQ=MONTHLY', '2027-01-28', 2)).toEqual(['2027-02-28', '2027-03-28']);
    expect(series('FREQ=YEARLY', '2026-12-31', 1)).toEqual(['2027-12-31']);
    expect(series('FREQ=WEEKLY', '2027-01-31', 1)).toEqual(['2027-02-07']);
  });
  it('a completed monthly task keeps its day, in the calendar too', () => {
    const ctx = makeCtx('2027-01-31T10:00:00.000Z');
    const t = D.createTask(ctx, {
      title: 'Loyer',
      durationMin: 15,
      dueDate: '2027-01-31',
      recurrenceRule: 'FREQ=MONTHLY',
    } as D.TaskCreate);
    const shown = D.getCalendar(ctx, '2027-02-01', '2027-04-30').entries.map((e) => e.date);
    expect(shown).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    const next = D.completeTask(ctx, t.id).next!;
    expect(next.dueDate).toBe('2027-02-28');
    expect(D.completeTask(ctx, next.id).next!.dueDate).toBe('2027-03-31');
  });
});

it('D-242 a deadline on the last day of a month stays on the last day when renewed', () => {
  expect(D.renewedDeadline('2026-06-30', 'quarterly')).toBe('2026-09-30');
  expect(D.renewedDeadline('2026-09-30', 'quarterly')).toBe('2026-12-31');
  expect(D.renewedDeadline('2026-12-30', 'quarterly')).toBe('2027-03-30');
  const ctx = makeCtx('2026-09-28T08:00:00.000Z');
  const o = D.createObjective(ctx, { title: 'Courir', deadline: '2026-09-30' } as D.ObjectiveCreate);
  D.updateObjective(ctx, o.id, { recurrence: 'quarterly' } as D.ObjectivePatch);
  D.updateObjective(ctx, o.id, { status: 'achieved' });
  const next = ctx.db.select().from(schema.objective).where(eq(schema.objective.previousId, o.id)).get()!;
  expect(next).toMatchObject({ deadline: '2026-12-31', quarter: '2026-Q4' });
});

describe('D-243 trash of the photos', () => {
  const withPhoto = async () => {
    const ctx = souvenirCtx('2026-11-17T10:00:00.000Z');
    const { id } = await D.createCapture(
      ctx,
      { photos: [{ takenAt: '2026-11-15T12:00' }] } as never,
      [{ buf: await jpeg() }] as never,
    );
    const photo = D.getSouvenir(ctx, id).photos[0];
    const file = D.photoFile(ctx.photosDir!, photo.id, 'full');
    const trashed = join(ctx.photosDir!, D.PHOTO_TRASH, `${photo.id}-full.webp`);
    return { ctx, id, photo, file, trashed };
  };
  it('a start without the database keeps the photos, and the right database takes them back', async () => {
    const { ctx, file, trashed } = await withPhoto();
    const old = new Date('2026-11-16T10:00:00.000Z');
    for (const s of ['full', 'medium', 'thumb'] as const) utimesSync(file.replace('full', s), old, old);
    const empty = { ...makeCtx('2026-11-17T10:00:00.000Z'), photosDir: ctx.photosDir };
    expect(D.sweepPhotoFiles(empty)).toEqual({ trashed: 3, restored: 0, erased: 0 });
    expect([existsSync(file), existsSync(trashed)]).toEqual([false, true]);
    ctx.setNow('2026-12-10T10:00:00.000Z');
    expect(D.sweepPhotoFiles(ctx)).toEqual({ trashed: 0, restored: 3, erased: 0 });
    expect([existsSync(file), existsSync(trashed)]).toEqual([true, false]);
  });
  it('a deleted photo waits 30 days, then is erased', async () => {
    const { ctx, photo, file, trashed } = await withPhoto();
    D.deletePhoto(ctx, photo.id);
    expect([existsSync(file), existsSync(trashed)]).toEqual([false, true]);
    ctx.setNow('2026-12-17T09:00:00.000Z');
    expect(D.sweepPhotoFiles(ctx).erased).toBe(0);
    ctx.setNow('2026-12-17T11:00:00.000Z');
    expect(D.sweepPhotoFiles(ctx).erased).toBe(3);
    expect(existsSync(trashed)).toBe(false);
  });
});

it('D-244 an export of an earlier month takes the current month as soon as it is imported', () => {
  const ctx = makeCtx('2026-11-20T08:00:00.000Z');
  const now = mk(ctx, 'Novembre');
  const next = mk(ctx, 'Décembre');
  D.setProjectMonth(ctx, now.id, '2026-11');
  D.setProjectMonth(ctx, next.id, '2026-12');
  const file = JSON.parse(JSON.stringify(D.exportData(ctx)));
  ctx.setNow('2026-12-10T08:00:00.000Z');
  D.runDueJobs(ctx);
  D.importData(ctx, file);
  expect(D.getProject(ctx, now.id)).toMatchObject({ status: 'ready', monthFlag: null });
  expect(D.getProject(ctx, next.id)).toMatchObject({ status: 'active', monthFlag: '2026-12' });
});

describe('D-245 a cap written by hand before Monday', () => {
  const monday = async (change: boolean) => {
    const ctx = makeCtx('2026-11-06T08:00:00.000Z');
    const [p, other] = [mk(ctx, 'Garage', {}, 2), mk(ctx, 'Jardin', {}, 1)];
    for (const x of [p, other]) D.setProjectMonth(ctx, x.id, '2026-11');
    ctx.setNow('2026-11-09T07:00:00.000Z');
    D.runDueJobs(ctx);
    D.setWeekItems(
      ctx,
      '2026-W46',
      [p.tasks[0], p.tasks[1], other.tasks[0]].map((t) => ({ taskId: t.id, kind: 'week' as const })),
    );
    D.setWeekFocus(ctx, '2026-W46', ['Finir le mur', 'Tailler la haie']);
    if (change) {
      const top = D.getWeekFocusBoard(ctx, '2026-W46').entries;
      D.pinWeekFocus(ctx, '2026-W46', top[1].projectId, true);
    }
    await D.runWeekFocusJob(ctx, {}, null);
    return D.getWeekFocus(ctx, '2026-W46')!;
  };
  it('is kept while the focus is the same, written again once it changed', async () => {
    expect(await monday(false)).toMatchObject({ source: 'me' });
    expect((await monday(false)).items.map((i) => i.text)).toEqual(['Finir le mur', 'Tailler la haie']);
    expect((await monday(true)).source).toBe('plain');
  });
});

it('D-246 the hours of an objective closed during the week still count for « Cap tenu »', () => {
  const ctx = makeCtx('2026-11-10T08:00:00.000Z');
  const o = D.createObjective(ctx, { title: 'Maison', deadline: '2026-12-31' } as D.ObjectiveCreate);
  const p = mk(ctx, 'Garage', { objectiveId: o.id }, 2);
  D.completeTask(ctx, p.tasks[0].id);
  ctx.setNow('2026-11-12T08:00:00.000Z');
  D.updateObjective(ctx, o.id, { status: 'achieved' });
  expect(D.buildWeekPayload(ctx, '2026-W46').focus).toBe('Cap tenu');
  // Work done after the closing is no longer for that objective.
  ctx.setNow('2026-11-17T08:00:00.000Z');
  D.completeTask(ctx, p.tasks[1].id);
  expect(D.buildWeekPayload(ctx, '2026-W47').focus).toBe('Dispersé');
});

it('D-247 a task planned last week and done this week, before the Monday close, is on Ma semaine', () => {
  const ctx = makeCtx('2026-11-06T08:00:00.000Z');
  const t = D.createTask(ctx, { title: 'Appeler', durationMin: 15 } as D.TaskCreate);
  D.setTaskInCurrentWeek(ctx, t.id, true);
  ctx.setNow('2026-11-09T05:00:00.000Z'); // Monday 06:00, before the plan
  D.completeTask(ctx, t.id);
  const ex = D.getExecution(ctx, '2026-W46');
  expect(ex.tasks).toMatchObject([{ title: 'Appeler', done: true, unplanned: false }]);
  expect(ex.drift).toMatchObject({ plannedCount: 0, unplannedCount: 0 });
  expect(D.getExecution(ctx, '2026-W45').tasks).toEqual([]);
});

it('D-248 the tasks of a finished or abandoned project are not « Évitement »', () => {
  const ctx = makeCtx('2026-11-10T08:00:00.000Z');
  const [a, b, c] = ['Ouvert', 'Abandonné', 'Terminé'].map((title) => mk(ctx, title));
  const inbox = D.createTask(ctx, { title: 'Inbox', durationMin: 15 } as D.TaskCreate);
  ctx.db.update(schema.task).set({ postponeCount: 3 }).run();
  D.updateProject(ctx, b.id, { status: 'abandoned' });
  D.completeProject(ctx, c.id);
  const titles = D.buildWeekPayload(ctx, '2026-W46').avoidance.tasks.map((t) => t.title);
  expect(titles.sort()).toEqual([inbox.title, a.tasks[0].title].sort());
});

describe('D-249 undoing the end of a recurring project', () => {
  const finished = () => {
    const ctx = makeCtx('2026-11-10T08:00:00.000Z');
    const p = mk(ctx, 'Comptes', { recurrence: 'monthly' });
    D.setProjectMonth(ctx, p.id, '2026-11');
    const next = D.completeProject(ctx, p.id).nextOccurrenceId!;
    return { ctx, p, next, undo: () => D.undoChange(ctx, lineOf(ctx, p.id, 'complete').id) };
  };
  it('removes the untouched next occurrence, and finishing again creates it again', () => {
    const { ctx, p, next, undo } = finished();
    undo();
    expect(() => D.getProject(ctx, next)).toThrow();
    expect(D.getProject(ctx, p.id)).toMatchObject({ status: 'active', monthFlag: '2026-11' });
    expect(D.completeProject(ctx, p.id).nextOccurrenceId).toBeTruthy();
  });
  it.each([
    ['its title', (ctx: Ctx, id: string) => D.updateProject(ctx, id, { title: 'Comptes bis' })],
    [
      'one of its tasks',
      (ctx: Ctx, id: string) =>
        D.updateTask(ctx, D.listTasks(ctx, { projectId: id })[0].id, { durationMin: 30 }),
    ],
    [
      'a task deleted',
      (ctx: Ctx, id: string) => D.deleteTask(ctx, D.listTasks(ctx, { projectId: id })[0].id),
    ],
    [
      'a task chosen for the week',
      (ctx: Ctx, id: string) => D.setTaskInCurrentWeek(ctx, D.listTasks(ctx, { projectId: id })[0].id, true),
    ],
  ])('keeps it once touched: %s', (_what, touch) => {
    const { ctx, next, undo } = finished();
    touch(ctx, next);
    undo();
    expect(D.getProject(ctx, next).id).toBe(next);
  });
});

it('D-250 the vacation days give no time to the month', () => {
  const ctx = makeCtx('2026-11-02T08:00:00.000Z');
  D.patchSettings(ctx, { 'budget.weekly_min': 700 });
  const full = D.capacityBetween(ctx, '2026-11-09', '2026-11-15').capacityMin;
  D.patchSettings(ctx, { 'notify.vacations': [{ from: '2026-11-14', to: '2026-11-20' }] });
  const { capacityMin, weeks } = D.capacityBetween(ctx, '2026-11-09', '2026-11-15');
  expect([full, capacityMin]).toEqual([700, 500]);
  expect(weeks[0]).toMatchObject({ days: 7, daysOff: 2 });
});

describe('D-251 « Semaine prochaine »', () => {
  it('moves the task, counts one postponement, and the Monday close does not count another', () => {
    const ctx = makeCtx('2026-11-11T08:00:00.000Z');
    const t = D.createTask(ctx, { title: 'Appeler', durationMin: 15 } as D.TaskCreate);
    D.setTaskInCurrentWeek(ctx, t.id, true);
    expect(D.postponeTaskToNextWeek(ctx, t.id)).toMatchObject({
      postponeCount: 1,
      plannedWeek: '2026-W47',
      inPlan: false,
    });
    expect(D.getExecution(ctx, '2026-W46').tasks).toEqual([]);
    ctx.setNow('2026-11-16T07:00:00.000Z');
    D.runDueJobs(ctx);
    expect(D.getExecution(ctx, '2026-W47').tasks.map((x) => x.title)).toEqual(['Appeler']);
    expect(D.getTask(ctx, t.id).postponeCount).toBe(1);
  });
  it('refuses a task that is not to do in « Semaine » this week', () => {
    const ctx = makeCtx('2026-11-11T08:00:00.000Z');
    const t = D.createTask(ctx, { title: 'Appeler', durationMin: 15 } as D.TaskCreate);
    expect(() => D.postponeTaskToNextWeek(ctx, t.id)).toThrow(/semaine en cours/);
    D.setTaskInCurrentWeek(ctx, t.id, true, 'bonus');
    expect(() => D.postponeTaskToNextWeek(ctx, t.id)).toThrow(/semaine en cours/);
  });
});

describe('D-252 a stopped worker is told, once per stop', () => {
  afterEach(() => vi.unstubAllGlobals());
  const start = new Date('2026-11-11T08:00:00.000Z');
  const notices = (ctx: Ctx) => D.listNotifications(ctx).items.map((n) => n.title);
  it('nothing while it runs, one notice after 15 minutes of silence, another at the next stop', async () => {
    const ctx = makeCtx(start.toISOString());
    const at = async (iso: string) => {
      ctx.setNow(`2026-11-11T${iso}:00.000Z`);
      return D.checkWorker(ctx, {}, start);
    };
    D.workerHeartbeat(ctx);
    expect(await at('08:14')).toBe('ok');
    expect(await at('08:16')).toBe('told');
    expect(await at('09:30')).toBe('known');
    expect(notices(ctx)).toEqual(['⚠️ Tâches planifiées arrêtées']);
    expect(D.listNotifications(ctx).items[0].html).toContain('à 09:00'); // Paris time
    D.workerHeartbeat(ctx);
    expect(await at('09:31')).toBe('ok');
    expect(await at('09:50')).toBe('told');
    expect(notices(ctx)).toHaveLength(2);
  });
  it('leaves the worker 15 minutes to come back with the API; nothing where it never ran', async () => {
    const ctx = makeCtx('2026-11-10T08:00:00.000Z');
    ctx.setNow('2026-11-11T08:20:00.000Z');
    expect(await D.checkWorker(ctx, {}, start)).toBe('ok'); // development, demo: no worker at all
    ctx.setNow('2026-11-10T08:00:00.000Z');
    D.workerHeartbeat(ctx);
    ctx.setNow('2026-11-11T08:10:00.000Z');
    expect(await D.checkWorker(ctx, {}, start)).toBe('ok');
    ctx.setNow('2026-11-11T08:20:00.000Z');
    expect(await D.checkWorker(ctx, {}, start)).toBe('told');
  });
  it('is sent on Telegram even when the notices are unchecked and during the holidays', async () => {
    const ctx = makeCtx('2026-11-11T07:50:00.000Z');
    D.workerHeartbeat(ctx);
    ctx.setNow('2026-11-11T08:20:00.000Z');
    const off = { app: false, telegram: false };
    D.patchSettings(ctx, {
      'notify.telegram_chat_id': '42',
      'notify.channels': { daily: off, week: off, month: off, quarter: off },
      'notify.vacations': [{ from: '2026-11-01', to: '2026-11-30' }],
    });
    const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true, result: {} }));
    vi.stubGlobal('fetch', send);
    await D.checkWorker(ctx, { MEMENTO_TELEGRAM_BOT_TOKEN: 'fake' }, start);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
