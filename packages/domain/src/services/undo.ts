// D-197: « Annuler » a line of the journal (F-25). The values before the change come back through the normal
// functions (same rules, same journal: the undo writes its own lines, stamped `undo_of`). Only the latest change of
// an element can be undone (an older one would erase the newer ones); a creation is undone by deleting it; a
// deletion cannot be undone (the nightly backup is the safety net). An applied plan draft is undone as a whole.
import { and, eq, getTableColumns, gt, inArray, isNull, ne, schema, sql } from '@memento/db';
import { type Ctx, ctxNow, ctxNowIso, tx } from '../context.ts';
import { DomainError, NotFoundError } from '../errors.ts';
import {
  domainPatch,
  groupPatch,
  metaObjectivePatch,
  objectivePatch,
  projectPatch,
  taskPatch,
} from '../schemas.ts';
import { monthOf, parisDate } from '../time.ts';
import { deleteMetaObjective, deleteObjective, deleteProject, deleteTask } from './deletion.ts';
import { setProjectDependencies } from './dependencies.ts';
import {
  extendProject,
  getProject,
  promoteProject,
  setProjectGroups,
  setProjectMonth,
  updateProject,
} from './projects.ts';
import {
  deleteGroup,
  deleteResource,
  updateDomain,
  updateGroup,
  updateMetaObjective,
  updateObjective,
} from './referential.ts';
import { localOf } from './souvenirs.ts';
import { completeTask, getTaskRow, moveTask, uncompleteTask, updateTask } from './tasks.ts';

const { auditLog, task } = schema;
type Line = typeof auditLog.$inferSelect;
/** Journal lines with their write order (rowid: several lines may share the same instant). */
type Seq = Line & { seq: number };
const withSeq = { ...getTableColumns(auditLog), seq: sql<number>`${auditLog}.rowid` };
const later = (o: Seq, l: Seq) => o.seq > l.seq;
type Diff = Record<string, [unknown, unknown]>;

/** Journal elements that can be undone, and the fields of their usual update. */
const PATCH_FIELDS: Record<string, string[]> = {
  project: Object.keys(projectPatch.shape).filter((k) => k !== 'status'),
  task: Object.keys(taskPatch.shape).filter((k) => k !== 'status' && k !== 'doneAt'),
  objective: Object.keys(objectivePatch.shape),
  meta_objective: Object.keys(metaObjectivePatch.shape),
  group: Object.keys(groupPatch.shape),
  domain: Object.keys(domainPatch.shape),
};
const DELETE: Record<string, (ctx: Ctx, id: string) => unknown> = {
  project: deleteProject,
  task: deleteTask,
  objective: deleteObjective,
  meta_objective: deleteMetaObjective,
  group: deleteGroup,
  resource: deleteResource,
};
/** Project fields set by their own function (never by the generic update). */
const PROJECT_SPECIAL = ['status', 'monthFlag', 'dependsOn', 'groupIds', 'extendNextMonth', 'monthBonus'];

const before = (diff: Diff) => Object.fromEntries(Object.entries(diff).map(([k, v]) => [k, v[0]]));

/**
 * D-249: undoing the end of a recurring project also removes the occurrence it created, unless something was done on
 * it since: a journal line on it or on one of its tasks or resources, a task chosen by hand for a week, a project
 * waiting for it.
 */
function dropUntouchedRenewal(ctx: Ctx, line: Seq) {
  const next = ctx.db.select().from(schema.project).where(eq(schema.project.previousId, line.entityId)).get();
  if (!next) return;
  const tasks = ctx.db.select({ id: task.id }).from(task).where(eq(task.projectId, next.id)).all();
  const ids = new Set([next.id, ...tasks.map((t) => t.id)]);
  const touched = ctx.db
    .select(withSeq)
    .from(auditLog)
    .where(gt(sql`${auditLog}.rowid`, line.seq))
    .all()
    .some(
      (l) =>
        ids.has(l.entityId) ||
        Object.entries((l.diff ?? {}) as Diff).some(
          ([k, v]) => ['projectId', 'ownerId'].includes(k) && v.some((x) => ids.has(String(x))),
        ),
    );
  const { weekPlanItem, projectDependency } = schema;
  const chosen =
    tasks.length > 0 &&
    ctx.db
      .select({ id: weekPlanItem.id })
      .from(weekPlanItem)
      .where(
        and(
          inArray(
            weekPlanItem.taskId,
            tasks.map((t) => t.id),
          ),
          ne(weekPlanItem.source, 'engine'),
        ),
      )
      .get();
  const awaited = ctx.db
    .select()
    .from(projectDependency)
    .where(eq(projectDependency.dependsOnProjectId, next.id))
    .get();
  if (!touched && !chosen && !awaited) deleteProject(ctx, next.id);
}

/** What undoing this line does, or null when it cannot be undone. */
function inverse(line: Seq): ((ctx: Ctx) => void) | null {
  const type = line.entityType;
  const id = line.entityId;
  if (line.action === 'delete') return null;
  if (line.action === 'create') {
    const del = DELETE[type];
    return del ? (ctx) => void del(ctx, id) : null;
  }
  const old = before((line.diff ?? {}) as Diff);
  const fields = PATCH_FIELDS[type];
  if (!fields) return null;
  const patch = Object.fromEntries(Object.entries(old).filter(([k]) => fields.includes(k)));
  if (type === 'project') {
    const special = Object.keys(old).filter((k) => PROJECT_SPECIAL.includes(k));
    if (!special.length && !Object.keys(patch).length) return null;
    return (ctx) => {
      if (line.action === 'complete') dropUntouchedRenewal(ctx, line); // D-249
      // A status change leaves the month (updateProject): the month it had is read first.
      const now = getProject(ctx, id);
      const was = ('monthFlag' in old ? old.monthFlag : now.monthFlag) as string | null;
      // D-42, M-07: its month is over, the project comes back « prêt », without a month.
      const month = was && was >= monthOf(parisDate(ctxNow(ctx))) ? was : null;
      const bonus = !!month && !!('monthBonus' in old ? old.monthBonus : now.monthBonus); // D-208
      if ('status' in old) {
        // « actif » = « prêt » + the current month: the month below makes it active again.
        const to = old.status === 'active' ? 'ready' : String(old.status);
        // From « abandonné », the way back goes through the idea (D-42), then « Promouvoir ».
        if (['abandoned', 'idea'].includes(now.status) && to !== 'idea' && to !== 'abandoned') {
          if (now.status === 'abandoned') updateProject(ctx, id, { status: 'idea' });
          promoteProject(ctx, id);
        }
        if (getProject(ctx, id).status !== to) updateProject(ctx, id, { status: to as never });
      }
      if (Object.keys(patch).length) updateProject(ctx, id, patch);
      if ('groupIds' in old) setProjectGroups(ctx, id, old.groupIds as string[]);
      const then = getProject(ctx, id);
      if (
        ('monthFlag' in old || 'monthBonus' in old || old.status === 'active') &&
        (then.monthFlag !== month || then.monthBonus !== bonus)
      )
        setProjectMonth(ctx, id, month, bonus);
      // Back in its objective, a project gets a default link (DM-101): its own links are put back as they were.
      if ('dependsOn' in old || 'objectiveId' in old)
        setProjectDependencies(ctx, id, (old.dependsOn as string[] | undefined) ?? now.dependsOn);
      // All or nothing: a link that would now make a loop refuses the whole undo (DM-105). Deleted projects aside.
      for (const d of (old.dependents as string[] | undefined) ?? [])
        if (ctx.db.select().from(schema.project).where(eq(schema.project.id, d)).get())
          setProjectDependencies(ctx, d, [...getProject(ctx, d).dependsOn, id]);
      if ('extendNextMonth' in old) extendProject(ctx, id, !!old.extendNextMonth && !!month);
    };
  }
  if (type === 'task') {
    const status = old.status as string | undefined;
    const redated = !status && typeof old.doneAt === 'string'; // D-152
    if (!status && !redated && !('projectId' in old) && !Object.keys(patch).length) return null;
    return (ctx) => {
      const now = getTaskRow(ctx, id).status;
      if (status && status !== now) {
        if (now === 'done') uncompleteTask(ctx, id);
        if (status === 'done') {
          if (now === 'cancelled') updateTask(ctx, id, { status: 'todo' });
          completeTask(ctx, id, {
            doneAt: typeof old.doneAt === 'string' ? localOf(new Date(old.doneAt)) : undefined,
          });
        } else if (status !== 'todo' || now === 'cancelled') updateTask(ctx, id, { status: status as never });
      }
      if ('projectId' in old) moveTask(ctx, id, old.projectId as string | null);
      if (Object.keys(patch).length) updateTask(ctx, id, patch);
      if (typeof old.doneAt === 'string' && getTaskRow(ctx, id).status === 'done') {
        // D-153: the time goes through the usual functions (trace of the week); then the exact instant and the
        // « Fait hors plan » mark (D-202) come back as they were.
        if (status !== 'done') updateTask(ctx, id, { doneAt: localOf(new Date(old.doneAt)) });
        ctx.db
          .update(task)
          .set({ doneAt: old.doneAt, ...(old.loggedDone === true && { loggedDone: true }) })
          .where(eq(task.id, id))
          .run();
      }
    };
  }
  if (!Object.keys(patch).length) return null;
  const update = {
    objective: updateObjective,
    meta_objective: updateMetaObjective,
    group: updateGroup,
    domain: updateDomain,
  }[type] as (ctx: Ctx, id: string, patch: Record<string, unknown>) => unknown;
  return (ctx) => void update(ctx, id, patch);
}

/**
 * Lines that keep `line` from being undone: a later change of the same element that can itself be undone and is
 * still standing (not undone, not written by an undo). Lines of the same batch do not count.
 */
function newer(ctx: Ctx, lines: Seq[]): Seq[] {
  const ids = new Set(lines.map((l) => l.id));
  const entities = [...new Set(lines.map((l) => l.entityId))];
  const all = ctx.db.select(withSeq).from(auditLog).where(inArray(auditLog.entityId, entities)).all();
  return all.filter(
    (o) =>
      !ids.has(o.id) &&
      !o.undoneAt &&
      !o.undoOf &&
      inverse(o) &&
      lines.some((l) => l.entityId === o.entityId && later(o, l)),
  );
}

const linesOf = (ctx: Ctx, line: Seq): Seq[] =>
  line.batchId
    ? ctx.db.select(withSeq).from(auditLog).where(eq(auditLog.batchId, line.batchId)).all()
    : [line];

/** D-197: can this journal line be undone now (latest standing change of an undoable kind)? */
export { withSeq as journalColumns };
export function undoableIds(ctx: Ctx, lines: Seq[]): Set<string> {
  const out = new Set<string>();
  const candidates = lines.filter((l) => !l.undoneAt && !l.undoOf && inverse(l));
  if (!candidates.length) return out;
  const entities = [...new Set(candidates.map((l) => l.entityId))];
  const all = ctx.db.select(withSeq).from(auditLog).where(inArray(auditLog.entityId, entities)).all();
  const standing = all.filter((o) => !o.undoneAt && !o.undoOf && inverse(o));
  for (const l of candidates) {
    const blocked = standing.some(
      (o) =>
        o.entityId === l.entityId && (l.batchId ? o.batchId !== l.batchId : o.id !== l.id) && later(o, l),
    );
    if (!blocked) out.add(l.id);
  }
  return out;
}

export function undoChange(ctx: Ctx, id: string) {
  return tx(ctx, () => {
    const line = ctx.db.select(withSeq).from(auditLog).where(eq(auditLog.id, id)).get();
    if (!line) throw new NotFoundError('audit_log', id);
    if (line.undoneAt) throw new DomainError('UNDO_DONE', 'Ce changement a déjà été annulé.');
    const lines = linesOf(ctx, line)
      .filter((l) => !l.undoneAt)
      .sort((a, b) => b.seq - a.seq);
    const steps = lines.map((l) => ({ l, run: inverse(l) }));
    if (!line.batchId && !steps[0].run)
      throw new DomainError(
        'UNDO_NOT_POSSIBLE',
        'Ce changement ne peut pas être annulé (une suppression, un ordre…).',
      );
    if (line.undoOf)
      throw new DomainError('UNDO_NOT_POSSIBLE', 'Une annulation ne s’annule pas : refais le changement.');
    if (newer(ctx, lines).length)
      throw new DomainError(
        'UNDO_NOT_LATEST',
        'Modifié depuis : annule d’abord le changement le plus récent de cet élément.',
      );
    const uctx: Ctx = { ...ctx, batchId: undefined, undoOf: line.id };
    for (const s of steps) s.run?.(uctx);
    ctx.db
      .update(auditLog)
      .set({ undoneAt: ctxNowIso(ctx), reviewedAt: ctxNowIso(ctx) })
      .where(
        and(
          inArray(
            auditLog.id,
            lines.map((l) => l.id),
          ),
          isNull(auditLog.undoneAt),
        ),
      )
      .run();
    return { undone: lines.length };
  });
}
