// D-228 (user request 28/12/2026): several lines pasted in a task field = as many tasks. Fictional data.
import { describe, expect, it } from 'vitest';
import {
  createProject,
  createTasksFromLines,
  type DomainError,
  getSettings,
  listTasks,
  splitTaskLines,
} from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as DomainError).code;
  }
  return null;
};

describe('D-228: one line = one task', () => {
  it('empty lines are skipped, list marks are removed, the rest is untouched', () => {
    expect(
      splitTaskLines(
        '- Vis\r\n\n* Colle\n• Peinture\n1. Percer\n2) Poncer\n- [ ] Vernir\n[x] Ranger\n  -  \n3 pommes',
      ),
    ).toEqual(['Vis', 'Colle', 'Peinture', 'Percer', 'Poncer', 'Vernir', 'Ranger', '3 pommes']);
  });

  it('Inbox: each line is read like a typed task (D-115); the values of the form fill what is not written', () => {
    const ctx = makeCtx('2026-10-26T08:00:00.000Z'); // Monday W44
    const home = lookups(ctx).domain('Maison').id;
    const out = createTasksFromLines(ctx, {
      text: 'Colis demain 5 min\nBanque\nVélo #santé',
      durationMin: 30,
      domainId: home,
    });
    expect(out.map((t) => [t.title, t.dueDate, t.durationMin, t.domainId])).toEqual([
      ['Colis', '2026-10-27', 5, home],
      ['Banque', null, 30, home],
      ['Vélo', null, 30, lookups(ctx).domain('Santé').id],
    ]);
  });

  it('a project: in order, after the existing tasks', () => {
    const ctx = makeCtx();
    const p = createProject(ctx, {
      title: 'Garage',
      groupIds: [lookups(ctx).group('Travaux').id],
      tasks: [{ title: 'Vider', durationMin: 60 }],
    });
    createTasksFromLines(ctx, { text: '1. Percer\n2. Poncer', projectId: p.id, durationMin: 60 });
    expect(listTasks(ctx, { projectId: p.id }).map((t) => t.title)).toEqual(['Vider', 'Percer', 'Poncer']);
  });

  it('all or nothing: nothing to create, more than 100 lines, a title too long', () => {
    const ctx = makeCtx();
    const n = () => listTasks(ctx, {}).length;
    const before = n();
    expect(code(() => createTasksFromLines(ctx, { text: ' \n - ' }))).toBe('INVALID_TASK_LINES');
    expect(code(() => createTasksFromLines(ctx, { text: 'x\n'.repeat(101) }))).toBe('INVALID_TASK_LINES');
    expect(code(() => createTasksFromLines(ctx, { text: `Colis\n${'x'.repeat(201)}` }))).toBe(
      'INVALID_TASK_LINES',
    );
    expect(n()).toBe(before);
  });
});

it('D-231: the unused setting of the purge of ideas is gone', () => {
  expect(Object.keys(getSettings(makeCtx())).filter((k) => k.startsWith('ideas.'))).toEqual([]);
});
