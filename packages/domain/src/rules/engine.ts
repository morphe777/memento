// Monday proposal engine. Pure and deterministic: same input = same output (Q-25).
import {
  addDays,
  daysBetween,
  fmtMin,
  frDay,
  frMonth,
  frShort,
  monthEnd,
  monthOf,
  parisDate,
  weekMonday,
  weekSunday,
} from '../time.ts';
import { availableTaskIds } from './availability.ts';
import { delayMin, type PaceCalendar, plannedToDateMin, weekToDoMin } from './delay.ts';
import { type InboxAge, type InboxAgeThresholds, inboxAge } from './inbox-age.ts';
import { budgetMinutes, budgetStatus } from './tasks.ts';

/** CH-05 guard-rail domains (by name, D-15). */
export const GUARDED_DOMAIN_NAMES = ['Santé', 'Famille'] as const;

export interface EngineDomain {
  id: string;
  name: string;
  priorityRank: number;
  weight: number;
}

export interface EngineProject {
  id: string;
  title: string;
  status: string;
  objectiveId: string | null;
  objectiveTitle: string | null;
  objectiveCriticality: number | null;
  domainIds: string[]; // primary first
  sequenceMode: 'sequential' | 'parallel';
  monthFlag: string | null;
  startDate: string | null;
  dueDate: string | null;
  replannedAt: string | null;
  replanDoneMin: number | null;
  /** DM-106: informative only (kept for compatibility), never excludes the project. */
  blocked: boolean;
  /** DM-106: unfinished prerequisites (id + title): their tasks are proposed first. */
  waitingOn?: { id: string; title: string }[];
  importance?: 'low' | 'normal' | 'high';
  /** D-208: in its month as a bonus: not a month project for the engine. */
  monthBonus?: boolean;
}

/** API-15: at a close score, tasks of a project waiting for another come after those of its prerequisite. */
export const WAITING_FACTOR = 0.85;

/** D-53: project importance multiplies the value V (a « basse » Santé project can rank below a « haute » Famille one). */
export const IMPORTANCE_FACTOR = { low: 0.5, normal: 1, high: 1.5 } as const;

export interface EngineTask {
  id: string;
  projectId: string | null;
  title: string;
  durationMin: number | null;
  position: number;
  isFree: boolean;
  isExperience: boolean;
  status: 'todo' | 'done' | 'cancelled';
  dueDate: string | null;
  domainId: string | null;
  postponeCount: number;
  doneAt: string | null; // ISO timestamp
  /** D-116: an Inbox task with a recurrence rule (its next occurrence is created when it is done). */
  recurring?: boolean;
  /** D-182: the Paris day its age counts from (creation or last « Garder »); absent = no age. */
  since?: string;
}

export interface EngineWeights {
  value: number;
  urgency: number;
  delay: number;
  continuity: number;
  age: number;
}

export interface EngineInput {
  isoWeek: string;
  today: string;
  weights: EngineWeights;
  bonusCount: number;
  considerAlsoCount: number;
  budgetMin: number;
  experienceTarget: number;
  /** R-02 (D-154): the target is per calendar month; the month of the week (its Thursday's, D-142). */
  experienceMonth: string;
  /** Experiences done in that month. */
  experiencesDone: number;
  /** Minutes done per domain id over guards.window_weeks (CH-05). */
  guardDomainMinutes: Record<string, number>;
  domains: EngineDomain[];
  projects: EngineProject[];
  tasks: EngineTask[];
  taskDeps: { taskId: string; dependsOnTaskId: string; dependsOnStatus?: 'todo' | 'done' | 'cancelled' }[];
  /** D-118: time available per day for the delay; absent = every day weighs the same. */
  paceCalendar?: PaceCalendar;
  /** F2 (D-137): what is already done in the planned week; it counts in its load. Absent = nothing done. */
  doneInWeek?: DoneInWeek;
  /** D-182: thresholds of the age of Inbox tasks; absent = no age shown. */
  inboxAge?: InboxAgeThresholds;
}

export interface DoneInWeek {
  count: number;
  experiences: number;
  /** Budget minutes done (experiences aside, RB-09). */
  workMin: number;
  /** By primary domain, experiences included. */
  mix: { domainId: string | null; minutes: number }[];
  projectIds: string[];
}

const NOTHING_DONE: DoneInWeek = { count: 0, experiences: 0, workMin: 0, mix: [], projectIds: [] };

export type Selection = 'week' | 'bonus';

export interface ScoreParts {
  V: number;
  U: number;
  R: number;
  C: number;
  A: number;
  D: number;
}

export interface ScoredTask {
  taskId: string;
  score: number;
  parts: ScoreParts;
  mandatory: boolean;
  why: string;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const round3 = (x: number) => Math.round(x * 1000) / 1000;

function projectMinutes(tasks: EngineTask[]) {
  const live = tasks.filter((t) => t.status !== 'cancelled');
  return {
    totalMin: live.reduce((s, t) => s + (t.durationMin ?? 0), 0),
    doneMin: live.filter((t) => t.status === 'done').reduce((s, t) => s + (t.durationMin ?? 0), 0),
  };
}

const delayInput = (p: EngineProject, tasks: EngineTask[], today: string, calendar?: PaceCalendar) => ({
  ...projectMinutes(tasks),
  startDate: p.startDate,
  dueDate: p.dueDate,
  monthFlag: p.monthFlag,
  replannedAt: p.replannedAt,
  replanDoneMin: p.replanDoneMin,
  today,
  calendar,
});

/** R-06 / D-118 delay (minutes, negative = late) for a month project, at a given date. */
export function projectDelayMin(
  p: EngineProject,
  tasks: EngineTask[],
  today: string,
  calendar?: PaceCalendar,
): number {
  return delayMin(delayInput(p, tasks, today, calendar));
}

/**
 * D-180: what the delay bar draws: the work of the project (`totalMin`), what is done (`doneMin`), what the
 * calendar expects at that date (`expectedMin`); `deltaMin` = done − expected, as R-06.
 */
export function projectProgress(
  p: EngineProject,
  tasks: EngineTask[],
  today: string,
  calendar?: PaceCalendar,
): { totalMin: number; doneMin: number; expectedMin: number; deltaMin: number } {
  const i = delayInput(p, tasks, today, calendar);
  const expectedMin = plannedToDateMin(i);
  return { totalMin: i.totalMin, doneMin: i.doneMin, expectedMin, deltaMin: i.doneMin - expectedMin };
}

/** D-118: minutes left to do this week for the project to be on time on Sunday evening. */
export function projectWeekToDoMin(
  p: EngineProject,
  tasks: EngineTask[],
  today: string,
  calendar?: PaceCalendar,
): number {
  return weekToDoMin(delayInput(p, tasks, today, calendar));
}

interface Prepared {
  input: EngineInput;
  domainById: Map<string, EngineDomain>;
  projectById: Map<string, EngineProject>;
  tasksByProject: Map<string, EngineTask[]>;
  inboxTasks: EngineTask[];
  /** D-178: the envies (experience tasks outside projects): never proposed, chosen by hand only. */
  envies: EngineTask[];
  monday: string;
  sunday: string;
  month: string;
  /** D-79: the month(s) of the week: two when it straddles a month end (both count as month projects). */
  months: string[];
  /** DM-106: eligible projects waiting for each prerequisite (prerequisite id → titles of the waiting ones). */
  awaitedBy: Map<string, string[]>;
}

// D-42: month projects (actif) and the backlog (prêt) can feed the week; ideas and paused projects cannot.
// DM-106: a project waiting for another one stays eligible (a dependency never blocks).
const eligibleProject = (p: EngineProject) => p.status === 'active' || p.status === 'ready';

const inMonth = (P: Prepared, p: EngineProject) => !!p.monthFlag && P.months.includes(p.monthFlag);
const isMonthProject = (P: Prepared, p: EngineProject) => inMonth(P, p) && !p.monthBonus;
/** D-208 */
const isBonusProject = (P: Prepared, p: EngineProject) => inMonth(P, p) && !!p.monthBonus;

function prepare(input: EngineInput): Prepared {
  const tasksByProject = new Map<string, EngineTask[]>();
  const inboxTasks: EngineTask[] = [];
  const envies: EngineTask[] = [];
  for (const t of input.tasks) {
    if (t.projectId === null) (t.isExperience ? envies : inboxTasks).push(t);
    else tasksByProject.set(t.projectId, [...(tasksByProject.get(t.projectId) ?? []), t]);
  }
  const monday = weekMonday(input.isoWeek);
  const awaitedBy = new Map<string, string[]>();
  for (const p of input.projects)
    if (eligibleProject(p))
      for (const w of p.waitingOn ?? []) awaitedBy.set(w.id, [...(awaitedBy.get(w.id) ?? []), p.title]);
  return {
    input,
    awaitedBy,
    domainById: new Map(input.domains.map((d) => [d.id, d])),
    projectById: new Map(input.projects.map((p) => [p.id, p])),
    tasksByProject,
    inboxTasks,
    envies,
    monday,
    sunday: weekSunday(input.isoWeek),
    month: monthOf(monday),
    months: [...new Set([monthOf(monday), monthOf(weekSunday(input.isoWeek))])],
  };
}

function scoreTask(P: Prepared, t: EngineTask): ScoredTask {
  const { input } = P;
  const project = t.projectId ? P.projectById.get(t.projectId) : undefined;
  // V value: primary weight + 50 % of the others (DM-84), × criticality / 3 (no objective: × 1/3). Capped at 1.
  const domainIds = project ? project.domainIds : t.domainId ? [t.domainId] : [];
  const weights = domainIds.map((id) => P.domainById.get(id)?.weight ?? 0);
  const rawV = weights.length ? weights[0] + 0.5 * weights.slice(1).reduce((a, b) => a + b, 0) : 0.5;
  const crit = project?.objectiveCriticality ?? 1;
  const V = clamp01(rawV) * (crit / 3) * IMPORTANCE_FACTOR[project?.importance ?? 'normal'];
  // U urgency: 1 if deadline ≤ 7 days from Monday, linear down to 0 at 30 days.
  const deadline = t.dueDate ?? project?.dueDate ?? null;
  let U = 0;
  if (deadline) {
    const d = daysBetween(P.monday, deadline);
    U = d <= 7 ? 1 : d >= 30 ? 0 : (30 - d) / 23;
  }
  // R delay: month projects only, (planned − done) ÷ project hours, [0, 1].
  let R = 0;
  let lateMin = 0;
  if (project && isMonthProject(P, project)) {
    const ptasks = P.tasksByProject.get(project.id) ?? [];
    const { totalMin } = projectMinutes(ptasks);
    lateMin = Math.max(0, -projectDelayMin(project, ptasks, P.input.today, P.input.paceCalendar));
    R = totalMin > 0 ? clamp01(lateMin / totalMin) : 0;
  }
  // C continuity: a task of the project done during the 2 previous weeks.
  let C = 0;
  if (project) {
    const since = addDays(P.monday, -14);
    C = (P.tasksByProject.get(project.id) ?? []).some(
      (x) =>
        x.status === 'done' &&
        !!x.doneAt &&
        parisDate(new Date(x.doneAt)) >= since &&
        parisDate(new Date(x.doneAt)) < P.monday, // M-01: Paris day
    )
      ? 1
      : 0;
  }
  const A = Math.min(1, t.postponeCount / 3);
  const D = (t.durationMin ?? 60) / 60;
  const w = input.weights;
  const parts = { V, U, R, C, A, D };
  const waiting = project?.waitingOn ?? [];
  const raw = (w.value * V + w.urgency * U + w.delay * R + w.continuity * C + w.age * A) / D;
  const score = round3(waiting.length ? raw * WAITING_FACTOR : raw);
  const awaited = project ? (P.awaitedBy.get(project.id) ?? []) : [];
  const mandatory = !!t.dueDate && t.dueDate <= P.sunday;

  // Why: one line from the dominant component (step 7).
  let why: string;
  if (mandatory && t.dueDate) {
    why =
      t.dueDate < P.monday
        ? `En retard depuis le ${frShort(t.dueDate)}`
        : `Échéance ${frDay(t.dueDate)} ${frShort(t.dueDate)}`;
  } else if (t.isExperience && input.experiencesDone < input.experienceTarget) {
    why = `Expériences : ${input.experiencesDone} / ${input.experienceTarget} en ${frMonth(input.experienceMonth)}`;
  } else if (waiting.length) {
    why = `Attend « ${waiting[0].title} » : termine-le d'abord`; // API-15
  } else if (awaited.length) {
    why = `À finir d'abord : « ${awaited[0]} » l'attend`;
  } else {
    const contrib: [string, number][] = [
      ['A', w.age * A],
      ['R', w.delay * R],
      ['U', w.urgency * U],
      ['C', w.continuity * C],
      ['V', w.value * V],
    ];
    const [key, val] = contrib.reduce((best, c) => (c[1] > best[1] ? c : best));
    // D-116: nothing worth saying (no deadline, delay, continuity…) = no line at all.
    if (val === 0) why = '';
    else if (key === 'A') why = `Reportée ${t.postponeCount} fois`;
    else if (key === 'R') why = `Projet du mois, ${fmtMin(lateMin)} de retard`;
    else if (key === 'U' && deadline)
      why = t.dueDate ? `Échéance ${frShort(deadline)}` : `Échéance du projet : ${frShort(deadline)}`;
    else if (key === 'C') why = 'Suite logique : projet entamé';
    else if (project?.importance === 'high') why = 'Projet d’importance haute';
    else why = ''; // D-116: no « Famille = priorité n°2 », the domain is already the colour of the card
  }
  return { taskId: t.id, score, parts, mandatory, why };
}

/** Step 1 + 3: candidates (available todo tasks of active projects, or Inbox) with their scores. */
export function scoreCandidates(input: EngineInput): ScoredTask[] {
  const P = prepare(input);
  const out: ScoredTask[] = [];
  for (const t of P.inboxTasks) if (t.status === 'todo') out.push(scoreTask(P, t));
  for (const p of input.projects) {
    if (!eligibleProject(p)) continue;
    const ptasks = P.tasksByProject.get(p.id) ?? [];
    const avail = availableTaskIds(ptasks, p.sequenceMode, new Set(), input.taskDeps);
    for (const t of ptasks) if (avail.has(t.id)) out.push(scoreTask(P, t));
  }
  return out.sort((a, b) => b.score - a.score || a.taskId.localeCompare(b.taskId));
}

/** RB-06, D-17: due this week too, and waiting only for tasks already pre-checked: pre-checked after them. */
function dueAfter(P: Prepared, free: ScoredTask[]): ScoredTask[] {
  const chosen = new Set(free.map((s) => s.taskId));
  const added: ScoredTask[] = [];
  for (let before = -1; before !== added.length; ) {
    before = added.length;
    for (const p of P.input.projects) {
      if (!eligibleProject(p)) continue;
      const ptasks = P.tasksByProject.get(p.id) ?? [];
      const avail = availableTaskIds(ptasks, p.sequenceMode, chosen, P.input.taskDeps);
      for (const t of ptasks) {
        if (!avail.has(t.id) || chosen.has(t.id) || !t.dueDate || t.dueDate > P.sunday) continue;
        chosen.add(t.id);
        added.push(scoreTask(P, t));
      }
    }
  }
  return added;
}

export interface Proposal {
  week: { taskId: string; score: number; why: string }[];
  bonus: { taskId: string; score: number; why: string }[];
}

/**
 * Initial selection (step 6 + 8): only mandatory tasks are pre-checked in "Semaine"; the next best
 * `bonusCount` tasks of the retained projects (month projects first) are pre-placed in "Bonus" (decision D-17).
 */
export function propose(input: EngineInput): Proposal {
  const P = prepare(input);
  const scored = scoreCandidates(input);
  const free = scored.filter((s) => s.mandatory);
  const week = [...free, ...dueAfter(P, free)].map(({ taskId, score, why }) => ({ taskId, score, why }));
  const weekIds = new Set(week.map((w) => w.taskId));
  const page = buildPlanningPage(input, new Map(free.map((w) => [w.taskId, 'week' as Selection])));
  const visibleIds = page.groups
    .filter((g) => g.key !== 'inbox')
    .flatMap((g) => g.cards.flatMap((c) => c.tasks.filter((t) => !t.locked).map((t) => t.taskId)));
  const visible = new Set(visibleIds);
  const projectOf = new Map(input.tasks.map((t) => [t.id, t.projectId]));
  const ofBonusProject = (taskId: string) => {
    const p = P.projectById.get(projectOf.get(taskId) ?? '');
    return !!p && isBonusProject(P, p);
  };
  const bonus = scored
    .filter(
      (s) =>
        !weekIds.has(s.taskId) &&
        visible.has(s.taskId) &&
        !P.input.tasks.find((t) => t.id === s.taskId)?.isExperience,
    )
    // D-208: the projects put in bonus for the month come first.
    .sort((a, b) => Number(ofBonusProject(b.taskId)) - Number(ofBonusProject(a.taskId)))
    .slice(0, input.bonusCount)
    .map(({ taskId, score }) => ({ taskId, score, why: 'Bonus suggéré par le moteur' }));
  return { week, bonus };
}

export interface PageTask {
  taskId: string;
  title: string;
  durationMin: number | null;
  isExperience: boolean;
  postponeCount: number;
  score: number;
  why: string;
  mandatory: boolean;
  locked: boolean;
  selection: Selection | null;
  /** D-116: discreet icon on the row. */
  recurring: boolean;
  /** D-182: an Inbox task waiting too long (shown, never folded). */
  age: InboxAge;
}

export interface PageCard {
  projectId: string | null;
  title: string;
  domainId: string | null;
  objectiveId: string | null;
  objectiveTitle: string | null;
  /** DM-106: « Attend « X » » shown on the card (titles of unfinished prerequisites). */
  waitingOn: string[];
  tasks: PageTask[];
  hidden: { taskId: string; title: string; durationMin: number | null }[];
  /** The folded tasks, selectable too (D-207: those of a project when they wait for nothing, else locked). */
  hiddenTasks: PageTask[];
  /** Inbox only: folded tasks whose deadline falls this week or earlier (warning on the fold). */
  hiddenDueCount: number;
  /** D-116, Inbox only: recurring tasks due after the week (not chosen), shown on demand by the page. */
  laterRecurring: PageTask[];
  /** D-112: month projects only, ahead (+) / late (−) on their pace (R-06), to choose which one to push. */
  deltaMin: number | null;
}

/** Inbox bin shows this many tasks (closest deadlines first); chosen tasks always stay visible (D-37). */
export const INBOX_VISIBLE = 3;
/** D-178: « Envies » shows 5 of them, the others folded. */
export const ENVIES_VISIBLE = 5;

export interface PageGroup {
  key: 'inbox' | 'month' | 'bonus' | 'consider' | 'envies';
  name: string;
  hint: string;
  countLabel: string;
  cards: PageCard[];
}

/**
 * D-112: like Planifier › Mois (D-108), three levels — critical (red), warn (orange), info (grey) — and `items`
 * for the tasks / projects concerned (a clickable list).
 */
export interface Alert {
  level: 'critical' | 'warn' | 'info' | 'ok';
  code: string;
  text: string;
  items?: { id: string; title: string; type: 'task' | 'project' }[];
}

/** D-112: a budget overrun above this share of the budget is critical. */
export const WEEK_OVER_CRITICAL = 0.1;

export interface PlanningPage {
  groups: PageGroup[];
  /** D-79: the other eligible projects (not shown in a group), for « + Tâche d'un autre projet ». */
  more: PageCard[];
  /**
   * F2 (D-137): the load of the week = done in the week + planned still to do (« Semaine » tasks), against the
   * budget. `remainingMin` = budget left for new tasks; nothing left once what is done reaches the budget.
   */
  budget: {
    budgetMin: number;
    doneMin: number;
    plannedMin: number;
    usedMin: number;
    overMin: number;
    remainingMin: number;
  };
  /** `week`: « Semaine » tasks still to do; `done`: tasks done in the week. */
  counts: { week: number; done: number; experiences: number; bonus: number };
  alerts: Alert[];
  mix: { domainId: string | null; minutes: number }[];
}

/** Step 5 (V-16): number of visible tasks for a month project, from its weekly share of remaining work. */
function monthVisibleCount(
  P: Prepared,
  p: EngineProject,
  ptasks: EngineTask[],
  ordered: EngineTask[],
): number {
  const remaining = ptasks.filter((t) => t.status === 'todo').reduce((s, t) => s + (t.durationMin ?? 0), 0);
  const end = monthEnd(p.monthFlag ?? P.month);
  const weeksLeft = Math.max(1, Math.ceil((daysBetween(P.monday, end) + 1) / 7));
  const perWeek = remaining / weeksLeft;
  let k = 0;
  let cum = 0;
  for (const t of ordered) {
    cum += t.durationMin ?? 60;
    if (cum > perWeek && k > 0) break;
    k += 1;
  }
  return Math.min(3, Math.max(1, k));
}

/** Builds the "Planifier la semaine" page (ready-to-display endpoint) for the current selection. */
export function buildPlanningPage(input: EngineInput, chosen: Map<string, Selection>): PlanningPage {
  const P = prepare(input);
  const chosenSet = new Set(chosen.keys());
  const scoreOf = new Map<string, ScoredTask>();
  const allScored = (t: EngineTask) => {
    let s = scoreOf.get(t.id);
    if (!s) {
      s = scoreTask(P, t);
      scoreOf.set(t.id, s);
    }
    return s;
  };
  const row = (t: EngineTask, locked: boolean): PageTask => {
    const s = allScored(t);
    return {
      taskId: t.id,
      title: t.title,
      durationMin: t.durationMin,
      isExperience: t.isExperience,
      postponeCount: t.postponeCount,
      score: s.score,
      why: locked ? 'Après la tâche précédente' : s.why,
      mandatory: s.mandatory,
      locked,
      selection: locked ? null : (chosen.get(t.id) ?? null),
      recurring: !!t.recurring,
      age:
        input.inboxAge && t.since
          ? inboxAge({ ...t, recurring: !!t.recurring, since: t.since }, input.today, input.inboxAge)
          : null,
    };
  };

  // Inbox: candidates sorted by deadline then score; the first INBOX_VISIBLE (plus chosen ones) are shown.
  const inboxSorted = P.inboxTasks
    .filter((t) => t.status === 'todo')
    .sort(
      (a, b) =>
        (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
        allScored(b).score - allScored(a).score ||
        a.id.localeCompare(b.id),
    );
  // D-116: a recurring task due after the week is a future occurrence: off the list unless chosen.
  const isLater = (t: EngineTask) =>
    !!t.recurring && !!t.dueDate && t.dueDate > P.sunday && !chosen.has(t.id);
  const laterRecurring = inboxSorted.filter(isLater).map((t) => row(t, false));
  const inboxRows = inboxSorted.filter((t) => !isLater(t)).map((t) => row(t, false));
  // D-182: a task waiting too long is never folded.
  const inboxShown = inboxRows.filter((r, i) => i < INBOX_VISIBLE || r.selection || r.age);
  const inboxFolded = inboxRows.filter((r, i) => !(i < INBOX_VISIBLE || r.selection || r.age));
  const dueById = new Map(inboxSorted.map((t) => [t.id, t.dueDate]));
  // D-178: the envies, by title, no score nor reason (the engine never proposes them); folded like the Inbox.
  const envieRows = P.envies
    .filter((t) => t.status === 'todo')
    .sort((a, b) => a.title.localeCompare(b.title, 'fr') || a.id.localeCompare(b.id))
    .map((t) => ({ ...row(t, false), why: '' }));
  const envieShown = envieRows.filter((r, i) => i < ENVIES_VISIBLE || r.selection);
  const envieFolded = envieRows.filter((r, i) => !(i < ENVIES_VISIBLE || r.selection));

  const card = (p: EngineProject, visibleBase: number): { card: PageCard; best: number } => {
    const ptasks = P.tasksByProject.get(p.id) ?? [];
    const pending = ptasks
      .filter((t) => t.status === 'todo')
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const avail = availableTaskIds(ptasks, p.sequenceMode, chosenSet, input.taskDeps);
    let k = Math.min(visibleBase, pending.length);
    // Chosen tasks always stay visible; next task appears when all visible ones are chosen.
    while (k < pending.length && pending.slice(0, k).every((t) => chosenSet.has(t.id))) k += 1;
    while (k < pending.length && pending.slice(k).some((t) => chosenSet.has(t.id))) k += 1;
    const visible = pending.slice(0, k);
    const best = Math.max(
      0,
      ...pending.filter((t) => avail.has(t.id) || chosenSet.has(t.id)).map((t) => allScored(t).score),
    );
    return {
      best,
      card: {
        projectId: p.id,
        title: p.title,
        domainId: p.domainIds[0] ?? null,
        objectiveId: p.objectiveId,
        objectiveTitle: p.objectiveTitle,
        waitingOn: (p.waitingOn ?? []).map((w) => w.title),
        tasks: visible.map((t) => row(t, !avail.has(t.id) && !chosenSet.has(t.id))),
        hidden: pending.slice(k).map((t) => ({ taskId: t.id, title: t.title, durationMin: t.durationMin })),
        hiddenTasks: pending.slice(k).map((t) => row(t, !avail.has(t.id))),
        hiddenDueCount: 0,
        laterRecurring: [],
        deltaMin: isMonthProject(P, p) ? projectDelayMin(p, ptasks, input.today, input.paceCalendar) : null,
      },
    };
  };

  const eligible = input.projects.filter(
    (p) => eligibleProject(p) && (P.tasksByProject.get(p.id) ?? []).some((t) => t.status === 'todo'),
  );
  const monthCards = eligible
    .filter((p) => isMonthProject(P, p))
    .map((p) => {
      const ptasks = P.tasksByProject.get(p.id) ?? [];
      const ordered = ptasks.filter((t) => t.status === 'todo').sort((a, b) => a.position - b.position);
      return card(p, monthVisibleCount(P, p, ptasks, ordered));
    })
    .sort((a, b) => b.best - a.best || a.card.title.localeCompare(b.card.title));

  // D-208: the projects put in bonus for the month, apart.
  const bonusCards = eligible
    .filter((p) => isBonusProject(P, p))
    .map((p) => card(p, 1))
    .sort((a, b) => b.best - a.best || a.card.title.localeCompare(b.card.title));

  // "À considérer aussi": other active projects, top N by best score; CH-05 guard-rails first; chosen kept.
  const guarded = new Set(
    input.domains
      .filter(
        (d) =>
          (GUARDED_DOMAIN_NAMES as readonly string[]).includes(d.name) &&
          !(input.guardDomainMinutes[d.id] > 0),
      )
      .map((d) => d.id),
  );
  const others = eligible
    .filter((p) => !inMonth(P, p))
    .map((p) => ({ p, ...card(p, 1), guard: guarded.has(p.domainIds[0]) }))
    .filter((x) => x.card.tasks.some((t) => !t.locked || t.selection));
  others.sort(
    (a, b) =>
      Number(b.guard) - Number(a.guard) || b.best - a.best || a.card.title.localeCompare(b.card.title),
  );
  const considered = others.filter(
    (x, i) => i < input.considerAlsoCount || x.guard || x.card.tasks.some((t) => t.selection),
  );
  // D-79: « + Tâche d'un autre projet »: every other eligible project, all its pending tasks, by title.
  const consideredIds = new Set(considered.map((x) => x.p.id));
  const more = eligible
    .filter((p) => !inMonth(P, p) && !consideredIds.has(p.id))
    .map((p) => card(p, Number.POSITIVE_INFINITY).card)
    .sort((a, b) => a.title.localeCompare(b.title));

  const groups: PageGroup[] = [
    {
      key: 'inbox',
      name: 'Inbox',
      hint: '',
      countLabel: `${inboxRows.length} tâche${inboxRows.length > 1 ? 's' : ''}`,
      cards:
        inboxRows.length || laterRecurring.length
          ? [
              {
                projectId: null,
                title: 'Inbox',
                domainId: null,
                objectiveId: null,
                objectiveTitle: null,
                waitingOn: [],
                tasks: inboxShown,
                hidden: inboxFolded.map((r) => ({
                  taskId: r.taskId,
                  title: r.title,
                  durationMin: r.durationMin,
                })),
                hiddenTasks: inboxFolded,
                hiddenDueCount: inboxFolded.filter((r) => {
                  const due = dueById.get(r.taskId);
                  return !!due && due <= P.sunday;
                }).length,
                laterRecurring,
                deltaMin: null,
              },
            ]
          : [],
    },
    {
      key: 'month',
      name: 'Projets du mois',
      hint: P.months.length > 1 ? `semaine à cheval : ${P.months.map(frMonth).join(' et ')}` : '',
      countLabel: `${monthCards.length} projet${monthCards.length > 1 ? 's' : ''}`,
      cards: monthCards.map((c) => c.card),
    },
    ...(bonusCards.length
      ? [
          {
            key: 'bonus' as const,
            name: 'Projets en bonus',
            hint: "seulement si j'ai du temps en plus",
            countLabel: `${bonusCards.length} projet${bonusCards.length > 1 ? 's' : ''}`,
            cards: bonusCards.map((c) => c.card),
          },
        ]
      : []),
    {
      key: 'consider',
      name: 'À considérer aussi',
      hint: 'suggérés par le moteur, hors projets du mois',
      countLabel: `${considered.length} projet${considered.length > 1 ? 's' : ''}`,
      cards: considered.map((c) => c.card),
    },
    {
      key: 'envies',
      name: 'Envies',
      hint: 'à choisir toi-même, hors budget',
      countLabel: `${envieRows.length} envie${envieRows.length > 1 ? 's' : ''}`,
      cards: envieRows.length
        ? [
            {
              projectId: null,
              title: 'Envies',
              domainId: null,
              objectiveId: null,
              objectiveTitle: null,
              waitingOn: [],
              tasks: envieShown,
              hidden: envieFolded.map((r) => ({
                taskId: r.taskId,
                title: r.title,
                durationMin: r.durationMin,
              })),
              hiddenTasks: envieFolded,
              hiddenDueCount: 0,
              laterRecurring: [],
              deltaMin: null,
            },
          ]
        : [],
    },
  ];

  return { groups, more, ...summarize(input, chosen) };
}

/**
 * Live summary of a selection: budget (RB-09, RB-14), counts, alerts (§6), mix by primary domain.
 * F2 (D-137): the week's load is what is done in it plus the « Semaine » tasks still to do; a chosen task done in
 * another week does not count here (it counted in the week it was done).
 */
export function summarize(
  input: EngineInput,
  chosen: Map<string, Selection>,
): Omit<PlanningPage, 'groups' | 'more'> {
  const P = prepare(input);
  const done = input.doneInWeek ?? NOTHING_DONE;
  const taskById = new Map(input.tasks.map((t) => [t.id, t]));
  const weekTasks = [...chosen]
    .filter(([, k]) => k === 'week')
    .map(([id]) => taskById.get(id))
    .filter((t): t is EngineTask => !!t && t.status === 'todo');
  const plannedMin = budgetMinutes(weekTasks);
  const usedMin = done.workMin + plannedMin;
  const { overMin, remainingMin } = budgetStatus(usedMin, input.budgetMin);
  const domainOfTask = (t: EngineTask): string | null =>
    t.projectId ? (P.projectById.get(t.projectId)?.domainIds[0] ?? null) : t.domainId;
  const mixMap = new Map<string | null, number>(done.mix.map((m) => [m.domainId, m.minutes]));
  for (const t of weekTasks)
    mixMap.set(domainOfTask(t), (mixMap.get(domainOfTask(t)) ?? 0) + (t.durationMin ?? 0));
  const orderedDomains = [...input.domains].sort((a, b) => a.priorityRank - b.priorityRank);
  const mix = [
    ...orderedDomains.map((d) => ({ domainId: d.id as string | null, minutes: mixMap.get(d.id) ?? 0 })),
    { domainId: null, minutes: mixMap.get(null) ?? 0 },
  ];
  const experiences = weekTasks.filter((t) => t.isExperience).length + done.experiences;

  const alerts: Alert[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  if (input.budgetMin > 0 && done.workMin >= input.budgetMin) {
    // F2: the budget is a guard-rail on the mental load: what is done already uses it up.
    alerts.push({
      level: overMin > input.budgetMin * WEEK_OVER_CRITICAL ? 'critical' : 'warn',
      code: 'BUDGET_SPENT',
      text: `Plus de budget disponible : ${fmtMin(done.workMin)} déjà fait sur ${fmtMin(input.budgetMin)}${plannedMin ? `, et ${fmtMin(plannedMin)} encore prévu` : ''}. N'ajoute une tâche que si tu t'en sens capable.`,
    });
  } else if (overMin > 0) {
    alerts.push({
      level: overMin > input.budgetMin * WEEK_OVER_CRITICAL ? 'critical' : 'warn',
      code: 'BUDGET_OVER',
      text: `Dépassement de ${fmtMin(overMin)} au-delà de ${fmtMin(input.budgetMin)} (fait + prévu). Tu peux valider quand même.`,
    });
  }
  // D-112: a task due by Sunday (or already late) that is not in the week.
  const live = (t: EngineTask) => {
    const p = t.projectId ? P.projectById.get(t.projectId) : undefined;
    return t.status === 'todo' && (!t.projectId || (!!p && eligibleProject(p)));
  };
  const dueLeft = input.tasks.filter(
    (t) => live(t) && chosen.get(t.id) !== 'week' && !!t.dueDate && t.dueDate <= P.sunday,
  );
  if (dueLeft.length)
    alerts.push({
      level: 'critical',
      code: 'DUE_NOT_PLANNED',
      text: `${plural(dueLeft.length, 'tâche à échéance', 'tâches à échéance')} d'ici dimanche hors de la semaine`,
      items: dueLeft.map((t) => ({ id: t.id, title: t.title, type: 'task' })),
    });
  for (const name of GUARDED_DOMAIN_NAMES) {
    const d = input.domains.find((x) => x.name === name);
    if (d && !(mixMap.get(d.id) ?? 0)) {
      alerts.push({
        level: d.priorityRank === 1 ? 'critical' : 'warn',
        code: `EMPTY_${name === 'Santé' ? 'HEALTH' : 'FAMILY'}`,
        text:
          d.priorityRank === 1
            ? `${name}, ta priorité n°1 : rien de prévu cette semaine.`
            : `${name} : rien de prévu cette semaine.`,
      });
    }
  }
  // D-112: a month project with work left and nothing this week falls behind its pace (R).
  const planned = new Set([...weekTasks.map((t) => t.projectId), ...done.projectIds]);
  const idle = input.projects.filter(
    (p) =>
      eligibleProject(p) &&
      isMonthProject(P, p) &&
      !planned.has(p.id) &&
      (P.tasksByProject.get(p.id) ?? []).some((t) => t.status === 'todo'),
  );
  if (idle.length)
    alerts.push({
      level: 'warn',
      code: 'MONTH_PROJECT_IDLE',
      text: `${plural(idle.length, 'projet du mois', 'projets du mois')} sans tâche cette semaine`,
      items: idle.map((p) => ({ id: p.id, title: p.title, type: 'project' })),
    });
  if (experiences === 0) {
    const reached = input.experiencesDone >= input.experienceTarget;
    alerts.push({
      level: reached ? 'info' : 'warn',
      code: 'NO_EXPERIENCE',
      text: `Aucune expérience prévue (${input.experiencesDone} / ${input.experienceTarget} en ${frMonth(input.experienceMonth)}${reached ? ', cible atteinte' : ''}).`,
    });
  }
  const avoided = weekTasks.filter((t) => t.postponeCount >= 3);
  if (avoided.length)
    alerts.push({
      level: 'warn',
      code: 'AVOIDANCE',
      text:
        avoided.length === 1
          ? `« ${avoided[0]!.title} » reportée ${avoided[0]!.postponeCount} fois : à découper ?`
          : `${avoided.length} tâches reportées 3 fois ou plus : à découper ?`,
      items: avoided.map((t) => ({ id: t.id, title: t.title, type: 'task' })),
    });
  const rank = { critical: 0, warn: 1, info: 2, ok: 3 };
  alerts.sort((x, y) => rank[x.level] - rank[y.level]);
  if (alerts.length === 0)
    alerts.push({ level: 'ok', code: 'OK', text: 'Rien à signaler : semaine équilibrée.' });

  return {
    budget: { budgetMin: input.budgetMin, doneMin: done.workMin, plannedMin, usedMin, overMin, remainingMin },
    counts: {
      week: weekTasks.length,
      done: done.count,
      experiences,
      bonus: [...chosen.values()].filter((k) => k === 'bonus').length,
    },
    alerts,
    mix,
  };
}
