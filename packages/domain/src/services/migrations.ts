// Data migrations run at API start. Each one runs once: a `migration.*` row of `setting` records it (as DM-109).
import { and, eq, inArray, schema } from '@memento/db';
import { audit, type Ctx, ctxNowIso, tx } from '../context.ts';
import { patchSettings } from '../settings.ts';
import { migrateDependencies } from './dependencies.ts';
import { fillMetaDomains } from './plan.ts';
import { refreshObjectiveProgress } from './referential.ts';
import { ensureSouvenir } from './souvenir-core.ts';

const { project, setting, task } = schema;

/** Runs `fn` once per database; returns whether it ran now. */
function once(ctx: Ctx, key: string, fn: () => void): boolean {
  return tx(ctx, () => {
    if (ctx.db.select().from(setting).where(eq(setting.key, key)).get()) return false;
    fn();
    ctx.db.insert(setting).values({ key, value: true }).run();
    return true;
  });
}

/**
 * D-140 (audit M-05): a project does not fail. The projects closed « done, success false » (by hand, or by the
 * end of a recurring month, D-86) become abandoned; their tasks are untouched (done tasks stay done); the
 * objectives they belong to get their progress recomputed. Frozen reports keep what they said.
 */
export function abandonFailedProjects(ctx: Ctx) {
  const rows = ctx.db
    .select()
    .from(project)
    .where(and(eq(project.status, 'done'), eq(project.success, false)))
    .all();
  const sys = { ...ctx, actor: 'system:migration' as const };
  for (const r of rows) {
    ctx.db
      .update(project)
      .set({ status: 'abandoned', success: null, updatedAt: ctxNowIso(ctx) })
      .where(eq(project.id, r.id))
      .run();
    audit(sys, 'project', r.id, 'update', { status: 'done', success: false }, { status: 'abandoned' });
  }
  for (const id of new Set(rows.map((r) => r.objectiveId))) refreshObjectiveProgress(ctx, id);
  return rows.length;
}

/**
 * D-157: every lived experience has its souvenir. The experiences lived before 1.3 get theirs (saved, empty: a
 * place, people and photos can be added later).
 */
export function souvenirsForLivedExperiences(ctx: Ctx) {
  const done = ctx.db
    .select({ id: task.id })
    .from(task)
    .where(and(eq(task.isExperience, true), eq(task.status, 'done')))
    .all();
  for (const t of done) ensureSouvenir(ctx, t.id);
  return done.length;
}

/** Called by the API at start (dossier §12, after the schema migrations and the seed). */
export function runDataMigrations(ctx: Ctx) {
  migrateDependencies(ctx); // DM-109, once by its own flag
  once(ctx, 'migration.dm114_done', () => fillMetaDomains(ctx)); // M-12: once, as D-87 says
  once(ctx, 'migration.d140_done', () => abandonFailedProjects(ctx));
  once(ctx, 'migration.d157_souvenirs', () => souvenirsForLivedExperiences(ctx));
  once(ctx, 'migration.d200_channels', () => channelsFromSwitches(ctx));
  once(ctx, 'migration.d202_logged_done', () => markLoggedDone(ctx));
}

/**
 * D-202: the « Fait hors plan » tasks logged before the marker existed: still done, and checked within 2 s of
 * their creation (one call created and completed them).
 */
function markLoggedDone(ctx: Ctx) {
  const lines = ctx.db
    .select({ id: schema.auditLog.entityId, action: schema.auditLog.action, at: schema.auditLog.at })
    .from(schema.auditLog)
    .where(
      and(eq(schema.auditLog.entityType, 'task'), inArray(schema.auditLog.action, ['create', 'complete'])),
    )
    .all();
  const created = new Map<string, number>();
  for (const l of lines) if (l.action === 'create') created.set(l.id, Date.parse(l.at));
  const ids = new Set<string>();
  for (const l of lines) {
    const c = created.get(l.id);
    if (l.action === 'complete' && c !== undefined && Math.abs(Date.parse(l.at) - c) <= 2000) ids.add(l.id);
  }
  if (ids.size)
    ctx.db
      .update(task)
      .set({ loggedDone: true })
      .where(and(inArray(task.id, [...ids]), eq(task.status, 'done')))
      .run();
}

/** D-200: the former on/off switches (evening recap, report notices) become the channels of the table. */
function channelsFromSwitches(ctx: Ctx) {
  const stored = (key: string) => ctx.db.select().from(setting).where(eq(setting.key, key)).get()?.value;
  const recap = stored('notify.daily_recap') as { enabled?: boolean } | undefined;
  const reports = stored('notify.reports');
  if (recap?.enabled !== false && reports !== false) return;
  const ch = (on: boolean) => ({ app: on, telegram: on });
  const on = recap?.enabled !== false;
  const rep = reports !== false;
  patchSettings(ctx, {
    'notify.channels': { daily: ch(on), week: ch(rep), month: ch(rep), quarter: ch(rep) },
  });
}
