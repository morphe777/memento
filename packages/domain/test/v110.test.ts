// v1.10: the notes vault (D-204 to D-206), Bonus tasks planned (D-207), project in bonus (D-208), domain deletion
// (D-209), one action on several tasks (D-210).
import { schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import { cleanShortName, cleanVaultPath, isOpenableLink } from '../src/rules/vault.ts';
import { setTaskInCurrentWeek } from '../src/services/board.ts';
import { bulkTasks } from '../src/services/bulk.ts';
import { duplicateProject } from '../src/services/duplicate.ts';
import { getMonthPlanningPage } from '../src/services/month.ts';
import { getExecution, getPlanningPage, proposeWeek, setWeekItems } from '../src/services/planning.ts';
import {
  completeProject,
  createProject,
  getProject,
  promoteProject,
  rollMonth,
  setProjectGroups,
  setProjectMonth,
  updateProject,
} from '../src/services/projects.ts';
import {
  createDomain,
  createGroup,
  createMetaObjective,
  createResource,
  deleteDomain,
  getMetaObjective,
  listDomains,
  listDomainsWithCounts,
  listGroups,
  listResources,
  updateGroup,
} from '../src/services/referential.ts';
import { createTask, getTask, listTasks } from '../src/services/tasks.ts';
import { undoChange } from '../src/services/undo.ts';
import { patchSettings } from '../src/settings.ts';
import { lookups, makeCtx } from './helpers.ts';

const MONDAY = '2026-11-09T08:00:00.000Z'; // W46, Paris
const W = '2026-W46';
type C = ReturnType<typeof makeCtx>;

function project(ctx: C, title: string, over: Record<string, unknown> = {}, n = 3) {
  const p = createProject(ctx, {
    title,
    groupIds: [lookups(ctx).group('Sport').id],
    successCriterion: 'Fait',
    ...over,
  });
  const tasks = Array.from({ length: n }, (_, i) =>
    createTask(ctx, { projectId: p.id, title: `${title} ${i + 1}`, durationMin: 60 }),
  );
  promoteProject(ctx, p.id);
  return { id: p.id, tasks };
}
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};
const links = (ctx: C, id: string) => listResources(ctx, 'project', [id]).map((r) => r.url);
const kinds = (ctx: C) =>
  Object.fromEntries(getPlanningPage(ctx, W).items.map((i) => [getTask(ctx, i.taskId).title, i.kind]));

describe('D-204 short name', () => {
  it('a folder name: trimmed, empty = none, forbidden characters refused', () => {
    expect(cleanShortName('  Serre du jardin ')).toBe('Serre du jardin');
    expect(cleanShortName('  ')).toBeNull();
    for (const c of [':', '/', '\\', '?', '*', '"', '<', '>', '|'])
      expect(code(() => cleanShortName(`a${c}b`))).toBe('INVALID_SHORT_NAME');
    expect(code(() => cleanShortName('..'))).toBe('INVALID_SHORT_NAME');
  });

  it('once per primary domain, whatever the case and the status; free in another domain', () => {
    const ctx = makeCtx(MONDAY);
    const a = project(ctx, 'A', { shortName: 'Serre' });
    completeProject(ctx, a.id);
    expect(code(() => project(ctx, 'B', { shortName: 'serre' }))).toBe('SHORT_NAME_TAKEN');
    const other = listGroups(ctx).find((g) => g.domainId !== lookups(ctx).group('Sport').domainId)!;
    const c = project(ctx, 'C', { shortName: 'Serre', groupIds: [other.id] });
    expect(getProject(ctx, c.id).shortName).toBe('Serre');
    // Moved to the domain where it is taken: refused, nothing changes.
    expect(code(() => setProjectGroups(ctx, c.id, [lookups(ctx).group('Sport').id]))).toBe(
      'SHORT_NAME_TAKEN',
    );
    expect(code(() => updateGroup(ctx, other.id, { domainId: lookups(ctx).group('Sport').domainId }))).toBe(
      'SHORT_NAME_TAKEN',
    );
    expect(getProject(ctx, c.id).groupIds).toEqual([other.id]);
    updateProject(ctx, c.id, { shortName: null });
    expect(getProject(ctx, c.id).shortName).toBeNull();
  });
});

describe('D-205 vault page', () => {
  it('a path from the root of the vault, ending in .md', () => {
    expect(cleanVaultPath('1. Projets/Maison/Serre/Serre.md')).toBe('1. Projets/Maison/Serre/Serre.md');
    expect(cleanVaultPath('')).toBeNull();
    for (const bad of ['/Serre.md', 'Serre', '../Serre.md', 'a//b.md', 'C:\\Serre.md', 'a?.md'])
      expect(code(() => cleanVaultPath(bad))).toBe('INVALID_VAULT_PATH');
  });

  it('makes the obsidian:// link when there is none, and keeps it on the path', () => {
    const ctx = makeCtx(MONDAY);
    patchSettings(ctx, { 'vault.name': 'Mes notes' });
    const p = project(ctx, 'Serre', { vaultPath: 'Maison/Serre & co/Serre.md' });
    expect(links(ctx, p.id)).toEqual([
      'obsidian://open?vault=Mes%20notes&file=Maison%2FSerre%20%26%20co%2FSerre',
    ]);
    updateProject(ctx, p.id, { vaultPath: 'Maison/Serre/Serre.md' });
    expect(links(ctx, p.id)).toEqual(['obsidian://open?vault=Mes%20notes&file=Maison%2FSerre%2FSerre']);
    updateProject(ctx, p.id, { title: 'Serre 2' });
    expect(links(ctx, p.id)).toHaveLength(1);
    updateProject(ctx, p.id, { vaultPath: null });
    expect(links(ctx, p.id)).toEqual([]);
  });

  it('never touches a link added by hand, and makes none without a vault name', () => {
    const ctx = makeCtx(MONDAY);
    const p = project(ctx, 'Serre', { vaultPath: 'a/b.md' });
    expect(links(ctx, p.id)).toEqual([]);
    patchSettings(ctx, { 'vault.name': 'Notes' });
    const url = 'obsidian://open?vault=Autre&file=x';
    createResource(ctx, { ownerType: 'project', ownerId: p.id, label: 'x', url });
    updateProject(ctx, p.id, { vaultPath: 'a/c.md' });
    expect(links(ctx, p.id)).toEqual([url]);
  });

  it('a recurring project renewed keeps short name, page and link; a copy does not', () => {
    const ctx = makeCtx(MONDAY);
    patchSettings(ctx, { 'vault.name': 'Notes' });
    const p = project(ctx, 'Compta', {
      shortName: 'Compta',
      vaultPath: 'Admin/Compta/Compta.md',
      recurrence: 'monthly',
    });
    setProjectMonth(ctx, p.id, '2026-11');
    const next = getProject(ctx, completeProject(ctx, p.id).nextOccurrenceId!);
    expect([next.shortName, next.vaultPath]).toEqual(['Compta', 'Admin/Compta/Compta.md']);
    expect(links(ctx, next.id)).toEqual(links(ctx, p.id));
    // Shared inside the series: each occurrence can still be edited, another project cannot take it.
    updateProject(ctx, next.id, { shortName: 'Compta' });
    expect(code(() => project(ctx, 'X', { shortName: 'Compta' }))).toBe('SHORT_NAME_TAKEN');
    const copy = duplicateProject(ctx, p.id);
    expect([copy.shortName, copy.vaultPath]).toEqual([null, null]);
  });
});

describe('D-206 links', () => {
  it('any scheme a system or a browser opens, never one that runs code', () => {
    for (const ok of [
      'https://a.test',
      'http://a.test',
      'obsidian://open?vault=x',
      'smb://nas.test/x',
      'sftp://h/x',
      'mailto:a@b.test',
    ])
      expect(isOpenableLink(ok)).toBe(true);
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      'JavaScript:x',
      'truc://x',
      '/home/x',
      'C:\\x',
      'note',
    ])
      expect(isOpenableLink(bad)).toBe(false);
    const ctx = makeCtx(MONDAY);
    const p = project(ctx, 'P');
    const add = (url: string) =>
      createResource(ctx, { ownerType: 'project', ownerId: p.id, label: 'x', url });
    expect(code(() => add('javascript:alert(1)'))).toBe('UNKNOWN_LINK_SCHEME');
    add('smb://nas.test/plans');
    expect(listResources(ctx, 'project', [p.id])[0].openable).toBe(true);
  });
});

describe('D-207 a Bonus task goes to « Semaine »', () => {
  it('from the task: plannedBonus says it is only a bonus, « + Semaine » moves it', () => {
    const ctx = makeCtx(MONDAY);
    const { tasks } = project(ctx, 'P');
    setTaskInCurrentWeek(ctx, tasks[0].id, true, 'bonus');
    expect(getTask(ctx, tasks[0].id)).toMatchObject({ inPlan: true, plannedWeek: W, plannedBonus: true });
    setTaskInCurrentWeek(ctx, tasks[0].id, true);
    expect(getTask(ctx, tasks[0].id).plannedBonus).toBe(false);
    expect(kinds(ctx)).toEqual({ 'P 1': 'week' });
  });

  it('folded tasks of a project: free to choose in a parallel one, locked when they wait', () => {
    const ctx = makeCtx(MONDAY);
    const par = project(ctx, 'Par', { sequenceMode: 'parallel' });
    const seq = project(ctx, 'Seq');
    for (const p of [par, seq]) setProjectMonth(ctx, p.id, '2026-12'); // one task shown, the others folded
    const page = getPlanningPage(ctx, W);
    const card = (id: string) =>
      page.groups
        .flatMap((g) => g.cards)
        .concat(page.more)
        .find((c) => c.projectId === id)!;
    expect(card(par.id).hiddenTasks.map((t) => t.locked)).toEqual([false, false]);
    expect(card(seq.id).hiddenTasks.map((t) => t.locked)).toEqual([true, true]);
    setWeekItems(ctx, W, [{ taskId: par.tasks[2].id, kind: 'week' }]);
    expect(kinds(ctx)).toEqual({ 'Par 3': 'week' });
  });
});

describe('D-208 project in bonus for the month', () => {
  it('in the month, but no load, no alert, no delay; its tasks proposed first in « Bonus »', () => {
    const ctx = makeCtx(MONDAY);
    const main = project(ctx, 'Main', {}, 2);
    const extra = project(ctx, 'Extra', { importance: 'low' }, 2);
    setProjectMonth(ctx, main.id, '2026-11');
    const load = getMonthPlanningPage(ctx, '2026-11').budget.plannedMin;
    setProjectMonth(ctx, extra.id, '2026-11', true);
    expect(getProject(ctx, extra.id)).toMatchObject({ status: 'active', monthBonus: true });
    const month = getMonthPlanningPage(ctx, '2026-11');
    expect(month.budget.plannedMin).toBe(load);
    expect(month.chosen.find((p) => p.id === extra.id)?.bonus).toBe(true);
    expect(getExecution(ctx, W).monthProjects.map((p) => p.title)).toEqual(['Main']);
    patchSettings(ctx, { 'engine.bonus_count': 1 });
    const page = proposeWeek(ctx, W);
    expect(kinds(ctx)).toEqual({ 'Extra 1': 'bonus' });
    expect(page.groups.find((g) => g.key === 'bonus')?.cards.map((c) => [c.title, c.deltaMin])).toEqual([
      ['Extra', null],
    ]);
    const idle = page.alerts.find((a) => a.code === 'MONTH_PROJECT_IDLE');
    expect(idle?.items?.map((i) => i.title)).toEqual(['Main']);
  });

  it('back to a plain month project, out of the month, or at the month end without « non terminé »', () => {
    const ctx = makeCtx(MONDAY);
    const { id } = project(ctx, 'Extra');
    setProjectMonth(ctx, id, '2026-11', true);
    setProjectMonth(ctx, id, '2026-11');
    expect(getProject(ctx, id).monthBonus).toBe(false);
    setProjectMonth(ctx, id, '2026-11', true);
    updateProject(ctx, id, { status: 'paused' });
    expect(getProject(ctx, id).monthBonus).toBe(false);
    updateProject(ctx, id, { status: 'ready' });
    setProjectMonth(ctx, id, '2026-11', true);
    rollMonth(ctx, '2026-12');
    expect(getProject(ctx, id)).toMatchObject({
      status: 'ready',
      monthFlag: null,
      monthBonus: false,
      previousMonthFlag: null,
    });
  });

  it('D-197: undoing « en bonus » brings the plain month project back', () => {
    const ctx = makeCtx(MONDAY);
    const { id } = project(ctx, 'Extra');
    setProjectMonth(ctx, id, '2026-11');
    setProjectMonth(ctx, id, '2026-11', true);
    const line = ctx.db
      .select()
      .from(schema.auditLog)
      .all()
      .filter((l) => l.entityId === id && l.action === 'month')
      .at(-1)!;
    undoChange(ctx, line.id);
    expect(getProject(ctx, id)).toMatchObject({ status: 'active', monthFlag: '2026-11', monthBonus: false });
  });
});

describe('D-209 delete a domain', () => {
  it('refused with a project, even finished; counted in the list', () => {
    const ctx = makeCtx(MONDAY);
    const d = createDomain(ctx, { name: 'Essai', colorLight: '#111111', colorDark: '#EEEEEE' });
    const g = createGroup(ctx, { name: 'Essai groupe', domainId: d.id });
    const p = project(ctx, 'P', { groupIds: [g.id] });
    completeProject(ctx, p.id);
    expect(listDomainsWithCounts(ctx).find((x) => x.id === d.id)?.projectCount).toBe(1);
    expect(code(() => deleteDomain(ctx, d.id))).toBe('DOMAIN_IN_USE');
  });

  it('without project: its empty groups go, its tasks and meta-objectives stay without domain', () => {
    const ctx = makeCtx(MONDAY);
    const d = createDomain(ctx, { name: 'Essai', colorLight: '#111111', colorDark: '#EEEEEE' });
    createGroup(ctx, { name: 'Essai groupe', domainId: d.id });
    const t = createTask(ctx, { title: 'T', domainId: d.id });
    const m = createMetaObjective(ctx, { title: 'M', primaryDomainId: d.id });
    deleteDomain(ctx, d.id);
    expect(listDomains(ctx).some((x) => x.id === d.id)).toBe(false);
    expect(listGroups(ctx).some((x) => x.domainId === d.id)).toBe(false);
    expect(getTask(ctx, t.id).domainId).toBeNull();
    expect(getMetaObjective(ctx, m.id).primaryDomainId).toBeNull();
  });
});

describe('D-210 one action on several tasks', () => {
  it('plans a chain together, completes it and asks to finish the project', () => {
    const ctx = makeCtx(MONDAY);
    const { id, tasks } = project(ctx, 'P');
    const ids = tasks.map((t) => t.id).reverse();
    bulkTasks(ctx, { ids, action: { type: 'plan', kind: 'bonus' } });
    expect(kinds(ctx)).toEqual({ 'P 1': 'bonus', 'P 2': 'bonus', 'P 3': 'bonus' });
    bulkTasks(ctx, { ids, action: { type: 'plan', kind: 'week' } });
    expect(Object.values(kinds(ctx))).toEqual(['week', 'week', 'week']);
    expect(bulkTasks(ctx, { ids, action: { type: 'complete' } }).finishProject?.id).toBe(id);
  });

  it('deadline, duration, move (order kept), delete', () => {
    const ctx = makeCtx(MONDAY);
    const { id, tasks } = project(ctx, 'P');
    const to = project(ctx, 'Q', {}, 1);
    const ids = [tasks[2].id, tasks[0].id];
    bulkTasks(ctx, { ids, action: { type: 'dueDate', dueDate: '2026-12-01' } });
    bulkTasks(ctx, { ids, action: { type: 'duration', durationMin: 15 } });
    expect(ids.map((x) => getTask(ctx, x)).map((t) => [t.dueDate, t.durationMin])).toEqual([
      ['2026-12-01', 15],
      ['2026-12-01', 15],
    ]);
    bulkTasks(ctx, { ids, action: { type: 'move', projectId: to.id } });
    expect(listTasks(ctx, { projectId: to.id }).map((t) => t.title)).toEqual(['Q 1', 'P 1', 'P 3']);
    bulkTasks(ctx, { ids, action: { type: 'delete' } });
    expect(listTasks(ctx, { projectId: to.id })).toHaveLength(1);
    expect(listTasks(ctx, { projectId: id })).toHaveLength(1);
  });

  it('all or nothing: one task refused, none changes', () => {
    const ctx = makeCtx(MONDAY);
    const { tasks } = project(ctx, 'P');
    // The third waits for the second, which is not in the selection.
    expect(
      code(() => bulkTasks(ctx, { ids: [tasks[0].id, tasks[2].id], action: { type: 'plan', kind: 'week' } })),
    ).toBe('TASK_LOCKED');
    expect(kinds(ctx)).toEqual({});
    bulkTasks(ctx, { ids: [tasks[0].id], action: { type: 'complete' } });
    expect(
      code(() => bulkTasks(ctx, { ids: [tasks[0].id, tasks[1].id], action: { type: 'plan', kind: 'week' } })),
    ).toBe('TASK_NOT_TODO');
  });
});
