// Settings with defaults and validation (V-14).
import { eq, schema } from '@memento/db';
import { z } from 'zod';
import { DEFAULT_AI_PROMPTS } from './ai/prompts.ts';
import { audit, type Ctx, tx } from './context.ts';
import { DomainError } from './errors.ts';
import { isoDate } from './schemas.ts';

/** D-200: the channels of one notice. */
const channels = z.object({ app: z.boolean(), telegram: z.boolean() });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const ymd = isoDate; // C-06: a real day, also when the holidays come through PATCH /settings
/** D-78: a holiday period, both days included. */
export const vacationSchema = z
  .object({ from: ymd, to: ymd })
  .refine((v) => v.from <= v.to, { message: 'La fin des vacances précède leur début.' });

export const settingsSchema = z.object({
  'budget.weekly_min': z.number().int().min(0).max(10_080),
  'experience.target': z.number().int().min(0).max(50),
  'experience.badge_color': z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  'ideas.purge_after_months': z.number().int().min(1).max(120),
  'engine.weights': z.object({
    value: z.number().min(0).max(10),
    urgency: z.number().min(0).max(10),
    delay: z.number().min(0).max(10),
    continuity: z.number().min(0).max(10),
    age: z.number().min(0).max(10),
  }),
  'engine.bonus_count': z.number().int().min(0).max(10),
  'engine.consider_also_count': z.number().int().min(0).max(20),
  'guards.window_weeks': z.number().int().min(1).max(26),
  'schedule.week_plan': z.object({ day: z.number().int().min(1).max(7), time: hhmm }),
  'schedule.reports': z.object({ time: hhmm }),
  'schedule.week_report': z.object({ time: hhmm }),
  'report.rhythm_low_pct': z.number().int().min(0).max(200),
  'report.rhythm_high_pct': z.number().int().min(0).max(300),
  'templates.meta_objective': z.string().max(4000),
  'templates.objective': z.string().max(4000),
  'templates.project': z.string().max(4000),
  'templates.task': z.string().max(4000),
  theme: z.enum(['auto', 'light', 'dark']),
  'ui.breadcrumb': z.boolean(),
  'ui.show_recalculate': z.boolean(),
  'inbox.recurring_horizon_days': z.number().int().min(0).max(365),
  'inbox.stale_days': z.number().int().min(1).max(365),
  'inbox.question_days': z.number().int().min(1).max(730),
  'ui.projects_default_view': z.enum(['tree', 'list', 'kanban']),
  'month.max_projects': z.number().int().min(1).max(20),
  'focus.week_count': z.number().int().min(1).max(20), // D-213, D-219: set in Configuration only
  'focus.month_count': z.number().int().min(1).max(20), // D-213, D-219
  'quarter.max_objectives': z.number().int().min(1).max(20),
  'map.no_meta_position': z.number().int().min(0).max(1000),
  // D-58: AI provider for « Proposer avec l'IA ». Keys stay in environment variables, never here.
  'ai.provider': z.enum(['none', 'anthropic', 'openai', 'openrouter', 'google', 'ollama', 'custom']),
  'ai.model': z.string().trim().max(200),
  'ai.base_url': z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
  'ai.instructions': z.string().max(4000),
  // D-196: « Ma méthode »: the user's own rules for the AI clients (Claude and other agents), appended to GET /guide.
  'method.text': z.string().max(8000),
  'vault.name': z.string().trim().max(100), // D-205: name of the notes vault (Obsidian); empty = no link made
  'ai.prompt.system': z.string().trim().min(1).max(8000),
  'ai.prompt.week': z.string().trim().min(1).max(8000),
  'ai.prompt.fill_week': z.string().trim().min(1).max(8000),
  'ai.prompt.week_focus': z.string().trim().min(1).max(8000),
  'ai.prompt.month': z.string().trim().min(1).max(8000),
  'ai.prompt.month_focus': z.string().trim().min(1).max(8000),
  'ai.prompt.quarter': z.string().trim().min(1).max(8000),
  'ai.prompt.describe': z.string().trim().min(1).max(8000),
  'ai.prompt.breakdown': z.string().trim().min(1).max(8000),
  'ai.prompt.path': z.string().trim().min(1).max(8000),
  'ai.prompt.fill': z.string().trim().min(1).max(8000),
  'ai.prompt.daily': z.string().trim().min(1).max(8000),
  // D-77: evening recap « Ta journée » on Telegram. The bot token is a secret row, never here.
  'notify.daily_recap': z.object({ time: hhmm, ai: z.boolean() }),
  'notify.telegram_chat_id': z
    .string()
    .trim()
    .regex(/^(-?\d{1,20}|@\w{3,64})?$/),
  // D-78: no evening report during these periods; the weeks they touch never break the week streak.
  'notify.vacations': z.array(vacationSchema).max(100),
  // User request 01/11/2026: a Telegram notice when a report is frozen, with a link if the address is known.
  'notify.channels': z.object({ daily: channels, week: channels, month: channels, quarter: channels }), // D-200
  'notify.app_url': z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
  // D-161: places by name (OpenStreetMap, relayed by the server); off = places typed by hand only.
  'places.provider': z.enum(['osm', 'none']),
  // The home: centre of the searches, life radius of the map, the « Maison » place of the photos (D-173).
  'places.home': z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      label: z.string().trim().max(200),
      /** D-173: the address found in Configuration, kept on the « Maison » place of the souvenirs. */
      address: z.string().trim().max(300).optional(),
    })
    .nullable(),
  'places.photon_url': z.url({ protocol: /^https?$/ }),
  'places.overpass_url': z.url({ protocol: /^https?$/ }),
  'places.nominatim_url': z.url({ protocol: /^https?$/ }),
  // D-166: map tiles, fetched and cached by the server ({z}/{x}/{y}).
  'map.tiles_url': z
    .string()
    .trim()
    .regex(/^https?:\/\/.+\{z\}.+\{x\}.+\{y\}/, 'Adresse de tuiles avec {z}, {x} et {y}.'),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  'budget.weekly_min': 360, // CH-11
  'experience.target': 2, // R-02, per calendar month (D-154)
  'experience.badge_color': '#D9AE3C', // V-14
  'ideas.purge_after_months': 12, // DM-87
  'engine.weights': { value: 1, urgency: 1, delay: 1, continuity: 1, age: 1 },
  'engine.bonus_count': 3, // WF-07
  'engine.consider_also_count': 3,
  'guards.window_weeks': 4, // CH-05
  'schedule.week_plan': { day: 1, time: '07:00' }, // WF-01
  'schedule.reports': { time: '07:00' },
  'schedule.week_report': { time: '20:00' }, // D-116: Sunday evening
  'report.rhythm_low_pct': 80, // R-05
  'report.rhythm_high_pct': 110,
  'templates.meta_objective':
    "## Ce que je veux dans ~1 an\n\n## Pourquoi ça compte vraiment\n\n## À quoi je verrai que c'est atteint\n",
  'templates.objective':
    '## Résultat attendu (SMART)\n\n## Pourquoi en surface\n\n## Pourquoi profond\n\n## Comment je mesure\n\n## Ce que je ne fais pas\n',
  'templates.project':
    '## Résultat attendu en 1 phrase\n\n## Critère de succès (oui / non)\n\n## Contexte en 2 lignes\n\n## Ressources\n',
  'templates.task': '## Quoi faire, concrètement\n\n## Où / avec quoi (lien)\n',
  theme: 'auto', // NF-06
  'ui.breadcrumb': false, // user request 23/10/2026: off by default, links are everywhere
  'ui.show_recalculate': false, // « Recalculer » hidden until the AI proposal replaces it (23/10/2026)
  'inbox.recurring_horizon_days': 14, // D-44: recurring tasks due later than this go to « Plus tard »
  'inbox.stale_days': 30, // D-182: an Inbox task without due date waiting this long is shown
  'inbox.question_days': 60, // D-182: … and this long, questioned (« Toujours utile ? »)
  'ui.projects_default_view': 'tree',
  'month.max_projects': 3, // D-47: alert above this many month projects at once
  'focus.week_count': 2, // D-213: number of focus of the week (D-219: 1 to 20)
  'focus.month_count': 2, // D-213: number of focus of the month (D-219: 1 to 20)
  'quarter.max_objectives': 3, // D-48: alert above this many objectives in a quarter
  'map.no_meta_position': 0, // D-69: « Sans méta-objectif » lane on top, movable (index among the meta-objectives)
  'ai.provider': 'none', // D-58: off until chosen in Configuration › IA
  'ai.model': '', // empty: the provider's default (Anthropic) or required
  'ai.base_url': '', // empty: the provider's usual URL
  'ai.instructions': '',
  'method.text': '',
  'vault.name': '',
  'ai.prompt.system': DEFAULT_AI_PROMPTS.system, // editable without a new image (Configuration › IA)
  'ai.prompt.week': DEFAULT_AI_PROMPTS.week,
  'ai.prompt.fill_week': DEFAULT_AI_PROMPTS.fill_week, // D-155: « Compléter le budget »
  'ai.prompt.week_focus': DEFAULT_AI_PROMPTS.week_focus, // D-175: « Cap de la semaine »
  'ai.prompt.month': DEFAULT_AI_PROMPTS.month,
  'ai.prompt.month_focus': DEFAULT_AI_PROMPTS.month_focus, // D-213: « Cap du mois »
  'ai.prompt.quarter': DEFAULT_AI_PROMPTS.quarter,
  'ai.prompt.describe': DEFAULT_AI_PROMPTS.describe, // D-68: « Rédiger avec l'IA »
  'ai.prompt.breakdown': DEFAULT_AI_PROMPTS.breakdown, // D-70: « Découper avec l'IA »
  'ai.prompt.path': DEFAULT_AI_PROMPTS.path, // D-75: « Proposer un chemin avec l'IA »
  'ai.prompt.fill': DEFAULT_AI_PROMPTS.fill, // D-97: « Compléter avec l'IA » in the edit panels
  'ai.prompt.daily': DEFAULT_AI_PROMPTS.daily, // D-77: opening words of « Ta journée »
  'notify.daily_recap': { time: '19:30', ai: true },
  'notify.telegram_chat_id': '',
  'notify.vacations': [],
  // D-200: everything everywhere; a channel not set up (no device, no Telegram) is simply skipped.
  'notify.channels': {
    daily: { app: true, telegram: true },
    week: { app: true, telegram: true },
    month: { app: true, telegram: true },
    quarter: { app: true, telegram: true },
  },
  'notify.app_url': '', // e.g. https://memento.example.lan: the notice then links to the report
  'places.provider': 'osm', // D-161
  'places.home': null,
  'places.photon_url': 'https://photon.komoot.io',
  'places.overpass_url': 'https://overpass-api.de/api/interpreter',
  'places.nominatim_url': 'https://nominatim.openstreetmap.org',
  'map.tiles_url': 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', // D-166
};

export const settingsPatchSchema = settingsSchema.partial();

export type TemplateKind = 'meta_objective' | 'objective' | 'project' | 'task';

/** D-136: the description templates alone (the only settings an API token may read, to write like the user). */
export function getTemplates(ctx: Pick<Ctx, 'db'>): Record<TemplateKind, string> {
  const s = getSettings(ctx);
  return {
    meta_objective: s['templates.meta_objective'],
    objective: s['templates.objective'],
    project: s['templates.project'],
    task: s['templates.task'],
  };
}

/** Reads all settings, falling back to defaults for missing keys. */
export function getSettings(ctx: Pick<Ctx, 'db'>): Settings {
  const rows = ctx.db.select().from(schema.setting).all();
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out as Settings;
}

export function patchSettings(ctx: Ctx, patch: unknown): Settings {
  const parsed = settingsPatchSchema.safeParse(patch);
  if (!parsed.success) throw new DomainError('INVALID_SETTINGS', 'Réglages invalides', parsed.error.issues);
  return tx(ctx, () => {
    const before = getSettings(ctx);
    for (const [key, value] of Object.entries(parsed.data)) {
      // A setting back to null (places.home) has no row: its default is null.
      if (value === null) {
        ctx.db.delete(schema.setting).where(eq(schema.setting.key, key)).run();
        continue;
      }
      ctx.db
        .insert(schema.setting)
        .values({ key, value })
        .onConflictDoUpdate({
          target: schema.setting.key,
          set: { value, updatedAt: new Date().toISOString() },
        })
        .run();
    }
    const after = getSettings(ctx);
    audit(ctx, 'setting', 'settings', 'update', before, after);
    return after;
  });
}

/** D-196: the AI guide followed by « Ma méthode » (the user's rules, Configuration › IA), when there is one. */
export function guideWithMethod(ctx: Ctx, guide: string): string {
  const method = getSettings(ctx)['method.text'].trim();
  return method
    ? `${guide.trimEnd()}\n\n## Ma méthode (règles de l'utilisateur, à suivre)\n\nÉcrites par l'utilisateur dans Configuration › IA. Elles s'ajoutent aux règles de l'API et ne les remplacent jamais.\n\n${method}\n`
    : guide;
}
