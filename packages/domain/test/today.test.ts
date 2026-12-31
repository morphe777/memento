// D-220 (user request 28/12/2026): « Aujourd'hui » on Ma semaine — tasks of the week chosen by hand for the day (☀),
// back to their place the next day (Paris time). No effect on the plan, the budget nor the focus. Fictional data.
import { describe, expect, it } from 'vitest';
import {
  completeTask,
  createTask,
  duplicateTask,
  getExecution,
  getTask,
  setTaskToday,
  setWeekItems,
  updateTask,
} from '../src/index.ts';
import { makeCtx } from './helpers.ts';

const W = '2026-W44';

function week() {
  const ctx = makeCtx('2026-10-26T08:00:00.000Z'); // Monday W44
  const [a, b, bonus, out] = ['Colis', 'Banque', 'Vélo', 'Garage'].map((title) =>
    createTask(ctx, { title, durationMin: 30 }),
  );
  setWeekItems(ctx, W, [
    { taskId: a!.id, kind: 'week' },
    { taskId: b!.id, kind: 'week' },
    { taskId: bonus!.id, kind: 'bonus' },
  ]);
  const today = (w = W) =>
    getExecution(ctx, w)
      .tasks.filter((t) => t.today)
      .map((t) => t.title);
  return { ctx, a: a!, b: b!, bonus: bonus!, out: out!, today };
}

describe('D-220: tasks of the day', () => {
  it('chosen and taken back by hand; plan, budget and focus do not move', () => {
    const { ctx, a, today } = week();
    const { tasks: _t, ...before } = getExecution(ctx, W);
    expect(today()).toEqual([]);
    setTaskToday(ctx, a.id, true);
    expect(today()).toEqual(['Colis']);
    const { tasks: _u, ...after } = getExecution(ctx, W);
    expect(after).toEqual(before);
    setTaskToday(ctx, a.id, false);
    expect(today()).toEqual([]);
  });

  it('back to its place at midnight in Paris (not UTC), not counted as postponed', () => {
    const { ctx, a, today } = week();
    setTaskToday(ctx, a.id, true);
    ctx.setNow('2026-10-26T22:59:00.000Z'); // 23:59 in Paris
    expect(today()).toEqual(['Colis']);
    ctx.setNow('2026-10-26T23:01:00.000Z'); // 00:01 in Paris, still Monday in UTC
    expect(today()).toEqual([]);
    expect(getTask(ctx, a.id).postponeCount).toBe(0);
  });

  it('a task done today stays among the tasks of the day', () => {
    const { ctx, a, today } = week();
    setTaskToday(ctx, a.id, true);
    completeTask(ctx, a.id);
    expect(today()).toEqual(['Colis']);
  });

  it('only a task to do of « Semaine » this week: not a bonus, not one out of the plan, not a done one', () => {
    const { ctx, b, bonus, out } = week();
    completeTask(ctx, b.id);
    for (const id of [bonus.id, out.id, b.id])
      expect(() => setTaskToday(ctx, id, true)).toThrow(/tâche à faire de la semaine en cours/);
    expect(setTaskToday(ctx, out.id, false).todayOn).toBeNull(); // taking back is always possible
  });

  it('shown in the current week only; a copy is not of the day', () => {
    const { ctx, a, today } = week();
    setWeekItems(ctx, '2026-W45', [{ taskId: a.id, kind: 'week' }]);
    setTaskToday(ctx, a.id, true);
    expect(today('2026-W45')).toEqual([]);
    expect(duplicateTask(ctx, a.id).todayOn).toBeNull();
  });
  it("D-259: a task that gets today's deadline is chosen for today", () => {
    const { ctx, today } = week();
    const day = '2026-10-26';
    const created = createTask(ctx, { title: 'Garagiste', dueDate: day });
    expect(created.todayOn).toBe(day);
    expect(today()).toEqual(['Garagiste']);
    // The deadline of another day plans the week only; changed to today, the task joins the section.
    const later = createTask(ctx, { title: 'Compteur', dueDate: '2026-10-27' });
    expect(later.todayOn).toBeNull();
    expect(updateTask(ctx, later.id, { dueDate: day }).todayOn).toBe(day);
    // Taken out by hand, it stays out: another change does not put it back.
    setTaskToday(ctx, later.id, false);
    expect(updateTask(ctx, later.id, { title: 'Compteur d’eau' }).todayOn).toBeNull();
  });
});
