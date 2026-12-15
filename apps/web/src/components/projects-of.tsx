// D-209: every project of a group or a domain, closed ones and ideas included, each opened in its edit panel without
// leaving Configuration: what to change before deleting the group or the domain.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get } from '../lib/api.ts';
import { STATUS_LABEL } from '../lib/format.ts';
import { useDomainLookup } from '../lib/hooks.ts';
import type { Project } from '../lib/types.ts';
import { PlanEditors } from '../pages/plan-dialogs.tsx';
import { Empty, Loading, Panel } from './ui.tsx';

export function ProjectCountButton({ n, what, onClick }: { n: number; what: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost"
      style={{ width: 96 }}
      disabled={n === 0}
      title={n ? `Voir les projets de « ${what} »` : 'Aucun projet'}
      onClick={onClick}
    >
      {n} projet{n > 1 ? 's' : ''}
    </button>
  );
}

const ORDER = ['active', 'ready', 'paused', 'idea', 'done', 'abandoned'];

export function ProjectsOfPanel({
  title,
  filter,
  onClose,
}: {
  title: string;
  filter: { groupId: string } | { domainId: string };
  onClose: () => void;
}) {
  const dl = useDomainLookup();
  const query = new URLSearchParams(filter).toString();
  const q = useQuery({
    queryKey: ['projects', 'of', query],
    queryFn: () => get<Project[]>(`/projects?${query}`),
  });
  const [editing, setEditing] = useState<string | null>(null);
  // One panel at a time; closing the project comes back to the list.
  if (editing)
    return (
      <PlanEditors
        editing={{ kind: 'project', id: editing }}
        domainIds={[]}
        onClose={() => setEditing(null)}
      />
    );
  const rows = [...(q.data ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  return (
    <Panel open onClose={onClose} title={title}>
      <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Tous les projets, fermés et idées compris. Clique un projet pour changer ses groupes.
      </p>
      {!q.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>Aucun projet.</Empty>
      ) : (
        <div className="card overflow-hidden">
          {rows.map((p) => (
            <button
              key={p.id}
              type="button"
              data-ctx-project={p.id}
              className="row-line flex items-center gap-3 w-full border-0 text-left cursor-pointer"
              style={{ padding: '10px 14px', minHeight: 44, background: 'var(--surface)' }}
              onClick={() => setEditing(p.id)}
            >
              <span className="dot" style={{ background: dl.color(p.domainIds[0]) }} />
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-[14px] font-medium">{p.title}</span>
                <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                  {p.groups.map((g) => g.name).join(', ')}
                </span>
              </span>
              <span className="text-[12px] flex-none" style={{ color: 'var(--text-muted)' }}>
                {STATUS_LABEL[p.status]}
              </span>
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}
