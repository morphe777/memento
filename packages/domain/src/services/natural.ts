// D-115: a task typed in plain French, read against today (Paris) and the domains. Writes nothing.
import { type Ctx, ctxNow, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import { type NaturalKind, parseTaskText, splitTaskLines } from '../rules/natural.ts';
import type { TaskLinesCreate } from '../schemas.ts';
import { currentWeek, parisDate } from '../time.ts';
import { listDomains } from './referential.ts';
import { createTask } from './tasks.ts';

export function parseTask(ctx: Ctx, input: { text: string; inbox?: boolean; ignore?: NaturalKind[] }) {
  const now = ctxNow(ctx);
  const r = parseTaskText(input.text, {
    today: parisDate(now),
    domains: listDomains(ctx, false).map((d) => ({ id: d.id, name: d.name })),
    inbox: input.inbox ?? true,
    ignore: input.ignore,
  });
  return { ...r, isoWeek: r.week ? currentWeek(now) : null };
}

const MAX_LINES = 100;
const MAX_TITLE = 200;

/**
 * D-228: one task per line, in order, all or nothing. Each line is read like a task typed alone (D-115); what it
 * does not say comes from the values given with the list.
 */
export function createTasksFromLines(ctx: Ctx, { text, ...form }: TaskLinesCreate) {
  const refuse = (message: string) => new DomainError('INVALID_TASK_LINES', message);
  const lines = splitTaskLines(text);
  if (!lines.length) throw refuse('Aucune tâche à créer : écris une tâche par ligne.');
  if (lines.length > MAX_LINES)
    throw refuse(`${lines.length} lignes : ${MAX_LINES} tâches au plus à la fois.`);
  const inbox = !form.projectId;
  return tx(ctx, () =>
    lines.map((line) => {
      const p = parseTask(ctx, { text: line, inbox });
      const title = p.title || line;
      if (title.length > MAX_TITLE)
        throw refuse(`Ligne trop longue (${MAX_TITLE} caractères au plus) : « ${title.slice(0, 40)}… ».`);
      return createTask(ctx, {
        title,
        projectId: form.projectId ?? null,
        durationMin: p.durationMin ?? form.durationMin ?? null,
        dueDate: p.dueDate ?? form.dueDate ?? null,
        ...(inbox
          ? {
              recurrenceRule: p.recurrenceRule ?? form.recurrenceRule ?? null,
              domainId: p.domainId ?? form.domainId ?? null,
            }
          : {}),
        isoWeek: form.isoWeek ?? p.isoWeek ?? undefined,
      });
    }),
  );
}
