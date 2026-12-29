// D-109 (user request 02/11/2026): duplicate a project or an objective to reuse its structure. A copy starts
// fresh: every task to do, no month, no dates, no recurrence, no time spent; an idea stays an idea, any other
// status gives a « prêt » copy. An objective copy brings its projects (not the abandoned ones) and the order of
// its path.
import { and, asc, eq, inArray, schema } from '@memento/db';
import { type Ctx, tx } from '../context.ts';
import { quarterEnd, quarterOf } from '../time.ts';
import { setProjectDependencies } from './dependencies.ts';
import { createProject, getProject, getProjectRow, promoteProject } from './projects.ts';
import { createObjective, getObjective, refreshObjectiveProgress } from './referential.ts';
import { addTaskDependency, createTask, getTask, getTaskRow, listTasks, reorderTasks } from './tasks.ts';

const { project, projectGroup, projectDependency, task, taskDependency } = schema;

export const copyTitle = (title: string) => `${title} (copie)`.slice(0, 200);

export function duplicateProject(
  ctx: Ctx,
  id: string,
  opts: { title?: string; objectiveId?: string | null; dependsOn?: string[] } = {},
) {
  return tx(ctx, () => {
    const p = getProjectRow(ctx, id);
    const groupIds = ctx.db
      .select({ g: projectGroup.groupId })
      .from(projectGroup)
      .where(eq(projectGroup.projectId, id))
      .all()
      .map((r) => r.g);
    const objectiveId = opts.objectiveId === undefined ? p.objectiveId : opts.objectiveId;
    const copy = createProject(ctx, {
      title: opts.title?.trim() || copyTitle(p.title),
      description: p.description,
      groupIds,
      primaryDomainId: p.primaryDomainId,
      objectiveId,
      isFree: p.isFree,
      sequenceMode: p.sequenceMode,
      successCriterion: p.successCriterion,
      importance: p.importance,
      motive: p.motive,
      // Same objective: at the end of its path (DM-101); another objective: the caller rebuilds the path.
      dependsOn: opts.dependsOn,
    });
    const tasks = ctx.db
      .select()
      .from(task)
      // D-202: a « Fait hors plan » trace is not a task of the model.
      .where(and(eq(task.projectId, id), inArray(task.status, ['todo', 'done']), eq(task.loggedDone, false)))
      .orderBy(asc(task.position))
      .all();
    const ids = new Map<string, string>();
    for (const t of tasks)
      ids.set(
        t.id,
        createTask(ctx, {
          projectId: copy.id,
          title: t.title,
          description: t.description,
          durationMin: t.durationMin,
          isExperience: t.isExperience,
          isFree: t.isFree,
        }).id,
      );
    // Explicit task links (RB-06) between copied tasks follow.
    const links = tasks.length
      ? ctx.db
          .select()
          .from(taskDependency)
          .where(inArray(taskDependency.taskId, [...ids.keys()]))
          .all()
      : [];
    for (const l of links) {
      const from = ids.get(l.taskId);
      const to = ids.get(l.dependsOnTaskId);
      if (from && to) addTaskDependency(ctx, from, to);
    }
    if (p.status !== 'idea') promoteProject(ctx, copy.id);
    return getProject(ctx, copy.id);
  });
}

/**
 * D-174 (user request 21/11/2026): duplicate a task like a project (D-109): same project (or Inbox and domain),
 * same title + « (copie) », description, duration, flags; it starts fresh: to do, no date, no recurrence, no week,
 * no time spent, no links. It goes right under the original.
 */
export function duplicateTask(ctx: Ctx, id: string) {
  return tx(ctx, () => {
    const t = getTaskRow(ctx, id);
    const copy = createTask(ctx, {
      projectId: t.projectId,
      domainId: t.domainId,
      title: copyTitle(t.title),
      description: t.description,
      durationMin: t.durationMin,
      isExperience: t.isExperience,
      isFree: t.isFree,
    });
    const ids = listTasks(ctx, { projectId: t.projectId ?? 'inbox' })
      .map((x) => x.id)
      .filter((x) => x !== copy.id);
    ids.splice(ids.indexOf(id) + 1, 0, copy.id);
    reorderTasks(ctx, t.projectId, ids);
    return getTask(ctx, copy.id);
  });
}

export function duplicateObjective(
  ctx: Ctx,
  id: string,
  opts: { title?: string; withProjects?: boolean } = {},
) {
  return tx(ctx, () => {
    const o = getObjective(ctx, id);
    const numeric = /^\s*\d+([.,]\d+)?\s*$/.test(o.smartTarget);
    const copy = createObjective(ctx, {
      title: opts.title?.trim() || copyTitle(o.title),
      description: o.description,
      metaObjectiveId: o.metaObjectiveId,
      smartIndicator: o.smartIndicator,
      smartTarget: o.smartTarget,
      smartCurrent: numeric ? '0' : '', // like a new occurrence (DM-108): starts at 0 / target
      criticality: o.criticality,
      // Entered before RB-05 refused it, a deadline earlier than the quarter goes to its end (D-48).
      deadline: quarterOf(o.deadline) < o.quarter ? quarterEnd(o.quarter) : o.deadline,
      quarter: o.quarter,
      motive: o.motive,
    });
    if (opts.withProjects !== false) {
      const sources = ctx.db
        .select()
        .from(project)
        .where(eq(project.objectiveId, id))
        .orderBy(asc(project.positionInObjective))
        .all()
        .filter((p) => p.status !== 'abandoned');
      const ids = new Map<string, string>();
      for (const p of sources)
        ids.set(
          p.id,
          duplicateProject(ctx, p.id, { title: p.title, objectiveId: copy.id, dependsOn: [] }).id,
        );
      // The path (DM-101) is rebuilt between the copies; links to projects outside the objective are not kept.
      const edges = sources.length
        ? ctx.db
            .select()
            .from(projectDependency)
            .where(inArray(projectDependency.projectId, [...ids.keys()]))
            .all()
        : [];
      for (const [from, to] of ids) {
        const wanted = edges
          .filter((e) => e.projectId === from && ids.has(e.dependsOnProjectId))
          .map((e) => ids.get(e.dependsOnProjectId)!);
        if (wanted.length) setProjectDependencies(ctx, to, wanted);
      }
      refreshObjectiveProgress(ctx, copy.id);
    }
    return getObjective(ctx, copy.id);
  });
}
