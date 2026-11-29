import { openDb, runMigrations } from '@memento/db';
import type { Actor, Ctx } from '../src/context.ts';
import { seed } from '../src/seed.ts';
import { listDomains, listGroups } from '../src/services/referential.ts';

/** Fresh migrated + seeded in-memory database with a fixed clock (Friday 23 Oct 2026, 10:00 Paris). */
export function makeCtx(at = '2026-10-23T08:00:00.000Z', actor: Actor = 'me') {
  const { db, sqlite } = openDb(':memory:');
  runMigrations(db);
  let now = new Date(at);
  const ctx: Ctx & { setNow: (iso: string) => void; as: (a: Actor) => Ctx } = {
    db,
    sqlite,
    actor,
    now: () => now,
    setNow: (iso: string) => {
      now = new Date(iso);
    },
    as: (a: Actor) => ({ ...ctx, actor: a }),
  };
  seed(ctx);
  return ctx;
}

export function lookups(ctx: Ctx) {
  const domains = listDomains(ctx);
  const groups = listGroups(ctx);
  return {
    domain: (name: string) => domains.find((d) => d.name === name)!,
    group: (name: string) => groups.find((g) => g.name === name)!,
  };
}

/** Strict structured outputs (OpenRouter, OpenAI): every object lists all its fields as required, no extra one. */
export function strictProblems(node: unknown, path = '$'): string[] {
  if (!node || typeof node !== 'object') return [];
  const n = node as Record<string, unknown>;
  const out: string[] = [];
  if (n.type === 'object' && n.properties) {
    const keys = Object.keys(n.properties as object);
    const req = (n.required as string[] | undefined) ?? [];
    for (const k of keys) if (!req.includes(k)) out.push(`${path}.${k} not required`);
    if (n.additionalProperties !== false) out.push(`${path} allows extra properties`);
  }
  for (const [k, v] of Object.entries(n)) out.push(...strictProblems(v, `${path}/${k}`));
  return out;
}
