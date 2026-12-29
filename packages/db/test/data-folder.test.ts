// The data folder is checked before the database is opened: a clear message, with the owner found.
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataFolderProblem } from '../src/data-folder.ts';

// root writes everywhere: nothing to check then.
describe.skipIf(process.getuid?.() === 0)('data folder', () => {
  it('names the folder or the file that cannot be written, and its owner', () => {
    const dir = mkdtempSync(join(tmpdir(), 'memento-data-'));
    const file = join(dir, 'memento.db');
    expect(dataFolderProblem(file)).toBeNull(); // no file yet
    writeFileSync(file, '');
    expect(dataFolderProblem(file)).toBeNull();
    chmodSync(file, 0o444);
    expect(dataFolderProblem(file)).toContain(`${file} is not writable`);
    chmodSync(dir, 0o555);
    const uid = process.getuid?.();
    expect(dataFolderProblem(file)).toContain(`${dir} is not writable by ${uid}:`);
    expect(dataFolderProblem(file)).toContain(`owner ${uid}:`);
    chmodSync(dir, 0o755);
  });
});
