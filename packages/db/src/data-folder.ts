// The data folder must be writable before anything opens the database (typically a Docker bind created by root):
// said plainly at startup, instead of a bare SQLite error. Used by the API and the worker.
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

/** Why the database cannot be written there, or null. */
export function dataFolderProblem(dbFile: string, uid = process.getuid?.(), gid = process.getgid?.()) {
  for (const path of [dirname(dbFile), dbFile]) {
    if (!existsSync(path)) continue; // created later
    try {
      accessSync(path, constants.W_OK);
    } catch {
      const s = statSync(path);
      return (
        `Mémento: ${path} is not writable by ${uid}:${gid} (owner ${s.uid}:${s.gid}, ` +
        `mode ${(s.mode & 0o777).toString(8)}). On the host: sudo chown -R ${uid}:${gid} <bind folder>`
      );
    }
  }
  return null;
}

/** Stops the process with that message when the data folder is not writable. */
export function requireDataFolder(dbFile: string) {
  const problem = dataFolderProblem(dbFile);
  if (!problem) return;
  console.error(problem);
  process.exit(1);
}
