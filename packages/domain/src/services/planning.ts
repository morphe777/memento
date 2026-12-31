import { and, asc, eq, gte, inArray, isNull, lt, or, schema } from '@memento/db';
// Week planning (§6, V-16) and execution (V-18). RB-06, RB-09, RB-10, RB-14.
import { audit, type Ctx, ctxNow, ctxNowIso, newId, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import { availableTaskIds, blockedProjectIds, isPlannableProject } from '../rules/availability.ts';
import { deadlineUrgency } from '../rules/daily.ts';
import type { PaceCalendar } from '../rules/delay.ts';
import {
  buildPlanningPage,
  type EngineInput,
  type EngineProject,
  type EngineTask,
  projectProgress,
  projectWeekToDoMin,
  propose,
  type Selection,
  scoreCandidates,
} from '../rules/engine.ts';
import { ageSince } from '../rules/inbox-age.ts';
import { waitingOnIds } from '../rules/plan.ts';
import { budgetMinutes, budgetStatus, deadlineWeek } from '../rules/tasks.ts';
import { getSettings } from '../settings.ts';
import {
  addDays,
  currentWeek,
  daysBetween,
  frWeekRange,
  isoWeekOf,
  isValidIsoWeek,
  monthOf,
  monthOfWeek,
  parisDate,
  shiftMonth,
  shiftWeek,
  weekMonday,
  weekSunday,
} from '../time.ts';
import { taskDependencies } from './dependencies.ts';
import { doneBetween, experiencesInMonth } from './done.ts';
import { serializeProjects } from './projects.ts';
import { getOrCreatePlan, getPlanRow } from './unplanned.ts';
import { getWeekFocusBoard } from './week-focus.ts';

const { weekPlan, weekPlanItem, task, project, domain, objective, projectDependency } = schema;

export function assertWeek(isoWeek: string) {
  if (!isValidIsoWeek(isoWeek)) throw new DomainError('INVALID_WEEK', `Semaine invalide : ${isoWeek}`);
}

export { getPlanRow };

const planItems = (ctx: Ctx, planId: string) =>
  ctx.db
    .select()
    .from(weekPlanItem)
    .where(eq(weekPlanItem.weekPlanId, planId))
    .orderBy(asc(weekPlanItem.position))
    .all();
export const planItemsOf = planItems;

/** CH-05 / D-226: minutes done per domain (main domain of the project), over whole days, both included. */
function minutesDone(ctx: Ctx, first: string, last: string): Record<string, number> {
  return Object.fromEntries(
    doneBetween(ctx, first, last).mix.flatMap((m) => (m.domainId ? [[m.domainId, m.minutes]] : [])),
  );
}

/** F2 / M-10 (D-137): what was done in a week (Monday to Sunday), see `doneBetween`. */
export const weekDone = (ctx: Ctx, isoWeek: string) =>
  doneBetween(ctx, weekMonday(isoWeek), weekSunday(isoWeek));

/** Snapshot of the data the engine needs (deterministic for a given database state and day). */
/**
 * D-116: planning a future week, the tasks of the weeks in between (from the current one) are counted as done:
 * they are off the list, and the tasks waiting for them (order of the project, dependencies) come up. A task
 * chosen in the planned week itself stays.
 */
function plannedAhead(ctx: Ctx, isoWeek: string): Set<string> {
  const current = isoWeekOf(parisDate(ctxNow(ctx)));
  if (isoWeek <= current) return new Set();
  const rows = ctx.db
    .select({ taskId: weekPlanItem.taskId, week: weekPlan.isoWeek })
    .from(weekPlanItem)
    .innerJoin(weekPlan, eq(weekPlan.id, weekPlanItem.weekPlanId))
    .where(and(gte(weekPlan.isoWeek, current), lt(weekPlan.isoWeek, isoWeek), eq(weekPlanItem.kind, 'week')))
    .all();
  const own = getPlanRow(ctx, isoWeek);
  const kept = new Set(own ? planItems(ctx, own.id).map((i) => i.taskId) : []);
  return new Set(rows.map((r) => r.taskId).filter((id) => !kept.has(id)));
}

/** D-118: time available per week (plan budget, else the default one) and holidays, for the delay (R-06). */
export function paceCalendar(ctx: Ctx): PaceCalendar {
  const s = getSettings(ctx);
  const weekBudgets: Record<string, number> = {};
  for (const p of ctx.db.select({ w: weekPlan.isoWeek, b: weekPlan.budgetMin }).from(weekPlan).all())
    if (p.b !== null) weekBudgets[p.w] = p.b;
  return { weekBudgets, defaultBudgetMin: s['budget.weekly_min'], vacations: s['notify.vacations'] };
}

export function buildEngineInput(ctx: Ctx, isoWeek: string, budgetMin?: number): EngineInput {
  const s = getSettings(ctx);
  const monday = weekMonday(isoWeek);
  const domains = ctx.db
    .select()
    .from(domain)
    .where(eq(domain.archived, false))
    .orderBy(asc(domain.priorityRank))
    .all();
  const allProjects = ctx.db.select().from(project).all();
  const deps = ctx.db.select().from(projectDependency).all();
  const blocked = blockedProjectIds(allProjects, deps);
  const titleOf = new Map(allProjects.map((p) => [p.id, p.title]));
  const statusOf = new Map(allProjects.map((p) => [p.id, p.status]));
  const active = allProjects.filter((p) => isPlannableProject(p.status)); // D-42
  const serialized = serializeProjects(ctx, active);
  const objectives = ctx.db.select().from(objective).all();
  const projects: EngineProject[] = serialized.map((p) => {
    const o = objectives.find((x) => x.id === p.objectiveId);
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      objectiveId: p.objectiveId,
      objectiveTitle: o?.title ?? null,
      objectiveCriticality: o && o.status === 'active' ? o.criticality : null,
      domainIds: p.domainIds,
      sequenceMode: p.sequenceMode,
      // D-192: extended, it is also a project of the month in the weeks of the next one.
      monthFlag:
        p.monthFlag && p.extendNextMonth && monthOf(monday) === shiftMonth(p.monthFlag, 1)
          ? monthOf(monday)
          : p.monthFlag,
      startDate: p.startDate,
      dueDate: p.dueDate,
      replannedAt: p.replannedAt,
      replanDoneMin: p.replanDoneMin,
      blocked: blocked.has(p.id),
      waitingOn: waitingOnIds(p.id, deps, statusOf).map((id) => ({ id, title: titleOf.get(id) ?? '' })),
      importance: p.importance,
      monthBonus: p.monthBonus, // D-208
    };
  });
  const activeIds = active.map((p) => p.id);
  const taskRows = ctx.db
    .select()
    .from(task)
    .where(
      or(
        activeIds.length ? inArray(task.projectId, activeIds) : undefined,
        and(isNull(task.projectId), eq(task.status, 'todo')),
      ),
    )
    .all();
  const ahead = plannedAhead(ctx, isoWeek);
  const tasks: EngineTask[] = taskRows.map((t) => ({
    id: t.id,
    projectId: t.projectId,
    title: t.title,
    durationMin: t.durationMin,
    position: t.position,
    isFree: t.isFree,
    isExperience: t.isExperience,
    status: t.status === 'todo' && ahead.has(t.id) ? 'done' : t.status,
    dueDate: t.dueDate,
    domainId: t.domainId,
    postponeCount: t.postponeCount,
    doneAt: t.doneAt,
    recurring: !!t.recurrenceRule,
    since: ageSince(t), // D-182
  }));
  const expMonth = monthOfWeek(isoWeek); // R-02 (D-154)
  return {
    isoWeek,
    today: parisDate(ctxNow(ctx)),
    weights: s['engine.weights'],
    bonusCount: s['engine.bonus_count'],
    considerAlsoCount: s['engine.consider_also_count'],
    budgetMin: budgetMin ?? s['budget.weekly_min'],
    inboxAge: { staleDays: s['inbox.stale_days'], questionDays: s['inbox.question_days'] }, // D-182
    experienceTarget: s['experience.target'],
    experienceMonth: expMonth,
    experiencesDone: experiencesInMonth(ctx, expMonth),
    guardDomainMinutes: minutesDone(ctx, addDays(monday, -7 * s['guards.window_weeks']), addDays(monday, -1)),
    domains: domains.map((d) => ({ id: d.id, name: d.name, priorityRank: d.priorityRank, weight: d.weight })),
    projects,
    tasks,
    taskDeps: taskDependencies(ctx),
    paceCalendar: paceCalendar(ctx),
    doneInWeek: weekDone(ctx, isoWeek), // F2 (D-137)
  };
}

/** GET /week-plans/{week}: the "Planifier la semaine" page ready to display. Never mutates. */
export function getPlanningPage(ctx: Ctx, isoWeek: string) {
  assertWeek(isoWeek);
  const plan = getPlanRow(ctx, isoWeek);
  const input = buildEngineInput(ctx, isoWeek, plan?.budgetMin);
  // D-99: work done outside the plan is not part of the selection.
  const items = plan ? planItems(ctx, plan.id).filter((i) => i.kind !== 'unplanned') : [];
  const chosen = new Map<string, Selection>(items.map((i) => [i.taskId, i.kind as Selection]));
  const page = buildPlanningPage(input, chosen);
  return {
    isoWeek,
    label: frWeekRange(isoWeek),
    monday: weekMonday(isoWeek),
    sunday: weekSunday(isoWeek),
    plan: plan
      ? {
          id: plan.id,
          status: plan.status,
          budgetMin: plan.budgetMin,
          budgetReason: plan.budgetReason,
          proposedAt: plan.proposedAt,
          validatedAt: plan.validatedAt,
        }
      : null,
    experienceTarget: input.experienceTarget,
    experienceMonth: input.experienceMonth,
    experiencesDone: input.experiencesDone,
    items: items.map((i) => ({ taskId: i.taskId, kind: i.kind as Selection, source: i.source })),
    focusBoard: getWeekFocusBoard(ctx, isoWeek), // D-213
    ...page,
  };
}

/**
 * RB-10: closes a past week. Planned ("week") tasks still todo get postpone_count + 1 and are carried into
 * the next plan (pre-checked). Idempotent through week_plan.closed_at.
 */
export function closeWeek(ctx: Ctx, isoWeek: string) {
  return tx(ctx, () => {
    const plan = getPlanRow(ctx, isoWeek);
    if (!plan || plan.closedAt) return { carried: 0 };
    const items = planItems(ctx, plan.id).filter((i) => i.kind === 'week');
    const planned = items.length
      ? ctx.db
          .select()
          .from(task)
          .where(
            and(
              inArray(
                task.id,
                items.map((i) => i.taskId),
              ),
              eq(task.status, 'todo'),
            ),
          )
          .all()
      : [];
    // H-08 (RB-10): only what can still be planned, a task of the Inbox or of a plannable project (D-42); a task
    // of a project finished, abandoned or paused during the week is left where it is, not counted as postponed.
    const statusOf = new Map(
      ctx.db
        .select({ id: project.id, status: project.status })
        .from(project)
        .all()
        .map((p) => [p.id, p.status]),
    );
    const todo = planned.filter((t) => !t.projectId || isPlannableProject(statusOf.get(t.projectId) ?? ''));
    const next = todo.length ? getOrCreatePlan(ctx, shiftWeek(isoWeek, 1)) : null;
    for (const t of todo) {
      ctx.db
        .update(task)
        .set({ postponeCount: t.postponeCount + 1, updatedAt: ctxNowIso(ctx) })
        .where(eq(task.id, t.id))
        .run();
      audit(
        ctx,
        'task',
        t.id,
        'postpone',
        { postponeCount: t.postponeCount },
        { postponeCount: t.postponeCount + 1 },
      );
      if (next) {
        ctx.db
          .insert(weekPlanItem)
          .values({
            id: newId(),
            createdBy: ctx.actor,
            weekPlanId: next.id,
            taskId: t.id,
            kind: 'week',
            source: 'engine',
            why: `Reportée ${t.postponeCount + 1} fois`,
            position: 0,
          })
          .onConflictDoNothing()
          .run();
      }
    }
    ctx.db
      .update(weekPlan)
      .set({ closedAt: ctxNowIso(ctx), updatedAt: ctxNowIso(ctx) })
      .where(eq(weekPlan.id, plan.id))
      .run();
    audit(
      ctx,
      'week_plan',
      plan.id,
      'close',
      { closedAt: null },
      { closedAt: ctxNowIso(ctx), carried: todo.length },
    );
    return { carried: todo.length };
  });
}

/** POST /week-plans/{week}/propose: engine pre-selection (mandatory → Semaine, suggestions → Bonus). */
export function proposeWeek(ctx: Ctx, isoWeek: string) {
  assertWeek(isoWeek);
  return tx(ctx, () => {
    const prev = shiftWeek(isoWeek, -1);
    if (parisDate(ctxNow(ctx)) > weekSunday(prev)) closeWeek(ctx, prev);
    const plan = getOrCreatePlan(ctx, isoWeek);
    // D-52: no more validation step, so a (formerly) validated week can be recomputed too.
    const items = planItems(ctx, plan.id);
    // Engine suggestions are replaced; my choices, AI choices, carried-over tasks and (H-10) the lines already done
    // are kept, as setWeekItems does: « Fait » never goes down.
    const doneIds = new Set(
      items.length
        ? ctx.db
            .select({ id: task.id })
            .from(task)
            .where(
              and(
                inArray(
                  task.id,
                  items.map((i) => i.taskId),
                ),
                eq(task.status, 'done'),
              ),
            )
            .all()
            .map((t) => t.id)
        : [],
    );
    const keep = items.filter(
      (i) => i.source !== 'engine' || (i.why ?? '').startsWith('Reportée') || doneIds.has(i.taskId),
    );
    ctx.db
      .delete(weekPlanItem)
      .where(and(eq(weekPlanItem.weekPlanId, plan.id), eq(weekPlanItem.source, 'engine')))
      .run();
    for (const k of keep.filter((i) => i.source === 'engine')) ctx.db.insert(weekPlanItem).values(k).run();
    const kept = new Set(keep.map((i) => i.taskId));
    const p = propose(buildEngineInput(ctx, isoWeek, plan.budgetMin));
    let pos = items.length;
    for (const [kind, list] of [
      ['week', p.week],
      ['bonus', p.bonus],
    ] as const) {
      for (const s of list) {
        if (kept.has(s.taskId)) continue;
        ctx.db
          .insert(weekPlanItem)
          .values({
            id: newId(),
            createdBy: ctx.actor,
            weekPlanId: plan.id,
            taskId: s.taskId,
            kind,
            source: 'engine',
            score: s.score,
            why: s.why,
            position: ++pos,
          })
          .run();
      }
    }
    ctx.db
      .update(weekPlan)
      .set({ proposedAt: ctxNowIso(ctx), updatedAt: ctxNowIso(ctx) })
      .where(eq(weekPlan.id, plan.id))
      .run();
    audit(
      ctx,
      'week_plan',
      plan.id,
      'propose',
      { items: items.length },
      { items: planItems(ctx, plan.id).length },
    );
    return getPlanningPage(ctx, isoWeek);
  });
}

/** H-11: adds one task at the end of a week's selection, keeping the others (one transaction, no lost write). */
export function addTaskToWeek(ctx: Ctx, isoWeek: string, taskId: string) {
  return tx(ctx, () => {
    const plan = getPlanRow(ctx, isoWeek);
    const items = plan ? planItems(ctx, plan.id).map((i) => ({ taskId: i.taskId, kind: i.kind })) : [];
    if (items.some((i) => i.taskId === taskId)) return;
    setWeekItems(ctx, isoWeek, [...items, { taskId, kind: 'week' }]);
  });
}

/** D-207: puts tasks in « Semaine » or « Bonus » of a week (moved there when already in its plan), in one go. */
export function planTasks(ctx: Ctx, isoWeek: string, ids: string[], kind: Selection) {
  const plan = getPlanRow(ctx, isoWeek);
  const items = (plan ? planItems(ctx, plan.id) : []).map((i) => ({ taskId: i.taskId, kind: i.kind }));
  return setWeekItems(ctx, isoWeek, [
    ...items.filter((i) => !ids.includes(i.taskId)),
    ...ids.map((taskId) => ({ taskId, kind })),
  ]);
}

/**
 * D-186: a task to do that gets a deadline goes into « Semaine » of its deadline's week (the current one when the
 * deadline is past), the plan being created if needed. Left as it is: a task already in a plan of this week or a
 * week ahead, an envie (D-178), a task that cannot be chosen (project neither ready nor of the month, waiting for
 * the previous task: the « à deadline hors de la semaine » alert stays).
 * D-259: when that deadline is today, the task in « Semaine » is also chosen for today (« Aujourd'hui », D-220).
 */
export function planOnDeadline(ctx: Ctx, taskId: string) {
  planInDeadlineWeek(ctx, taskId);
  const today = parisDate(ctxNow(ctx));
  const t = ctx.db.select().from(task).where(eq(task.id, taskId)).get();
  if (t?.status !== 'todo' || t.dueDate !== today) return;
  const plan = getPlanRow(ctx, isoWeekOf(today));
  if (!plan || !planItems(ctx, plan.id).some((i) => i.taskId === taskId && i.kind === 'week')) return;
  ctx.db.update(task).set({ todayOn: today }).where(eq(task.id, taskId)).run();
}

function planInDeadlineWeek(ctx: Ctx, taskId: string) {
  const t = ctx.db.select().from(task).where(eq(task.id, taskId)).get();
  if (t?.status !== 'todo' || !t.dueDate || (t.isExperience && !t.projectId)) return;
  const today = parisDate(ctxNow(ctx));
  const current = isoWeekOf(today);
  const planned = ctx.db
    .select({ id: weekPlanItem.id })
    .from(weekPlanItem)
    .innerJoin(weekPlan, eq(weekPlan.id, weekPlanItem.weekPlanId))
    .where(and(eq(weekPlanItem.taskId, taskId), gte(weekPlan.isoWeek, current)))
    .get();
  if (planned) return;
  const isoWeek = deadlineWeek(t.dueDate, today);
  if (t.projectId) {
    const p = ctx.db.select().from(project).where(eq(project.id, t.projectId)).get()!;
    if (!isPlannableProject(p.status)) return;
    const plan = getPlanRow(ctx, isoWeek);
    const chosen = new Set([...(plan ? planItems(ctx, plan.id).map((i) => i.taskId) : []), taskId]);
    const siblings = ctx.db.select().from(task).where(eq(task.projectId, p.id)).all();
    const ahead = plannedAhead(ctx, isoWeek);
    if (!availableTaskIds(siblings, p.sequenceMode, chosen, taskDependencies(ctx), ahead).has(taskId)) return;
  }
  addTaskToWeek(ctx, isoWeek, taskId);
  // Placed by the rule, not by me: a new proposal replaces it like the engine's other lines.
  ctx.db
    .update(weekPlanItem)
    .set({ source: 'engine' })
    .where(and(eq(weekPlanItem.weekPlanId, getPlanRow(ctx, isoWeek)!.id), eq(weekPlanItem.taskId, taskId)))
    .run();
}

/** PUT /week-plans/{week}/items: full selection. Validates RB-06 availability for newly chosen tasks. */
export function setWeekItems(
  ctx: Ctx,
  isoWeek: string,
  items: { taskId: string; kind: Selection | 'unplanned' }[], // D-99: unplanned items are kept as they are
) {
  assertWeek(isoWeek);
  return tx(ctx, () => {
    const plan = getOrCreatePlan(ctx, isoWeek);
    const before = planItems(ctx, plan.id);
    // Tasks already done stay in the plan even if the new selection omits them (history of the week).
    const listed = new Set(items.map((i) => i.taskId));
    const doneKept = before.filter((b) => !listed.has(b.taskId));
    if (doneKept.length) {
      const doneIds = new Set(
        ctx.db
          .select({ id: task.id })
          .from(task)
          .where(
            and(
              inArray(
                task.id,
                doneKept.map((b) => b.taskId),
              ),
              eq(task.status, 'done'),
            ),
          )
          .all()
          .map((r) => r.id),
      );
      items = [
        ...items,
        ...doneKept.filter((b) => doneIds.has(b.taskId)).map((b) => ({ taskId: b.taskId, kind: b.kind })),
      ];
    }
    const beforeIds = new Set(before.map((i) => i.taskId));
    const ids = [...new Set(items.map((i) => i.taskId))];
    const rows = ids.length ? ctx.db.select().from(task).where(inArray(task.id, ids)).all() : [];
    if (rows.length !== ids.length)
      throw new DomainError('TASK_NOT_FOUND', 'Tâche inconnue dans la sélection.');
    const chosen = new Set(ids);
    const deps = taskDependencies(ctx);
    const ahead = plannedAhead(ctx, isoWeek); // D-116: planned in a week in between = done by then
    for (const t of rows.filter((r) => !beforeIds.has(r.id))) {
      if (t.status !== 'todo') throw new DomainError('TASK_NOT_TODO', `« ${t.title} » n'est plus à faire.`);
      if (!t.projectId) continue;
      const p = ctx.db.select().from(project).where(eq(project.id, t.projectId)).get()!;
      if (!isPlannableProject(p.status))
        throw new DomainError('PROJECT_NOT_ACTIVE', `« ${p.title} » n'est ni prêt ni projet du mois.`);
      const siblings = ctx.db.select().from(task).where(eq(task.projectId, p.id)).all();
      if (!availableTaskIds(siblings, p.sequenceMode, chosen, deps, ahead).has(t.id)) {
        throw new DomainError('TASK_LOCKED', `« ${t.title} » attend la tâche précédente.`);
      }
    }
    const scored = new Map(
      scoreCandidates(buildEngineInput(ctx, isoWeek, plan.budgetMin)).map((s) => [s.taskId, s]),
    );
    const source = ctx.actor === 'me' ? 'me' : 'ai';
    ctx.db.delete(weekPlanItem).where(eq(weekPlanItem.weekPlanId, plan.id)).run();
    items.forEach((it, i) => {
      const prev = before.find((b) => b.taskId === it.taskId);
      ctx.db
        .insert(weekPlanItem)
        .values({
          id: prev?.id ?? newId(),
          createdBy: prev?.createdBy ?? ctx.actor,
          weekPlanId: plan.id,
          taskId: it.taskId,
          kind: it.kind,
          source: prev && prev.kind === it.kind ? prev.source : source,
          score: prev?.score ?? scored.get(it.taskId)?.score ?? null,
          why: prev && prev.kind === it.kind ? prev.why : (scored.get(it.taskId)?.why ?? prev?.why ?? null),
          position: i + 1,
        })
        .onConflictDoNothing()
        .run();
    });
    audit(
      ctx,
      'week_plan',
      plan.id,
      'items',
      { items: before.map((b) => `${b.kind}:${b.taskId}`) },
      { items: items.map((b) => `${b.kind}:${b.taskId}`) },
    );
    return getPlanningPage(ctx, isoWeek);
  });
}

/** CH-03: weekly budget override (null = back to default). */
export function patchWeek(ctx: Ctx, isoWeek: string, budgetMin: number | null, budgetReason?: string | null) {
  assertWeek(isoWeek);
  return tx(ctx, () => {
    const plan = getOrCreatePlan(ctx, isoWeek);
    const value = budgetMin ?? getSettings(ctx)['budget.weekly_min'];
    ctx.db
      .update(weekPlan)
      .set({
        budgetMin: value,
        budgetReason: budgetMin === null ? null : (budgetReason ?? plan.budgetReason),
        updatedAt: ctxNowIso(ctx),
      })
      .where(eq(weekPlan.id, plan.id))
      .run();
    const after = getPlanRow(ctx, isoWeek)!;
    audit(
      ctx,
      'week_plan',
      plan.id,
      'budget',
      { isoWeek, budgetMin: plan.budgetMin, budgetReason: plan.budgetReason },
      { isoWeek, budgetMin: after.budgetMin, budgetReason: after.budgetReason },
    );
    return getPlanningPage(ctx, isoWeek);
  });
}

/** RB-14: validation is never blocked by an overflow. */
export function validateWeek(ctx: Ctx, isoWeek: string) {
  assertWeek(isoWeek);
  return tx(ctx, () => {
    const plan = getOrCreatePlan(ctx, isoWeek);
    ctx.db
      .update(weekPlan)
      .set({ status: 'validated', validatedAt: ctxNowIso(ctx), updatedAt: ctxNowIso(ctx) })
      .where(eq(weekPlan.id, plan.id))
      .run();
    audit(ctx, 'week_plan', plan.id, 'validate', { status: plan.status }, { status: 'validated' });
    return getPlanningPage(ctx, isoWeek);
  });
}

/** GET /weeks/{week}/execution: "Ma semaine" ready to display (V-06, V-13, V-18). */
export function getExecution(ctx: Ctx, isoWeek: string) {
  assertWeek(isoWeek);
  const s = getSettings(ctx);
  const plan = getPlanRow(ctx, isoWeek);
  const items = plan ? planItems(ctx, plan.id) : [];
  // F2 / M-10 (D-137): « Fait » is what was done in this week; a task done in another week is listed there.
  const done = weekDone(ctx, isoWeek);
  // D-247: done this week but in no line of its plan (planned the week before, checked before the Monday close).
  const outOfPlan = done.taskIds.filter((id) => !items.some((i) => i.taskId === id));
  const ids = [...items.map((i) => i.taskId), ...outOfPlan];
  const taskRows = ids.length ? ctx.db.select().from(task).where(inArray(task.id, ids)).all() : [];
  const projectIds = [...new Set(taskRows.map((t) => t.projectId).filter((x): x is string => !!x))];
  const projects = serializeProjects(
    ctx,
    projectIds.length ? ctx.db.select().from(project).where(inArray(project.id, projectIds)).all() : [],
  );
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const domains = ctx.db.select().from(domain).orderBy(asc(domain.priorityRank)).all();
  const today = parisDate(ctxNow(ctx));
  const isCurrent = isoWeek === currentWeek(ctxNow(ctx));

  const lines = [
    ...items,
    ...outOfPlan.map((taskId) => ({ taskId, kind: 'week' as const, why: null, position: items.length + 1 })),
  ];
  const rows = lines
    .map((i) => {
      const t = taskRows.find((x) => x.id === i.taskId);
      if (!t || t.status === 'cancelled') return null;
      const p = t.projectId ? projectById.get(t.projectId) : undefined;
      const deadline = t.dueDate ?? p?.dueDate ?? null; // same deadline as the engine's U
      return {
        taskId: t.id,
        title: t.title,
        kind: i.kind,
        unplanned: i.kind === 'unplanned', // D-99
        why: i.why ?? '',
        durationMin: t.durationMin,
        actualMin: t.actualMin, // D-61
        isExperience: t.isExperience,
        done: t.status === 'done',
        doneAt: t.doneAt,
        domainId: p ? (p.domainIds[0] ?? null) : t.domainId,
        isInbox: !t.projectId,
        projectId: t.projectId,
        projectTitle: p?.title ?? 'Inbox',
        position: i.position,
        deadline,
        urgency: t.status === 'done' ? null : deadlineUrgency(deadline, today), // D-76
        daysLeft: deadline ? daysBetween(today, deadline) : null,
        today: isCurrent && t.todayOn === today, // D-220
      };
    })
    .filter((r): r is NonNullable<typeof r> => !!r);
  const doneHere = new Set(done.taskIds);
  const listed = rows.filter((r) => (r.kind === 'week' && !r.done) || doneHere.has(r.taskId));
  const tasks = [...listed.filter((r) => !r.done), ...listed.filter((r) => r.done)];
  const bonusOpen = rows.filter((r) => r.kind === 'bonus' && !r.done);

  const weekRows = rows.filter((r) => r.kind === 'week' && !outOfPlan.includes(r.taskId));
  const plannedMin = budgetMinutes(
    weekRows
      .filter((r) => !r.done)
      .map((r) => ({ durationMin: r.durationMin, isExperience: r.isExperience })),
  );
  const budgetMin = plan?.budgetMin ?? s['budget.weekly_min'];
  const doneMin = done.workMin;
  const usedMin = doneMin + plannedMin;
  // D-99: drift from the plan: what was planned and done vs what was done outside the plan.
  const unplannedRows = rows.filter((r) => r.kind === 'unplanned' && r.done);
  const drift = {
    plannedCount: weekRows.length,
    plannedDone: weekRows.filter((r) => r.done).length,
    unplannedCount: unplannedRows.length,
    unplannedMin: budgetMinutes(
      unplannedRows.map((r) => ({ durationMin: r.actualMin ?? r.durationMin, isExperience: r.isExperience })),
    ),
  };
  const monday = weekMonday(isoWeek);
  const expMonth = monthOfWeek(isoWeek); // R-02 (D-154)
  const experiences = experiencesInMonth(ctx, expMonth);

  const mixMap = new Map<string | null, number>(done.mix.map((m) => [m.domainId, m.minutes]));
  const domainMix = [
    ...domains
      .filter((d) => !d.archived)
      .map((d) => ({ domainId: d.id as string | null, minutes: mixMap.get(d.id) ?? 0 })),
    { domainId: null, minutes: mixMap.get(null) ?? 0 },
  ];

  // Month projects (DM-93) with R-06 delay at today.
  const month = monthOf(today < monday ? monday : today);
  const monthRows = ctx.db
    .select()
    .from(project)
    .where(
      and(
        eq(project.monthFlag, month),
        eq(project.monthBonus, false), // D-208
        inArray(project.status, ['active', 'paused', 'done']),
      ),
    )
    .all();
  const calendar = paceCalendar(ctx);
  const monthProjects = serializeProjects(ctx, monthRows).map((p) => {
    const ptasks = ctx.db.select().from(task).where(eq(task.projectId, p.id)).all() as EngineTask[];
    const ep = { ...p, objectiveTitle: null, objectiveCriticality: null, blocked: false, waitingOn: [] };
    return {
      projectId: p.id,
      title: p.title,
      domainId: p.domainIds[0] ?? null,
      status: p.status,
      ...projectProgress(ep as EngineProject, ptasks, today, calendar), // D-180: totalMin, doneMin, expectedMin, deltaMin
      // D-118: left to do this week to be on time on Sunday evening (none for a finished or paused project).
      weekToDoMin:
        p.status === 'active' ? projectWeekToDoMin(ep as EngineProject, ptasks, today, calendar) : 0,
    };
  });

  return {
    isoWeek,
    label: frWeekRange(isoWeek),
    plan: plan
      ? { id: plan.id, status: plan.status, proposedAt: plan.proposedAt, validatedAt: plan.validatedAt }
      : null,
    tasks,
    remaining: tasks.filter((t) => !t.done).length,
    bonusOpen,
    budget: { budgetMin, doneMin, plannedMin, usedMin, ...budgetStatus(usedMin, budgetMin) },
    doneMin,
    drift,
    experiences: { done: experiences, target: s['experience.target'], month: expMonth },
    monthProjects,
    domainMix,
    focusBoard: getWeekFocusBoard(ctx, isoWeek), // D-213
  };
}
