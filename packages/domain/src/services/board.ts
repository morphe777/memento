// Task views « Tableau » and « Kanban » (decision D-33): open tasks of live projects and the Inbox,
// plus the tasks done since Monday, each with its column, project and colour domain.
import { eq, schema } from '@memento/db';
import { audit, type Ctx, ctxNow, ctxNowIso, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import { taskBucket } from '../rules/tasks.ts';
import { currentWeek, parisDate, shiftWeek, weekMonday } from '../time.ts';
import { getPlanRow, planItemsOf, planTasks, setWeekItems } from './planning.ts';
import { getProjectRow, serializeProjects } from './projects.ts';
import { getTask, getTaskRow, listTasks } from './tasks.ts';

const { task } = schema;

const LIVE = new Set(['ready', 'active', 'paused']);

export function listBoardTasks(ctx: Ctx, f: { projectId?: string } = {}) {
  const monday = weekMonday(currentWeek(ctxNow(ctx)));
  const tasks = listTasks(ctx, { projectId: f.projectId, status: 'todo,done' });
  const ids = [...new Set(tasks.map((t) => t.projectId).filter((x): x is string => !!x))];
  const projects = new Map(
    serializeProjects(
      ctx,
      ids.map((id) => getProjectRow(ctx, id)),
    ).map((p) => [p.id, p]),
  );
  return tasks
    .filter((t) => {
      const p = t.projectId ? projects.get(t.projectId) : null;
      if (t.status === 'done') return !!t.doneAt && parisDate(new Date(t.doneAt)) >= monday;
      return f.projectId ? true : !p || LIVE.has(p.status);
    })
    .map((t) => {
      const p = t.projectId ? projects.get(t.projectId) : null;
      return {
        ...t,
        bucket: taskBucket(t),
        projectTitle: p?.title ?? null,
        projectStatus: p?.status ?? null,
        colorDomainId: p ? (p.domainIds[0] ?? null) : t.domainId,
      };
    });
}

/** Add a task to the current week plan (« Semaine », or « Bonus »: D-207) or remove it; the plan rules apply. */
export function setTaskInCurrentWeek(
  ctx: Ctx,
  taskId: string,
  inWeek: boolean,
  kind: 'week' | 'bonus' = 'week',
) {
  getTask(ctx, taskId); // 404 if unknown
  const week = currentWeek(ctxNow(ctx));
  if (inWeek) planTasks(ctx, week, [taskId], kind);
  else {
    const plan = getPlanRow(ctx, week);
    const items = (plan ? planItemsOf(ctx, plan.id) : []).map((x) => ({ taskId: x.taskId, kind: x.kind }));
    setWeekItems(
      ctx,
      week,
      items.filter((x) => x.taskId !== taskId),
    );
  }
  return getTask(ctx, taskId);
}

/**
 * D-251 « Semaine prochaine »: a task to do of « Semaine » this week goes to « Semaine » of the next one, in one
 * step. Counted as a postponement, as if the Monday close had carried it over (RB-10): one rule.
 */
export function postponeTaskToNextWeek(ctx: Ctx, taskId: string) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, taskId); // 404 if unknown
    const week = currentWeek(ctxNow(ctx));
    const plan = getPlanRow(ctx, week);
    const inWeek = plan && planItemsOf(ctx, plan.id).some((x) => x.taskId === taskId && x.kind === 'week');
    if (!inWeek || before.status !== 'todo')
      throw new DomainError(
        'NOT_IN_WEEK',
        'Seule une tâche à faire de la semaine en cours peut passer à la semaine prochaine.',
      );
    setTaskInCurrentWeek(ctx, taskId, false);
    planTasks(ctx, shiftWeek(week, 1), [taskId], 'week');
    ctx.db
      .update(task)
      .set({ postponeCount: before.postponeCount + 1, todayOn: null, updatedAt: ctxNowIso(ctx) })
      .where(eq(task.id, taskId))
      .run();
    audit(ctx, 'task', taskId, 'postpone', before, getTaskRow(ctx, taskId));
    return getTask(ctx, taskId);
  });
}

/**
 * D-220: « Aujourd'hui » on Ma semaine. Only a task to do of « Semaine » this week. The day itself is kept: the next
 * day (Paris) the task is back to its place, with nothing to reset and nothing counted as postponed.
 */
export function setTaskToday(ctx: Ctx, taskId: string, today: boolean) {
  return tx(ctx, () => {
    const before = getTaskRow(ctx, taskId); // 404 if unknown
    const now = ctxNow(ctx);
    if (today) {
      const plan = getPlanRow(ctx, currentWeek(now));
      const inWeek = plan && planItemsOf(ctx, plan.id).some((x) => x.taskId === taskId && x.kind === 'week');
      if (!inWeek || before.status !== 'todo')
        throw new DomainError(
          'NOT_IN_WEEK',
          "Seule une tâche à faire de la semaine en cours peut être choisie pour aujourd'hui.",
        );
    }
    ctx.db
      .update(task)
      .set({ todayOn: today ? parisDate(now) : null, updatedAt: ctxNowIso(ctx) })
      .where(eq(task.id, taskId))
      .run();
    audit(ctx, 'task', taskId, today ? 'today' : 'untoday', before, getTaskRow(ctx, taskId));
    return getTask(ctx, taskId);
  });
}
