// D-77: the evening report on Telegram (19:30 by default). Mémento computes the day's facts (today, last 7 days,
// week, projects). With the AI on, the « Bilan du jour » prompt writes the whole message from those facts
// (Telegram HTML, cleaned up before sending); otherwise a plain report: achievements sentence, KPIs, done tasks.
// D-78: no day streak but a week streak and the 4-week volume; encouragement and leads when nothing was done;
// D-116: Saturday only when something was done (encouragement), nothing on Sunday (the week report comes then)
// nor during holidays (jobs.ts).
// D-121: a report covers the 24 h between two reports (from the sending time of the day before), not the calendar day.
import { and, eq, gte, inArray, schema } from '@memento/db';
import { z } from 'zod';
import { DATA_RULE, dataBlock } from '../ai/prompts.ts';
import { parseJsonObject } from '../ai/propose.ts';
import { getAiKey, type Llm, makeLlm, SECRET_SETTING_PREFIX } from '../ai/providers.ts';
import { audit, type Ctx, ctxNow, tx } from '../context.ts';
import { DomainError, NotFoundError } from '../errors.ts';
import {
  composeDailyRecap,
  escapeHtml,
  type FocusItem,
  isOnVacation,
  type Recap,
  type RecapFacts,
  type RecapTask,
  recapToTelegramHtml,
  recapWindow,
  reportNoticeHtml,
  sanitizeTelegramHtml,
  stripTelegramHtml,
  type WeekVolume,
  weekStreak,
} from '../rules/daily.ts';
import { type EngineTask, scoreCandidates } from '../rules/engine.ts';
import { getSettings, patchSettings, vacationSchema } from '../settings.ts';
import {
  addDays,
  frDay,
  frMonth,
  isoDay,
  isoWeekOf,
  isValidDate,
  monthOf,
  parisClock,
  parisDate,
  shiftWeek,
  weekMonday,
} from '../time.ts';
import { recordNotification } from './notifications.ts';
import { buildEngineInput, getExecution } from './planning.ts';
import { serializeProjects } from './projects.ts';
import { hasPushDevices, listPushDevices, type PushMessage, type PushSender, sendPush } from './push.ts';

type Env = Record<string, string | undefined>;
const doneDate = (iso: string | null) => (iso ? parisDate(new Date(iso)) : null);
// RB-09: experiences are out of the time; actual time when entered (D-61).
const workMin = (t: { isExperience: boolean; actualMin: number | null; durationMin: number | null }) =>
  t.isExperience ? 0 : (t.actualMin ?? t.durationMin ?? 0);

const wallClock = (at: Date) => {
  const c = parisClock(at);
  return `${c.date}T${c.time}`;
};

/**
 * The facts of a report: what it shows and what the AI receives. With a date (the evening job, a past day): the
 * window ending at that day's sending time (D-121). Without (asked by hand, preview, « Envoyer maintenant »): the
 * last 24 h up to now, otherwise what was just done would be missing once the evening report has gone.
 */
export function getDailyFacts(ctx: Ctx, date?: string): RecapFacts {
  const day = date ?? parisDate(ctxNow(ctx));
  if (!isValidDate(day)) throw new DomainError('VALIDATION', 'Date invalide (AAAA-MM-JJ).');
  const s = schema;
  const settings = getSettings(ctx);
  // D-116: Saturday and Sunday are the weekend (on Sunday, asked by hand, it covers both days).
  const mode = isoDay(day) >= 6 ? ('weekend' as const) : ('day' as const);
  const days = isoDay(day) === 7 ? 2 : 1;
  const time = settings['notify.daily_recap'].time;
  const now = ctxNow(ctx);
  const { start, end } = date
    ? recapWindow(day, time, days)
    : { start: new Date(now.getTime() - days * 86_400_000), end: new Date(now.getTime() + 1) }; // up to now included
  const inWindow = (iso: string | null, a: Date, b: Date) => {
    const at = iso ? Date.parse(iso) : Number.NaN;
    return at >= a.getTime() && at < b.getTime();
  };
  // Done tasks of the last year: the period, the last 7 days and the weekly volumes of the week streak.
  const since = new Date(Date.parse(`${addDays(day, -7 * STREAK_WEEKS)}T00:00:00Z`)).toISOString();
  const recent = ctx.db
    .select()
    .from(s.task)
    .where(gte(s.task.doneAt, since))
    .all()
    .filter((t) => t.status === 'done' && (doneDate(t.doneAt) as string) <= day);
  const byDay = new Map<string, typeof recent>();
  for (const t of recent) {
    const d = doneDate(t.doneAt) as string;
    byDay.set(d, [...(byDay.get(d) ?? []), t]);
  }
  const done = recent.filter((t) => inWindow(t.doneAt, start, end));
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(day, i - 7);
    const w = recapWindow(d, time);
    const ts = recent.filter((t) => inWindow(t.doneAt, w.start, w.end));
    return { date: d, doneTasks: ts.length, doneMin: ts.reduce((a, t) => a + workMin(t), 0) };
  });

  // D-78: weekly volumes, newest first (current week at 0), budget of the week's plan else the default one.
  const budgets = new Map(
    ctx.db
      .select({ isoWeek: s.weekPlan.isoWeek, budgetMin: s.weekPlan.budgetMin })
      .from(s.weekPlan)
      .all()
      .map((w) => [w.isoWeek, w.budgetMin]),
  );
  const vacations = settings['notify.vacations'];
  const thisWeek = isoWeekOf(day);
  const volumes: WeekVolume[] = Array.from({ length: STREAK_WEEKS }, (_, i) => {
    const isoWeek = shiftWeek(thisWeek, -i);
    const days = Array.from({ length: 7 }, (_, k) => addDays(weekMonday(isoWeek), k));
    return {
      isoWeek,
      doneMin: days.reduce((a, d) => a + (byDay.get(d) ?? []).reduce((b, t) => b + workMin(t), 0), 0),
      budgetMin: budgets.get(isoWeek) ?? settings['budget.weekly_min'],
      vacation: days.some((d) => isOnVacation(d, vacations)),
    };
  });

  const projectIds = [...new Set(done.map((t) => t.projectId).filter((x): x is string => !!x))];
  const projects = serializeProjects(
    ctx,
    projectIds.length ? ctx.db.select().from(s.project).where(inArray(s.project.id, projectIds)).all() : [],
  );
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const objectiveIds = [...new Set(projects.map((p) => p.objectiveId).filter((x): x is string => !!x))];
  const objectives = objectiveIds.length
    ? ctx.db.select().from(s.objective).where(inArray(s.objective.id, objectiveIds)).all()
    : [];
  const domains = new Map(
    ctx.db
      .select()
      .from(s.domain)
      .all()
      .map((d) => [d.id, d.name]),
  );
  const tasks: RecapTask[] = [...done]
    .sort((a, b) => (a.doneAt ?? '').localeCompare(b.doneAt ?? ''))
    .map((t) => {
      const p = t.projectId ? projectById.get(t.projectId) : undefined;
      const o = p?.objectiveId ? objectives.find((x) => x.id === p.objectiveId) : undefined;
      const domainId = p ? (p.domainIds[0] ?? null) : t.domainId;
      return {
        title: t.title,
        durationMin: t.actualMin ?? t.durationMin ?? 0,
        isExperience: t.isExperience,
        domainName: domainId ? (domains.get(domainId) ?? 'Inbox') : 'Inbox',
        projectTitle: p?.title ?? null,
        isMonthProject: p?.monthFlag === monthOf(day) && !p.monthBonus, // D-208
        objectiveTitle: o?.title ?? null,
        objectiveCriticality: o?.criticality ?? null,
        deadline: t.dueDate,
        postponeCount: t.postponeCount,
      };
    });
  const allProjects = ctx.db.select().from(s.project).all();
  const completedProjects = allProjects
    .filter((p) => p.status === 'done' && inWindow(p.completedAt, start, end))
    .map((p) => p.title);
  const nothingDone = done.length === 0 && completedProjects.length === 0;

  const ex = getExecution(ctx, thisWeek);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const d = Number(day.slice(8, 10));
  return {
    date: day,
    dayLabel: `${frDay(day)} ${d === 1 ? '1er' : d} ${frMonth(day)}`,
    mode,
    period: { from: wallClock(start), to: wallClock(end) },
    nothingDone,
    done: {
      tasks,
      doneTasks: done.length,
      doneMin: done.reduce((a, t) => a + workMin(t), 0),
      completedProjects,
    },
    last7Days,
    avg7: {
      doneTasks: round1(last7Days.reduce((a, x) => a + x.doneTasks, 0) / 7),
      doneMin: Math.round(last7Days.reduce((a, x) => a + x.doneMin, 0) / 7),
    },
    weekStreak: weekStreak(volumes, settings['report.rhythm_low_pct']),
    weeks: volumes.slice(0, 4).reverse(),
    week: {
      plannedTasks: ex.tasks.filter((t) => t.kind === 'week').length,
      doneTasks: ex.tasks.filter((t) => t.done).length,
      remainingTasks: ex.remaining,
      doneMin: volumes[0].doneMin, // every task done this week, like the weekly report (R-05)
      budgetMin: ex.budget.budgetMin,
      daysLeftAfterToday: 7 - isoDay(day),
    },
    focus: nothingDone ? focusLeads(ctx, mode, thisWeek, ex) : [],
    projects: {
      active: allProjects.filter((p) => p.status === 'active').length,
      month: ex.monthProjects.filter((p) => p.status === 'active').length,
      monthLimit: settings['month.max_projects'],
    },
    experiences: ex.experiences,
  };
}

const STREAK_WEEKS = 52;
const FOCUS_COUNT = 3;

/**
 * D-78: up to 3 leads for the coming days, from the engine's ranking. Weekday: the open tasks of this week's
 * plan, those due within a week first (none when the plan is all done); without a plan, the best candidates.
 * Sunday: the best candidates for next week (its plan comes on Monday).
 */
function focusLeads(
  ctx: Ctx,
  mode: 'day' | 'weekend',
  isoWeek: string,
  ex: ReturnType<typeof getExecution>,
): FocusItem[] {
  const week = mode === 'weekend' ? shiftWeek(isoWeek, 1) : isoWeek;
  const input = buildEngineInput(ctx, week);
  const scored = scoreCandidates(input);
  const open = ex.tasks.filter((t) => !t.done && t.kind === 'week');
  if (mode === 'day' && ex.plan && ex.tasks.some((t) => t.kind === 'week')) {
    const score = new Map(scored.map((x) => [x.taskId, x.score]));
    const soon = addDays(input.today, 7);
    const dueSoon = (t: (typeof open)[number]) => !!t.deadline && t.deadline <= soon;
    return open
      .sort(
        (a, b) =>
          Number(dueSoon(b)) - Number(dueSoon(a)) ||
          (dueSoon(a) ? (a.deadline as string).localeCompare(b.deadline as string) : 0) ||
          (score.get(b.taskId) ?? -1) - (score.get(a.taskId) ?? -1) ||
          a.position - b.position,
      )
      .slice(0, FOCUS_COUNT)
      .map((t) => ({
        title: t.title,
        projectTitle: t.isInbox ? null : t.projectTitle,
        deadline: t.deadline,
        durationMin: t.durationMin,
      }));
  }
  const tasks = new Map(input.tasks.map((t) => [t.id, t]));
  const projects = new Map(input.projects.map((p) => [p.id, p]));
  return scored.slice(0, FOCUS_COUNT).map((x) => {
    const t = tasks.get(x.taskId) as EngineTask;
    const p = t.projectId ? projects.get(t.projectId) : undefined;
    return {
      title: t.title,
      projectTitle: p?.title ?? null,
      deadline: t.dueDate ?? p?.dueDate ?? null,
      durationMin: t.durationMin,
    };
  });
}

/** GET /daily-recap?date=: the plain report of a day and the facts it is made from. */
export function getDailyRecap(ctx: Ctx, date?: string): Recap & { facts: RecapFacts } {
  const facts = getDailyFacts(ctx, date);
  return { ...composeDailyRecap(facts, getSettings(ctx)['report.rhythm_low_pct']), facts };
}

const AI_OUTPUT = z.object({ message: z.string() });

/** D-77: the whole Telegram message written by the AI from the facts (prompt « Bilan du jour »), cleaned up. */
export async function writeDailyReportWithAi(ctx: Ctx, facts: RecapFacts, llm: Llm): Promise<string> {
  const s = getSettings(ctx);
  const { text } = await llm({
    task: 'daily',
    system: `${s['ai.prompt.daily']}\n\nRéponds uniquement par un objet JSON {"message": string} : message = le texte complet du message Telegram (HTML Telegram : <b>, <i>, <u>, <s>, <code>, <blockquote> ; retours à la ligne par \\n, pas de <br> ni de <p>).\n\n${DATA_RULE}`,
    user: `Écris le rapport du soir.\n\nDonnées Mémento (JSON, durées en minutes ; les tâches sont planifiées à la semaine, pas au jour ; done couvre period, les 24 h entre deux bilans, à cheval sur deux jours : ne dis pas « aujourd'hui » pour ces tâches ; aucune donnée de forme / énergie n'existe) :\n${dataBlock(
      { ...facts, userContext: s['ai.instructions'].trim() || null },
    )}`,
    schema: z.toJSONSchema(AI_OUTPUT) as Record<string, unknown>,
  });
  const out = AI_OUTPUT.safeParse(parseJsonObject(text));
  const message = out.success ? sanitizeTelegramHtml(out.data.message) : '';
  if (!message)
    throw new DomainError('AI_BAD_ANSWER', "La réponse de l'IA ne respecte pas le format attendu.");
  return message;
}

// ---------- Telegram (D-77) ----------

const TOKEN_ROW = `${SECRET_SETTING_PREFIX}telegram.bot_token`;
export const TELEGRAM_TOKEN_ENV = 'MEMENTO_TELEGRAM_BOT_TOKEN';

export const telegramTokenBody = z.object({ token: z.string().max(200) });

function storedToken(ctx: Pick<Ctx, 'db'>): string {
  const row = ctx.db.select().from(schema.setting).where(eq(schema.setting.key, TOKEN_ROW)).get();
  return typeof row?.value === 'string' ? row.value : '';
}
const telegramToken = (ctx: Pick<Ctx, 'db'>, env: Env) => storedToken(ctx) || env[TELEGRAM_TOKEN_ENV] || '';

/** Saves (or clears with an empty value) the bot token. Never read back; the journal records the change only. */
export function setTelegramToken(ctx: Ctx, token: string) {
  const value = token.trim();
  if (value && !/^\d+:[\w-]+$/.test(value))
    throw new DomainError('INVALID_SETTINGS', 'Jeton invalide : il ressemble à 123456789:ABC-def…');
  tx(ctx, () => {
    if (!value) ctx.db.delete(schema.setting).where(eq(schema.setting.key, TOKEN_ROW)).run();
    else
      ctx.db
        .insert(schema.setting)
        .values({ key: TOKEN_ROW, value })
        .onConflictDoUpdate({
          target: schema.setting.key,
          set: { value, updatedAt: new Date().toISOString() },
        })
        .run();
    audit(ctx, 'setting', 'settings', 'update', null, { 'telegram.bot_token': value ? 'saisi' : 'effacé' });
  });
  return { ok: true as const };
}

/** What Configuration › Notifications shows: is Telegram usable, never the token itself. */
export function notifyStatus(ctx: Pick<Ctx, 'db'>, env: Env) {
  const stored = storedToken(ctx);
  const token = telegramToken(ctx, env);
  const s = getSettings(ctx);
  return {
    tokenSource: stored ? ('saisie' as const) : env[TELEGRAM_TOKEN_ENV] ? ('env' as const) : null,
    tokenHint: token ? `…${token.slice(-4)}` : null,
    tokenEnv: TELEGRAM_TOKEN_ENV,
    configured: !!token && !!s['notify.telegram_chat_id'],
    pushDevices: listPushDevices(ctx).devices.length,
  };
}

async function telegram(token: string, method: string, body: Record<string, unknown>) {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new DomainError('NOTIFY_FAILED', `Telegram injoignable : ${(e as Error).message}`);
  }
  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  } | null;
  if (!res.ok || !json?.ok)
    throw new DomainError('NOTIFY_FAILED', `Telegram a refusé : ${json?.description ?? res.status}`);
  return json.result;
}

/** « Trouver mon chat » : the chat of the last message sent to the bot (the user writes /start first). */
export async function detectTelegramChat(ctx: Pick<Ctx, 'db'>, env: Env) {
  const token = telegramToken(ctx, env);
  if (!token) throw new DomainError('NOTIFY_NOT_CONFIGURED', 'Enregistre d’abord le jeton du bot.');
  const updates = (await telegram(token, 'getUpdates', { limit: 50 })) as {
    message?: { chat: { id: number; first_name?: string; title?: string; username?: string } };
  }[];
  const chat = [...updates].reverse().find((u) => u.message)?.message?.chat;
  if (!chat)
    throw new DomainError(
      'NOTIFY_NOT_FOUND',
      'Aucun message reçu : ouvre ton bot dans Telegram, envoie-lui /start, puis réessaie.',
    );
  return { chatId: String(chat.id), name: chat.title ?? chat.first_name ?? chat.username ?? '' };
}

export interface SendRecapOptions {
  env: Env;
  /** Replaces the configured AI provider (tests). Null: no AI. */
  llm?: Llm | null;
  date?: string;
  /** Replaces the Web Push sender (tests). */
  pushSender?: PushSender;
}

/** The message of the day: written by the AI when enabled and configured, else the plain report. */
export async function buildDailyMessage(ctx: Ctx, opts: SendRecapOptions) {
  const s = getSettings(ctx);
  const facts = getDailyFacts(ctx, opts.date);
  const recap = composeDailyRecap(facts, s['report.rhythm_low_pct']);
  const plain = { ai: false, text: recapToTelegramHtml(recap), aiError: null as string | null };
  if (!s['notify.daily_recap'].ai || opts.llm === null) return plain;
  try {
    const llm = opts.llm ?? makeLlm(s, opts.env, getAiKey(ctx, s['ai.provider']));
    return { ai: true, text: await writeDailyReportWithAi(ctx, facts, llm), aiError: null };
  } catch (e) {
    // AI off, unreachable or off-format: the plain report is sent.
    return { ...plain, aiError: (e as Error).message };
  }
}

/** Telegram (plain text if Telegram refuses the HTML). */
async function sendTelegramHtml(token: string, chatId: string, html: string) {
  const base = { chat_id: chatId, link_preview_options: { is_disabled: true } };
  try {
    await telegram(token, 'sendMessage', { ...base, text: html, parse_mode: 'HTML' });
  } catch (e) {
    if (!/parse entities|can't parse|message is too long/i.test((e as Error).message)) throw e;
    await telegram(token, 'sendMessage', { ...base, text: stripTelegramHtml(html).slice(0, 4096) });
  }
}

/** A Telegram HTML message as a push notification: first line as title, the rest as body. */
export function htmlToPush(html: string, url: string): PushMessage {
  const lines = stripTelegramHtml(html)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return { title: lines[0] ?? 'Mémento', body: lines.slice(1).join('\n'), url };
}

/**
 * D-200: the channels a notice goes through: checked in Configuration › Notifications and set up (a subscribed
 * device for the app, a bot and a chat for Telegram).
 */
export function noticeChannels(ctx: Pick<Ctx, 'db'>, env: Env, kind: 'daily' | 'week' | 'month' | 'quarter') {
  const s = getSettings(ctx);
  const chosen = s['notify.channels'][kind];
  const token = telegramToken(ctx, env);
  const chatId = s['notify.telegram_chat_id'];
  return {
    push: chosen.app && hasPushDevices(ctx),
    telegram: chosen.telegram && token && chatId ? { token, chatId } : null,
  };
}

/**
 * Builds the message of the day and sends it on Telegram and, Web Push (user request 01/11/2026), to every
 * subscribed device. Fails when neither channel is set up, or when Telegram fails.
 */
export async function sendDailyRecap(ctx: Ctx, opts: SendRecapOptions) {
  const { push, telegram: tg } = noticeChannels(ctx, opts.env, 'daily');
  if (!tg && !push)
    throw new DomainError(
      'NOTIFY_NOT_CONFIGURED',
      'Aucun canal pour le bilan du soir : coche un canal prêt (appli sur un appareil, ou Telegram configuré).',
    );
  const msg = await buildDailyMessage(ctx, opts);
  // D-117: kept in the app; the push opens it in full.
  const id = recordNotification(ctx, {
    kind: 'daily',
    title: htmlToPush(msg.text, '').title,
    html: msg.text,
  });
  const pushed = push
    ? await sendPush(ctx, htmlToPush(msg.text, `/notifications/${id}`), opts.pushSender)
    : null;
  if (tg) await sendTelegramHtml(tg.token, tg.chatId, msg.text);
  return { sent: true, pushed: pushed?.sent ?? 0, ...msg };
}

/**
 * User request 01/11/2026: tells on Telegram that a report was frozen. Silent when Telegram is not set up, the
 * notice is turned off or the user is on holiday (D-78: no alert then).
 */
export async function notifyReportReady(
  ctx: Ctx,
  env: Env,
  kind: 'week' | 'month' | 'quarter',
  periodKey: string,
  pushSender?: PushSender,
): Promise<'done' | 'skipped'> {
  const s = getSettings(ctx);
  const { push, telegram: tg } = noticeChannels(ctx, env, kind);
  if (!tg && !push) return 'skipped';
  if (isOnVacation(parisDate(ctxNow(ctx)), s['notify.vacations'])) return 'skipped';
  const row = ctx.db
    .select()
    .from(schema.report)
    .where(and(eq(schema.report.kind, kind), eq(schema.report.periodKey, periodKey)))
    .get();
  if (!row) return 'skipped';
  const payload = row.payload as {
    period?: { label?: string };
    global?: { title: string; sentence: string };
  };
  const html = reportNoticeHtml({
    kind,
    id: row.id,
    label: payload.period?.label ?? periodKey,
    global: payload.global ?? null,
    appUrl: s['notify.app_url'],
  });
  recordNotification(ctx, {
    kind: 'report',
    title: htmlToPush(html, '').title,
    html,
    url: `/rapports/${row.id}`,
  }); // D-117
  // The push opens the report itself: no address needed, the link stays inside the app.
  if (push) {
    const p = htmlToPush(html, `/rapports/${row.id}`);
    await sendPush(ctx, { ...p, body: p.body.replace(/\n?https?:\/\/\S+$/, '') }, pushSender);
  }
  if (tg) await sendTelegramHtml(tg.token, tg.chatId, html);
  return 'done';
}

/** D-252: the scheduled jobs no longer run: said in the app and on every channel set up, whatever the choices. */
export async function notifyWorkerStopped(ctx: Ctx, env: Env, lastSeen: string, pushSender?: PushSender) {
  const html = [
    '<b>⚠️ Tâches planifiées arrêtées</b>',
    `Le worker de Mémento ne répond plus depuis le ${escapeHtml(lastSeen)}.`,
    'Sans lui : ni plan du lundi, ni rapports, ni bilan du soir, ni sauvegarde de la nuit.',
    'À faire : relancer le conteneur du worker. Ce qui manque sera rattrapé.',
  ].join('\n');
  const msg = htmlToPush(html, '');
  const id = recordNotification(ctx, { kind: 'job', title: msg.title, html });
  if (hasPushDevices(ctx)) await sendPush(ctx, { ...msg, url: `/notifications/${id}` }, pushSender);
  const token = telegramToken(ctx, env);
  const chatId = getSettings(ctx)['notify.telegram_chat_id'];
  if (token && chatId) await sendTelegramHtml(token, chatId, html);
}

// ---------- Holidays (D-78) ----------

export const vacationBody = vacationSchema;

/** The holiday periods, sorted, and whether today is one of them. */
export function listVacations(ctx: Ctx) {
  const today = parisDate(ctxNow(ctx));
  const periods = [...getSettings(ctx)['notify.vacations']].sort((a, b) => a.from.localeCompare(b.from));
  return { onVacation: isOnVacation(today, periods), periods };
}

/** Adds a holiday period (no evening report from `from` to `to`, both included). */
export function addVacation(ctx: Ctx, period: { from: string; to: string }) {
  const parsed = vacationSchema.safeParse(period);
  if (!parsed.success || !isValidDate(parsed.data.from) || !isValidDate(parsed.data.to))
    throw new DomainError('VALIDATION', parsed.error?.issues[0]?.message ?? 'Date invalide (AAAA-MM-JJ).');
  const p = parsed.data;
  const periods = getSettings(ctx)['notify.vacations'].filter((x) => x.from !== p.from || x.to !== p.to);
  patchSettings(ctx, { 'notify.vacations': [...periods, p] });
  return listVacations(ctx);
}

/** Removes the holiday period starting on `from`. */
export function removeVacation(ctx: Ctx, from: string) {
  const periods = getSettings(ctx)['notify.vacations'];
  if (!periods.some((x) => x.from === from)) throw new NotFoundError('vacation', from);
  patchSettings(ctx, { 'notify.vacations': periods.filter((x) => x.from !== from) });
  return listVacations(ctx);
}
