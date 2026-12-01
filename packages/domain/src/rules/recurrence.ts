import rrulePkg from 'rrule';
import { DomainError } from '../errors.ts';
import { addMonths, quarterOf, quarterStart } from '../time.ts';

const { RRule } = rrulePkg as unknown as typeof import('rrule');

const INVALID = () =>
  new DomainError(
    'INVALID_RECURRENCE',
    'Règle de récurrence invalide : FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, puis INTERVAL, BYDAY, BYMONTH, BYMONTHDAY.',
  );
const DAY = /^([+-]?[1-5])?(MO|TU|WE|TH|FR|SA|SU)$/;
const list = (v: string, ok: (x: string) => boolean) => v.split(',').every((x) => x !== '' && ok(x));
const intIn = (x: string, min: number, max: number) =>
  /^[+-]?\d{1,4}$/.test(x) && Number(x) >= min && Number(x) <= max && Number(x) !== 0;
/** C-05: the only keys a task recurrence may use (what the interface and the parser write), with their values. */
const KEYS: Record<string, (v: string) => boolean> = {
  FREQ: (v) => ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(v),
  INTERVAL: (v) => /^[1-9]\d{0,2}$/.test(v), // 1 to 999
  BYDAY: (v) => list(v, (x) => DAY.test(x)),
  BYMONTH: (v) => list(v, (x) => intIn(x, 1, 12)),
  BYMONTHDAY: (v) => list(v, (x) => intIn(x, -31, 31)),
};
/** C-05: a rule without any occurrence in this many years is refused (and the search never goes further). */
const HORIZON_YEARS = 10;

/**
 * C-05 (RB-11): reads a rule after checking every key and value, so that the RRULE library never receives
 * something it could loop on. Throws INVALID_RECURRENCE.
 */
function parseRule(rule: string) {
  const body = rule.replace(/^RRULE:/, '');
  const seen = new Set<string>();
  for (const part of body.split(';')) {
    const [key, value, extra] = part.split('=');
    if (extra !== undefined || !value || !KEYS[key]?.(value) || seen.has(key)) throw INVALID();
    seen.add(key);
  }
  if (!seen.has('FREQ')) throw INVALID();
  return RRule.parseString(body);
}

/** Next occurrence strictly after `referenceDate`, searched over HORIZON_YEARS at most. */
function after(options: ReturnType<typeof parseRule>, referenceDate: string): string | null {
  const dtstart = new Date(`${referenceDate}T12:00:00Z`);
  const until = new Date(
    `${Number(referenceDate.slice(0, 4)) + HORIZON_YEARS}${referenceDate.slice(4)}T12:00:00Z`,
  );
  const next = new RRule({ ...options, dtstart, until }).after(dtstart, false);
  return next ? next.toISOString().slice(0, 10) : null;
}

/** C-05: validates a task recurrence: known keys and values, and at least one occurrence within 10 years. */
export function checkRecurrenceRule(rule: string | null | undefined): void {
  if (!rule) return;
  if (!after(parseRule(rule), '2026-01-01')) throw INVALID();
}

/** RB-11 (DM-41): next occurrence date strictly after the reference date (YYYY-MM-DD). C-05: checked first. */
export function nextOccurrence(rule: string, referenceDate: string): string | null {
  return after(parseRule(rule), referenceDate);
}

/** C-05: true when a stored rule can be read (screens skip the occurrences of an invalid one). */
export function isValidRecurrenceRule(rule: string): boolean {
  try {
    checkRecurrenceRule(rule);
    return true;
  } catch {
    return false;
  }
}

export const OBJECTIVE_RECURRENCE_MONTHS = { quarterly: 3, yearly: 12 } as const;

/**
 * D-65: upcoming occurrences of a recurring objective, to show the load it will bring (map of objectives).
 * Each one is what renewal (D-62) would create: the deadline shifted by the period, chained from the previous
 * occurrence, in the quarter of that deadline. Only occurrences whose quarter is ≤ `lastQuarter` are returned.
 */
export function upcomingObjectiveOccurrences(
  o: { deadline: string; recurrence: keyof typeof OBJECTIVE_RECURRENCE_MONTHS | null },
  lastQuarter: string,
): { quarter: string; deadline: string }[] {
  if (!o.recurrence) return [];
  const out: { quarter: string; deadline: string }[] = [];
  let deadline = o.deadline;
  for (;;) {
    deadline = addMonths(deadline, OBJECTIVE_RECURRENCE_MONTHS[o.recurrence]);
    const quarter = quarterOf(deadline);
    if (quarter > lastQuarter) return out;
    out.push({ quarter, deadline });
  }
}

const PROJECT_STEP = { monthly: 1, quarterly: 3, yearly: 12 } as const;
const shiftMonthKey = (m: string, n: number) => addMonths(`${m}-01`, n).slice(0, 7);

export interface RecurringObjectiveIn {
  id: string;
  quarter: string;
  deadline: string;
  recurrence: keyof typeof OBJECTIVE_RECURRENCE_MONTHS | null;
  /** Open (active or paused) and not renewed yet: only the latest occurrence projects the next ones. */
  projects: boolean;
}
export interface RecurringProjectIn {
  id: string;
  objectiveId: string | null;
  recurrence: keyof typeof PROJECT_STEP | null;
  monthFlag: string | null;
  /** Open and not renewed yet. */
  projects: boolean;
  /** Estimated work of one occurrence (all its tasks, as the renewal copies them). */
  loadMin: number;
}
export interface UpcomingObjective {
  key: string;
  sourceId: string;
  quarter: string;
  deadline: string;
}
export interface UpcomingProject {
  key: string;
  sourceId: string;
  /** The objective it falls in: the real one (same quarter) or an upcoming occurrence of it. */
  objectiveKey: string;
  month: string;
  /** The occurrence it follows (D-194: each occurrence waits for the previous one). */
  dependsOn: string;
  loadMin: number;
}

/**
 * D-194: the upcoming occurrences shown on the plan, up to `lastQuarter` (nothing is created). A recurring objective
 * repeats in the quarters ahead (D-65). A recurring project repeats every month / quarter / year from its month
 * (`monthFlag`, else the current month or the first month of its objective's quarter, whichever is later); each
 * occurrence goes into the occurrence of its objective for its quarter (none there: skipped) and waits for the
 * previous occurrence.
 */
export function upcomingPlanOccurrences(input: {
  objectives: RecurringObjectiveIn[];
  projects: RecurringProjectIn[];
  currentMonth: string;
  lastQuarter: string;
}): { objectives: UpcomingObjective[]; projects: UpcomingProject[] } {
  const objectives: UpcomingObjective[] = [];
  const byQuarter = new Map<string, string>(); // `${sourceId}|${quarter}` → objective key
  for (const o of input.objectives) {
    byQuarter.set(`${o.id}|${o.quarter}`, o.id);
    if (!o.projects) continue;
    for (const u of upcomingObjectiveOccurrences(o, input.lastQuarter)) {
      const key = `${o.id}@${u.quarter}`;
      objectives.push({ key, sourceId: o.id, ...u });
      byQuarter.set(`${o.id}|${u.quarter}`, key);
    }
  }
  const quarterOfObjective = new Map(input.objectives.map((o) => [o.id, o.quarter]));
  const projects: UpcomingProject[] = [];
  for (const p of input.projects) {
    const oq = p.objectiveId ? quarterOfObjective.get(p.objectiveId) : undefined;
    if (!p.projects || !p.recurrence || !p.objectiveId || !oq) continue;
    const first = quarterStart(oq).slice(0, 7);
    let month = p.monthFlag ?? (input.currentMonth > first ? input.currentMonth : first);
    let previous = p.id;
    for (;;) {
      month = shiftMonthKey(month, PROJECT_STEP[p.recurrence]);
      const q = quarterOf(`${month}-01`);
      if (q > input.lastQuarter) break;
      const objectiveKey = byQuarter.get(`${p.objectiveId}|${q}`);
      if (!objectiveKey) continue;
      const key = `${p.id}@${month}`;
      projects.push({ key, sourceId: p.id, objectiveKey, month, dependsOn: previous, loadMin: p.loadMin });
      previous = key;
    }
  }
  return { objectives, projects };
}
