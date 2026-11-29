import { DomainError } from '../errors.ts';
import { isoWeekOf } from '../time.ts';

export const ALLOWED_DURATIONS = [5, 15, 30, 60, 120] as const;
export type TaskDuration = (typeof ALLOWED_DURATIONS)[number];

/** RB-03 (DM-32, D-67): duration ∈ {5, 15, 30, 60, 120}; > 120 must be split. Null allowed (ideas, drafts). */
export function checkTaskDuration(durationMin: number | null | undefined): void {
  if (durationMin === null || durationMin === undefined) return;
  if (durationMin > 120) {
    throw new DomainError('TASK_TOO_LONG', 'Tâche de plus de 2 h : à découper en tâches de 2 h au plus.');
  }
  if (!(ALLOWED_DURATIONS as readonly number[]).includes(durationMin)) {
    throw new DomainError('INVALID_DURATION', 'Durée possible : 5 min, 15 min, 30 min, 1 h ou 2 h.');
  }
}

/** RB-09 (CH-12): experiences consume no budget and do not count in "Fait". */
export function budgetMinutes(tasks: { durationMin: number | null; isExperience: boolean }[]): number {
  return tasks.reduce((sum, t) => sum + (t.isExperience ? 0 : (t.durationMin ?? 0)), 0);
}

/** RB-14 (CH-08): overflow never blocks, it is only reported. */
export function budgetStatus(
  plannedMin: number,
  budgetMin: number,
): { overMin: number; remainingMin: number } {
  return { overMin: Math.max(0, plannedMin - budgetMin), remainingMin: Math.max(0, budgetMin - plannedMin) };
}

export type TaskBucket = 'todo' | 'waiting' | 'week' | 'done';

/**
 * Task board columns (Q-11 adapted to tasks, decision D-33): derived from existing state only, no extra status.
 * Done → « Fait » ; in the current week plan → « Cette semaine » ; locked by RB-06 → « En attente » ; else « À faire ».
 */
export function taskBucket(t: { status: string; inPlan: boolean; locked: boolean }): TaskBucket {
  if (t.status === 'done') return 'done';
  if (t.inPlan) return 'week';
  if (t.locked) return 'waiting';
  return 'todo';
}

/**
 * D-186: the week a task with a deadline is planned in: the week of its deadline, the current week when the
 * deadline is already past (`today` = Paris day).
 */
export function deadlineWeek(dueDate: string, today: string): string {
  return isoWeekOf(dueDate < today ? today : dueDate);
}
