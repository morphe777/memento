// D-213 (user request 20/12/2026): « Focus du mois ». The objectives of the quarter in the urgency order Memento
// already computes (D-108; done ones never in the focus), pinned ones (★) first; the first N (setting) are the
// focus. « Cap du mois »: one line per focus, written by the AI (or plain titles), or by hand, like the week (D-175).
import { eq, inArray, schema } from '@memento/db';
import { z } from 'zod';
import { DATA_RULE, dataBlock } from '../ai/prompts.ts';
import { parseJsonObject } from '../ai/propose.ts';
import type { Llm } from '../ai/providers.ts';
import { audit, type Ctx, ctxNowIso, newId, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import { capOutdated, nextPins, rankedLines, rankFocus, shownCap } from '../rules/focus.ts';
import { getSettings, patchSettings } from '../settings.ts';
import { getMonthPlanningPage } from './month.ts';

const { monthFocus, objective } = schema;

export type MonthCap = NonNullable<typeof monthFocus.$inferSelect.cap>;

const CAP_TEXT_MAX = 80;
const clean = (text: string) => text.trim().replace(/\s+/g, ' ').slice(0, CAP_TEXT_MAX);

const assertMonth = (month: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new DomainError('INVALID_MONTH', `Mois invalide : ${month}`);
};

const getRow = (ctx: Ctx, month: string) =>
  ctx.db.select().from(monthFocus).where(eq(monthFocus.month, month)).get();

function getOrCreateRow(ctx: Ctx, month: string) {
  const existing = getRow(ctx, month);
  if (existing) return existing;
  const id = newId();
  ctx.db.insert(monthFocus).values({ id, createdBy: ctx.actor, month }).run();
  const row = getRow(ctx, month)!;
  audit(ctx, 'month_focus', id, 'create', null, row);
  return row;
}

function facts(ctx: Ctx, month: string) {
  assertMonth(month);
  const page = getMonthPlanningPage(ctx, month);
  const row = getRow(ctx, month);
  const count = getSettings(ctx)['focus.month_count'];
  const listed = page.objectives.filter((o) => o.focus !== 'done');
  const ranked = rankFocus(listed, row?.pins ?? [], count);
  return { page, row, count, ranked, top: ranked.filter((r) => r.focus).map((r) => r.item.id) };
}

/**
 * D-213: « Focus du mois », ready to display: the objectives of the quarter in focus order, each with what the
 * month page shows (badge, criticality, deadline, progress, reason), and the cap with whether it is up to date.
 */
export function getMonthFocusBoard(ctx: Ctx, month: string) {
  const f = facts(ctx, month);
  const cap = f.row?.cap ?? null;
  const capLine = (id: string, rank: number) =>
    cap?.items.find((i) => i.objectiveId === id)?.text ??
    (cap?.items[rank - 1] && !cap.items[rank - 1]!.objectiveId ? cap.items[rank - 1]!.text || null : null);
  return {
    month,
    count: f.count,
    entries: f.ranked.map((r) => ({
      ...r.item,
      rank: r.rank,
      isFocus: r.focus,
      pinned: r.pinned,
      out: r.out,
      capLine: r.focus ? capLine(r.item.id, r.rank) : null,
    })),
    cap: cap && { ...shownCap(cap), outdated: capOutdated(cap.top, f.top) },
    toWrite: !cap && f.top.length > 0,
  };
}

function saveCap(ctx: Ctx, month: string, cap: MonthCap) {
  return tx(ctx, () => {
    const row = getOrCreateRow(ctx, month);
    ctx.db
      .update(monthFocus)
      .set({ cap, updatedAt: ctxNowIso(ctx) })
      .where(eq(monthFocus.id, row.id))
      .run();
    audit(ctx, 'month_focus', row.id, 'update', { cap: row.cap }, { cap });
    return cap;
  });
}

const AI_SCHEMA = z.object({
  items: z.array(z.object({ text: z.string(), objectiveId: z.string().nullable() })),
});
const AI_OUTPUT = z.object({
  items: z.array(z.object({ text: z.string(), objectiveId: z.string().nullable().optional() })),
});

async function aiMonthCap(ctx: Ctx, f: ReturnType<typeof facts>, llm: Llm) {
  const s = getSettings(ctx);
  const ids = f.top;
  const motives = ids.length
    ? ctx.db
        .select({ id: objective.id, motive: objective.motive })
        .from(objective)
        .where(inArray(objective.id, ids))
        .all()
    : [];
  const focus = f.ranked
    .filter((r) => r.focus)
    .map(({ item: o }) => ({
      id: o.id,
      title: o.title,
      motive: motives.find((m) => m.id === o.id)?.motive ?? '',
      reason: o.reason,
      deadline: o.deadline,
      criticality: o.criticality,
      monthProjects: f.page.chosen.filter((p) => p.objectiveId === o.id).map((p) => p.title),
    }));
  const { text } = await llm({
    task: 'month-focus',
    system: `${s['ai.prompt.system']}\n\nRéponds uniquement par un objet JSON {"items": [{"text": string, "objectiveId": string | null}]}.\n\n${DATA_RULE}`,
    user: `${s['ai.prompt.month_focus']}\n\nDonnées (JSON) :\n${dataBlock({
      month: f.page.month,
      count: f.count,
      focus,
      userContext: s['ai.instructions'].trim() || null,
    })}`,
    schema: z.toJSONSchema(AI_SCHEMA) as Record<string, unknown>,
  });
  const out = AI_OUTPUT.safeParse(parseJsonObject(text));
  const items = out.success
    ? out.data.items
        .map((i) => ({
          text: clean(i.text.split('"')[0] ?? ''),
          objectiveId: i.objectiveId && ids.includes(i.objectiveId) ? i.objectiveId : null,
        }))
        .filter((i) => i.text)
        .slice(0, f.count)
    : [];
  if (!items.length)
    throw new DomainError('AI_BAD_ANSWER', "La réponse de l'IA ne respecte pas le format attendu.");
  return items;
}

/** D-213: writes the cap of the month from its focus: by the AI when `llm` is given, else the plain titles. */
export async function refreshMonthFocus(ctx: Ctx, month: string, llm: Llm | null) {
  const f = facts(ctx, month);
  let items: MonthCap['items'] = f.ranked
    .filter((r) => r.focus)
    .map((r) => ({ text: clean(r.item.title), objectiveId: r.item.id }));
  let source: MonthCap['source'] = 'plain';
  let aiError: string | null = null;
  if (llm && f.top.length) {
    try {
      items = await aiMonthCap(ctx, f, llm);
      source = 'ai';
    } catch (e) {
      aiError = (e as Error).message;
    }
  }
  return { cap: saveCap(ctx, month, { items, source, at: ctxNowIso(ctx), top: f.top }), aiError };
}

/** D-213: the cap of the month by hand, N lines at most (one per focus, in order); an empty one leaves its focus without a line (D-214). */
export function setMonthFocus(ctx: Ctx, month: string, texts: string[]) {
  const f = facts(ctx, month);
  const items = rankedLines(texts.map(clean), f.count).map((text) => ({ text, objectiveId: null }));
  return shownCap(saveCap(ctx, month, { items, source: 'me', at: ctxNowIso(ctx), top: f.top }));
}

/** D-213: pin (★) or unpin an objective of the focus list of the month; as many as the number of focus. */
export function pinMonthFocus(ctx: Ctx, month: string, objectiveId: string, pinned: boolean) {
  const f = facts(ctx, month);
  const pins = nextPins(
    f.row?.pins ?? [],
    objectiveId,
    pinned,
    f.count,
    f.ranked.map((r) => r.item.id),
  );
  tx(ctx, () => {
    const row = getOrCreateRow(ctx, month);
    ctx.db
      .update(monthFocus)
      .set({ pins, updatedAt: ctxNowIso(ctx) })
      .where(eq(monthFocus.id, row.id))
      .run();
    audit(ctx, 'month_focus', row.id, 'update', { pins: row.pins ?? [] }, { pins });
  });
  return getMonthFocusBoard(ctx, month);
}

/** D-213: the number of focus of the week and of the month (1 to 3), changed from the pages or by an AI. */
export const getFocusCounts = (ctx: Ctx) => {
  const s = getSettings(ctx);
  return { week: s['focus.week_count'], month: s['focus.month_count'] };
};

export function setFocusCounts(ctx: Ctx, v: { week?: number; month?: number }) {
  patchSettings(ctx, {
    ...(v.week !== undefined && { 'focus.week_count': v.week }),
    ...(v.month !== undefined && { 'focus.month_count': v.month }),
  });
  return getFocusCounts(ctx);
}
