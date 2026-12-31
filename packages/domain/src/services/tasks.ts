import { and, asc, eq, gte, inArray, isNull, schema, sql } from '@memento/db';
// Tasks and Inbox. RB-03, RB-06, RB-07, RB-11, RB-15.
import { audit, type Ctx, ctxNow, ctxNowIso, newId, tx } from '../context.ts';
import { assertFound, DomainError } from '../errors.ts';
import { availableTaskIds } from '../rules/availability.ts';
import { assertNoCycle } from '../rules/graph.ts';
import { ageable, ageSince, inboxAge } from '../rules/inbox-age.ts';
import { allTasksDone } from '../rules/projects.ts';
import { anchoredRule, checkRecurrenceRule, nextOccurrence } from '../rules/recurrence.ts';
import { checkTaskDuration } from '../rules/tasks.ts';
import type { TaskCreate, TaskPatch } from '../schemas.ts';
import { getSettings } from '../settings.ts';
import { addDays, currentWeek, parisDate, parisInstant } from '../time.ts';
import { taskDependencies } from './dependencies.ts';
import { addTaskToWeek, planOnDeadline } from './planning.ts';
import { assertActiveInvariant, getProjectRow } from './projects.ts';
import { listDomains } from './referential.ts';
import { ensureSouvenir } from './souvenir-core.ts';
import { traceUnplanned, untraceUnplanned } from './unplanned.ts';

const { task, taskDependency, project, weekPlan, weekPlanItem, domain } = schema;
export type TaskRow = typeof task.$inferSelect;

export const getTaskRow = (ctx: Ctx, id: string): TaskRow =>
  assertFound(ctx.db.select().from(task).where(eq(task.id, id)).get(), 'task', id);

function nextPosition(ctx: Ctx, projectId: string | null) {
  return (
    ctx.db
      .select({ m: sql<number>`coalesce(max(${task.position}), 0)` })
      .from(task)
      .where(projectId ? eq(task.projectId, projectId) : isNull(task.projectId))
      .get()!.m + 1
  );
}

export function touchProject(ctx: Ctx, projectId: string | null) {
  if (projectId)
    ctx.db
      .update(project)
      .set({ lastTouchedAt: ctxNowIso(ctx) })
      .where(eq(project.id, projectId))
      .run();
}

function checkTaskFields(
  ctx: Ctx,
  f: { durationMin?: number | null; recurrenceRule?: string | null; domainId?: string | null },
  projectId: string | null,
) {
  checkTaskDuration(f.durationMin); // RB-03
  checkRecurrenceRule(f.recurrenceRule);
  if (f.recurrenceRule && projectId) {
    throw new DomainError('RECURRENCE_INBOX_ONLY', 'La récurrence est réservée aux tâches Inbox (DM-41).');
  }
  if (f.domainId)
    assertFound(ctx.db.select().from(domain).where(eq(domain.id, f.domainId)).get(), 'domain', f.domainId);
}

/**
 * D-151: for each task in a plan of the current week or a week ahead, the first such week (« Cette semaine »,
 * « Sem. du … » on every task list). A past week no longer counts.
 */
function plannedWeeks(ctx: Ctx): Map<string, { week: string; bonus: boolean }> {
  const rows = ctx.db
    .select({ taskId: weekPlanItem.taskId, week: weekPlan.isoWeek, kind: weekPlanItem.kind })
    .from(weekPlanItem)
    .innerJoin(weekPlan, eq(weekPlan.id, weekPlanItem.weekPlanId))
    .where(gte(weekPlan.isoWeek, currentWeek(ctxNow(ctx))))
    .orderBy(asc(weekPlan.isoWeek))
    .all();
  const out = new Map<string, { week: string; bonus: boolean }>();
  for (const r of rows)
    if (!out.has(r.taskId)) out.set(r.taskId, { week: r.week, bonus: r.kind === 'bonus' });
  return out;
}

/** Tasks with RB-06 availability (`locked` = waiting for a previous task or prerequisite). */
export function listTasks(
  ctx: Ctx,
  f: { projectId?: string | 'inbox'; status?: string; limit?: number; offset?: number } = {},
) {
  const statuses = f.status?.split(',').filter(Boolean) as TaskRow['status'][] | undefined;
  const rows = ctx.db
    .select()
    .from(task)
    .where(
      and(
        f.projectId === 'inbox'
          ? isNull(task.projectId)
          : f.projectId
            ? eq(task.projectId, f.projectId)
            : undefined,
        statuses?.length ? inArray(task.status, statuses) : undefined,
      ),
    )
    .orderBy(asc(task.position), asc(task.createdAt), asc(task.id))
    .limit(f.limit ?? -1) // SQLite: -1 = no limit
    .offset(f.offset ?? 0)
    .all();
  const deps = taskDependencies(ctx);
  const planned = plannedWeeks(ctx);
  const ageOf = taskAge(ctx);
  const week = currentWeek(ctxNow(ctx));
  // Tasks of the current week plan count as "chosen" for RB-06 display.
  const chosen = new Set([...planned].filter(([, p]) => p.week === week).map(([id]) => id));
  const projectIds = [...new Set(rows.map((r) => r.projectId).filter((x): x is string => !!x))];
  const projects = projectIds.length
    ? ctx.db.select().from(project).where(inArray(project.id, projectIds)).all()
    : [];
  const available = new Set<string>();
  for (const p of projects) {
    const all = ctx.db.select().from(task).where(eq(task.projectId, p.id)).all();
    for (const id of availableTaskIds(all, p.sequenceMode, chosen, deps)) available.add(id);
  }
  return rows.map((t) => ({
    ...t,
    inPlan: chosen.has(t.id),
    plannedWeek: planned.get(t.id)?.week ?? null, // D-151
    /** D-207: in that week as a « Bonus »: not really planned, it can still go to « Semaine ». */
    plannedBonus: planned.get(t.id)?.bonus ?? false,
    locked: t.status === 'todo' && !!t.projectId && !available.has(t.id),
    dependsOn: deps.filter((d) => d.taskId === t.id).map((d) => d.dependsOnTaskId),
    age: ageOf(t), // D-182
  }));
}

/** D-182: the age of each task (null when the rule does not concern it), thresholds from the settings. */
export function taskAge(ctx: Ctx) {
  const s = getSettings(ctx);
  const th = { staleDays: s['inbox.stale_days'], questionDays: s['inbox.question_days'] };
  const today = parisDate(ctxNow(ctx));
  return (t: TaskRow) => inboxAge({ ...t, recurring: !!t.recurrenceRule, since: ageSince(t) }, today, th);
}

/** D-182: « Garder » an Inbox task that waits too long: its age counts again from today. */
export function keepTask(ctx: Ctx, id: string) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, id);
    if (!ageable({ ...before, recurring: !!before.recurrenceRule }))
      throw new DomainError(
        'NOT_KEEPABLE',
        'Seule une tâche de l’Inbox à faire, sans échéance ni récurrence, peut être gardée.',
      );
    const at = ctxNowIso(ctx);
    ctx.db.update(task).set({ keptAt: at, updatedAt: at }).where(eq(task.id, id)).run();
    audit(ctx, 'task', id, 'keep', before, getTaskRow(ctx, id));
    return getTask(ctx, id);
  });
}

export const getTask = (ctx: Ctx, id: string) => {
  const row = getTaskRow(ctx, id);
  return listTasks(ctx, { projectId: row.projectId ?? 'inbox' }).find((t) => t.id === id)!;
};

/** D-152: a Paris wall-clock time « YYYY-MM-DDTHH:mm » as an instant; a task cannot be done ahead of now. */
export function doneInstant(ctx: Ctx, at: string): string {
  const instant = parisInstant(at.slice(0, 10), at.slice(11, 16));
  if (instant.getTime() > ctxNow(ctx).getTime())
    throw new DomainError('DONE_IN_FUTURE', 'Une tâche ne peut pas être faite dans l’avenir.');
  return instant.toISOString();
}

export function createTask(ctx: Ctx, input: TaskCreate) {
  return tx(ctx, () => {
    const projectId = input.projectId ?? null;
    if (projectId) getProjectRow(ctx, projectId);
    checkTaskFields(ctx, input, projectId);
    const id = newId();
    const { position, isoWeek, ...fields } = input;
    ctx.db
      .insert(task)
      .values({
        id,
        createdAt: ctxNowIso(ctx), // D-182: the age of an Inbox task counts from here (the ctx clock)
        updatedAt: ctxNowIso(ctx),
        createdBy: ctx.actor,
        ...fields,
        description: fields.description ?? '', // D-119: the template only guides the AI
        projectId,
        domainId: projectId ? null : (input.domainId ?? null),
        position: position ?? nextPosition(ctx, projectId),
      })
      .run();
    if (projectId) assertActiveInvariant(ctx, projectId);
    touchProject(ctx, projectId);
    const after = getTaskRow(ctx, id);
    audit(ctx, 'task', id, 'create', null, after);
    if (isoWeek) addTaskToWeek(ctx, isoWeek, id); // H-11: created and planned together, or not at all
    planOnDeadline(ctx, id); // D-186
    return getTask(ctx, id);
  });
}

/** Batch creation (MCP create_tasks: split a project in one call). */
export function createTasks(ctx: Ctx, projectId: string | null, items: Omit<TaskCreate, 'projectId'>[]) {
  return tx(ctx, () => items.map((t) => createTask(ctx, { ...t, projectId })));
}

export function updateTask(ctx: Ctx, id: string, patch: TaskPatch) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, id);
    checkTaskFields(ctx, patch, before.projectId);
    const { doneAt, ...fields } = patch;
    const set: Partial<typeof task.$inferInsert> = { ...fields, updatedAt: ctxNowIso(ctx) };
    if (before.projectId) set.domainId = null;
    if (doneAt !== undefined) {
      if (before.status !== 'done' || patch.status)
        throw new DomainError('TASK_NOT_DONE', 'Cette tâche n’est pas faite : coche-la d’abord.');
      set.doneAt = doneInstant(ctx, doneAt);
    }
    // Left through its status, a done task is reopened like an unchecked one (D-202, D-99).
    const reopened = before.status === 'done' && !!patch.status;
    if (reopened) Object.assign(set, { doneAt: null, loggedDone: false });
    ctx.db.update(task).set(set).where(eq(task.id, id)).run();
    if (reopened) untraceUnplanned(ctx, id);
    if (doneAt !== undefined) {
      // D-152: as if checked at that time: the « hors planification » trace follows the done week (D-99).
      untraceUnplanned(ctx, id);
      traceUnplanned(ctx, id, parisDate(new Date(set.doneAt!)));
    }
    if (before.projectId) assertActiveInvariant(ctx, before.projectId);
    touchProject(ctx, before.projectId);
    ensureSouvenir(ctx, id); // D-157: done and now flagged experience (or done through the status)
    audit(ctx, 'task', id, patch.status === 'cancelled' ? 'cancel' : 'update', before, getTaskRow(ctx, id));
    if (patch.dueDate && patch.dueDate !== before.dueDate) planOnDeadline(ctx, id); // D-186
    return getTask(ctx, id);
  });
}

/** Check a task (G-03: 1 click). RB-11: a recurring Inbox task spawns its next occurrence. */
export function completeTask(
  ctx: Ctx,
  id: string,
  opts: { actualMin?: number | null /** D-153: Paris time, now when absent. */; doneAt?: string } = {},
) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, id);
    if (before.status === 'done') return { task: getTask(ctx, id), next: null, finishProject: null };
    if (before.status === 'cancelled')
      throw new DomainError('TASK_CANCELLED', 'Tâche annulée : réactive-la d’abord.');
    ctx.db
      .update(task)
      .set({
        status: 'done',
        doneAt: opts.doneAt ? doneInstant(ctx, opts.doneAt) : ctxNowIso(ctx),
        updatedAt: ctxNowIso(ctx),
        ...(opts.actualMin !== undefined ? { actualMin: opts.actualMin } : {}), // D-61
      })
      .where(eq(task.id, id))
      .run();
    touchProject(ctx, before.projectId);
    audit(ctx, 'task', id, 'complete', before, getTaskRow(ctx, id));
    traceUnplanned(ctx, id, parisDate(new Date(getTaskRow(ctx, id).doneAt!))); // D-99
    ensureSouvenir(ctx, id); // D-157: a lived experience has its souvenir
    let next = null;
    if (!before.projectId && before.recurrenceRule) {
      const ref = before.dueDate ?? parisDate(new Date(getTaskRow(ctx, id).doneAt!));
      const recurrenceRule = anchoredRule(before.recurrenceRule, ref); // D-241
      const nextDue = nextOccurrence(recurrenceRule, ref);
      // M-02 (RB-11): checked, unchecked, checked again: the next occurrence already exists, it is reused.
      const existing = nextDue
        ? ctx.db
            .select()
            .from(task)
            .where(
              and(
                isNull(task.projectId),
                eq(task.status, 'todo'),
                eq(task.title, before.title),
                eq(task.recurrenceRule, recurrenceRule),
                eq(task.dueDate, nextDue),
              ),
            )
            .get()
        : undefined;
      if (existing) next = getTask(ctx, existing.id);
      else if (nextDue) {
        next = createTask(ctx, {
          title: before.title,
          description: before.description,
          durationMin: before.durationMin,
          isExperience: before.isExperience,
          isFree: before.isFree,
          dueDate: nextDue,
          recurrenceRule,
          domainId: before.domainId,
          projectId: null,
        });
      }
    }
    return { task: getTask(ctx, id), next, finishProject: finishProjectAsk(ctx, before.projectId) };
  });
}

/** D-187: the project whose last task was just checked, to ask « Terminer le projet ? » (never finished alone). */
function finishProjectAsk(ctx: Ctx, projectId: string | null) {
  if (!projectId) return null;
  const p = getProjectRow(ctx, projectId);
  if (!['ready', 'active', 'paused'].includes(p.status)) return null;
  const tasks = ctx.db.select({ status: task.status }).from(task).where(eq(task.projectId, projectId)).all();
  return allTasksDone(tasks) ? { id: p.id, title: p.title } : null;
}

/**
 * D-99: « Fait hors plan » from Ma semaine: creates a task already done (in a project or the Inbox), traced as
 * unplanned in the current week by completeTask.
 */
export function logDoneTask(ctx: Ctx, input: TaskCreate) {
  return tx(ctx, () => {
    const { actualMin, ...rest } = input;
    const created = createTask(ctx, rest);
    ctx.db.update(task).set({ loggedDone: true }).where(eq(task.id, created.id)).run(); // D-202
    return completeTask(ctx, created.id, { actualMin: actualMin ?? null }).task;
  });
}

export function uncompleteTask(ctx: Ctx, id: string) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, id);
    if (before.status !== 'done') return getTask(ctx, id);
    ctx.db
      .update(task)
      // D-202: reopened, a « Fait hors plan » trace becomes a task of its project.
      .set({ status: 'todo', doneAt: null, loggedDone: false, updatedAt: ctxNowIso(ctx) })
      .where(eq(task.id, id))
      .run();
    audit(ctx, 'task', id, 'uncomplete', before, getTaskRow(ctx, id));
    untraceUnplanned(ctx, id); // D-99
    return getTask(ctx, id);
  });
}

/** F-10 / DM-51: reordering changes the implicit prerequisites (RB-06). */
export function reorderTasks(ctx: Ctx, projectId: string | null, ids: string[]) {
  return tx(ctx, () => {
    ids.forEach((id, i) => {
      const t = getTaskRow(ctx, id);
      if (t.projectId !== projectId)
        throw new DomainError('NOT_IN_PROJECT', `« ${t.title} » n'est pas dans cette liste.`);
      if (t.position !== i + 1) {
        ctx.db
          .update(task)
          .set({ position: i + 1, updatedAt: ctxNowIso(ctx) })
          .where(eq(task.id, id))
          .run();
        audit(ctx, 'task', id, 'reorder', { position: t.position }, { position: i + 1 });
      }
    });
    touchProject(ctx, projectId);
    return listTasks(ctx, { projectId: projectId ?? 'inbox' });
  });
}

/** Move a task to another project or to the Inbox (null). */
export function moveTask(ctx: Ctx, id: string, projectId: string | null, position?: number) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, id);
    if (projectId) getProjectRow(ctx, projectId);
    if (projectId && before.recurrenceRule) {
      throw new DomainError('RECURRENCE_INBOX_ONLY', 'Une tâche récurrente reste dans l’Inbox.');
    }
    ctx.db
      .update(task)
      .set({
        projectId,
        domainId: projectId ? null : before.domainId,
        position: position ?? nextPosition(ctx, projectId),
        updatedAt: ctxNowIso(ctx),
      })
      .where(eq(task.id, id))
      .run();
    if (projectId) assertActiveInvariant(ctx, projectId);
    touchProject(ctx, before.projectId);
    touchProject(ctx, projectId);
    audit(ctx, 'task', id, 'move', before, getTaskRow(ctx, id));
    return getTask(ctx, id);
  });
}

export function addTaskDependency(ctx: Ctx, id: string, dependsOnId: string) {
  return tx(ctx, () => {
    getTaskRow(ctx, id);
    getTaskRow(ctx, dependsOnId);
    const edges = ctx.db
      .select()
      .from(taskDependency)
      .all()
      .map((e) => ({ from: e.taskId, to: e.dependsOnTaskId }));
    assertNoCycle(edges, id, dependsOnId); // RB-07
    ctx.db
      .insert(taskDependency)
      .values({ taskId: id, dependsOnTaskId: dependsOnId })
      .onConflictDoNothing()
      .run();
    audit(ctx, 'task', id, 'dependency_add', null, { dependsOnTaskId: dependsOnId });
    return getTask(ctx, id);
  });
}

export function removeTaskDependency(ctx: Ctx, id: string, dependsOnId: string) {
  return tx(ctx, () => {
    ctx.db
      .delete(taskDependency)
      .where(and(eq(taskDependency.taskId, id), eq(taskDependency.dependsOnTaskId, dependsOnId)))
      .run();
    audit(ctx, 'task', id, 'dependency_remove', { dependsOnTaskId: dependsOnId }, null);
    return getTask(ctx, id);
  });
}

/**
 * Inbox page (D-44): open tasks; recurring tasks whose deadline is more than N days away (« Plus tard »,
 * N = inbox.recurring_horizon_days); tasks done this month only.
 * « Plus tard » stays sorted by deadline.
 */
export function listInbox(ctx: Ctx) {
  const today = parisDate(ctxNow(ctx));
  const horizon = addDays(today, getSettings(ctx)['inbox.recurring_horizon_days']);
  // D-121: most important domain first, no domain last; inside a domain the manual order (position) stays.
  const ranks = new Map(listDomains(ctx).map((d) => [d.id, d.priorityRank]));
  const rank = (t: { domainId: string | null }) =>
    (t.domainId ? ranks.get(t.domainId) : undefined) ?? Number.MAX_SAFE_INTEGER;
  // D-178: the envies (experience tasks) live in Expériences, never in the Inbox.
  const all = listTasks(ctx, { projectId: 'inbox', status: 'todo,done' })
    .filter((t) => !t.isExperience)
    .sort((a, b) => rank(a) - rank(b));
  const later = (t: (typeof all)[number]) => !!t.recurrenceRule && !!t.dueDate && t.dueDate > horizon;
  const month = today.slice(0, 7);
  return {
    horizonDays: getSettings(ctx)['inbox.recurring_horizon_days'],
    open: all.filter((t) => t.status === 'todo' && !later(t)),
    later: all
      .filter((t) => t.status === 'todo' && later(t))
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')),
    doneThisMonth: all.filter(
      (t) => t.status === 'done' && !!t.doneAt && parisDate(new Date(t.doneAt)).slice(0, 7) === month,
    ),
  };
}
