// Shared Zod input schemas: single source of truth for API validation, OpenAPI, web forms and MCP tools.
import { z } from 'zod';

import { isValidDate } from './time.ts';

/** C-06: the message of every date error (the API answers it with 422 INVALID_DATE). */
export const DATE_MESSAGE = 'Date invalide (AAAA-MM-JJ, jour existant).';
/** C-06: a real calendar day, YYYY-MM-DD (the format alone let 2026-10-45 through). */
export const isoDate = z.string().refine(isValidDate, DATE_MESSAGE);
const date = isoDate;
/** D-152: a Paris wall-clock time « YYYY-MM-DDTHH:mm », on a real day (D-126). */
export const parisDateTime = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/,
    'Date et heure attendues (AAAA-MM-JJTHH:MM, heure de Paris).',
  )
  .refine((v) => isValidDate(v.slice(0, 10)), DATE_MESSAGE);
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const title = z.string().trim().min(1, 'Titre obligatoire').max(200);
const text = z.string().max(20_000);
export const uuid = z.string().uuid();

export const idParam = z.object({ id: uuid });
export const isoWeek = z.string().regex(/^\d{4}-W\d{2}$/, 'Semaine ISO (ex. 2026-W45)');
export const isoWeekParam = z.object({ isoWeek });

export const domainCreate = z.object({
  name: title,
  colorLight: color,
  colorDark: color,
  description: z.string().max(4000).optional(),
});
export const domainPatch = z
  .object({
    name: title,
    colorLight: color,
    colorDark: color,
    weight: z.number().min(0).max(1),
    archived: z.boolean(),
    description: z.string().max(4000),
  })
  .partial();
export const reorderBody = z.object({ ids: z.array(uuid).min(1) });
/** D-69: meta-objectives in order; 'none' marks where the « Sans méta-objectif » lane goes. */
export const metaReorderBody = z.object({ ids: z.array(z.union([uuid, z.literal('none')])).min(1) });

export const groupCreate = z.object({ name: title, domainId: uuid });
export const groupPatch = groupCreate.partial();

export const metaObjectiveStatus = z.enum(['active', 'paused', 'achieved', 'abandoned']);
/** DM-113: title rephrased as a result (Vue Plan), written by the AI or by hand. Empty = the title is shown. */
const outcomeTitle = z.string().trim().max(80, '80 caractères au plus').nullable().optional();
/** D-100: the « why » in a few words, read in a glance (Cap, Ma semaine); the keyword between **…**. */
const motive = z.string().trim().max(120, '120 caractères au plus').optional();
export const metaObjectiveCreate = z.object({
  title,
  description: text.optional(),
  horizonDate: date.nullable().optional(),
  status: metaObjectiveStatus.optional(),
  outcomeTitle,
  motive,
  /** DM-114: domain of the meta-objective (Vue Plan filter); absent = deduced from its projects. */
  primaryDomainId: uuid.nullable().optional(),
});
export const metaObjectivePatch = metaObjectiveCreate.partial();

export const objectiveStatus = z.enum(['active', 'paused', 'achieved', 'partial', 'failed', 'abandoned']);
export const objectiveCreate = z.object({
  title,
  metaObjectiveId: uuid.nullable().optional(),
  description: text.optional(),
  smartIndicator: z.string().max(500).optional(),
  smartTarget: z.string().max(200).optional(),
  smartCurrent: z.string().max(200).optional(),
  deadline: date,
  quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/)
    .optional(),
  criticality: z.number().int().min(1).max(3).optional(),
  status: objectiveStatus.optional(),
  /** D-62: renewed for the next quarter / year when closed. */
  recurrence: z.enum(['quarterly', 'yearly']).nullable().optional(),
  outcomeTitle,
  motive,
});
export const objectivePatch = objectiveCreate.partial();

export const projectStatus = z.enum(['idea', 'ready', 'active', 'paused', 'done', 'abandoned']);
const projectFields = {
  title,
  description: text.optional(),
  objectiveId: uuid.nullable().optional(),
  isFree: z.boolean().optional(),
  sequenceMode: z.enum(['sequential', 'parallel']).optional(),
  primaryDomainId: uuid.nullable().optional(),
  successCriterion: z.string().max(500).optional(),
  startDate: date.nullable().optional(),
  dueDate: date.nullable().optional(),
  importance: z.enum(['low', 'normal', 'high']).optional(),
  /** D-62: renewed (copy with its tasks) for the next period when completed. */
  recurrence: z.enum(['monthly', 'quarterly', 'yearly']).nullable().optional(),
  motive,
  /** D-204: folder name in the notes vault, unique in the primary domain. */
  shortName: z.string().max(80).nullable().optional(),
  /** D-205: main page of the project in the notes vault, from its root (« Dossier/Page.md »). */
  vaultPath: z.string().max(500).nullable().optional(),
};
export const quarterKey = z.string().regex(/^\d{4}-Q[1-4]$/);
export const objectiveQuarterBody = z.object({ quarter: quarterKey });
/** D-69: drop on the map — target cell and its wanted order. */
export const objectivePlaceBody = z.object({
  metaObjectiveId: uuid.nullable(),
  quarter: quarterKey,
  ids: z.array(uuid).max(200),
});
export const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
/** D-42: choose (month) or drop (null) a project for a month: Planifier › Mois. */
export const projectMonthBody = z.object({
  month: monthKey.nullable(),
  /** D-208: in the month as a bonus (only with spare time): no load, no delay, no alert. */
  bonus: z.boolean().optional(),
});
/** D-192: extend a project of the current month to the next one (on), or not any more (off). */
export const projectExtendBody = z.object({ on: z.boolean() });
export const duration = z.union([z.literal(5), z.literal(15), z.literal(30), z.literal(60), z.literal(120)]);
const taskFields = {
  title,
  description: text.optional(),
  durationMin: z.number().int().nullable().optional(), // RB-03 checked in domain for a readable message
  isFree: z.boolean().optional(),
  isExperience: z.boolean().optional(),
  dueDate: date.nullable().optional(),
  recurrenceRule: z.string().max(500).nullable().optional(),
  domainId: uuid.nullable().optional(),
  /** D-61: time actually spent, in minutes (null = as estimated). */
  actualMin: z.number().int().min(1).max(6000).nullable().optional(),
};
/** RB-01 + decision D-04: an idea needs a title and at least one group. */
export const projectCreate = z.object({
  ...projectFields,
  groupIds: z.array(uuid).min(1, 'Au moins un groupe'),
  /** DM-101: explicit prerequisites; absent = follows the last project of the objective (unless isFree). */
  dependsOn: z.array(uuid).max(50).optional(),
  /** H-11: tasks created with the project, and promotion to « prêt », in the same transaction. */
  tasks: z.array(z.object(taskFields)).max(100).optional(),
  promote: z.boolean().optional(),
});
/** H-11: several projects at once (AI path), all or none. */
export const projectBatchCreate = z.object({ projects: z.array(projectCreate).min(1).max(20) });
/** API-02: replaces the prerequisites of a project. */
export const projectDependenciesBody = z.object({ dependsOn: z.array(uuid).max(50) });
export const projectPatch = z.object({ ...projectFields, status: projectStatus }).partial();
export const projectGroupsBody = z.object({
  groupIds: z.array(uuid).min(1),
  primaryDomainId: uuid.nullable().optional(),
});
// D-140: `success` is optional and only `true` is accepted (a project that does not succeed is abandoned).
export const projectCompleteBody = z.object({ success: z.boolean().optional() });
/** D-58: « Proposer avec l'IA » on one tab of Planifier. */
export const aiProposeBody = z.object({
  scope: z.enum(['week', 'month', 'quarter']),
  period: z.string().regex(/^\d{4}-(W\d{2}|\d{2}|Q[1-4])$/),
});
const aiProvider = z.enum(['none', 'anthropic', 'openai', 'openrouter', 'google', 'ollama', 'custom']);
/** D-66: API key typed in Configuration › IA (empty: cleared). */
const aiUrl = z.union([z.literal(''), z.url({ protocol: /^https?$/ })]);
/** `baseUrl`: the server of the key (M-15), as shown in the form; absent = the saved one. */
export const aiKeyBody = z.object({
  provider: aiProvider,
  key: z.string().max(500),
  baseUrl: aiUrl.optional(),
});
/** D-66: connection test with the form's values; `key` empty = the stored one. */
export const aiCheckBody = z.object({
  provider: aiProvider,
  baseUrl: aiUrl.optional(),
  key: z.string().max(500).optional(),
});
/** D-57: the confirmation word guards against an accidental call. */
export const purgeBody = z.object({ confirm: z.literal('SUPPRIMER'), history: z.boolean().default(false) });
export const projectReorderBody = z.object({ objectiveId: uuid, ids: z.array(uuid).min(1) });
export const projectReplanBody = z.object({ dueDate: date.optional() });
/** D-113: the calendar of the tasks over a range (≤ 121 days). */
export const calendarQuery = z.object({ from: date, to: date });
/** D-115: read a task typed in plain French (writes nothing). */
export const taskParseBody = z.object({
  text: z.string().max(500),
  /** Inbox task (default): recurrence, #domain and « cette semaine » are read. */
  inbox: z.boolean().optional(),
  /** Kinds the user undid: their words stay in the title. */
  ignore: z
    .array(z.enum(['date', 'recurrence', 'duration', 'domain', 'week']))
    .max(5)
    .optional(),
});
/** D-109: duplicate a project (default title « … (copie) », same objective, at the end of its path). */
export const projectDuplicateBody = z.object({ title: title.optional() });
/** D-109: duplicate an objective, with its projects and their path unless withProjects is false. */
export const objectiveDuplicateBody = z.object({
  title: title.optional(),
  withProjects: z.boolean().optional(),
});
export const projectListQuery = z.object({
  status: z.string().optional(), // comma-separated
  groupId: uuid.optional(),
  domainId: uuid.optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  objectiveId: uuid.optional(),
});

/** D-175: « Cap de la semaine » written by hand: 2 lines kept (longer ones cut at 80 characters). */
export const weekFocusBody = z.object({ items: z.array(z.string().max(200)).max(20) }); // D-219: one per focus
/** D-213: pin (★) or unpin a project (week) or an objective (month) of the focus list. */
export const focusPinBody = z.object({ id: z.string().min(1).max(100), pinned: z.boolean() });
/** D-213: the number of focus of the week and of the month. */
export const focusCountsBody = z.object({
  week: z.number().int().min(1).max(20).optional(), // D-219
  month: z.number().int().min(1).max(20).optional(),
});

/** D-54: an experience idea for the reserve (an Inbox task flagged as experience). */
export const experienceIdea = z.object({
  title,
  description: text.optional(),
  durationMin: taskFields.durationMin,
  domainId: taskFields.domainId,
  /** D-174: a remembered place (POST /places), written in the description with a map link. */
  placeId: uuid.optional(),
});
/**
 * D-153: an experience lived, recorded done. doneAt = Paris time (now when absent). Without a project, its domain
 * (Famille when absent; null = none).
 */
export const experienceLived = z.object({
  title,
  description: text.optional(),
  durationMin: taskFields.durationMin,
  domainId: taskFields.domainId,
  projectId: uuid.nullable().optional(),
  doneAt: parisDateTime.optional(),
});
export const taskCreate = z.object({
  ...taskFields,
  projectId: uuid.nullable().optional(),
  position: z.number().int().optional(),
  /** H-11: also adds the new task to this week's plan, in the same transaction. */
  isoWeek: isoWeek.optional(),
});
export const taskBatchCreate = z.object({
  projectId: uuid.nullable().optional(),
  tasks: z.array(z.object(taskFields)).min(1).max(100),
});
/** D-228: a pasted list, one task per line; the other fields fill what a line does not say. */
export const taskLinesCreate = z.object({
  text,
  projectId: uuid.nullable().optional(),
  durationMin: taskFields.durationMin,
  dueDate: taskFields.dueDate,
  recurrenceRule: taskFields.recurrenceRule,
  domainId: taskFields.domainId,
  isoWeek: isoWeek.optional(),
});
export const taskPatch = z
  .object({
    ...taskFields,
    status: z.enum(['todo', 'cancelled']),
    /** D-152: when a done task was done (Paris time); never ahead of now. */
    doneAt: parisDateTime,
  })
  .partial();
/** D-61: checking a task can carry the time actually spent. */
export const taskCompleteBody = z.object({ actualMin: taskFields.actualMin }).nullish();
export const taskMoveBody = z.object({ projectId: uuid.nullable(), position: z.number().int().optional() });
export const taskReorderBody = z.object({ projectId: uuid.nullable(), ids: z.array(uuid).min(1) });
export const taskListQuery = z.object({
  projectId: z.string().optional(), // uuid or "inbox"
  status: z.string().optional(),
  // M-18: optional pages (same order every time); without them, the whole list as before.
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const boardQuery = z.object({ projectId: uuid.optional() });
export const planKind = z.enum(['week', 'bonus']);
export const weekToggleBody = z.object({ inWeek: z.boolean(), kind: planKind.optional() });
/** D-220: choose (or take back) a task of the week for today. */
export const taskTodayBody = z.object({ today: z.boolean() });
/** D-210: one action on several tasks, all or nothing. */
export const taskBulkBody = z.object({
  ids: z.array(uuid).min(1).max(200),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('complete') }),
    z.object({ type: z.literal('plan'), kind: planKind }),
    z.object({ type: z.literal('dueDate'), dueDate: date.nullable() }),
    z.object({ type: z.literal('duration'), durationMin: duration }),
    z.object({ type: z.literal('move'), projectId: uuid }),
    z.object({ type: z.literal('delete') }),
  ]),
});
export const dependencyBody = z.object({ dependsOnId: uuid });

export const resourceCreate = z.object({
  ownerType: z.enum(['objective', 'project', 'task', 'group']),
  ownerId: uuid,
  label: z.string().trim().min(1).max(200),
  url: z.string().trim().min(1).max(2000),
});

export const weekItemsBody = z.object({
  items: z.array(z.object({ taskId: uuid, kind: z.enum(['week', 'bonus']) })).max(200),
});
export const weekPatchBody = z.object({
  budgetMin: z.number().int().min(0).max(10_080).nullable(),
  budgetReason: z.string().max(2000).nullable().optional(),
});

/** A report period: 2026-W45, 2026-11 or 2026-Q4. */
export const reportPeriodKey = z.string().regex(/^\d{4}-(W\d{2}|\d{2}|Q[1-4])$/);
export const reportListQuery = z.object({
  kind: z.enum(['week', 'month', 'quarter']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
export const reportGenerateBody = z.object({
  kind: z.enum(['week', 'month', 'quarter']),
  periodKey: reportPeriodKey,
});

export const capQuery = z.object({ month: monthKey.optional() });

/** M-17: a query-string boolean is « true » or « false » (z.coerce.boolean() made « false » true). */
export const queryBoolean = z.enum(['true', 'false']).transform((v) => v === 'true');

export const changesQuery = z.object({
  // M-16: an ISO timestamp, or "all", "last-visit", "24h", "7d"; anything else is refused (422), not ignored.
  since: z
    .string()
    .refine((v) => ['all', 'last-visit', '24h', '7d'].includes(v) || !Number.isNaN(Date.parse(v)), {
      message: 'since : date ISO, « all », « last-visit », « 24h » ou « 7d »',
    })
    .optional(),
  actor: z.enum(['all', 'me', 'ai']).optional(),
  includeReviewed: queryBoolean.optional(),
});
export const markReviewedBody = z.object({ ids: z.array(uuid).optional(), all: z.boolean().optional() });

export type ExperienceIdea = z.infer<typeof experienceIdea>;
export type ExperienceLived = z.infer<typeof experienceLived>;
export type DomainCreate = z.infer<typeof domainCreate>;
export type DomainPatch = z.infer<typeof domainPatch>;
export type GroupCreate = z.infer<typeof groupCreate>;
export type GroupPatch = z.infer<typeof groupPatch>;
export type MetaObjectiveCreate = z.infer<typeof metaObjectiveCreate>;
export type MetaObjectivePatch = z.infer<typeof metaObjectivePatch>;
export type ObjectiveCreate = z.infer<typeof objectiveCreate>;
export type ObjectivePatch = z.infer<typeof objectivePatch>;
export type ProjectCreate = z.infer<typeof projectCreate>;
export type ProjectPatch = z.infer<typeof projectPatch>;
export type TaskCreate = z.infer<typeof taskCreate>;
export type TaskLinesCreate = z.infer<typeof taskLinesCreate>;
export type TaskPatch = z.infer<typeof taskPatch>;
export type TaskBulkBody = z.infer<typeof taskBulkBody>;
export type ResourceCreate = z.infer<typeof resourceCreate>;
export * from './schemas-souvenirs.ts';
