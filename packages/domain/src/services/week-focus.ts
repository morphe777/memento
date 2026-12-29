// D-175 (user request 21/11/2026): « Cap de la semaine », the 2 aims the week's plan stands for: where the plan
// puts its time (projects by planned minutes), told as the result to get out of it this week. Written on Monday
// morning (worker, after the plan) or on demand (↻), kept in week_plan.focus; never computed when a page opens.
// Without AI, or when it fails: the titles of the 2 projects with the most planned time. Editable by hand.
// D-213 (user request 20/12/2026): « Focus de la semaine ». The projects of the plan by planned time (experiences
// aside, like the budget), pinned ones first; the first N (setting) are the focus, the cap has one line per focus.
// The cap knows the focus it was written for: once the focus changes it is « à revoir » (the interface rewrites it).
import { and, eq, inArray, ne, schema } from '@memento/db';
import { z } from 'zod';
import { DATA_RULE, dataBlock } from '../ai/prompts.ts';
import { parseJsonObject } from '../ai/propose.ts';
import type { Llm } from '../ai/providers.ts';
import { audit, type Ctx, ctxNowIso, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import { capOutdated, nextPins, rankedLines, rankFocus, shownCap } from '../rules/focus.ts';
import { getSettings } from '../settings.ts';
import { assertWeek } from './planning.ts';
import { getOrCreatePlan, getPlanRow } from './unplanned.ts';

const { weekPlan, weekPlanItem, task, project, objective } = schema;

/** D-213: the number of focus of the week (setting, 1 to 3). */
export const weekFocusCount = (ctx: Ctx) => getSettings(ctx)['focus.week_count'];
/** An aim is a few words: longer ones are cut. */
export const FOCUS_TEXT_MAX = 80;

export type WeekFocus = NonNullable<typeof weekPlan.$inferSelect.focus>;

/**
 * The projects of the week's plan (planned items, done or not, not cancelled, experiences aside), most planned time
 * first, then the pinned ones moved up (D-213).
 */
export function weekFocusFacts(ctx: Ctx, isoWeek: string) {
  assertWeek(isoWeek);
  const plan = getPlanRow(ctx, isoWeek);
  const rows = plan
    ? ctx.db
        .select({ t: task })
        .from(weekPlanItem)
        .innerJoin(task, eq(task.id, weekPlanItem.taskId))
        .where(
          and(
            eq(weekPlanItem.weekPlanId, plan.id),
            eq(weekPlanItem.kind, 'week'),
            ne(task.status, 'cancelled'),
            eq(task.isExperience, false), // D-213 (RB-09): experiences are followed apart
          ),
        )
        .all()
        .map((r) => r.t)
    : [];
  const ids = [...new Set(rows.map((t) => t.projectId).filter((x): x is string => !!x))];
  const projects = ids.length ? ctx.db.select().from(project).where(inArray(project.id, ids)).all() : [];
  const objIds = projects.map((p) => p.objectiveId).filter((x): x is string => !!x);
  const objectives = objIds.length
    ? ctx.db.select().from(objective).where(inArray(objective.id, objIds)).all()
    : [];
  const out = projects.map((p) => {
    const mine = rows.filter((t) => t.projectId === p.id);
    const o = objectives.find((x) => x.id === p.objectiveId);
    return {
      id: p.id,
      title: p.title,
      plannedMin: mine.reduce((a, t) => a + (t.durationMin ?? 0), 0),
      motive: p.motive,
      successCriterion: p.successCriterion,
      monthProject: !!p.monthFlag && !p.monthBonus, // D-208
      domainId: p.primaryDomainId,
      objectiveTitle: o?.title ?? null,
      taskCount: mine.length,
      leftMin: mine.filter((t) => t.status !== 'done').reduce((a, t) => a + (t.durationMin ?? 0), 0),
      leftCount: mine.filter((t) => t.status !== 'done').length,
      objective: o ? { title: o.title, motive: o.motive } : null,
      tasks: mine.map((t) => ({ title: t.title, done: t.status === 'done' })),
    };
  });
  out.sort((a, b) => b.plannedMin - a.plannedMin || a.title.localeCompare(b.title, 'fr'));
  const inbox = rows.filter((t) => !t.projectId);
  const inboxMin = inbox.reduce((a, t) => a + (t.durationMin ?? 0), 0);
  const count = weekFocusCount(ctx);
  const ranked = rankFocus(out, plan?.pins ?? [], count);
  return {
    isoWeek,
    budgetMin: plan?.budgetMin ?? null,
    count,
    projects: ranked.map((r) => r.item),
    ranked,
    inboxMin,
    inbox: {
      plannedMin: inboxMin,
      taskCount: inbox.length,
      leftMin: inbox.filter((t) => t.status !== 'done').reduce((a, t) => a + (t.durationMin ?? 0), 0),
      leftCount: inbox.filter((t) => t.status !== 'done').length,
    },
    plan,
  };
}

type Facts = ReturnType<typeof weekFocusFacts>;

/** D-213: the ids of the focus, in order. */
const focusIds = (f: Facts) => f.ranked.filter((r) => r.focus).map((r) => r.item.id);

/** Without AI: the titles of the projects of the focus. */
export const plainWeekFocus = (f: Facts) =>
  f.projects.slice(0, f.count).map((p) => ({ text: p.title, projectId: p.id }));

const clean = (text: string) => text.trim().replace(/\s+/g, ' ').slice(0, FOCUS_TEXT_MAX);

/** Sent to the provider: strict structured outputs need every field required. */
const AI_SCHEMA = z.object({
  items: z.array(z.object({ text: z.string(), projectId: z.string().nullable() })),
});
/** Read leniently: a model may leave out projectId. */
const AI_OUTPUT = z.object({
  items: z.array(z.object({ text: z.string(), projectId: z.string().nullable().optional() })),
});

/**
 * User report 25/11/2026: a model leaked the rest of its JSON into the text (« Rencontrer l'officiant",
 * "projectId":"… »). A line stops at the first straight double quote (French text uses « »); a project id found in
 * the leak is kept as the link.
 */
function unleak(text: string, projectId: string | null | undefined) {
  const at = text.indexOf('"');
  if (at < 0) return { text, projectId: projectId ?? null };
  const leaked = /"projectId"\s*:\s*"([0-9a-f-]{36})"/.exec(`${text.slice(at)}"`)?.[1] ?? null;
  return { text: text.slice(0, at), projectId: projectId ?? leaked };
}

async function aiWeekFocus(ctx: Ctx, f: Facts, llm: Llm) {
  const s = getSettings(ctx);
  const { text } = await llm({
    task: 'week-focus',
    system: `${s['ai.prompt.system']}\n\nRéponds uniquement par un objet JSON {"items": [{"text": string, "projectId": string | null}]}.\n\n${DATA_RULE}`,
    user: `${s['ai.prompt.week_focus']}\n\nDonnées (JSON, durées en minutes) :\n${dataBlock({
      isoWeek: f.isoWeek,
      budgetMin: f.budgetMin,
      count: f.count,
      focus: f.projects.slice(0, f.count).map(({ domainId: _d, ...p }) => p),
      inboxMin: f.inboxMin,
      userContext: s['ai.instructions'].trim() || null,
    })}`,
    schema: z.toJSONSchema(AI_SCHEMA) as Record<string, unknown>,
  });
  const out = AI_OUTPUT.safeParse(parseJsonObject(text));
  const known = new Set(f.projects.map((p) => p.id));
  const items = out.success
    ? out.data.items
        .map((i) => unleak(i.text, i.projectId))
        .map((i) => ({
          text: clean(i.text),
          projectId: i.projectId && known.has(i.projectId) ? i.projectId : null,
        }))
        .filter((i) => i.text)
        .slice(0, f.count)
    : [];
  if (!items.length)
    throw new DomainError('AI_BAD_ANSWER', "La réponse de l'IA ne respecte pas le format attendu.");
  return items;
}

function saveFocus(ctx: Ctx, isoWeek: string, focus: WeekFocus) {
  return tx(ctx, () => {
    const plan = getOrCreatePlan(ctx, isoWeek);
    ctx.db
      .update(weekPlan)
      .set({ focus, updatedAt: ctxNowIso(ctx) })
      .where(eq(weekPlan.id, plan.id))
      .run();
    audit(ctx, 'week_plan', plan.id, 'update', { focus: plan.focus }, { focus });
    return focus;
  });
}

/**
 * Writes the aims of the week from its plan: by the AI when `llm` is given (null: no AI), else, or when it fails,
 * the plain ones (`aiError` then says why). Nothing planned: no aim.
 */
export async function refreshWeekFocus(ctx: Ctx, isoWeek: string, llm: Llm | null) {
  const f = weekFocusFacts(ctx, isoWeek);
  let items: WeekFocus['items'] = plainWeekFocus(f);
  let source: WeekFocus['source'] = 'plain';
  let aiError: string | null = null;
  if (llm && f.projects.length) {
    try {
      items = await aiWeekFocus(ctx, f, llm);
      source = 'ai';
    } catch (e) {
      aiError = (e as Error).message;
    }
  }
  const top = focusIds(f);
  return { focus: saveFocus(ctx, isoWeek, { items, source, at: ctxNowIso(ctx), top }), aiError };
}

/** By hand: N lines at most (one per focus, in order); an empty one leaves its focus without a line (D-214). */
export function setWeekFocus(ctx: Ctx, isoWeek: string, texts: string[]) {
  assertWeek(isoWeek);
  const f = weekFocusFacts(ctx, isoWeek);
  const items = rankedLines(texts.map(clean), f.count).map((text) => ({ text, projectId: null }));
  return shownCap(saveFocus(ctx, isoWeek, { items, source: 'me', at: ctxNowIso(ctx), top: focusIds(f) }));
}

/**
 * D-213: « Focus de la semaine », ready to display: the projects of the plan in focus order (pinned first), with
 * their planned time and share, the Inbox apart (never a focus), and the cap with whether it is still up to date.
 */
export function getWeekFocusBoard(ctx: Ctx, isoWeek: string) {
  const f = weekFocusFacts(ctx, isoWeek);
  const totalMin = f.projects.reduce((a, p) => a + p.plannedMin, 0) + f.inboxMin;
  const pct = (m: number) => (totalMin ? Math.round((m / totalMin) * 100) : 0);
  const cap = f.plan?.focus ?? null;
  const top = focusIds(f);
  // A line goes with its project; a line without one (written by hand) with the focus of the same rank.
  const capLine = (id: string, rank: number) =>
    cap?.items.find((i) => i.projectId === id)?.text ??
    (cap?.items[rank - 1] && !cap.items[rank - 1]!.projectId ? cap.items[rank - 1]!.text || null : null);
  const experienceMin = f.plan
    ? ctx.db
        .select({ d: task.durationMin })
        .from(weekPlanItem)
        .innerJoin(task, eq(task.id, weekPlanItem.taskId))
        .where(
          and(
            eq(weekPlanItem.weekPlanId, f.plan.id),
            eq(weekPlanItem.kind, 'week'),
            ne(task.status, 'cancelled'),
            eq(task.isExperience, true),
          ),
        )
        .all()
        .reduce((a, r) => a + (r.d ?? 0), 0)
    : 0;
  return {
    isoWeek,
    count: f.count,
    totalMin,
    experienceMin,
    entries: f.ranked.map((r) => ({
      projectId: r.item.id,
      title: r.item.title,
      objectiveTitle: r.item.objectiveTitle,
      domainId: r.item.domainId,
      plannedMin: r.item.plannedMin,
      pct: pct(r.item.plannedMin),
      taskCount: r.item.taskCount,
      leftMin: r.item.leftMin,
      leftCount: r.item.leftCount,
      rank: r.rank,
      focus: r.focus,
      pinned: r.pinned,
      out: r.out,
      capLine: r.focus ? capLine(r.item.id, r.rank) : null,
    })),
    inbox: { ...f.inbox, pct: pct(f.inboxMin) },
    cap: cap && {
      ...shownCap(cap),
      // A cap written before D-213 knows no focus: rewritten once, unless written by hand.
      outdated: capOutdated(cap.top ?? (cap.source === 'me' ? top : []), top),
    },
    /** No cap yet while something is planned: to write. */
    toWrite: !cap && top.length > 0,
  };
}

/** D-213: pin (★) or unpin a project of the week's plan; as many as the number of focus. */
export function pinWeekFocus(ctx: Ctx, isoWeek: string, projectId: string, pinned: boolean) {
  assertWeek(isoWeek);
  const f = weekFocusFacts(ctx, isoWeek);
  const pins = nextPins(
    f.plan?.pins ?? [],
    projectId,
    pinned,
    f.count,
    f.projects.map((p) => p.id),
  );
  tx(ctx, () => {
    const plan = getOrCreatePlan(ctx, isoWeek);
    ctx.db
      .update(weekPlan)
      .set({ pins, updatedAt: ctxNowIso(ctx) })
      .where(eq(weekPlan.id, plan.id))
      .run();
    audit(ctx, 'week_plan', plan.id, 'update', { pins: plan.pins ?? [] }, { pins });
  });
  return getWeekFocusBoard(ctx, isoWeek);
}

export const getWeekFocus = (ctx: Ctx, isoWeek: string): WeekFocus | null => {
  assertWeek(isoWeek);
  const focus = getPlanRow(ctx, isoWeek)?.focus;
  return focus ? shownCap(focus) : null;
};
