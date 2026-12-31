import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb, requireDataFolder, resolveDbFile, runMigrations } from '@memento/db';
import { checkWorker, runDataMigrations, seed, sweepPhotoFiles } from '@memento/domain';
import { buildApp } from './app.ts';

const dataDir = dirname(resolveDbFile());
requireDataFolder(resolveDbFile());
// Says at each start whether the database already existed: « new » after an update means /data is not the bind.
const dbFile = resolveDbFile();
const existed = existsSync(dbFile);
const { db, sqlite } = openDb();
runMigrations(db); // migrations applied at startup (dossier §12)
seed({ db, sqlite, actor: 'me' }); // idempotent
// Data migrations, each once (DM-109, DM-114, D-140).
runDataMigrations({ db, sqlite, actor: 'me' });
// D-160: the souvenir photos beside the database (same bind, same backup), unless MEMENTO_PHOTOS_DIR says otherwise.
const photosDir = process.env.MEMENTO_PHOTOS_DIR ?? `${dataDir}/photos`;
// D-243: a file without a photo goes to the trash (30 days), at each start then every day.
const sweep = () => {
  const n = sweepPhotoFiles({ db, sqlite, actor: 'me', photosDir });
  if (n.trashed || n.restored || n.erased)
    console.log(`Mémento: photo files: ${n.trashed} to the trash, ${n.restored} back, ${n.erased} erased`);
};
sweep();
const count = (t: string) => (sqlite.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n;
console.log(
  `Mémento: database ${dbFile} (${existed ? 'existing' : 'NEW, created now'}): ` +
    `${count('project')} projects, ${count('setting')} settings`,
);
const app = await buildApp({
  db,
  sqlite,
  cookieSecure: process.env.MEMENTO_COOKIE_SECURE === 'true',
  logger: true,
  backupDir: dirname(resolveDbFile()),
  photosDir,
  cacheDir: `${dataDir}/cache`,
  trustProxy: process.env.MEMENTO_TRUST_PROXY,
});
const port = Number(process.env.MEMENTO_API_PORT ?? 4500);
const host = process.env.MEMENTO_HOST ?? '127.0.0.1';
await app.listen({ port, host });

// D-252: the API watches the worker (every minute); a notice that cannot be sent stays readable in the app.
const startedAt = new Date();
const timers = [
  setInterval(sweep, 24 * 3_600_000),
  setInterval(() => {
    checkWorker({ db, sqlite, actor: 'me' }, process.env, startedAt).catch((e) =>
      app.log.error({ err: e }, 'worker stopped: notice not sent'),
    );
  }, 60_000),
];

const stop = async () => {
  for (const t of timers) clearInterval(t);
  await app.close();
  sqlite.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
