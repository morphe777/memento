// D-213: « Focus » of the week and of the month — ranking, pins, number of focus, cap out of date. Fictional data.

import { schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import {
  capOutdated,
  createObjective,
  createProject,
  createTask,
  getMonthFocusBoard,
  getWeekFocusBoard,
  nextPins,
  pinMonthFocus,
  pinWeekFocus,
  promoteProject,
  rankFocus,
  refreshMonthFocus,
  refreshWeekFocus,
  setFocusCounts,
  setMonthFocus,
  setWeekFocus,
  setWeekItems,
} from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

const W = '2026-W44';
const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

describe('D-213 focus rule', () => {
  it('without pins: the first N of the order are the focus', () => {
    const r = rankFocus(list, [], 2);
    expect(r.map((x) => [x.item.id, x.focus, x.out])).toEqual([
      ['a', true, false],
      ['b', true, false],
      ['c', false, false],
      ['d', false, false],
    ]);
  });

  it('a pin goes first, the others move back one, the last of the focus goes out (« sorti du focus »)', () => {
    const r = rankFocus(list, ['d'], 2);
    expect(r.map((x) => [x.item.id, x.rank, x.focus, x.pinned, x.out])).toEqual([
      ['d', 1, true, true, false],
      ['a', 2, true, false, false],
      ['b', 3, false, false, true],
      ['c', 4, false, false, false],
    ]);
  });

  it('several pins: in pin order, never more than N; an unknown pin is ignored', () => {
    const r = rankFocus(list, ['zz', 'c', 'd', 'b'], 2);
    expect(r.filter((x) => x.focus).map((x) => x.item.id)).toEqual(['c', 'd']);
    expect(r.find((x) => x.item.id === 'b')?.pinned).toBe(false);
  });

  it('pinning: as many as N, one more is refused; unpin; pins no longer listed are dropped', () => {
    const known = ['a', 'b', 'c'];
    expect(nextPins([], 'a', true, 2, known)).toEqual(['a']);
    expect(nextPins(['a'], 'b', true, 2, known)).toEqual(['a', 'b']);
    expect(() => nextPins(['a', 'b'], 'c', true, 2, known)).toThrow(/Déjà 2 épinglés/);
    expect(nextPins(['a', 'b'], 'a', false, 2, known)).toEqual(['b']);
    expect(nextPins(['gone', 'a'], 'b', true, 2, known)).toEqual(['a', 'b']);
    expect(() => nextPins([], 'x', true, 2, known)).toThrow(/liste du focus/);
  });

  it('the cap is out of date once the focus changes (ids or order)', () => {
    expect(capOutdated(['a', 'b'], ['a', 'b'])).toBe(false);
    expect(capOutdated(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(capOutdated(['a', 'b'], ['a', 'c'])).toBe(true);
    expect(capOutdated(undefined, [])).toBe(false);
  });
});

/** Salle de bain 3 h, Compta 1 h 30, Jardin 30 min (+ a 2 h experience), Inbox 1 h: all in the plan of W44. */
function week() {
  const ctx = makeCtx('2026-10-26T08:00:00.000Z');
  const { group } = lookups(ctx);
  const project = (title: string, minutes: number[], exp = false) => {
    const p = createProject(ctx, { title, groupIds: [group('Travaux').id], successCriterion: 'Fait' });
    const tasks = minutes.map((m, i) =>
      createTask(ctx, {
        projectId: p.id,
        title: `${title} ${i + 1}`,
        durationMin: m as 60,
        isFree: true,
        isExperience: exp && i === minutes.length - 1,
      }),
    );
    promoteProject(ctx, p.id);
    return { p, tasks };
  };
  const bath = project('Salle de bain', [120, 60]);
  const books = project('Compta', [60, 30]);
  const garden = project('Jardin', [30, 120], true);
  const inbox = createTask(ctx, { title: 'Ranger le garage', durationMin: 60 });
  setWeekItems(ctx, W, [
    ...[...bath.tasks, ...books.tasks, ...garden.tasks].map((t) => ({ taskId: t.id, kind: 'week' as const })),
    { taskId: inbox.id, kind: 'week' },
  ]);
  return { ctx, bath: bath.p, books: books.p, garden: garden.p };
}

describe('D-213 Focus de la semaine', () => {
  it('projects by planned time, experiences aside, Inbox apart and never a focus; total and shares', () => {
    const { ctx } = week();
    const b = getWeekFocusBoard(ctx, W);
    expect(b.count).toBe(2);
    expect(b.totalMin).toBe(180 + 90 + 30 + 60);
    expect(b.experienceMin).toBe(120);
    expect(b.entries.map((e) => [e.title, e.plannedMin, e.pct, e.focus])).toEqual([
      ['Salle de bain', 180, 50, true],
      ['Compta', 90, 25, true],
      ['Jardin', 30, 8, false],
    ]);
    expect(b.inbox).toMatchObject({ plannedMin: 60, pct: 17, taskCount: 1 });
    expect(b.toWrite).toBe(true);
  });

  it('a pinned project becomes n°1, the cap goes out of date, and is up to date once rewritten', async () => {
    const { ctx, garden, books } = week();
    await refreshWeekFocus(ctx, W, null);
    expect(getWeekFocusBoard(ctx, W).cap?.outdated).toBe(false);
    const b = pinWeekFocus(ctx, W, garden.id, true);
    expect(b.entries.map((e) => [e.title, e.focus, e.pinned, e.out])).toEqual([
      ['Jardin', true, true, false],
      ['Salle de bain', true, false, false],
      ['Compta', false, false, true],
    ]);
    expect(b.cap?.outdated).toBe(true);
    const r = await refreshWeekFocus(ctx, W, null);
    expect(r.focus.items.map((i) => i.text)).toEqual(['Jardin', 'Salle de bain']);
    expect(getWeekFocusBoard(ctx, W).cap?.outdated).toBe(false);
    expect(() => pinWeekFocus(ctx, W, books.id, true)).not.toThrow();
    expect(() => pinWeekFocus(ctx, W, garden.id, true)).not.toThrow(); // already pinned: kept
  });

  it('D-219 the number of focus (1 to 20), one line of cap per focus; written by hand, lines go by rank', async () => {
    const { ctx } = week();
    setFocusCounts(ctx, { week: 3 });
    const r = await refreshWeekFocus(ctx, W, null);
    expect(r.focus.items).toHaveLength(3);
    setWeekFocus(ctx, W, ['Poser le **carrelage**', 'Boucler la compta', 'Tailler', 'Trop']);
    const b = getWeekFocusBoard(ctx, W);
    expect(b.entries.map((e) => e.capLine)).toEqual([
      'Poser le **carrelage**',
      'Boucler la compta',
      'Tailler',
    ]);
    // D-219: the number is set in Configuration, 1 to 20 (no limit at 3).
    expect(setFocusCounts(ctx, { week: 5 }).week).toBe(5);
    expect(() => setFocusCounts(ctx, { week: 0 })).toThrow();
    expect(() => setFocusCounts(ctx, { week: 21 })).toThrow();
  });

  it('a pin falls at the end of the week: the next week starts without', () => {
    const { ctx, garden } = week();
    pinWeekFocus(ctx, W, garden.id, true);
    expect(getWeekFocusBoard(ctx, '2026-W45').entries).toEqual([]);
  });
});

describe('D-213 Focus du mois', () => {
  function month() {
    const ctx = makeCtx('2026-11-10T08:00:00.000Z');
    const a = createObjective(ctx, { title: 'Alpha', deadline: '2026-12-31', criticality: 3 });
    const b = createObjective(ctx, { title: 'Bravo', deadline: '2026-12-31', criticality: 2 });
    const c = createObjective(ctx, { title: 'Charlie', deadline: '2026-12-31', criticality: 1 });
    return { ctx, a, b, c };
  }

  it('the objectives in the urgency order of the month page; the first N are the focus', () => {
    const { ctx } = month();
    const b = getMonthFocusBoard(ctx, '2026-11');
    expect(b.entries.map((e) => e.title)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(b.entries.map((e) => e.isFocus)).toEqual([true, true, false]);
  });

  it('pin, number of focus, cap of the month with its lines', async () => {
    const { ctx, c } = month();
    const b = pinMonthFocus(ctx, '2026-11', c.id, true);
    expect(b.entries.map((e) => [e.title, e.isFocus, e.out])).toEqual([
      ['Charlie', true, false],
      ['Alpha', true, false],
      ['Bravo', false, true],
    ]);
    const r = await refreshMonthFocus(ctx, '2026-11', null);
    expect(r.cap.items.map((i) => i.text)).toEqual(['Charlie', 'Alpha']);
    setFocusCounts(ctx, { month: 1 });
    expect(getMonthFocusBoard(ctx, '2026-11').cap?.outdated).toBe(true);
    setMonthFocus(ctx, '2026-11', ['Signer le **devis**']);
    expect(getMonthFocusBoard(ctx, '2026-11').entries[0]?.capLine).toBe('Signer le **devis**');
    expect(getMonthFocusBoard(ctx, '2026-12').entries.every((e) => !e.pinned)).toBe(true);
  });
});

describe('D-213 a cap written before the focus', () => {
  it('is rewritten once when the AI or the plain titles wrote it, kept when written by hand', () => {
    const { ctx } = week();
    setWeekFocus(ctx, W, ['À la main']);
    const plan = ctx.db.select().from(schema.weekPlan).all()[0]!;
    const legacy = (source: 'me' | 'plain') =>
      ctx.db
        .update(schema.weekPlan)
        .set({ focus: { items: [], source, at: plan.focus!.at } })
        .run();
    legacy('me');
    expect(getWeekFocusBoard(ctx, W).cap?.outdated).toBe(false);
    legacy('plain');
    expect(getWeekFocusBoard(ctx, W).cap?.outdated).toBe(true);
  });
});
