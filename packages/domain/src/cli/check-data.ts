// C-05, C-06: `pnpm db:check` — lists the impossible dates, unreadable recurrence rules and broken links (a line
// that names a missing one: the application then refuses to start) of a database, opened
// read only (no migration, nothing written). Exit code 1 when something must be corrected.
// In production: docker exec memento node_modules/.bin/tsx packages/domain/src/cli/check-data.ts
import { openDbReadonly, resolveDbFile } from '@memento/db';
import { findInvalidData } from '../services/integrity.ts';

const file = resolveDbFile(process.argv[2]);
const sqlite = openDbReadonly(file);
const found = findInvalidData(sqlite);
const broken = sqlite.pragma('foreign_key_check') as { table: string; rowid: number; parent: string }[];
sqlite.close();
if (found.length + broken.length === 0) {
  console.log(`${file} : aucune date impossible, règle de récurrence illisible ni lien cassé.`);
  process.exit(0);
}
console.log(`${file} : ${found.length + broken.length} valeur(s) à corriger à la main :`);
for (const f of found) console.log(`- ${f.table} ${f.id} · ${f.column} = ${JSON.stringify(f.value)}`);
for (const b of broken) console.log(`- ${b.table} (ligne ${b.rowid}) : lien cassé vers « ${b.parent} »`);
process.exit(1);
