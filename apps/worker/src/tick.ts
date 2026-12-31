// One worker tick (H-14: testable apart from the timer): every due job, then the frozen reports' notices, the
// « Cap de la semaine » (D-175), the daily recap (D-77) and the nightly backup (D-135). A failure is logged, never thrown: the next tick retries.
import type { Ctx } from '@memento/domain';
import {
  notifyFrozenReports,
  runBackupJob,
  runDailyRecapJob,
  runDueJobs,
  runWeekFocusJob,
  workerHeartbeat,
} from '@memento/domain';

type Log = (line: Record<string, unknown>) => void;
const stdout: Log = (line) => console.log(JSON.stringify({ time: Date.now(), ...line }));

/**
 * D-234: a tick can outlast its minute (a slow AI answer): the next one is then left out, not run beside it, so
 * the same job never runs (nor asks the AI) twice. What is due waits for the following minute (D-127).
 */
export function oneAtATime<T>(run: () => Promise<T>): () => Promise<T | null> {
  let running = false;
  return async () => {
    if (running) return null;
    running = true;
    try {
      return await run();
    } finally {
      running = false;
    }
  };
}

export async function tick(ctx: Ctx, backupDir: string, env: NodeJS.ProcessEnv = process.env, log = stdout) {
  try {
    workerHeartbeat(ctx); // D-252
    const r: Record<string, string> = runDueJobs(ctx);
    Object.assign(r, await notifyFrozenReports(ctx, env, r));
    r.week_focus = await runWeekFocusJob(ctx, env); // D-175
    r.daily_recap = await runDailyRecapJob(ctx, env); // D-77
    r.backup = await runBackupJob(ctx, backupDir); // D-135
    const ran = Object.entries(r).filter(([, v]) => v !== 'skipped');
    if (ran.length) log({ level: 30, msg: 'jobs', jobs: Object.fromEntries(ran) });
    return r;
  } catch (e) {
    log({ level: 50, msg: 'tick failed', err: (e as Error).message });
    return null;
  }
}
