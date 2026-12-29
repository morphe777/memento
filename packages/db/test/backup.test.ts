// H-19: the backup is a consistent copy, WAL pages included, while the database is open and written to.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupDb, copyDb, describeDb, openDb, runMigrations } from '../src/client.ts';

describe('H-19 backup', () => {
  it('copies a live WAL database whole, checks it, and never overwrites a file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'memento-backup-'));
    const file = join(dir, 'live.db');
    const { db, sqlite } = openDb(file);
    runMigrations(db);
    sqlite.pragma('wal_autocheckpoint = 0'); // recent writes stay in the -wal file only
    sqlite.exec(
      "insert into domain (id, name, color_light, color_dark, priority_rank, weight, created_at, updated_at) values ('d1', 'Test', '#000', '#fff', 1, 1, '2026-11-07', '2026-11-07')",
    );
    const r = await backupDb(file, join(dir, 'copy.db'));
    expect(r.copy.ok).toBe(true);
    expect(statSync(join(dir, 'copy.db')).mode & 0o777).toBe(0o600); // M-15: it holds the stored AI keys
    expect(r.copy).toEqual(r.source);
    expect(r.copy.domains).toBe(1);
    expect(r.copy.migrations).toBeGreaterThan(0);
    await expect(backupDb(file, join(dir, 'copy.db'))).rejects.toThrow(/existe déjà/);
    sqlite.close();
    expect(describeDb(openDb(join(dir, 'copy.db')).sqlite).domains).toBe(1);
  });

  it('a copy that fails leaves no file behind: it would push the good ones out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'memento-failed-'));
    const { sqlite } = openDb(join(dir, 'live.db'));
    sqlite.backup = (() => Promise.reject(new Error('disk full'))) as unknown as typeof sqlite.backup;
    await expect(copyDb(sqlite, join(dir, 'copy.db'))).rejects.toThrow('disk full');
    expect(existsSync(join(dir, 'copy.db'))).toBe(false);
    sqlite.close();
  });

  it('db:verify refuses an empty file and accepts a real copy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'memento-verify-'));
    const verify = (name: string) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', new URL('../src/verify-cli.ts', import.meta.url).pathname, join(dir, name)],
        { encoding: 'utf8', timeout: 30_000 },
      );
    writeFileSync(join(dir, 'empty.db'), '');
    const empty = verify('empty.db');
    expect(empty.status).toBe(1);
    expect(empty.stdout).toContain('"ok":false');
    const { db, sqlite } = openDb(join(dir, 'real.db'));
    runMigrations(db);
    sqlite.close();
    expect(verify('real.db').status).toBe(0);
  });
});
