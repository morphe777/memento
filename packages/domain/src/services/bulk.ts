// D-210: one action on several tasks at once, all or nothing (the project page). Each task goes through the usual
// function, so every rule and journal line is the same as one by one.
import { inArray, schema } from '@memento/db';
import { type Ctx, ctxNow, tx } from '../context.ts';
import { DomainError } from '../errors.ts';
import type { TaskBulkBody } from '../schemas.ts';
import { currentWeek } from '../time.ts';
import { deleteTask } from './deletion.ts';
import { planTasks } from './planning.ts';
import { completeTask, moveTask, updateTask } from './tasks.ts';

const { task } = schema;

export function bulkTasks(ctx: Ctx, { ids, action }: TaskBulkBody) {
  return tx(ctx, () => {
    const rows = ctx.db.select().from(task).where(inArray(task.id, ids)).all();
    if (rows.length !== new Set(ids).size)
      throw new DomainError('TASK_NOT_FOUND', 'Tâche inconnue dans la sélection.');
    // In the order of the project: moved tasks keep it, and the last one checked asks « Terminer le projet ? ».
    const ordered = rows.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)).map((t) => t.id);
    let finishProject: ReturnType<typeof completeTask>['finishProject'] = null;
    switch (action.type) {
      case 'complete':
        for (const id of ordered) finishProject = completeTask(ctx, id).finishProject ?? finishProject;
        break;
      case 'plan':
        for (const t of rows)
          if (t.status !== 'todo')
            throw new DomainError('TASK_NOT_TODO', `« ${t.title} » n'est plus à faire.`);
        // Together: a task may wait for another one of the selection.
        planTasks(ctx, currentWeek(ctxNow(ctx)), ordered, action.kind);
        break;
      case 'dueDate':
        for (const id of ordered) updateTask(ctx, id, { dueDate: action.dueDate });
        break;
      case 'duration':
        for (const id of ordered) updateTask(ctx, id, { durationMin: action.durationMin });
        break;
      case 'move':
        for (const id of ordered) moveTask(ctx, id, action.projectId);
        break;
      case 'delete':
        for (const id of ordered) deleteTask(ctx, id);
        break;
    }
    return { count: ordered.length, finishProject };
  });
}
