import { and, asc, desc, eq, inArray, schema, sql } from '@memento/db';
// Projects and ideas (DM-89: same object, status). RB-01, RB-02, RB-04, RB-07, RB-08, RB-12, RB-13, RB-16.
import { audit, type Ctx, ctxNow, ctxNowIso, newId, tx } from '../context.ts';
import { assertFound, DomainError } from '../errors.ts';
import { topoOrder, waitingOnIds } from '../rules/plan.ts';
import {
  allProjectsDone,
  assertCompletion,
  assertStatusTransition,
  dominantDomain,
  GAP_LABELS,
  type PromotionGap,
  promotionGaps,
  readiness,
  resolveProjectDomains,
  tooLongWarnings,
} from '../rules/projects.ts';
import { upcomingObjectiveOccurrences } from '../rules/recurrence.ts';
import { cleanShortName, cleanVaultPath, obsidianUrl } from '../rules/vault.ts';
import type { ProjectCreate, ProjectPatch } from '../schemas.ts';
import { getSettings } from '../settings.ts';
import { monthEnd, monthOf, parisDate, quarterOf, shiftQuarter } from '../time.ts';
import {
  allDependencies,
  defaultDependsOn,
  dependentsOf,
  releaseDependenciesOn,
  removeAllDependencies,
  rewriteChain,
  setProjectDependencies,
  stripObjectiveDependencies,
} from './dependencies.ts';
import { closeMissedRecurringProjects, renewProject } from './recurrence.ts';
import { createResource, deleteResource, listResources, refreshObjectiveProgress } from './referential.ts';
import { createTasks } from './tasks.ts';

const { project, projectGroup, group, domain, task, objective } = schema;

export type ProjectRow = typeof project.$inferSelect;

export function getProjectRow(ctx: Ctx, id: string): ProjectRow {
  return assertFound(ctx.db.select().from(project).where(eq(project.id, id)).get(), 'project', id);
}

function groupDomainsOf(ctx: Ctx, groupIds: string[]) {
  if (!groupIds.length) return [];
  const rows = ctx.db
    .select({ groupId: group.id, id: domain.id, priorityRank: domain.priorityRank })
    .from(group)
    .innerJoin(domain, eq(domain.id, group.domainId))
    .where(inArray(group.id, groupIds))
    .all();
  const missing = groupIds.filter((g) => !rows.some((r) => r.groupId === g));
  if (missing.length) throw new DomainError('GROUP_NOT_FOUND', 'Groupe inconnu.', missing);
  return rows;
}

const projectGroupIds = (ctx: Ctx, id: string) =>
  ctx.db
    .select({ g: projectGroup.groupId })
    .from(projectGroup)
    .where(eq(projectGroup.projectId, id))
    .all()
    .map((r) => r.g);

/** Serialized project: row + groups, domains (primary first), task stats. */
export function serializeProjects(ctx: Ctx, rows: ProjectRow[]) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const links = ctx.db
    .select({
      projectId: projectGroup.projectId,
      groupId: group.id,
      groupName: group.name,
      domainId: domain.id,
      rank: domain.priorityRank,
    })
    .from(projectGroup)
    .innerJoin(group, eq(group.id, projectGroup.groupId))
    .innerJoin(domain, eq(domain.id, group.domainId))
    .where(inArray(projectGroup.projectId, ids))
    .all();
  const stats = ctx.db
    .select({
      projectId: task.projectId,
      status: task.status,
      n: sql<number>`count(*)`,
      minutes: sql<number>`coalesce(sum(${task.durationMin}), 0)`,
      // M-03 (RB-09): the minutes that count in a budget, experiences aside.
      workMinutes: sql<number>`coalesce(sum(case when ${task.isExperience} then 0 else ${task.durationMin} end), 0)`,
      noDuration: sql<number>`sum(case when ${task.durationMin} is null then 1 else 0 end)`,
    })
    .from(task)
    .where(inArray(task.projectId, ids))
    .groupBy(task.projectId, task.status)
    .all();
  const objectives = ctx.db
    .select({ id: objective.id, title: objective.title })
    .from(objective)
    .where(
      inArray(
        objective.id,
        rows.map((r) => r.objectiveId).filter((x): x is string => !!x),
      ),
    )
    .all();
  // API-12 (DM-100, DM-106): prerequisites and the unfinished ones among them (informative, never blocking).
  const deps = allDependencies(ctx).filter((d) => ids.includes(d.projectId));
  const targetIds = [...new Set(deps.map((d) => d.dependsOnProjectId))];
  const targetStatus = new Map(
    targetIds.length
      ? ctx.db
          .select({ id: project.id, status: project.status })
          .from(project)
          .where(inArray(project.id, targetIds))
          .all()
          .map((t) => [t.id, t.status] as const)
      : [],
  );
  return rows.map((r) => {
    const mine = links.filter((l) => l.projectId === r.id);
    const waitingOn = waitingOnIds(r.id, deps, targetStatus);
    const domainRanks = new Map(mine.map((l) => [l.domainId, l.rank]));
    const others = [...domainRanks]
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id)
      .filter((id) => id !== r.primaryDomainId);
    const st = stats.filter((s) => s.projectId === r.id);
    const by = (s: string) => st.find((x) => x.status === s);
    return {
      ...r,
      groups: mine.map((l) => ({ id: l.groupId, name: l.groupName, domainId: l.domainId })),
      groupIds: mine.map((l) => l.groupId),
      domainIds: r.primaryDomainId ? [r.primaryDomainId, ...others] : others,
      objectiveTitle: objectives.find((o) => o.id === r.objectiveId)?.title ?? null,
      dependsOn: deps.filter((d) => d.projectId === r.id).map((d) => d.dependsOnProjectId),
      waitingOn,
      /** Kept for compatibility (API-12): true while waitingOn is not empty; it never blocks anything. */
      blocked: waitingOn.length > 0,
      taskStats: {
        todo: by('todo')?.n ?? 0,
        done: by('done')?.n ?? 0,
        totalMin: (by('todo')?.minutes ?? 0) + (by('done')?.minutes ?? 0),
        doneMin: by('done')?.minutes ?? 0,
        /** M-03 (RB-09): budget minutes still to do (experiences aside), for the month and quarter loads. */
        workLeftMin: by('todo')?.workMinutes ?? 0,
        withoutDuration: (by('todo')?.noDuration ?? 0) + (by('done')?.noDuration ?? 0),
      },
      /** D-195: warnings that never block (« à découper »). */
      warnings: tooLongWarnings(r),
      /** RB-02 gaps (D-42): a « prêt » project with gaps is flagged « à compléter ». */
      gaps: promotionGaps({
        successCriterion: r.successCriterion,
        startDate: r.startDate,
        dueDate: r.dueDate,
        groupCount: mine.length,
        tasks: [
          ...Array.from({ length: (by('todo')?.n ?? 0) + (by('done')?.n ?? 0) }, (_, i) => ({
            durationMin: i < (by('todo')?.noDuration ?? 0) + (by('done')?.noDuration ?? 0) ? null : 1,
            status: 'todo',
          })),
        ],
      }),
    };
  });
}

export const getProject = (ctx: Ctx, id: string) => serializeProjects(ctx, [getProjectRow(ctx, id)])[0];

export function listProjects(
  ctx: Ctx,
  f: { status?: string; groupId?: string; domainId?: string; month?: string; objectiveId?: string } = {},
) {
  const statuses = f.status?.split(',').filter(Boolean) as ProjectRow['status'][] | undefined;
  let rows = ctx.db
    .select()
    .from(project)
    .where(
      and(
        statuses?.length ? inArray(project.status, statuses) : undefined,
        f.month ? eq(project.monthFlag, f.month) : undefined,
        f.objectiveId ? eq(project.objectiveId, f.objectiveId) : undefined,
      ),
    )
    .orderBy(asc(project.title))
    .all();
  let out = serializeProjects(ctx, rows);
  if (f.groupId) out = out.filter((p) => p.groupIds.includes(f.groupId!));
  if (f.domainId) out = out.filter((p) => p.domainIds.includes(f.domainId!));
  rows = [];
  return out;
}

/** The occurrences of one recurring project (D-62): the project itself when it does not recur. */
function seriesIds(ctx: Ctx, id: string): Set<string> {
  const rows = ctx.db.select({ id: project.id, previousId: project.previousId }).from(project).all();
  const previous = new Map(rows.map((r) => [r.id, r.previousId]));
  const root = (x: string) => {
    const seen = new Set<string>();
    let at = x;
    while (!seen.has(at)) {
      seen.add(at);
      const p = previous.get(at);
      if (!p || !previous.has(p)) break;
      at = p;
    }
    return at;
  };
  const mine = root(id);
  return new Set(rows.filter((r) => root(r.id) === mine).map((r) => r.id));
}

/**
 * D-204: a short name is used once per primary domain, whatever the status (the folder of a finished project is still
 * there) and the case. The occurrences of a recurring project share theirs.
 */
function assertShortNameFree(ctx: Ctx, id: string) {
  const p = getProjectRow(ctx, id);
  if (!p.shortName) return;
  const key = p.shortName.toLowerCase();
  const others = ctx.db
    .select()
    .from(project)
    .all()
    .filter(
      (o) => o.id !== id && o.primaryDomainId === p.primaryDomainId && o.shortName?.toLowerCase() === key,
    );
  if (!others.length) return;
  const series = seriesIds(ctx, id);
  const taken = others.find((o) => !series.has(o.id));
  if (taken)
    throw new DomainError(
      'SHORT_NAME_TAKEN',
      `Le nom court « ${p.shortName} » est déjà pris dans ce domaine par « ${taken.title} ».`,
    );
}

/**
 * D-205: a project with a vault path has a link that opens its page, made when it has no obsidian:// link yet. The
 * link Mémento made follows the path; a link added by hand is never touched.
 */
export function syncVaultLink(ctx: Ctx, id: string, pathBefore: string | null = null) {
  const p = getProjectRow(ctx, id);
  const vault = getSettings(ctx)['vault.name'];
  if (!vault || p.vaultPath === pathBefore) return;
  const links = listResources(ctx, 'project', [id]).filter((r) => /^obsidian:/i.test(r.url));
  const made = pathBefore ? links.filter((r) => r.url === obsidianUrl(vault, pathBefore)) : [];
  for (const r of made) deleteResource(ctx, r.id);
  if (p.vaultPath && links.length === made.length)
    createResource(ctx, {
      ownerType: 'project',
      ownerId: id,
      label: 'Page Obsidian',
      url: obsidianUrl(vault, p.vaultPath),
    });
}

/** RB-04: recompute domains after a group change. Keeps the current primary when still valid. */
export function recomputeProjectDomains(ctx: Ctx, id: string, requestedPrimary?: string | null) {
  const p = getProjectRow(ctx, id);
  const doms = groupDomainsOf(ctx, projectGroupIds(ctx, id));
  const keep = requestedPrimary ?? (doms.some((d) => d.id === p.primaryDomainId) ? p.primaryDomainId : null);
  const { primaryDomainId } = resolveProjectDomains(doms, keep);
  if (primaryDomainId !== p.primaryDomainId) {
    ctx.db
      .update(project)
      .set({ primaryDomainId, updatedAt: ctxNowIso(ctx) })
      .where(eq(project.id, id))
      .run();
    // RB-13: domain change is journaled; frozen reports are untouched.
    audit(ctx, 'project', id, 'domain_change', { primaryDomainId: p.primaryDomainId }, { primaryDomainId });
    assertShortNameFree(ctx, id); // D-204
  }
}

function promotionInput(ctx: Ctx, p: ProjectRow) {
  const tasks = ctx.db
    .select({ durationMin: task.durationMin, status: task.status })
    .from(task)
    .where(eq(task.projectId, p.id))
    .all();
  return {
    successCriterion: p.successCriterion,
    startDate: p.replannedAt && p.startDate && p.replannedAt > p.startDate ? p.replannedAt : p.startDate,
    dueDate: p.dueDate,
    groupCount: projectGroupIds(ctx, p.id).length,
    tasks,
  };
}

/** Decision D-13: an active project keeps satisfying RB-02 (except "≥ 1 task", which may drop as tasks complete). */
export function assertActiveInvariant(ctx: Ctx, id: string) {
  const p = getProjectRow(ctx, id);
  if (p.status !== 'active') return;
  const gaps = promotionGaps(promotionInput(ctx, p)).filter((g) => g !== 'TASK_MISSING');
  if (gaps.length) throw activeGapError(gaps);
}

const activeGapError = (gaps: PromotionGap[], code = 'ACTIVE_PROJECT_INCOMPLETE') =>
  new DomainError(
    code,
    `Projet du mois : ${gaps.map((g) => GAP_LABELS[g]).join(' · ')}`,
    gaps.map((g) => ({ code: g, label: GAP_LABELS[g] })),
  );

function nextPositionInObjective(ctx: Ctx, objectiveId: string | null | undefined) {
  if (!objectiveId) return 0;
  return (
    ctx.db
      .select({ m: sql<number>`coalesce(max(${project.positionInObjective}), 0)` })
      .from(project)
      .where(eq(project.objectiveId, objectiveId))
      .get()!.m + 1
  );
}

export function createProject(ctx: Ctx, input: ProjectCreate) {
  return tx(ctx, () => {
    const { groupIds, primaryDomainId: requested, dependsOn, tasks, promote, ...fields } = input;
    const { primaryDomainId } = resolveProjectDomains(groupDomainsOf(ctx, groupIds), requested); // RB-04
    if (fields.objectiveId)
      assertFound(
        ctx.db.select().from(objective).where(eq(objective.id, fields.objectiveId)).get(),
        'objective',
        fields.objectiveId,
      );
    const id = newId();
    ctx.db
      .insert(project)
      .values({
        id,
        createdBy: ctx.actor,
        ...fields,
        description: fields.description ?? '', // D-119: the template only guides the AI
        shortName: cleanShortName(fields.shortName ?? null),
        vaultPath: cleanVaultPath(fields.vaultPath ?? null),
        status: 'idea', // RB-01: an idea only needs a title (and a group, D-04)
        primaryDomainId,
        positionInObjective: nextPositionInObjective(ctx, fields.objectiveId),
      })
      .run();
    for (const g of [...new Set(groupIds)])
      ctx.db.insert(projectGroup).values({ projectId: id, groupId: g }).run();
    assertShortNameFree(ctx, id); // D-204
    audit(ctx, 'project', id, 'create', null, getProject(ctx, id));
    syncVaultLink(ctx, id); // D-205
    // DM-101: created in an objective, it follows the last project of the path unless free or told otherwise.
    const wanted =
      dependsOn ??
      (fields.objectiveId && !fields.isFree ? defaultDependsOn(ctx, fields.objectiveId, id) : []);
    if (wanted.length) setProjectDependencies(ctx, id, wanted);
    if (tasks?.length) createTasks(ctx, id, tasks); // H-11: project, tasks and promotion together, or nothing
    if (promote) promoteProject(ctx, id);
    return getProject(ctx, id);
  });
}

export function updateProject(ctx: Ctx, id: string, patch: ProjectPatch) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    const waitingBefore = dependentsOf(ctx, id);
    if (patch.status !== undefined) assertStatusTransition(before.status, patch.status);
    if (patch.primaryDomainId)
      resolveProjectDomains(groupDomainsOf(ctx, before.groupIds), patch.primaryDomainId);
    const set: Partial<typeof project.$inferInsert> = {
      ...patch,
      updatedAt: ctxNowIso(ctx),
      lastTouchedAt: ctxNowIso(ctx),
    };
    if (patch.shortName !== undefined) set.shortName = cleanShortName(patch.shortName);
    if (patch.vaultPath !== undefined) set.vaultPath = cleanVaultPath(patch.vaultPath);
    const moved = patch.objectiveId !== undefined && patch.objectiveId !== before.objectiveId;
    if (moved) {
      if (patch.objectiveId)
        assertFound(
          ctx.db.select().from(objective).where(eq(objective.id, patch.objectiveId)).get(),
          'objective',
          patch.objectiveId,
        );
      set.positionInObjective = nextPositionInObjective(ctx, patch.objectiveId);
    }
    if (patch.status === 'ready' && before.status === 'done') {
      set.success = null;
      set.completedAt = null;
    }
    // Leaving the month (back to backlog, pause, abandon, idea): the project is no longer a month project.
    // M-07 (D-143): a finished project reopened (back to « prêt ») leaves its month too.
    if (patch.status && patch.status !== before.status) {
      set.monthFlag = null;
      set.extendNextMonth = false; // D-192
      set.monthBonus = false; // D-208
    }
    ctx.db.update(project).set(set).where(eq(project.id, id)).run();
    if (patch.shortName !== undefined || patch.primaryDomainId) assertShortNameFree(ctx, id); // D-204
    syncVaultLink(ctx, id, before.vaultPath); // D-205
    if (moved && !patch.objectiveId)
      removeAllDependencies(ctx, id); // back to the reserve: no more links
    else if (moved && !before.objectiveId && !(patch.isFree ?? before.isFree) && !before.dependsOn.length) {
      const wanted = defaultDependsOn(ctx, patch.objectiveId!, id); // DM-101 also on attachment (API-03)
      if (wanted.length) setProjectDependencies(ctx, id, wanted);
    }
    if (patch.isFree === true) stripObjectiveDependencies(ctx, id); // DM-104
    if (patch.status === 'abandoned' && before.status !== 'abandoned') releaseDependenciesOn(ctx, id); // DM-107
    assertActiveInvariant(ctx, id);
    const after = getProject(ctx, id);
    audit(
      ctx,
      'project',
      id,
      patch.status && patch.status !== before.status ? `status_${patch.status}` : 'update',
      // D-197: the projects that no longer wait for this one, for the undo to link them again.
      { ...before, dependents: waitingBefore },
      { ...after, dependents: dependentsOf(ctx, id) },
    );
    refreshObjectiveProgress(ctx, before.objectiveId);
    if (after.objectiveId !== before.objectiveId) refreshObjectiveProgress(ctx, after.objectiveId);
    return after;
  });
}

export function setProjectGroups(ctx: Ctx, id: string, groupIds: string[], primaryDomainId?: string | null) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    resolveProjectDomains(groupDomainsOf(ctx, groupIds), primaryDomainId); // validates before writing
    ctx.db.delete(projectGroup).where(eq(projectGroup.projectId, id)).run();
    for (const g of [...new Set(groupIds)])
      ctx.db.insert(projectGroup).values({ projectId: id, groupId: g }).run();
    recomputeProjectDomains(ctx, id, primaryDomainId);
    const after = getProject(ctx, id);
    audit(
      ctx,
      'project',
      id,
      'groups',
      { groupIds: before.groupIds, domainIds: before.domainIds },
      { groupIds: after.groupIds, domainIds: after.domainIds },
    );
    return after;
  });
}

/** RB-02 checklist for the project page (« Pour devenir actif »). */
export const getProjectReadiness = (ctx: Ctx, id: string) =>
  readiness(promotionInput(ctx, getProjectRow(ctx, id)));

/** H-11: several projects in one transaction (AI path): each goes at the end of the path, all or none. */
export function createProjects(ctx: Ctx, inputs: ProjectCreate[]) {
  return tx(ctx, () => inputs.map((p) => createProject(ctx, p)));
}

/** D-42: « Promouvoir » = idée → prêt (backlog). Never blocked: a prêt project with RB-02 gaps is « à compléter ». */
export function promoteProject(ctx: Ctx, id: string) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    if (before.status !== 'idea') {
      throw new DomainError('INVALID_STATUS_TRANSITION', 'Seule une idée peut être promue en projet prêt.');
    }
    ctx.db
      .update(project)
      .set({ status: 'ready', updatedAt: ctxNowIso(ctx), lastTouchedAt: ctxNowIso(ctx) })
      .where(eq(project.id, id))
      .run();
    const after = getProject(ctx, id);
    audit(ctx, 'project', id, 'promote', before, after);
    refreshObjectiveProgress(ctx, after.objectiveId);
    return after;
  });
}

/** D-140: « Terminer » = succeeded (RB-12's yes/no question is gone, audit M-05). */
export function completeProject(ctx: Ctx, id: string, success?: unknown) {
  assertCompletion(success);
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    if (!['active', 'ready', 'paused'].includes(before.status)) {
      throw new DomainError(
        'INVALID_STATUS_TRANSITION',
        'Seul un projet prêt, actif ou en pause peut être terminé.',
      );
    }
    ctx.db
      .update(project)
      .set({
        status: 'done',
        success: true,
        extendNextMonth: false, // D-192
        completedAt: ctxNowIso(ctx),
        monthFlag: before.monthFlag,
        updatedAt: ctxNowIso(ctx),
        lastTouchedAt: ctxNowIso(ctx),
      })
      .where(eq(project.id, id))
      .run();
    const after = getProject(ctx, id);
    refreshObjectiveProgress(ctx, after.objectiveId);
    const next = renewProject(ctx, id); // D-62: a recurring project starts again for the next period
    // D-249: written after the next occurrence, so that any later line on it means it was touched.
    audit(ctx, 'project', id, 'complete', before, after);
    return {
      ...after,
      nextOccurrenceId: next?.id ?? null,
      closeObjective: closeObjectiveAsk(ctx, after.objectiveId),
    };
  });
}

/** D-187: the open objective whose last project was just finished, to ask « Clore l'objectif ? ». */
function closeObjectiveAsk(ctx: Ctx, objectiveId: string | null) {
  if (!objectiveId) return null;
  const o = ctx.db.select().from(objective).where(eq(objective.id, objectiveId)).get();
  if (!o || (o.status !== 'active' && o.status !== 'paused')) return null;
  const projects = ctx.db
    .select({ status: project.status })
    .from(project)
    .where(eq(project.objectiveId, objectiveId))
    .all();
  return allProjectsDone(projects) ? { id: o.id, title: o.title } : null;
}

/**
 * D-192 « Prolonger au mois prochain »: a project of the current month that will not be finished goes on next
 * month. Nothing changes this month; at the month roll it stays active in the new month instead of going back to
 * « prêt ». Finishing it, or any change of its month, drops the extension.
 */
export function extendProject(ctx: Ctx, id: string, on: boolean) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    const current = monthOf(parisDate(ctxNow(ctx)));
    if (on && !(before.status === 'active' && before.monthFlag === current))
      throw new DomainError('NOT_MONTH_PROJECT', 'Seul un projet du mois en cours peut être prolongé.');
    ctx.db
      .update(project)
      .set({ extendNextMonth: on, updatedAt: ctxNowIso(ctx), lastTouchedAt: ctxNowIso(ctx) })
      .where(eq(project.id, id))
      .run();
    const after = getProject(ctx, id);
    audit(ctx, 'project', id, on ? 'extend' : 'unextend', before, after);
    return after;
  });
}

/**
 * D-42 (Planifier › Mois): choose a project for a month, or drop it (month = null).
 * Choosing needs RB-02 complete. Current month → « actif » ; a later month → stays « prêt », planned (monthFlag);
 * the month roll activates it on the 1st. Dropping a month project sends it back to « prêt ».
 * D-208: `bonus` = in the month only with spare time: it counts nowhere (load, delay, alerts, reports) and the engine
 * proposes its tasks in « Bonus ».
 */
export function setProjectMonth(ctx: Ctx, id: string, month: string | null, bonus = false) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    const current = monthOf(parisDate(ctxNow(ctx)));
    const set: Partial<typeof project.$inferInsert> = {
      updatedAt: ctxNowIso(ctx),
      lastTouchedAt: ctxNowIso(ctx),
      // D-192: leaving or changing its month drops the extension (bonus or not in the same month: kept).
      extendNextMonth: month === before.monthFlag && before.extendNextMonth,
      monthBonus: !!month && bonus, // D-208
    };
    if (month) {
      if (!['ready', 'active'].includes(before.status))
        throw new DomainError(
          'INVALID_STATUS_TRANSITION',
          'Seul un projet prêt peut devenir projet du mois.',
        );
      if (month < current) throw new DomainError('MONTH_IN_PAST', 'Ce mois est déjà passé.');
      const gaps = promotionGaps(promotionInput(ctx, getProjectRow(ctx, id)));
      if (gaps.length) throw activeGapError(gaps, 'MONTH_PROJECT_INCOMPLETE');
      set.monthFlag = month;
      set.status = month === current ? 'active' : 'ready';
    } else {
      if (before.status === 'done')
        throw new DomainError('INVALID_STATUS_TRANSITION', 'Projet déjà terminé.');
      set.monthFlag = null;
      if (before.status === 'active') set.status = 'ready';
    }
    ctx.db.update(project).set(set).where(eq(project.id, id)).run();
    const after = getProject(ctx, id);
    audit(ctx, 'project', id, 'month', before, after);
    refreshObjectiveProgress(ctx, after.objectiveId);
    return after;
  });
}

/**
 * D-42 month roll (worker, 1st of the month, after the monthly report): unfinished projects of a past month go
 * back to « prêt » (remembering their month, shown first in the next month plan); projects planned for this
 * month become « actif » when RB-02 is complete. Idempotent.
 */
export function rollMonth(ctx: Ctx, month: string) {
  return tx(ctx, () => {
    const missed = closeMissedRecurringProjects(ctx, month); // DM-108, before the « back to prêt » rule
    const rows = ctx.db
      .select()
      .from(project)
      .where(inArray(project.status, ['active', 'ready']))
      .all();
    let backToReady = 0;
    let activated = 0;
    let extended = 0;
    for (const r of rows) {
      if (r.status === 'active' && r.monthFlag !== month && r.extendNextMonth) {
        // D-192: extended: stays a month project, in the new month.
        ctx.db
          .update(project)
          .set({
            previousMonthFlag: r.monthFlag,
            monthFlag: month,
            extendNextMonth: false,
            updatedAt: ctxNowIso(ctx),
          })
          .where(eq(project.id, r.id))
          .run();
        audit(ctx, 'project', r.id, 'month_extend', { monthFlag: r.monthFlag }, { monthFlag: month });
        extended += 1;
      } else if (r.status === 'active' && r.monthFlag !== month) {
        ctx.db
          .update(project)
          .set({
            status: 'ready',
            // D-208: a bonus project was not promised: it does not come back as « non terminé le mois dernier ».
            previousMonthFlag: r.monthBonus ? null : r.monthFlag,
            monthFlag: null,
            monthBonus: false,
            updatedAt: ctxNowIso(ctx),
          })
          .where(eq(project.id, r.id))
          .run();
        audit(
          ctx,
          'project',
          r.id,
          'month_end',
          { status: r.status, monthFlag: r.monthFlag },
          { status: 'ready', monthFlag: null },
        );
        backToReady += 1;
      } else if (
        r.status === 'ready' &&
        r.monthFlag === month &&
        !promotionGaps(promotionInput(ctx, r)).length
      ) {
        ctx.db
          .update(project)
          .set({ status: 'active', updatedAt: ctxNowIso(ctx) })
          .where(eq(project.id, r.id))
          .run();
        audit(ctx, 'project', r.id, 'month_start', { status: 'ready' }, { status: 'active' });
        activated += 1;
      } else if (r.status === 'ready' && r.monthFlag && r.monthFlag < month) {
        ctx.db
          .update(project)
          .set({ monthFlag: null, monthBonus: false, updatedAt: ctxNowIso(ctx) })
          .where(eq(project.id, r.id))
          .run();
        audit(ctx, 'project', r.id, 'month_end', { monthFlag: r.monthFlag }, { monthFlag: null }); // M-11
      }
    }
    return { backToReady, activated, extended, missed };
  });
}

/** Order of projects in an objective path (DM-26, F-10); DM-103: the chain of dependencies follows the list. */
export function reorderProjects(ctx: Ctx, objectiveId: string, ids: string[]) {
  return tx(ctx, () => {
    rewriteChain(ctx, objectiveId, ids);
    ids.forEach((id, i) => {
      const p = getProjectRow(ctx, id);
      if (p.objectiveId !== objectiveId)
        throw new DomainError('NOT_IN_OBJECTIVE', `« ${p.title} » n'est pas dans cet objectif.`);
      if (p.positionInObjective !== i + 1) {
        ctx.db
          .update(project)
          .set({ positionInObjective: i + 1, updatedAt: ctxNowIso(ctx) })
          .where(eq(project.id, id))
          .run();
        audit(
          ctx,
          'project',
          id,
          'reorder',
          { positionInObjective: p.positionInObjective },
          { positionInObjective: i + 1 },
        );
      }
    });
    return getObjectivePath(ctx, objectiveId);
  });
}

/** RB-16: accept the delay; the bar returns to the centre; previous state kept in audit_log and frozen reports. */
export function replanProject(ctx: Ctx, id: string, dueDate?: string) {
  return tx(ctx, () => {
    const before = getProject(ctx, id);
    const today = parisDate(ctxNow(ctx));
    // M-04 (D-143): replanned without a date, a project whose deadline is past gets the end of the current month
    // (its month box, D-42), instead of being refused.
    if (!dueDate && before.dueDate && before.dueDate < today) dueDate = monthEnd(monthOf(today));
    ctx.db
      .update(project)
      .set({
        replannedAt: today,
        replanDoneMin: before.taskStats.doneMin,
        dueDate: dueDate ?? before.dueDate,
        updatedAt: ctxNowIso(ctx),
      })
      .where(eq(project.id, id))
      .run();
    assertActiveInvariant(ctx, id);
    const after = getProject(ctx, id);
    audit(ctx, 'project', id, 'replan', before, after);
    return after;
  });
}

/**
 * V-02: an objective's projects with their prerequisites and waiting state, in display order: DM-102 stable
 * topological sort (prerequisites first, ties by positionInObjective).
 */
export function getObjectivePath(ctx: Ctx, objectiveId: string) {
  const rows = ctx.db
    .select()
    .from(project)
    .where(eq(project.objectiveId, objectiveId))
    .orderBy(asc(project.positionInObjective), asc(project.createdAt))
    .all();
  return serializeProjects(ctx, topoOrder(rows, allDependencies(ctx)));
}

/** Ideas view (DM-90): sorted by age, oldest first. */
export function listIdeas(ctx: Ctx, f: { groupId?: string; domainId?: string } = {}) {
  const rows = ctx.db
    .select()
    .from(project)
    .where(eq(project.status, 'idea'))
    .orderBy(asc(project.createdAt))
    .all();
  return serializeProjects(ctx, rows).filter(
    (p) =>
      (!f.groupId || p.groupIds.includes(f.groupId)) && (!f.domainId || p.domainIds.includes(f.domainId)),
  );
}

export const recentProjects = (ctx: Ctx, limit = 10) =>
  serializeProjects(
    ctx,
    ctx.db.select().from(project).orderBy(desc(project.lastTouchedAt)).limit(limit).all(),
  );

const OPEN_OBJECTIVE = new Set(['active', 'paused']);

/**
 * « Carte » of Objectifs (V-01): one lane per meta-objective (plus « Sans méta-objectif »), one column per
 * quarter, each objective with its ordered project path (abandoned projects left out). Ready to display.
 */
export function getObjectivesMap(ctx: Ctx, f: { includeClosed?: boolean } = {}) {
  // Closed objectives: only those of the current year (user request 23/10/2026).
  const year = parisDate(ctxNow(ctx)).slice(0, 4);
  const objectives = ctx.db
    .select()
    .from(objective)
    .orderBy(asc(objective.position), asc(objective.deadline)) // D-69: the user's order inside a cell
    .all()
    .filter((o) => OPEN_OBJECTIVE.has(o.status) || (f.includeClosed && o.deadline.slice(0, 4) === year));
  const ranks = new Map(
    ctx.db
      .select()
      .from(domain)
      .all()
      .map((d) => [d.id, d.priorityRank]),
  );
  /** Colour of an objective on the map: the domain most of its path serves (ties → higher priority). */
  const dominant = (path: { domainIds: string[] }[]) => dominantDomain(path, ranks);
  const metas = ctx.db
    .select()
    .from(schema.metaObjective)
    .orderBy(asc(schema.metaObjective.position), asc(schema.metaObjective.createdAt))
    .all();
  // Rolling year (user request 25/10/2026): the current quarter and the next three are always shown, to plan
  // ahead; any other quarter holding an objective (late, or further away) is shown too.
  const current = quarterOf(parisDate(ctxNow(ctx)));
  const rolling = [0, 1, 2, 3].map((n) => shiftQuarter(current, n));
  const quarters = [...new Set([...rolling, ...objectives.map((o) => o.quarter)])].sort();
  // D-65: a recurring open objective that has not been renewed yet shows its upcoming occurrences.
  const renewed = new Set(
    ctx.db
      .select({ previousId: objective.previousId })
      .from(objective)
      .all()
      .map((r) => r.previousId),
  );
  const withPath = objectives.map((o) => {
    const path = getObjectivePath(ctx, o.id).filter((p) => p.status !== 'abandoned');
    const upcoming =
      OPEN_OBJECTIVE.has(o.status) && !renewed.has(o.id)
        ? upcomingObjectiveOccurrences(o, quarters[quarters.length - 1])
        : [];
    return { ...o, domainId: dominant(path), path, upcoming };
  });
  const metaLanes = metas
    .filter((m) => f.includeClosed || m.status === 'active' || m.status === 'paused')
    .map((m) => ({
      meta: m as typeof m | null,
      objectives: withPath.filter((o) => o.metaObjectiveId === m.id),
    }));
  const noMeta = {
    meta: null,
    objectives: withPath.filter((o) => !o.metaObjectiveId || !metas.some((m) => m.id === o.metaObjectiveId)),
  };
  // D-69: the « Sans méta-objectif » lane goes before the first meta-objective ranked at or after its place.
  const at = getSettings(ctx)['map.no_meta_position'];
  const before = metaLanes.findIndex((l) => metas.indexOf(l.meta!) >= at);
  const lanes = (
    before < 0 ? [...metaLanes, noMeta] : [...metaLanes.slice(0, before), noMeta, ...metaLanes.slice(before)]
  ).filter((l) => l.meta || l.objectives.length);
  return { quarters, currentQuarter: current, lanes };
}
