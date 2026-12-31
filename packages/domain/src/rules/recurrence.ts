import rrulePkg from 'rrule';
import { DomainError } from '../errors.ts';
import { addMonths, monthEnd, monthOf, quarterOf, quarterStart } from '../time.ts';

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

/**
 * D-241: « le 31 » (or the 29th, the 30th) is the last day of a shorter month, never a skipped month. Each such day
 * becomes « the last existing day from the 28th to it »; February 29th falls on the 28th outside leap years.
 */
function lastDayRules(rule: string): string[] {
  const parts = Object.fromEntries(
    rule
      .replace(/^RRULE:/, '')
      .split(';')
      .map((p) => p.split('=') as [string, string]),
  );
  const days = parts.BYMONTHDAY?.split(',').map(Number) ?? [];
  const high = days.filter((d) => d > 28);
  if (!high.length || parts.BYDAY || !['MONTHLY', 'YEARLY'].includes(parts.FREQ)) return [rule];
  const write = (p: Record<string, string>) =>
    Object.entries(p)
      .map(([k, v]) => `${k}=${v}`)
      .join(';');
  const low = days.filter((d) => d <= 28);
  // The last day is chosen inside a month: a yearly rule is cut month by month.
  const months =
    parts.FREQ === 'YEARLY'
      ? (parts.BYMONTH?.split(',') ?? Array.from({ length: 12 }, (_, i) => String(i + 1)))
      : [parts.BYMONTH];
  return [
    ...(low.length ? [write({ ...parts, BYMONTHDAY: low.join(',') })] : []),
    ...high.flatMap((d) =>
      months.map((m) =>
        write({
          ...parts,
          ...(m ? { BYMONTH: m } : {}),
          BYMONTHDAY: Array.from({ length: d - 27 }, (_, i) => 28 + i).join(','),
          BYSETPOS: '-1',
        }),
      ),
    ),
  ];
}

/**
 * D-241: « chaque mois » from the 29th, 30th or 31st (or « chaque année » from February 29th) keeps its day: written
 * in the rule, else a short month would move every following occurrence. Any other rule is returned as it is.
 */
export function anchoredRule(rule: string, referenceDate: string): string {
  const day = Number(referenceDate.slice(8, 10));
  if (day < 29 || /BY(DAY|MONTHDAY|MONTH)=/.test(rule)) return rule;
  if (/FREQ=MONTHLY/.test(rule)) return `${rule};BYMONTHDAY=${day}`;
  if (/FREQ=YEARLY/.test(rule) && referenceDate.slice(5, 7) === '02')
    return `${rule};BYMONTH=2;BYMONTHDAY=${day}`;
  return rule;
}

/** RB-11 (DM-41): next occurrence date strictly after the reference date (YYYY-MM-DD). C-05: checked first. */
export function nextOccurrence(rule: string, referenceDate: string): string | null {
  if (!after(parseRule(rule), '2026-01-01')) return null; // C-05: a day that never exists (February 31st)
  const dates = lastDayRules(anchoredRule(rule, referenceDate))
    .map((r) => after(RRule.parseString(r.replace(/^RRULE:/, '')), referenceDate))
    .filter((d): d is string => !!d);
  return dates.sort()[0] ?? null;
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

/** D-242: the deadline of a renewed objective: a deadline on the last day of its month stays on the last day. */
export function renewedDeadline(
  deadline: string,
  recurrence: keyof typeof OBJECTIVE_RECURRENCE_MONTHS,
): string {
  const next = addMonths(deadline, OBJECTIVE_RECURRENCE_MONTHS[recurrence]);
  return deadline === monthEnd(monthOf(deadline)) ? monthEnd(monthOf(next)) : next;
}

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
    deadline = renewedDeadline(deadline, o.recurrence);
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
