// D-190: right click on a task or a project (computer, iPad with a trackpad): its few essential actions, one click.
// A row marks itself with `data-ctx-task` / `data-ctx-project` (its id); one listener for the whole app. A click
// on the row still opens it. Shift + right click, a text field or a text selection keep the browser's menu.
import { useEffect, useRef, useState } from 'react';
import { del, get, patch, post, put } from '../lib/api.ts';
import { fmtDateShort, fmtMonthName, nextMonthKey, parisLocal } from '../lib/format.ts';
import { toast, toastCreated, useAction, useLeaveDeleted, useMe } from '../lib/hooks.ts';
import type { Project, Task } from '../lib/types.ts';
import { ConfirmDialog } from './ui.tsx';

type Target = { kind: 'task'; item: Task } | { kind: 'project'; item: Project };

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Paris today, tomorrow, next Monday (AAAA-MM-JJ). */
function quickDates() {
  const today = parisLocal().slice(0, 10);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  return [
    { label: "Aujourd'hui", value: today },
    { label: 'Demain', value: addDays(today, 1) },
    { label: 'Lundi prochain', value: addDays(today, 8 - dow) },
  ];
}

export function ContextMenuHost() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      if (e.shiftKey) return;
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]') || window.getSelection()?.toString())
        return;
      const row = el.closest<HTMLElement>('[data-ctx-task], [data-ctx-project]');
      if (!row) return;
      e.preventDefault();
      const taskId = row.dataset.ctxTask;
      const projectId = row.dataset.ctxProject;
      setAt({ x: e.clientX, y: e.clientY });
      setTarget(null);
      const load = taskId
        ? get<Task>(`/tasks/${taskId}`).then((item) => ({ kind: 'task' as const, item }))
        : get<Project>(`/projects/${projectId}`).then((item) => ({ kind: 'project' as const, item }));
      load.then(setTarget, () => setAt(null));
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
  }, []);
  // « Supprimer… » closes the menu and asks first, like everywhere else (the menu never deletes in one click).
  const [deleting, setDeleting] = useState<Target | null>(null);
  return (
    <>
      {at && (
        <Menu
          at={at}
          target={target}
          onClose={() => setAt(null)}
          onDelete={(t) => {
            setAt(null);
            setDeleting(t);
          }}
        />
      )}
      {/* Above the search (D-260), which stays open behind. */}
      <div className="relative z-[55]">
        <DeleteDialog target={deleting} onClose={() => setDeleting(null)} />
      </div>
    </>
  );
}

function DeleteDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const leave = useLeaveDeleted();
  const remove = useAction(
    async (t: Target) => {
      await del(t.kind === 'task' ? `/tasks/${t.item.id}` : `/projects/${t.item.id}`);
      return t;
    },
    {
      onSuccess: (t) => {
        onClose();
        toast(t.kind === 'task' ? 'Tâche supprimée.' : 'Projet supprimé.');
        if (t.kind === 'project') leave(`/projets/${t.item.id}`, '/projets');
      },
    },
  );
  return (
    <ConfirmDialog
      open={!!target}
      title={target?.kind === 'project' ? 'Supprimer le projet ?' : 'Supprimer la tâche ?'}
      busy={remove.isPending}
      onClose={onClose}
      onConfirm={() => target && remove.mutate(target)}
    >
      {target?.kind === 'project' ? (
        <>
          <p className="m-0">
            « {target.item.title} » et ses tâches ({target.item.taskStats.todo + target.item.taskStats.done})
            seront supprimés définitivement. Les rapports déjà générés ne changent pas.
          </p>
          <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Pour garder une trace, préfère « Abandonner ».
          </p>
        </>
      ) : (
        <>
          <p className="m-0">
            « {target?.item.title} » sera supprimée définitivement, avec ses prérequis et ses ressources. Les
            rapports déjà générés ne changent pas.
          </p>
          <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Pour garder une trace sans la faire, préfère « Annuler la tâche ».
          </p>
        </>
      )}
    </ConfirmDialog>
  );
}

function Menu({
  at,
  target,
  onClose,
  onDelete,
}: {
  at: { x: number; y: number };
  target: Target | null;
  onDelete: (t: Target) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)),
    });
  }, [at, target]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('mousedown', away, true);
    // A gesture, not any scroll: the page may move by itself just after the menu opened.
    window.addEventListener('wheel', onClose, { passive: true });
    window.addEventListener('touchmove', onClose, { passive: true });
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('mousedown', away, true);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('touchmove', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return (
    <div
      ref={box}
      role="menu"
      className="ctx-menu fixed z-50 flex flex-col"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!target ? (
        <span className="ctx-item" style={{ color: 'var(--text-faint)' }}>
          …
        </span>
      ) : target.kind === 'task' ? (
        <TaskItems t={target.item} onClose={onClose} />
      ) : (
        <ProjectItems p={target.item} onClose={onClose} />
      )}
      {target && (
        <>
          <span aria-hidden style={{ borderTop: '1px solid var(--divider)', margin: '4px 0' }} />
          <button
            type="button"
            role="menuitem"
            className="ctx-item"
            style={{ color: 'var(--status-red)' }}
            onClick={() => onDelete(target)}
          >
            Supprimer…
          </button>
        </>
      )}
    </div>
  );
}

function Item({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="menuitem" className="ctx-item" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
}

/** « Deadline › » : quick days, a date, or none. */
function DeadlineItems({ value, onPick }: { value: string | null; onPick: (d: string | null) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Item
        label={value ? `Échéance › ${fmtDateShort(value)}` : 'Échéance ›'}
        onClick={() => setOpen(true)}
      />
    );
  return (
    <div className="flex flex-col" style={{ borderBlock: '1px solid var(--divider)' }}>
      {quickDates().map((d) => (
        <Item key={d.label} label={d.label} onClick={() => onPick(d.value)} />
      ))}
      <label className="ctx-item flex items-center gap-2">
        Choisir
        <input
          type="date"
          defaultValue={value ?? ''}
          aria-label="Échéance"
          style={{ minWidth: 0, flex: 1 }}
          onChange={(e) => e.target.value && onPick(e.target.value)}
        />
      </label>
      {value && <Item label="Retirer l’échéance" onClick={() => onPick(null)} />}
    </div>
  );
}

function TaskItems({ t, onClose }: { t: Task; onClose: () => void }) {
  const me = useMe();
  const run = useAction(async (fn: () => Promise<unknown>) => fn(), { onSuccess: onClose });
  const done = t.status === 'done';
  const inWeek = !!me.data && t.plannedWeek === me.data.currentWeek && !t.plannedBonus; // D-207
  if (t.status === 'cancelled') return <span className="ctx-item">Tâche annulée</span>;
  return (
    <>
      <Item
        label={done ? 'Rouvrir' : 'Terminer'}
        disabled={run.isPending}
        onClick={() => run.mutate(() => post(`/tasks/${t.id}/${done ? 'uncomplete' : 'complete'}`))}
      />
      {!done && (
        <>
          <DeadlineItems
            value={t.dueDate}
            onPick={(dueDate) =>
              run.mutate(async () => {
                await patch(`/tasks/${t.id}`, { dueDate });
                toast(dueDate ? 'Échéance changée.' : 'Échéance retirée.');
              })
            }
          />
          <Item
            label={inWeek ? 'Retirer de la semaine' : 'Ajouter à la semaine'}
            disabled={run.isPending}
            onClick={() =>
              run.mutate(async () => {
                await put(`/tasks/${t.id}/current-week`, { inWeek: !inWeek });
                toast(inWeek ? 'Retirée de la semaine en cours.' : 'Ajoutée à la semaine en cours.');
              })
            }
          />
          {inWeek && (
            <Item
              label="Semaine prochaine"
              disabled={run.isPending}
              onClick={() =>
                run.mutate(async () => {
                  await post(`/tasks/${t.id}/next-week`); // D-251
                  toast('Reportée à la semaine prochaine.');
                })
              }
            />
          )}
        </>
      )}
      <Item
        label="Dupliquer"
        disabled={run.isPending}
        onClick={() =>
          run.mutate(async () => {
            const copy = await post<Task>(`/tasks/${t.id}/duplicate`);
            toastCreated('Tâche dupliquée.', { task: copy.id });
          })
        }
      />
      <span aria-hidden style={{ borderTop: '1px solid var(--divider)', margin: '4px 0' }} />
      {t.projectId && (
        <Item
          label={t.isFree ? '✓ Libre' : 'Libre'}
          disabled={run.isPending}
          onClick={() => run.mutate(() => patch(`/tasks/${t.id}`, { isFree: !t.isFree }))}
        />
      )}
      <Item
        label={t.isExperience ? '✓ Expérience' : 'Expérience'}
        disabled={run.isPending}
        onClick={() => run.mutate(() => patch(`/tasks/${t.id}`, { isExperience: !t.isExperience }))}
      />
    </>
  );
}

function ProjectItems({ p, onClose }: { p: Project; onClose: () => void }) {
  const me = useMe();
  const run = useAction(async (fn: () => Promise<unknown>) => fn(), { onSuccess: onClose });
  const open = ['ready', 'active', 'paused'].includes(p.status);
  return (
    <>
      {open && (
        <Item
          label="Terminer"
          disabled={run.isPending}
          onClick={() =>
            run.mutate(async () => {
              const r = await post(`/projects/${p.id}/complete`, {});
              toast('Projet terminé.');
              return r;
            })
          }
        />
      )}
      {/* D-208 */}
      {(p.status === 'ready' || p.status === 'active') && me.data && (
        <Item
          label={p.monthBonus ? '✓ En bonus ce mois-ci' : 'En bonus ce mois-ci'}
          disabled={run.isPending}
          onClick={() =>
            run.mutate(async () => {
              // A click on « ✓ » makes it a plain month project again.
              await post(`/projects/${p.id}/month`, {
                month: me.data!.today.slice(0, 7),
                bonus: !p.monthBonus,
              });
              toast(p.monthBonus ? 'Projet du mois.' : 'En bonus ce mois-ci.');
            })
          }
        />
      )}
      {/* D-192 */}
      {p.status === 'active' && p.monthFlag && p.monthFlag === me.data?.today.slice(0, 7) && (
        <Item
          label={
            p.extendNextMonth ? 'Ne pas prolonger' : `Prolonger en ${fmtMonthName(nextMonthKey(p.monthFlag))}`
          }
          disabled={run.isPending}
          onClick={() =>
            run.mutate(async () => {
              await post(`/projects/${p.id}/extend`, { on: !p.extendNextMonth });
              toast(p.extendNextMonth ? 'Prolongation annulée.' : 'Prolongé : il continue le mois prochain.');
            })
          }
        />
      )}
      {(p.status === 'ready' || p.status === 'active') && (
        <Item
          label="Mettre en pause"
          disabled={run.isPending}
          onClick={() => run.mutate(() => patch(`/projects/${p.id}`, { status: 'paused' }))}
        />
      )}
      {p.status === 'paused' && (
        <Item
          label="Reprendre"
          disabled={run.isPending}
          onClick={() => run.mutate(() => patch(`/projects/${p.id}`, { status: 'ready' }))}
        />
      )}
      {p.status !== 'done' && p.status !== 'abandoned' && (
        <DeadlineItems
          value={p.dueDate}
          onPick={(dueDate) =>
            run.mutate(async () => {
              await patch(`/projects/${p.id}`, { dueDate });
              toast(dueDate ? 'Échéance changée.' : 'Échéance retirée.');
            })
          }
        />
      )}
      <Item
        label="Dupliquer"
        disabled={run.isPending}
        onClick={() =>
          run.mutate(async () => {
            const copy = await post<Project>(`/projects/${p.id}/duplicate`, {});
            toastCreated('Projet dupliqué.', { to: `/projets/${copy.id}` });
          })
        }
      />
      {p.objectiveId && (
        <>
          <span aria-hidden style={{ borderTop: '1px solid var(--divider)', margin: '4px 0' }} />
          <Item
            label={p.isFree ? '✓ Libre' : 'Libre'}
            disabled={run.isPending}
            onClick={() => run.mutate(() => patch(`/projects/${p.id}`, { isFree: !p.isFree }))}
          />
        </>
      )}
    </>
  );
}
