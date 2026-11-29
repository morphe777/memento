// D-187: the last task of a project checked → « Terminer le projet ? » ; the last project of an objective finished
// → « Clore l'objectif ? ». Never done alone: a project often still misses tasks not written yet.
import { patch, post } from '../lib/api.ts';
import { setFinishAsk, toast, useAction, useFinishAsk } from '../lib/hooks.ts';
import { Panel } from './ui.tsx';

export function FinishPrompt() {
  const ask = useFinishAsk();
  const close = () => setFinishAsk(null);
  const finish = useAction((id: string) => post(`/projects/${id}/complete`, {}), {
    toast: 'Projet terminé.',
  });
  const closeObjective = useAction(async ({ id, status }: { id: string; status: 'achieved' | 'partial' }) => {
    await patch(`/objectives/${id}`, { status });
    toast(status === 'achieved' ? 'Objectif atteint.' : 'Objectif clos : partiel.');
  });
  if (!ask) return null;
  const busy = finish.isPending || closeObjective.isPending;
  return (
    <Panel
      open
      onClose={close}
      title={ask.kind === 'project' ? 'Terminer le projet ?' : "Clore l'objectif ?"}
      side={false}
      width={440}
    >
      <p className="m-0 text-[15px]">
        {ask.kind === 'project'
          ? `Toutes les tâches de « ${ask.title} » sont faites.`
          : `Tous les projets de « ${ask.title} » sont terminés.`}
      </p>
      <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        {ask.kind === 'project'
          ? 'Il reste du travail ? « Pas encore », puis ajoute ses tâches.'
          : 'Le but n’est pas encore atteint ? « Pas encore » : il reste ouvert.'}
      </p>
      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" className="btn" onClick={close}>
          Pas encore
        </button>
        {ask.kind === 'project' ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              close();
              finish.mutate(ask.id);
            }}
          >
            Terminer le projet
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                close();
                closeObjective.mutate({ id: ask.id, status: 'partial' });
              }}
            >
              Partiel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                close();
                closeObjective.mutate({ id: ask.id, status: 'achieved' });
              }}
            >
              Atteint
            </button>
          </>
        )}
      </div>
    </Panel>
  );
}
