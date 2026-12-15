// D-210: one action on several tasks of a project: tick the rows, pick the action, « Valider ». All or nothing.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get, post } from '../lib/api.ts';
import { toast, useAction } from '../lib/hooks.ts';
import type { Project, Task, TaskDuration } from '../lib/types.ts';
import { DURATIONS } from './tasks.tsx';
import { ConfirmDialog, DateInput, SearchSelect } from './ui.tsx';

const ACTIONS = [
  ['complete', 'Terminer'],
  ['week', 'Ajouter à la semaine'],
  ['bonus', 'Mettre en bonus'],
  ['dueDate', 'Deadline'],
  ['duration', 'Durée'],
  ['move', 'Déplacer vers un projet'],
  ['delete', 'Supprimer…'],
] as const;
type Action = (typeof ACTIONS)[number][0];

export function BulkBar({
  tasks,
  projectId,
  selected,
  onSelect,
  onClose,
}: {
  tasks: Task[];
  projectId: string;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [action, setAction] = useState<Action | ''>('');
  const [dueDate, setDueDate] = useState('');
  const [duration, setDuration] = useState<TaskDuration>(30);
  const [target, setTarget] = useState('');
  const [confirming, setConfirming] = useState(false);
  const all = tasks.filter((t) => t.status !== 'cancelled').map((t) => t.id);
  const ids = selected.filter((id) => all.includes(id)); // a task gone meanwhile is not sent
  const projects = useQuery({
    queryKey: ['projects', 'bulk-target'],
    queryFn: () => get<Project[]>('/projects?status=idea,ready,active,paused'),
    enabled: action === 'move',
  });
  const run = useAction((body: unknown) => post<{ count: number }>('/tasks/bulk', body), {
    onSuccess: (r) => {
      toast(`${r.count} tâche${r.count > 1 ? 's' : ''} modifiée${r.count > 1 ? 's' : ''}.`);
      onClose();
    },
  });
  const body = () => {
    switch (action) {
      case 'week':
      case 'bonus':
        return { type: 'plan', kind: action };
      case 'dueDate':
        return { type: 'dueDate', dueDate: dueDate || null };
      case 'duration':
        return { type: 'duration', durationMin: duration };
      case 'move':
        return { type: 'move', projectId: target };
      default:
        return { type: action };
    }
  };
  const ready = ids.length > 0 && !!action && (action !== 'move' || !!target) && !run.isPending;
  const n = `${ids.length} tâche${ids.length > 1 ? 's' : ''}`;
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-[13px]"
      style={{
        padding: '8px 16px 8px 12px',
        background: 'var(--surface-2)',
        borderBottom: '1px solid var(--divider)',
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        if (action === 'delete') setConfirming(true);
        else run.mutate({ ids, action: body() });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !confirming) onClose();
      }}
    >
      <label className="flex items-center gap-2" style={{ color: 'var(--text-muted)', minWidth: 96 }}>
        <input
          type="checkbox"
          checked={ids.length > 0 && ids.length === all.length}
          onChange={(e) => onSelect(e.target.checked ? all : [])}
          aria-label="Tout sélectionner"
        />
        {ids.length ? n : 'Tout'}
      </label>
      <select
        value={action}
        onChange={(e) => setAction(e.target.value as Action | '')}
        aria-label="Action"
        style={{ flex: '0 1 200px' }}
      >
        <option value="">Action…</option>
        {ACTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      {action === 'dueDate' && (
        <span title="Vide : retire la deadline">
          <DateInput value={dueDate} onChange={setDueDate} />
        </span>
      )}
      {action === 'duration' && (
        <select
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value) as TaskDuration)}
          aria-label="Durée"
        >
          {DURATIONS.map((d) => (
            <option key={d} value={d}>
              {d} min
            </option>
          ))}
        </select>
      )}
      {action === 'move' && (
        <span style={{ flex: '1 1 200px', maxWidth: 320 }}>
          <SearchSelect
            value={target}
            onChange={setTarget}
            ariaLabel="Projet"
            placeholder="Projet…"
            options={(projects.data ?? [])
              .filter((p) => p.id !== projectId)
              .map((p) => ({ value: p.id, label: p.title }))}
          />
        </span>
      )}
      <span className="flex gap-2 ml-auto">
        <button type="submit" className="btn btn-sm btn-primary" disabled={!ready}>
          Valider
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
          Annuler
        </button>
      </span>
      <ConfirmDialog
        open={confirming}
        title={`Supprimer ${n} ?`}
        busy={run.isPending}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          run.mutate({ ids, action: body() });
        }}
      >
        <p className="m-0">
          {ids.length > 1 ? 'Elles seront supprimées' : 'Elle sera supprimée'} définitivement. Les rapports
          déjà générés ne changent pas.
        </p>
      </ConfirmDialog>
    </form>
  );
}
