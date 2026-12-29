// À revoir (F-25), Configuration (V-14), Connexion.
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { ProjectCountButton, ProjectsOfPanel } from '../components/projects-of.tsx';
import { PushConfig } from '../components/push.tsx';
import { SaveBar, SaveScope, useSaveEntry } from '../components/save-bar.tsx';
import { Breadcrumb, ThemeSwitch } from '../components/shell.tsx';
import { openTask, useSortSensors } from '../components/tasks.tsx';
import {
  AiDots,
  ConfirmDialog,
  DateInput,
  Empty,
  ErrorBox,
  Field,
  InfoTip,
  Loading,
  PageHeader,
  SearchSelect,
  Section,
  Tabs,
} from '../components/ui.tsx';
import { ApiError, changedFields, del, get, patch, post, put } from '../lib/api.ts';
import { ACTION_LABEL, ENTITY_LABEL, fmtDate, fmtDateTime } from '../lib/format.ts';
import { toast, useAction, useDomainLookup, useGroups, useMe, useSettings } from '../lib/hooks.ts';
import type { AiCheck, AiStatus, Change, Domain, Settings } from '../lib/types.ts';
import { SouvenirsConfig } from './config-souvenirs.tsx';

// ---------- À revoir ----------

/** French past participle agreement for feminine entities (tâche, ressource). */
const agree = (entity: string, label: string) =>
  ['task', 'resource'].includes(entity) ? label.replace(/é(\b|$)/, 'ée') : label;

export function ReviewPage() {
  const [since, setSince] = useState<'last-visit' | '24h' | '7d' | 'all'>('7d');
  const [actor, setActor] = useState<'all' | 'me' | 'ai'>('ai');
  const [selected, setSelected] = useState<string[]>([]);
  const q = useQuery({
    queryKey: ['changes', since, actor],
    queryFn: () => get<Change[]>(`/changes?since=${since}&actor=${actor}`),
  });
  const mark = useAction((body: { ids?: string[]; all?: boolean }) => post('/changes/mark-reviewed', body), {
    onSuccess: () => setSelected([]),
    toast: 'Marqué comme revu.',
  });
  // D-197: « Annuler » puts back the values before the change (a creation: deleted, after a confirmation).
  const [undoing, setUndoing] = useState<Change | null>(null);
  const undo = useAction((c: Change) => post(`/changes/${c.id}/undo`), {
    onSuccess: () => setUndoing(null),
    toast: 'Changement annulé.',
  });
  const askUndo = (c: Change) => (c.action === 'create' ? setUndoing(c) : undo.mutate(c));
  const link = (c: Change) => {
    if (c.entityType === 'project')
      return (
        <Link to="/projets/$id" params={{ id: c.entityId }}>
          {c.title || 'Projet'}
        </Link>
      );
    if (c.entityType === 'objective')
      return (
        <Link to="/objectifs/$id" params={{ id: c.entityId }}>
          {c.title || 'Objectif'}
        </Link>
      );
    if (c.entityType === 'task')
      return (
        <button type="button" className="link-btn" onClick={() => openTask(c.entityId)}>
          {c.title || 'Tâche'}
        </button>
      );
    return <span>{c.title || ENTITY_LABEL[c.entityType] || c.entityType}</span>;
  };
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb items={[{ label: 'Journal' }]} />
        <PageHeader
          eyebrow="Journal des créations et modifications · IA ou moi"
          title="Journal"
          actions={
            <>
              <button
                type="button"
                className="btn"
                disabled={!selected.length}
                onClick={() => mark.mutate({ ids: selected })}
              >
                Marquer la sélection comme revue
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!q.data?.length}
                onClick={() => mark.mutate({ ids: q.data!.map((c) => c.id) })}
              >
                Tout marquer comme revu
              </button>
            </>
          }
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Tabs
          value={since}
          onChange={setSince}
          options={[
            { value: 'last-visit', label: 'Depuis ma dernière visite' },
            { value: '24h', label: '24 h' },
            { value: '7d', label: '7 jours' },
            { value: 'all', label: 'Tout' },
          ]}
        />
        <Tabs
          value={actor}
          onChange={setActor}
          options={[
            { value: 'ai', label: 'IA' },
            { value: 'me', label: 'Moi' },
            { value: 'all', label: 'Tous' },
          ]}
        />
      </div>
      <section className="card overflow-hidden">
        {q.isLoading && <Loading />}
        {q.isError && <ErrorBox error={q.error} />}
        {q.data?.length === 0 && <Empty>Rien à revoir.</Empty>}
        {q.data?.map((c) => (
          <div key={c.id} className="row-line flex items-center gap-3" style={{ padding: '10px 16px' }}>
            <input
              type="checkbox"
              aria-label="Sélectionner"
              checked={selected.includes(c.id)}
              onChange={(e) =>
                setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))
              }
            />
            <div className="flex-1 min-w-0 flex flex-col">
              <span className="text-[15px] font-medium truncate">{link(c)}</span>
              <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                {ENTITY_LABEL[c.entityType] ?? c.entityType}{' '}
                {agree(c.entityType, ACTION_LABEL[c.action] ?? c.action)} ·{' '}
                {c.actor === 'me' ? 'moi' : c.actor} · {fmtDateTime(c.at)}
                {c.undoOf ? ' · ↶ annulation' : ''}
                {c.undoneAt ? ' · ↶ défait' : ''}
              </span>
            </div>
            {c.undoable && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={undo.isPending}
                onClick={() => askUndo(c)}
                title={
                  c.batchId
                    ? 'Remet tout le plan appliqué comme avant (tous ses changements)'
                    : c.action === 'create'
                      ? 'Supprime ce qui a été créé'
                      : 'Remet les valeurs d’avant ce changement'
                }
              >
                ↶ Annuler
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => mark.mutate({ ids: [c.id] })}>
              Revu
            </button>
          </div>
        ))}
      </section>
      <ConfirmDialog
        open={!!undoing}
        title="Annuler la création ?"
        confirmLabel="Supprimer"
        busy={undo.isPending}
        onClose={() => setUndoing(null)}
        onConfirm={() => undoing && undo.mutate(undoing)}
      >
        <p className="m-0">
          « {undoing?.title} » sera supprimé définitivement
          {undoing?.entityType === 'project' ? ', avec ses tâches' : ''}. Une suppression ne s'annule pas.
        </p>
      </ConfirmDialog>
    </div>
  );
}

// ---------- Configuration ----------

// D-198: 8 tabs; each one a stack of framed blocks, the list of its blocks at the top.
const CONFIG_TABS = [
  { value: 'general', label: 'Général' },
  { value: 'organisation', label: 'Organisation' },
  { value: 'moteur', label: 'Moteur & seuils' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'modeles', label: 'Modèles' },
  { value: 'souvenirs', label: 'Souvenirs' },
  { value: 'ia', label: 'IA' },
  { value: 'securite', label: 'Sécurité' },
] as const;
type ConfigTab = (typeof CONFIG_TABS)[number]['value'];
/** D-111, D-198: former tab names (links, bookmarks) open the tab that holds them, on their block. */
const OLD_TABS: Record<string, [ConfigTab, string?]> = {
  budget: ['general'],
  domaines: ['organisation', 'cfg-domaines'],
  groupes: ['organisation', 'cfg-groupes'],
  seuils: ['moteur', 'cfg-alertes'],
  alertes: ['moteur', 'cfg-alertes'],
  calendrier: ['notifications', 'cfg-calendrier'],
  planning: ['notifications', 'cfg-calendrier'],
  templates: ['modeles'],
  acces: ['securite', 'cfg-jetons'],
  compte: ['securite', 'cfg-compte'],
};
/** The blocks of each tab, in order (anchors of the list at the top). */
const CONFIG_BLOCKS: Partial<Record<ConfigTab, [string, string][]>> = {
  general: [
    ['cfg-budget', 'Budget'],
    ['cfg-interface', 'Interface'],
    ['cfg-inbox', 'Inbox'],
    ['cfg-donnees', 'Données'],
  ],
  organisation: [
    ['cfg-domaines', 'Domaines'],
    ['cfg-groupes', 'Groupes'],
  ],
  moteur: [
    ['cfg-moteur', 'Moteur du lundi'],
    ['cfg-alertes', 'Alertes de Planifier'],
    ['cfg-rapports', 'Rapports'],
    ['cfg-experiences', 'Expériences'],
  ],
  notifications: [
    ['cfg-calendrier', 'Calendrier'],
    ['cfg-vacances', 'Vacances'],
    ['cfg-messages', 'Ce que tu reçois'],
    ['cfg-appareil', 'Application'],
    ['cfg-telegram', 'Telegram'],
  ],
  souvenirs: [
    ['cfg-proches', 'Proches'],
    ['cfg-lieux', 'Lieux'],
    ['cfg-lieux-memorises', 'Lieux mémorisés'],
  ],
  ia: [
    ['cfg-connexion', 'Connexion'],
    ['cfg-vault', 'Vault Obsidian'],
    ['cfg-consignes', 'Consignes'],
    ['cfg-prompts', 'Prompts'],
  ],
  securite: [
    ['cfg-compte', 'Compte'],
    ['cfg-jetons', 'Jetons'],
  ],
};

export function ConfigPage({ onglet }: { onglet: string }) {
  const navigate = useNavigate();
  const [tab, anchor] = (
    CONFIG_TABS.some((t) => t.value === onglet) ? [onglet] : (OLD_TABS[onglet] ?? ['general'])
  ) as [ConfigTab, string?];
  const settings = useSettings();
  useEffect(() => {
    if (anchor && settings.data) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
  }, [anchor, settings.data]);
  // Narrow screen: the open tab is scrolled into view.
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (on && tabs.current) tabs.current.scrollLeft = on.offsetLeft - 16;
  }, [tab]);
  const blocks = CONFIG_BLOCKS[tab] ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { label: 'Configuration', to: '/configuration/$onglet', params: { onglet: 'general' } },
            { label: CONFIG_TABS.find((t) => t.value === tab)!.label },
          ]}
        />
        <PageHeader title="Configuration" />
      </div>
      <div className="flex flex-col gap-3">
        <div className="overflow-x-auto" ref={tabs}>
          <Tabs
            value={tab}
            onChange={(v) => navigate({ to: '/configuration/$onglet', params: { onglet: v } })}
            options={[...CONFIG_TABS]}
            accent
          />
        </div>
        {blocks.length > 1 && (
          <nav className="cfg-toc" aria-label="Blocs de l'onglet">
            {blocks.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </div>
      {settings.isError && !settings.data ? (
        <ErrorBox error={settings.error} />
      ) : !settings.data ? (
        <Loading />
      ) : tab === 'organisation' ? (
        <SaveScope>
          <DomainsConfig />
          <GroupsConfig />
        </SaveScope>
      ) : tab === 'souvenirs' ? (
        <SaveScope>
          <SouvenirsConfig />
        </SaveScope>
      ) : tab === 'securite' ? (
        <>
          <AccountConfig />
          <AccessConfig />
        </>
      ) : (
        <SettingsForm key={tab} tab={tab} settings={settings.data} />
      )}
    </div>
  );
}

const WEIGHT_INFO: Record<string, ReactNode> = {
  value: (
    <>
      <span className="tip-p">
        <b>V, est-ce important pour moi ?</b> Le poids des domaines du projet, sa criticité, son importance :
      </span>
      <span className="tip-f">V = min(1, principal + 0,5 × autres) × criticité ÷ 3 × importance</span>
      <span className="tip-p">Importance : haute 1,5 · normale 1 · basse 0,5.</span>
    </>
  ),
  urgency: (
    <>
      <span className="tip-p">
        <b>U</b> : la deadline de la tâche, sinon la fin du projet, comptée depuis lundi :
      </span>
      <span className="tip-f">U = 1 si ≤ 7 j · 0 si ≥ 30 j · (30 − j) ÷ 23 entre</span>
    </>
  ),
  delay: (
    <>
      <span className="tip-p">
        <b>R</b> : le retard d'un projet du mois sur son rythme. Fait remonter ce qui glisse.
      </span>
      <span className="tip-f">R = retard ÷ heures du projet (0 à 1)</span>
    </>
  ),
  continuity: (
    <>
      <span className="tip-p">
        <b>C</b> : favorise l'élan.
      </span>
      <span className="tip-f">C = 1 si une tâche du projet a été faite les 2 semaines d'avant, sinon 0</span>
    </>
  ),
  age: (
    <>
      <span className="tip-p">
        <b>A</b> : évite qu'une tâche traîne sans fin.
      </span>
      <span className="tip-f">A = min(1, reports ÷ 3)</span>
    </>
  ),
};

/** The keys each settings tab saves (one « Enregistrer » per tab). */
const TAB_KEYS: Partial<Record<ConfigTab, (keyof Settings)[]>> = {
  general: [
    'budget.weekly_min',
    'ui.breadcrumb',
    'ui.show_recalculate',
    'ui.projects_default_view',
    'inbox.recurring_horizon_days',
    'inbox.stale_days',
    'inbox.question_days',
  ],
  moteur: [
    'engine.weights',
    'engine.bonus_count',
    'engine.consider_also_count',
    'guards.window_weeks',
    'month.max_projects',
    'quarter.max_objectives',
    'focus.week_count',
    'focus.month_count',
    'report.rhythm_low_pct',
    'report.rhythm_high_pct',
    'experience.target',
    'experience.badge_color',
  ],
  notifications: [
    'schedule.week_plan',
    'schedule.week_report',
    'schedule.reports',
    'notify.daily_recap',
    'notify.telegram_chat_id',
    'notify.channels',
    'notify.app_url',
  ],
  modeles: ['templates.meta_objective', 'templates.objective', 'templates.project', 'templates.task'],
  ia: [
    'ai.provider',
    'ai.model',
    'ai.base_url',
    'ai.instructions',
    'method.text',
    'ai.prompt.system',
    'ai.prompt.week',
    'ai.prompt.fill_week',
    'ai.prompt.week_focus',
    'ai.prompt.month_focus',
    'ai.prompt.month',
    'ai.prompt.quarter',
    'ai.prompt.describe',
    'ai.prompt.breakdown',
    'ai.prompt.path',
    'ai.prompt.fill',
    'ai.prompt.daily',
  ],
};

/** A block of the Configuration: a frame, its title marked in colour, its help. */
const Block = ({
  id,
  title,
  info,
  aside,
  children,
}: {
  id?: string;
  title: string;
  info?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) => (
  <Section id={id} className="cfg-block" title={title} info={info} aside={aside}>
    {children}
  </Section>
);

function SettingsForm({ tab, settings }: { tab: ConfigTab; settings: Settings }) {
  const [s, setS] = useState(settings);
  const save = useAction((patchBody: Partial<Settings>) => patch('/settings', patchBody), {
    toast: 'Réglages enregistrés.',
  });
  const num = (k: keyof Settings, attrs: { min?: number; max?: number } = {}) => (
    <input
      type="number"
      {...attrs}
      value={s[k] as number}
      onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })}
    />
  );
  // D-66: on the IA tab, a typed key is saved with the rest (its own endpoint, never read back).
  const [aiKey, setAiKey] = useState('');
  const [botToken, setBotToken] = useState(''); // D-77, same pattern as the AI key
  const qc = useQueryClient();
  const keys = TAB_KEYS[tab] ?? [];
  const dirty =
    keys.some((k) => JSON.stringify(s[k]) !== JSON.stringify(settings[k])) || !!aiKey || !!botToken;
  const submit = async () => {
    if (tab === 'notifications' && botToken.trim()) {
      try {
        await put('/notify/telegram-token', { token: botToken });
        setBotToken('');
        await qc.invalidateQueries({ queryKey: ['notify-status'] });
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Jeton non enregistré', 'error');
        return;
      }
    }
    if (tab === 'ia' && aiKey.trim()) {
      try {
        await put('/ai/key', { provider: s['ai.provider'], key: aiKey, baseUrl: s['ai.base_url'] });
        setAiKey('');
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Clé non enregistrée', 'error');
        return;
      }
    }
    save.mutate(Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<Settings>);
  };
  const w = s['engine.weights'];
  return (
    <>
      {tab === 'general' && (
        <>
          <Block
            id="cfg-budget"
            title="Budget"
            info={
              <>
                <span className="tip-p">
                  <b>Le cœur du système</b> : le plan de la semaine ne dépasse jamais ce budget sans te
                  l'afficher.
                </span>
                <span className="tip-p">
                  Une semaine particulière (vacances, semaine chargée) se règle dans Planifier › Semaine, sans
                  toucher à cette valeur.
                </span>
              </>
            }
          >
            <div className="cfg-grid cfg-short">
              <Field
                label="Budget de la semaine (heures)"
                info={
                  <>
                    <span className="tip-p">
                      <b>Le plafond d'heures</b> que le moteur remplit chaque lundi avec les tâches « Semaine
                      ».
                    </span>
                    <span className="tip-p">Le Bonus n'en fait pas partie.</span>
                  </>
                }
              >
                <input
                  type="number"
                  step={0.5}
                  value={s['budget.weekly_min'] / 60}
                  onChange={(e) =>
                    setS({ ...s, 'budget.weekly_min': Math.round(Number(e.target.value) * 60) })
                  }
                />
              </Field>
            </div>
          </Block>
          <Block id="cfg-interface" title="Interface" info="Ce que tu vois, sur cet appareil et les autres.">
            <div className="cfg-grid cfg-short">
              <Field
                label="Vue par défaut de la page Projets"
                info="La vue qui s'ouvre quand tu cliques sur Projets. Tu peux toujours en changer sur la page."
              >
                <select
                  value={s['ui.projects_default_view']}
                  onChange={(e) =>
                    setS({
                      ...s,
                      'ui.projects_default_view': e.target.value as Settings['ui.projects_default_view'],
                    })
                  }
                >
                  <option value="tree">Arborescence</option>
                  <option value="list">Liste</option>
                  <option value="kanban">Kanban</option>
                </select>
              </Field>
              <div className="field">
                <span className="flex items-center gap-1.5">
                  Thème
                  <InfoTip>
                    <b>Auto</b> suit le réglage clair / sombre de l'appareil. Aussi en bas de la barre
                    latérale. Enregistré tout de suite, sur cet appareil.
                  </InfoTip>
                </span>
                <div style={{ maxWidth: 260 }}>
                  <ThemeSwitch />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[14px]">
                <input
                  type="checkbox"
                  checked={s['ui.breadcrumb']}
                  onChange={(e) => setS({ ...s, 'ui.breadcrumb': e.target.checked })}
                />
                Fil d'Ariane en haut des pages
                <InfoTip>
                  <span className="tip-p">
                    Le chemin « Projets › Maison › Travaux › … » au-dessus du titre.
                  </span>
                  <span className="tip-p">
                    <b>Désactivé par défaut</b> : les liens et « ‹ Retour » suffisent pour naviguer.
                  </span>
                </InfoTip>
              </label>
              <label className="flex items-center gap-2 text-[14px]">
                <input
                  type="checkbox"
                  checked={s['ui.show_recalculate']}
                  onChange={(e) => setS({ ...s, 'ui.show_recalculate': e.target.checked })}
                />
                Bouton « Recalculer » dans Planifier
                <InfoTip>
                  <span className="tip-p">
                    Refait la proposition du moteur avec les données du moment ; <b>tes choix sont gardés</b>.
                  </span>
                  <span className="tip-p">
                    Masqué par défaut : la proposition est faite une fois, le lundi.
                  </span>
                </InfoTip>
              </label>
            </div>
          </Block>
          <Block
            id="cfg-inbox"
            title="Inbox"
            info={
              <>
                <span className="tip-p">
                  <b>Récurrentes</b> : celles qui tombent plus tard sont rangées à part.
                </span>
                <span className="tip-p">
                  <b>Tâches qui attendent</b> (sans deadline ni récurrence) : d'abord signalées en orange,
                  puis questionnées en rouge.
                </span>
              </>
            }
          >
            <div className="cfg-grid cfg-grid-3 cfg-short">
              <Field
                label="Récurrentes « plus tard » au-delà de (jours)"
                info={
                  <>
                    <span className="tip-p">
                      Une tâche récurrente dont la deadline est <b>plus loin</b> quitte la liste principale
                      pour l'encadré « Récurrentes plus tard ».
                    </span>
                  </>
                }
              >
                {num('inbox.recurring_horizon_days', { min: 0, max: 365 })}
              </Field>
              <Field
                label="En attente : signalée après (jours)"
                info={
                  <>
                    Pas faite depuis ce nombre de jours (depuis sa création ou « Garder ») :{' '}
                    <b>bord orange</b> et « En attente depuis … », dans l'Inbox et dans Planifier.
                  </>
                }
              >
                {num('inbox.stale_days', { min: 1, max: 365 })}
              </Field>
              <Field
                label="« Toujours utile ? » après (jours)"
                info={
                  <>
                    <b>Bord rouge</b> et la question « Toujours utile ? » : « Garder » (le compteur repart de
                    zéro) ou « Supprimer ».
                  </>
                }
              >
                {num('inbox.question_days', { min: 1, max: 730 })}
              </Field>
            </div>
          </Block>
        </>
      )}
      {tab === 'moteur' && (
        <>
          <Block
            id="cfg-moteur"
            title="Moteur du lundi"
            info={
              <>
                <span className="tip-p">
                  Classe les tâches et construit la proposition de la semaine. <b>Déterministe</b> : mêmes
                  données, même proposition.
                </span>
                <span className="tip-f">score = (pV×V + pU×U + pR×R + pC×C + pA×A) ÷ durée en heures</span>
                <span className="tip-p">
                  Chaque critère vaut de 0 à 1 ; <b>son poids p</b> (ci-dessous) règle son importance, 0
                  l'ignore. Score × 0,85 si le projet attend un autre projet.
                </span>
              </>
            }
          >
            <span className="cfg-sub">Poids du score</span>
            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}
            >
              {(
                [
                  ['value', 'Valeur (V)'],
                  ['urgency', 'Urgence (U)'],
                  ['delay', 'Retard (R)'],
                  ['continuity', 'Continuité (C)'],
                  ['age', 'Âge (A)'],
                ] as const
              ).map(([k, l]) => (
                <Field key={k} label={l} info={WEIGHT_INFO[k]}>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={w[k]}
                    onChange={(e) => setS({ ...s, 'engine.weights': { ...w, [k]: Number(e.target.value) } })}
                  />
                </Field>
              ))}
            </div>
            <span className="cfg-sub">Proposition</span>
            <div className="cfg-grid cfg-short">
              <Field
                label="Taille de la liste Bonus"
                info={
                  <>
                    <span className="tip-p">
                      Tâches pré-placées en Bonus : <b>les suivantes au score</b>, hors budget. Tu peux les
                      décocher.
                    </span>
                    <span className="tip-p">
                      <b>0</b> = pas de Bonus proposé.
                    </span>
                  </>
                }
              >
                {num('engine.bonus_count', { min: 0, max: 10 })}
              </Field>
              <Field
                label="Projets dans « À considérer aussi »"
                info={
                  <>
                    <span className="tip-p">
                      Autres projets actifs (hors projets du mois) montrés dans Planifier,{' '}
                      <b>les mieux notés d'abord</b>.
                    </span>
                    <span className="tip-p">
                      Les projets Santé / Famille en manque d'heures s'y ajoutent toujours.
                    </span>
                  </>
                }
              >
                {num('engine.consider_also_count', { min: 0, max: 20 })}
              </Field>
            </div>
          </Block>
          <Block
            id="cfg-focus"
            title="Focus"
            info={
              <>
                <span className="tip-p">
                  <b>Le nombre de focus</b> : les premiers projets de la semaine (par temps prévu) ou
                  objectifs du mois (par urgence), mis en avant avec leur ligne de cap.
                </span>
                <span className="tip-p">
                  Une étoile ★ fait passer un élément n°1 sans augmenter ce nombre.
                </span>
              </>
            }
          >
            <div className="cfg-grid cfg-short">
              <Field label="Focus de la semaine" info="Planifier › Semaine et Ma semaine.">
                {num('focus.week_count', { min: 1, max: 20 })}
              </Field>
              <Field label="Focus du mois" info="Planifier › Mois.">
                {num('focus.month_count', { min: 1, max: 20 })}
              </Field>
            </div>
          </Block>
          <Block
            id="cfg-alertes"
            title="Alertes de Planifier"
            info={
              <>
                <span className="tip-p">
                  Les limites au-delà desquelles <b>Planifier affiche une alerte</b>.
                </span>
                <span className="tip-p">
                  Rien n'est envoyé : les messages se règlent dans <u>Notifications</u>.
                </span>
              </>
            }
          >
            <div className="cfg-grid cfg-short">
              <Field
                label="Projets du mois en même temps (au-delà, alerte)"
                info="Planifier › Mois alerte au-delà : l'effort se disperse."
              >
                {num('month.max_projects', { min: 1, max: 20 })}
              </Field>
              <Field
                label="Objectifs du trimestre en même temps (au-delà, alerte)"
                info="Planifier › Plan et Trimestre alertent quand le trimestre compte plus d'objectifs ouverts."
              >
                {num('quarter.max_objectives', { min: 1, max: 20 })}
              </Field>
              <Field
                label="Garde-fous Santé / Famille : fenêtre (semaines)"
                info={
                  <>
                    <span className="tip-p">
                      <b>Aucune heure faite en Santé ou en Famille</b> sur ces dernières semaines : Planifier
                      alerte et remonte un projet de ce domaine.
                    </span>
                    <span className="tip-p">Les domaines sont reconnus par leur nom.</span>
                  </>
                }
              >
                {num('guards.window_weeks', { min: 1, max: 26 })}
              </Field>
            </div>
          </Block>
          <Block
            id="cfg-rapports"
            title="Rapports"
            info={
              <>
                <span className="tip-p">
                  Le <b>rythme</b> d'une semaine :
                </span>
                <span className="tip-f">heures faites ÷ budget</span>
                <span className="tip-p">
                  Il colore l'indicateur des rapports :{' '}
                  <span style={{ color: 'var(--status-orange)' }}>sous-productif</span>, bon rythme,{' '}
                  <span style={{ color: 'var(--status-red)' }}>surproductif</span> (signal de surcharge plutôt
                  que de réussite).
                </span>
              </>
            }
          >
            <div className="cfg-grid cfg-short">
              <Field label="Sous-productif en dessous de (%)">
                {num('report.rhythm_low_pct', { min: 0, max: 200 })}
              </Field>
              <Field label="Surproductif au-delà de (%)">
                {num('report.rhythm_high_pct', { min: 0, max: 300 })}
              </Field>
            </div>
          </Block>
          <Block
            id="cfg-experiences"
            title="Expériences"
            info="Vivre des expériences chaque mois : la cible et la couleur du badge qui les signale."
          >
            <div className="cfg-grid cfg-short">
              <Field
                label="Cible par mois"
                info={
                  <>
                    <span className="tip-p">
                      Expériences à vivre <b>chaque mois civil</b>.
                    </span>
                    <span className="tip-p">
                      En dessous : alerte dans Planifier, indicateur orange ou rouge dans les rapports.
                    </span>
                  </>
                }
              >
                {num('experience.target', { min: 0, max: 50 })}
              </Field>
              <Field label="Couleur du badge" info="Couleur du badge qui signale une tâche Expérience.">
                <input
                  type="color"
                  value={s['experience.badge_color']}
                  onChange={(e) => setS({ ...s, 'experience.badge_color': e.target.value.toUpperCase() })}
                  style={{ width: 80, padding: 2 }}
                />
              </Field>
            </div>
          </Block>
        </>
      )}
      {tab === 'notifications' && (
        <>
          <Block
            id="cfg-calendrier"
            title="Calendrier"
            info="Quand Mémento prépare la semaine et fige les rapports. Toutes les heures sont celles de Paris."
          >
            <div className="cfg-grid cfg-grid-3 cfg-short">
              <Field
                label="Plan de la semaine : jour"
                info="Moment où la semaine passée est close (tâches non faites reportées) et la nouvelle proposée."
              >
                <select
                  value={s['schedule.week_plan'].day}
                  onChange={(e) =>
                    setS({
                      ...s,
                      'schedule.week_plan': { ...s['schedule.week_plan'], day: Number(e.target.value) },
                    })
                  }
                >
                  {['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].map((d, i) => (
                    <option key={d} value={i + 1}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Plan de la semaine : heure">
                <input
                  type="time"
                  value={s['schedule.week_plan'].time}
                  onChange={(e) =>
                    setS({ ...s, 'schedule.week_plan': { ...s['schedule.week_plan'], time: e.target.value } })
                  }
                />
              </Field>
              <Field
                label="Rapport de la semaine (dimanche)"
                info={
                  <>
                    <span className="tip-p">
                      Figé <b>le dimanche à cette heure</b>, week-end compris.
                    </span>
                    <span className="tip-p">Serveur arrêté : rattrapé dans la semaine qui suit.</span>
                  </>
                }
              >
                <input
                  type="time"
                  value={s['schedule.week_report'].time}
                  onChange={(e) => setS({ ...s, 'schedule.week_report': { time: e.target.value } })}
                />
              </Field>
              <Field
                label="Bilan du soir"
                info={
                  <>
                    <span className="tip-p">
                      Le bilan couvre <b>les 24 h</b> depuis le précédent (heure de Paris).
                    </span>
                    <span className="tip-p">
                      Rien le dimanche, et le samedi seulement si tu as fait quelque chose.
                    </span>
                  </>
                }
              >
                <input
                  type="time"
                  value={s['notify.daily_recap'].time}
                  onChange={(e) =>
                    setS({ ...s, 'notify.daily_recap': { ...s['notify.daily_recap'], time: e.target.value } })
                  }
                />
              </Field>
              <Field
                label="Rapports du mois et du trimestre"
                info={
                  <>
                    <span className="tip-p">
                      Figés <b>à cette heure</b>, le 1er du mois et le 1er jour du trimestre.
                    </span>
                    <span className="tip-p">
                      Le rapport du mois attend aussi celui de <b>sa dernière semaine</b>.
                    </span>
                    <span className="tip-p">Serveur arrêté : rattrapés au redémarrage.</span>
                  </>
                }
              >
                <input
                  type="time"
                  value={s['schedule.reports'].time}
                  onChange={(e) => setS({ ...s, 'schedule.reports': { time: e.target.value } })}
                />
              </Field>
            </div>
          </Block>
          <VacationsConfig />
          <NotifyConfig s={s} setS={setS} botToken={botToken} setBotToken={setBotToken} />
        </>
      )}
      {tab === 'modeles' && (
        <Block
          title="Modèles de description"
          info={
            <>
              <span className="tip-p">
                Texte de départ de la description d'un nouvel élément : la même structure partout.
              </span>
              <span className="tip-p">
                L'IA s'en sert aussi comme structure quand elle rédige ; elle ne le copie jamais tel quel.
              </span>
            </>
          }
        >
          <div className="cfg-grid">
            {(
              [
                ['templates.meta_objective', 'Méta-objectif'],
                ['templates.objective', 'Objectif'],
                ['templates.project', 'Projet'],
                ['templates.task', 'Tâche'],
              ] as const
            ).map(([k, l]) => (
              <Field key={k} label={l}>
                <textarea
                  value={s[k]}
                  onChange={(e) => setS({ ...s, [k]: e.target.value })}
                  style={{ minHeight: 280 }}
                />
              </Field>
            ))}
          </div>
        </Block>
      )}
      {tab === 'ia' && <AiConfig s={s} setS={setS} aiKey={aiKey} setAiKey={setAiKey} />}
      <SaveBar dirty={dirty} busy={save.isPending} onSave={submit} />
      {tab === 'general' && (
        <Block
          id="cfg-donnees"
          title="Données"
          info={
            <>
              <span className="tip-p">
                <b>Exporter</b> : toutes les données (domaines, objectifs, projets, tâches, plans, rapports,
                souvenirs, réglages, journal) dans un fichier JSON lisible par d'autres outils. Aucun secret
                (ni mot de passe, ni session, ni jeton, ni clé).
              </span>
              <span className="tip-p">
                <b>Importer</b> : remplace les données par celles d'un export ; une copie est faite avant.
              </span>
              <span className="tip-p">
                <b>Vider</b> : efface méta-objectifs, objectifs, projets et tâches ; garde la configuration
                (domaines, groupes, réglages, compte, jetons).
              </span>
            </>
          }
        >
          <div className="flex flex-wrap gap-2">
            <a className="btn hover:no-underline" href="/api/v1/export" download>
              Exporter toutes les données (JSON)
            </a>
            <ImportButton />
            <PurgeButton />
          </div>
        </Block>
      )}
    </>
  );
}

function SortableDomain({ d, children }: { d: Domain; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: d.id });
  return (
    <div
      ref={setNodeRef}
      className="row-line flex flex-wrap items-center gap-3"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        padding: '10px 12px',
        background: 'var(--surface)',
        position: 'relative',
      }}
    >
      <button
        type="button"
        aria-label="Déplacer"
        className="border-0 bg-transparent cursor-grab"
        style={{ width: 24, minHeight: 32, color: 'var(--text-ghost)', touchAction: 'none' }}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      {children}
    </div>
  );
}

/** Domains: order = priority (drag), weight, colours, archive. Weights proposed linearly from rank (D-07). */
function DomainsConfig() {
  const dl = useDomainLookup();
  const sensors = useSortSensors();
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => setOrder(dl.domains.map((d) => d.id)), [dl.domains]);
  const reorder = useAction((ids: string[]) => post('/domains/reorder', { ids }), {
    toast: 'Ordre de priorité enregistré.',
  });
  const update = useAction(({ id, body }: { id: string; body: Partial<Domain> }) =>
    patch(`/domains/${id}`, body),
  );
  // One draft for the whole list, saved by a single « Enregistrer » like the other settings pages.
  const fieldsOf = (d: Domain): DomainFields => ({
    name: d.name,
    weight: d.weight,
    colorLight: d.colorLight,
    colorDark: d.colorDark,
  });
  const [drafts, setDrafts] = useState<Record<string, DomainFields>>({});
  // What is typed and not saved stays when the list comes back (after a creation, an archive…).
  const start = useRef<Record<string, DomainFields>>({});
  useEffect(() => {
    const fresh = Object.fromEntries(dl.domains.map((d) => [d.id, fieldsOf(d)]));
    const was = start.current;
    start.current = fresh;
    setDrafts((ds) =>
      Object.fromEntries(
        Object.entries(fresh).map(([id, f]) => {
          const typed = ds[id] && was[id] ? changedFields(ds[id], was[id]) : {};
          return [id, { ...f, ...typed }];
        }),
      ),
    );
  }, [dl.domains]);
  const changed = dl.domains.filter(
    (d) => drafts[d.id] && JSON.stringify(drafts[d.id]) !== JSON.stringify(fieldsOf(d)),
  );
  // D-203: saved by the bar at the bottom of the tab.
  useSaveEntry('domains', {
    dirty: changed.length > 0,
    save: () => Promise.all(changed.map((d) => patch(`/domains/${d.id}`, drafts[d.id]))),
  });
  const create = useAction(
    (body: { name: string; colorLight: string; colorDark: string }) => post('/domains', body),
    { toast: 'Domaine ajouté.' },
  );
  // D-209
  const [listed, setListed] = useState<Domain | null>(null);
  const [deleting, setDeleting] = useState<Domain | null>(null);
  const remove = useAction((id: string) => del(`/domains/${id}`), {
    onSuccess: () => setDeleting(null),
    toast: 'Domaine supprimé.',
  });
  const groups = useGroups();
  const emptied = (groups.data ?? []).filter((g) => g.domainId === deleting?.id).map((g) => `« ${g.name} »`);
  const [name, setName] = useState('');
  const byId = new Map(dl.domains.map((d) => [d.id, d]));
  const proposeWeights = () =>
    setDrafts((ds) =>
      Object.fromEntries(
        Object.entries(ds).map(([id, f]) => [
          id,
          { ...f, weight: Math.round(((order.length - order.indexOf(id)) / order.length) * 1000) / 1000 },
        ]),
      ),
    );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(order, order.indexOf(String(e.active.id)), order.indexOf(String(e.over.id)));
    setOrder(next);
    reorder.mutate(next);
  };
  return (
    <>
      <Section
        id="cfg-domaines"
        className="cfg-block"
        title="Nouveau domaine"
        info={
          <>
            <span className="tip-p">
              <b>Une liste courte et stable</b> : ajoute un domaine après réflexion.
            </span>
            <span className="tip-p">Il arrive en dernier ; glisse-le ensuite à son rang.</span>
          </>
        }
      >
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim())
              create.mutate(
                { name: name.trim(), colorLight: '#7A7A75', colorDark: '#9A9A94' },
                { onSuccess: () => setName('') },
              );
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom du domaine"
            aria-label="Nom du nouveau domaine"
            style={{ flex: '1 1 260px' }}
          />
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            Ajouter
          </button>
        </form>
      </Section>
      <Section
        className="cfg-block"
        title="Domaines de vie"
        aside="glisser pour changer l'ordre de priorité"
        info={
          <>
            <span className="tip-p">
              <b>L'ordre = la priorité</b> : il départage les égalités et donne le domaine principal par
              défaut d'un projet à plusieurs groupes.
            </span>
            <span className="tip-li">
              <b>Poids</b> (0 à 1) : la Valeur V du score du moteur ;
            </span>
            <span className="tip-li">
              <b>Couleurs</b> : une pour le thème clair, une pour le sombre ;
            </span>
            <span className="tip-li">
              <b>Archiver</b> masque un domaine sans rien supprimer ;
            </span>
            <span className="tip-li">
              <b>Supprimer</b> : seulement un domaine sans projet. Clique « n projets » pour les voir, fermés
              compris, et changer leurs groupes.
            </span>
            <span className="tip-p">La description d'un domaine se rédige sur sa page (menu Domaines).</span>
          </>
        }
      >
        <div className="card overflow-hidden">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              {order.map((id, i) => {
                const d = byId.get(id);
                if (!d) return null;
                return (
                  <SortableDomain key={id} d={d}>
                    <span className="mono text-[12px]" style={{ width: 24, color: 'var(--text-faint)' }}>
                      #{i + 1}
                    </span>
                    {drafts[id] && (
                      <DomainEditor
                        d={d}
                        f={drafts[id]}
                        onChange={(f) => setDrafts((ds) => ({ ...ds, [id]: f }))}
                        onArchive={() => update.mutate({ id, body: { archived: !d.archived } })}
                        onList={() => setListed(d)}
                        onDelete={() => setDeleting(d)}
                      />
                    )}
                  </SortableDomain>
                );
              })}
            </SortableContext>
          </DndContext>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn" onClick={proposeWeights}>
            Recalculer les poids depuis l'ordre
          </button>
          <InfoTip>
            <span className="tip-p">
              Remplace tous les poids par une suite régulière : le n°1 reçoit 1, puis chaque rang perd 1 ÷ le
              nombre de domaines (avec 8 : 0,875 … 0,125).
            </span>
            <span className="tip-p">
              Pratique après avoir réordonné. Ajuste ensuite à la main si besoin, puis « Enregistrer » en bas.
            </span>
          </InfoTip>
        </div>
      </Section>
      {listed && (
        <ProjectsOfPanel
          title={`Projets · ${listed.name}`}
          filter={{ domainId: listed.id }}
          onClose={() => setListed(null)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer le domaine ?"
        busy={remove.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      >
        <p className="m-0">
          « {deleting?.name} » sera supprimé définitivement
          {emptied.length > 0 && `, avec ses groupes vides (${emptied.join(', ')})`}. Ses tâches de l'Inbox,
          ses envies et ses méta-objectifs restent, sans domaine.
        </p>
        <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Pour le masquer seulement, préfère « Archiver ».
        </p>
      </ConfirmDialog>
    </>
  );
}

type DomainFields = Pick<Domain, 'name' | 'weight' | 'colorLight' | 'colorDark'>;

function DomainEditor({
  d,
  f,
  onChange: setF,
  onArchive,
  onList,
  onDelete,
}: {
  d: Domain;
  f: DomainFields;
  onChange: (f: DomainFields) => void;
  onArchive: () => void;
  onList: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <input
        value={f.name}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        aria-label="Nom"
        style={{ flex: '1 1 160px', opacity: d.archived ? 0.5 : 1 }}
      />
      <label className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        poids
        <input
          type="number"
          step={0.05}
          min={0}
          max={1}
          value={f.weight}
          onChange={(e) => setF({ ...f, weight: Number(e.target.value) })}
          style={{ width: 76 }}
        />
      </label>
      <label className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        clair
        <input
          type="color"
          value={f.colorLight}
          onChange={(e) => setF({ ...f, colorLight: e.target.value.toUpperCase() })}
          style={{ width: 44, padding: 2 }}
        />
      </label>
      <label className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        sombre
        <input
          type="color"
          value={f.colorDark}
          onChange={(e) => setF({ ...f, colorDark: e.target.value.toUpperCase() })}
          style={{ width: 44, padding: 2 }}
        />
      </label>
      <button type="button" className="btn btn-sm btn-ghost" onClick={onArchive}>
        {d.archived ? 'Désarchiver' : 'Archiver'}
      </button>
      <ProjectCountButton n={d.projectCount} what={d.name} onClick={onList} />
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        disabled={d.projectCount > 0}
        title={d.projectCount ? 'Contient des projets' : 'Supprimer'}
        onClick={onDelete}
      >
        Supprimer
      </button>
    </>
  );
}

function GroupsConfig() {
  const [listed, setListed] = useState<{ id: string; name: string } | null>(null); // D-209
  const groups = useGroups();
  const dl = useDomainLookup();
  const [name, setName] = useState('');
  const [domainId, setDomainId] = useState('');
  const create = useAction(() => post('/groups', { name, domainId }), {
    onSuccess: () => setName(''),
    toast: 'Groupe créé.',
  });
  // D-203: names and domains are drafts, saved by the bar at the bottom of the tab.
  const [drafts, setDrafts] = useState<Record<string, { name: string; domainId: string }>>({});
  const draftOf = (g: { id: string; name: string; domainId: string }) =>
    drafts[g.id] ?? { name: g.name, domainId: g.domainId };
  const changedGroups = (groups.data ?? []).filter((g) => {
    const d = drafts[g.id];
    return d && (d.name.trim() !== g.name || d.domainId !== g.domainId);
  });
  useSaveEntry('groups', {
    dirty: changedGroups.length > 0,
    valid: changedGroups.every((g) => drafts[g.id].name.trim() !== ''),
    save: () =>
      Promise.all(
        changedGroups.map((g) =>
          patch(`/groups/${g.id}`, { name: drafts[g.id].name.trim(), domainId: drafts[g.id].domainId }),
        ),
      ).then(() => setDrafts({})),
  });
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const remove = useAction((id: string) => del(`/groups/${id}`), {
    onSuccess: () => setDeleting(null),
    toast: 'Groupe supprimé.',
  });
  const [sortBy, setSortBy] = useState<'domain' | 'alpha'>('domain');
  const rank = (id: string) => dl.get(id)?.priorityRank ?? 99;
  const sorted = [...(groups.data ?? [])].sort(
    (a, b) =>
      (sortBy === 'domain' ? rank(a.domainId) - rank(b.domainId) : 0) || a.name.localeCompare(b.name, 'fr'),
  );
  return (
    <>
      <Section
        id="cfg-groupes"
        className="cfg-block"
        title="Nouveau groupe"
        info="Choisis le domaine auquel le groupe appartient : ses projets en héritent."
      >
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && domainId) create.mutate(undefined);
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom du groupe"
            aria-label="Nom du nouveau groupe"
            style={{ flex: '1 1 200px' }}
          />
          <select value={domainId} onChange={(e) => setDomainId(e.target.value)} aria-label="Domaine">
            <option value="">Domaine…</option>
            {dl.domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || !domainId}>
            Créer
          </button>
        </form>
      </Section>
      <Section
        className="cfg-block"
        title="Groupes"
        aside="rangement libre · un groupe = un domaine"
        info={
          <>
            <span className="tip-p">
              Les groupes rangent les projets. <b>Chaque groupe appartient à un domaine</b> ; un projet tire
              ses domaines de ses groupes.
            </span>
            <span className="tip-p">
              <b>Un groupe qui contient encore des projets ne peut pas être supprimé</b> : clique « n projets
              » pour les voir, fermés compris, et changer leur groupe.
            </span>
          </>
        }
      >
        <div className="self-start">
          <Tabs
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: 'domain', label: 'Par domaine' },
              { value: 'alpha', label: 'Alphabétique' },
            ]}
          />
        </div>
        <div className="card overflow-hidden">
          {sorted.map((g, i) => (
            <Fragment key={g.id}>
              {sortBy === 'domain' && g.domainId !== sorted[i - 1]?.domainId && (
                <div
                  className="flex items-center gap-2 text-[12px] font-semibold uppercase"
                  style={{
                    padding: '8px 12px',
                    letterSpacing: '0.08em',
                    color: 'var(--text-muted)',
                    background: 'var(--surface-2)',
                    borderBottom: '1px solid var(--divider)',
                  }}
                >
                  <span className="dot" style={{ background: dl.color(g.domainId) }} />
                  {dl.name(g.domainId)}
                </div>
              )}
              <div className="row-line flex flex-wrap items-center gap-3" style={{ padding: '8px 12px' }}>
                <span className="dot" style={{ background: dl.color(g.domainId) }} />
                <input
                  value={draftOf(g).name}
                  aria-label="Nom du groupe"
                  onChange={(e) => setDrafts({ ...drafts, [g.id]: { ...draftOf(g), name: e.target.value } })}
                  style={{ flex: '1 1 180px' }}
                />
                <select
                  value={draftOf(g).domainId}
                  onChange={(e) =>
                    setDrafts({ ...drafts, [g.id]: { ...draftOf(g), domainId: e.target.value } })
                  }
                  aria-label="Domaine"
                >
                  {dl.domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <ProjectCountButton n={g.projectCount} what={g.name} onClick={() => setListed(g)} />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={g.projectCount > 0}
                  title={g.projectCount ? 'Contient des projets' : 'Supprimer'}
                  onClick={() => setDeleting(g)}
                >
                  Supprimer
                </button>
              </div>
            </Fragment>
          ))}
        </div>
      </Section>
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer le groupe ?"
        busy={remove.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      >
        « {deleting?.name} » sera supprimé définitivement. Il ne contient aucun projet.
      </ConfirmDialog>
      {listed && (
        <ProjectsOfPanel
          title={`Projets · ${listed.name}`}
          filter={{ groupId: listed.id }}
          onClose={() => setListed(null)}
        />
      )}
    </>
  );
}

interface TokenRow {
  id: string;
  name: string;
  scopes: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

const SCOPE_LABEL: Record<string, string> = {
  read: 'lecture',
  read_write: 'lecture-écriture',
  capture: 'capture (iPhone)',
};

function AccessConfig() {
  const tokens = useQuery({ queryKey: ['tokens'], queryFn: () => get<TokenRow[]>('/tokens') });
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<'read' | 'read_write' | 'capture'>('read_write');
  const [created, setCreated] = useState<string | null>(null);
  const create = useAction(() => post<{ token: string }>('/tokens', { name, scopes }), {
    onSuccess: (t) => {
      setCreated(t.token);
      setName('');
    },
  });
  const revoke = useAction((id: string) => del(`/tokens/${id}`), { toast: 'Jeton révoqué.' });
  // D-183: a revoked token can be deleted: its name is free again.
  const [deleting, setDeleting] = useState<TokenRow | null>(null);
  const remove = useAction((id: string) => del(`/tokens/${id}`), {
    onSuccess: () => setDeleting(null),
    toast: 'Jeton supprimé : son nom est libre.',
  });
  return (
    <Section
      id="cfg-jetons"
      className="cfg-block"
      title="Jetons API / MCP"
      aside="IA et robots · secret affiché une seule fois, stocké haché"
      info={
        <>
          <span className="tip-p">
            <b>Un jeton par agent</b> (claude, n8n…) : ses changements apparaissent sous « ai:nom » dans le
            Journal.
          </span>
          <span className="tip-li">
            <b>Lecture seule</b> : consulter ;
          </span>
          <span className="tip-li">
            <b>Lecture-écriture</b> : consulter et modifier ;
          </span>
          <span className="tip-li">
            <b>Capture</b> : seulement envoyer photos et liens (Raccourci de l'iPhone).
          </span>
          <span className="tip-p">
            Aucun jeton ne gère les jetons, les réglages ni le compte, ni n'annule dans le Journal. Révoquer
            coupe l'accès tout de suite.
          </span>
        </>
      }
    >
      {created && (
        <div className="card p-3 flex flex-col gap-2" style={{ background: 'var(--row-week)' }}>
          <span className="text-[13px] font-semibold">
            Copie ce jeton maintenant : il ne sera plus jamais affiché.
          </span>
          <code className="mono text-[13px] break-all select-all">{created}</code>
          <button
            type="button"
            className="btn btn-sm self-start"
            onClick={() => navigator.clipboard?.writeText(created)}
          >
            Copier
          </button>
        </div>
      )}
      <div className="card overflow-hidden">
        {(tokens.data ?? []).map((t) => (
          <div
            key={t.id}
            className="row-line flex flex-wrap items-center gap-3"
            style={{ padding: '10px 12px' }}
          >
            <span className="mono text-[14px] flex-1" style={{ opacity: t.revokedAt ? 0.5 : 1 }}>
              ai:{t.name}
            </span>
            <span
              className="text-[12px]"
              style={{ color: 'var(--text-faint)', opacity: t.revokedAt ? 0.5 : 1 }}
            >
              {SCOPE_LABEL[t.scopes] ?? t.scopes} ·{' '}
              {t.lastUsedAt ? `utilisé ${fmtDateTime(t.lastUsedAt)}` : 'jamais utilisé'}
              {t.revokedAt ? ' · révoqué' : ''}
            </span>
            {t.revokedAt ? (
              <button
                type="button"
                className="btn btn-sm"
                title="Efface la ligne ; un nouveau jeton peut reprendre ce nom."
                onClick={() => setDeleting(t)}
              >
                Supprimer
              </button>
            ) : (
              <button type="button" className="btn btn-sm" onClick={() => revoke.mutate(t.id)}>
                Révoquer
              </button>
            )}
          </div>
        ))}
        {tokens.data?.length === 0 && <Empty>Aucun jeton.</Empty>}
      </div>
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer le jeton ?"
        busy={remove.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      >
        « {deleting?.name} » est déjà révoqué. Sa ligne disparaît et son nom redevient libre.
      </ConfirmDialog>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(undefined);
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nom (ex. claude, n8n)"
          aria-label="Nom du jeton"
          style={{ flex: '1 1 200px' }}
        />
        <select
          value={scopes}
          onChange={(e) => setScopes(e.target.value as typeof scopes)}
          aria-label="Portée"
        >
          <option value="read_write">Lecture-écriture</option>
          <option value="read">Lecture seule</option>
          <option value="capture">Capture (iPhone)</option>
        </select>
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          Créer un jeton
        </button>
      </form>
      {scopes === 'capture' && (
        <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
          Seulement l'envoi de photos et de liens (Raccourci de l'iPhone)
        </span>
      )}
    </Section>
  );
}

const AI_PROVIDER_OPTIONS: [Settings['ai.provider'], string][] = [
  ['none', 'Aucun (bouton désactivé)'],
  ['anthropic', 'Anthropic (Claude)'],
  ['openai', 'OpenAI'],
  ['openrouter', 'OpenRouter'],
  ['google', 'Google (Gemini)'],
  ['ollama', 'Ollama (local)'],
  ['custom', 'Autre, compatible OpenAI'],
];

const AI_PROMPTS = [
  [
    'ai.prompt.system',
    'Prompt système (commun)',
    'Le rôle et les règles générales, envoyés à chaque proposition.',
  ],
  ['ai.prompt.week', 'Prompt Semaine', 'Comment choisir les tâches de la semaine.'],
  [
    'ai.prompt.fill_week',
    'Prompt Compléter le budget',
    '« Compléter le budget » dans Planifier › Semaine : 1 à 3 tâches à ajouter dans le temps qui reste, sans toucher à la sélection ; une étiquette, une raison courte et ses mots clés.',
  ],
  [
    'ai.prompt.week_focus',
    'Prompt Cap de la semaine',
    'Une ligne par focus de la semaine, écrite le lundi matin, quand le focus change, ou par ↻.',
  ],
  [
    'ai.prompt.month_focus',
    'Prompt Cap du mois',
    'Une ligne par focus du mois (objectifs), écrite quand le focus change ou par ↻ dans Planifier › Mois.',
  ],
  ['ai.prompt.month', 'Prompt Mois', 'Comment choisir les projets du mois.'],
  ['ai.prompt.quarter', 'Prompt Trimestre', 'Comment choisir les objectifs du trimestre.'],
  [
    'ai.prompt.describe',
    'Prompt Description',
    "« Rédiger avec l'IA » dans les descriptions : ton, structure, ce qu'elle ne doit pas inventer.",
  ],
  [
    'ai.prompt.breakdown',
    'Prompt Découpage',
    "« Découper avec l'IA » sur un projet : nombre et taille des tâches, quand poser des questions.",
  ],
  [
    'ai.prompt.path',
    'Prompt Chemin',
    "« Proposer un chemin avec l'IA » sur un objectif : nombre et taille des projets, quand poser des questions.",
  ],
  [
    'ai.prompt.fill',
    'Prompt Compléter',
    "« Compléter avec l'IA » dans la fiche d'un méta-objectif, d'un objectif ou d'un projet : titres alternatifs et champs proposés (description, mesure, critère de succès).",
  ],
  [
    'ai.prompt.daily',
    'Prompt Bilan du jour',
    'Le rapport du soir sur Telegram, en entier : gabarit, ton, ce qu’il met en avant. Il reçoit les faits du jour, des 7 derniers jours, de la semaine et des projets. HTML Telegram : <b>, <i>, <u>, <s>, <code>, <blockquote>.',
  ],
] as const;

type NotifyStatus = {
  tokenSource: 'saisie' | 'env' | null;
  tokenHint: string | null;
  tokenEnv: string;
  configured: boolean;
  pushDevices: number;
};

/** D-77: « Bilan du jour » on Telegram — time, bot token (written, never read back), chat, preview, test sending. */
const NOTICES: [keyof Settings['notify.channels'], string, (s: Settings) => string, ReactNode][] = [
  [
    'daily',
    'Bilan du soir',
    (s) => `Chaque soir · ${s['notify.daily_recap'].time}`,
    <>
      <span className="tip-p">
        Une phrase sur les grandes réalisations, l'avancée de la semaine, les semaines d'affilée et le volume
        des 4 dernières, puis <b>les tâches faites</b>. Un jour sans tâche faite : un encouragement et ce qui
        compte ces prochains jours.
      </span>
      <span className="tip-li">
        <b>Samedi</b> : seulement si tu as fait quelque chose, sans chiffres ;
      </span>
      <span className="tip-li">
        <b>Dimanche</b> : rien, le rapport de la semaine arrive le soir.
      </span>
    </>,
  ],
  [
    'week',
    'Rapport de la semaine',
    (s) => `Dimanche · ${s['schedule.week_report'].time}`,
    'Le verdict du rapport et son lien, dès qu’il est figé.',
  ],
  [
    'month',
    'Rapport du mois',
    (s) => `Le 1er · ${s['schedule.reports'].time}`,
    'Le verdict du rapport et son lien.',
  ],
  [
    'quarter',
    'Rapport du trimestre',
    (s) => `1er jour du trimestre · ${s['schedule.reports'].time}`,
    'Le verdict du rapport et son lien.',
  ],
];

/** D-200: one row per notice, one column per channel. */
function ChannelsTable({
  s,
  setS,
  app,
  telegram,
}: {
  s: Settings;
  setS: (s: Settings) => void;
  app: boolean;
  telegram: boolean;
}) {
  const ch = s['notify.channels'];
  const set = (k: keyof typeof ch, c: 'app' | 'telegram', on: boolean) =>
    setS({ ...s, 'notify.channels': { ...ch, [k]: { ...ch[k], [c]: on } } });
  const head = (label: string, ready: boolean, hint: string) => (
    <th className="cfg-th-center" title={ready ? undefined : hint}>
      {label}
      {!ready && (
        <span className="block text-[11px] font-normal" style={{ color: 'var(--text-faint)' }}>
          pas prêt
        </span>
      )}
    </th>
  );
  return (
    <div className="overflow-x-auto">
      <table className="cfg-table">
        <thead>
          <tr>
            <th>Notification</th>
            <th>Quand</th>
            {head('Appli', app, 'Aucun appareil abonné : active l’application plus bas.')}
            {head('Telegram', telegram, 'Telegram n’est pas configuré : voir plus bas.')}
          </tr>
        </thead>
        <tbody>
          {NOTICES.map(([k, label, when, info]) => (
            <tr key={k}>
              <td>
                <span className="flex items-center gap-1.5">
                  {label}
                  <InfoTip>{info}</InfoTip>
                </span>
              </td>
              <td style={{ color: 'var(--text-muted)' }}>{when(s)}</td>
              {(['app', 'telegram'] as const).map((c) => (
                <td key={c} className="cfg-th-center">
                  <input
                    type="checkbox"
                    aria-label={`${label} : ${c === 'app' ? 'Appli' : 'Telegram'}`}
                    checked={ch[k][c]}
                    disabled={c === 'app' ? !app : !telegram}
                    onChange={(e) => set(k, c, e.target.checked)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NotifyConfig({
  s,
  setS,
  botToken,
  setBotToken,
}: {
  s: Settings;
  setS: (s: Settings) => void;
  botToken: string;
  setBotToken: (t: string) => void;
}) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['notify-status'],
    queryFn: () => get<NotifyStatus>('/notify/status'),
  });
  const st = status.data;
  const r = s['notify.daily_recap'];
  const setR = (patchR: Partial<typeof r>) => setS({ ...s, 'notify.daily_recap': { ...r, ...patchR } });
  const [busy, setBusy] = useState<'detect' | 'send' | 'preview' | null>(null);
  const [preview, setPreview] = useState<DailyMessage | null>(null);
  const saved = useSettings().data;
  const detect = async () => {
    setBusy('detect');
    try {
      const c = await post<{ chatId: string; name: string }>('/notify/telegram-detect');
      setS({ ...s, 'notify.telegram_chat_id': c.chatId });
      toast(`Chat trouvé${c.name ? ` : ${c.name}` : ''}. Pense à enregistrer.`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    } finally {
      setBusy(null);
    }
  };
  const showPreview = async () => {
    setBusy('preview');
    try {
      setPreview(await post<DailyMessage>('/notify/daily-recap/preview', {}));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    } finally {
      setBusy(null);
    }
  };
  const send = async () => {
    setBusy('send');
    try {
      const out = await post<{ sent: boolean; pushed: number; ai: boolean; aiError: string | null }>(
        '/notify/daily-recap/send',
        {},
      );
      if (out.aiError) toast(`IA indisponible, rapport simple envoyé : ${out.aiError}`, 'error');
      else toast(`Bilan envoyé${out.ai ? ' (rédigé par l’IA)' : ''}.`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    } finally {
      setBusy(null);
    }
  };
  const clearToken = async () => {
    try {
      await put('/notify/telegram-token', { token: '' });
      toast('Jeton effacé.');
      await qc.invalidateQueries({ queryKey: ['notify-status'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    }
  };
  const telegramReady = st?.configured && saved?.['notify.telegram_chat_id'];
  const ready = telegramReady || (st?.pushDevices ?? 0) > 0;
  return (
    <>
      <Block
        id="cfg-messages"
        title="Ce que tu reçois"
        info={
          <>
            <span className="tip-p">
              Une ligne par message, <b>une case par canal</b> : cochée, le message passe par ce canal. Aucune
              case cochée : le message n'est pas envoyé.
            </span>
            <span className="tip-p">
              Les heures se règlent dans le bloc <u>Calendrier</u>. <b>Rien pendant les vacances.</b>
            </span>
            <span className="tip-p">
              Un échec d'une tâche planifiée s'affiche toujours dans la cloche de l'appli.
            </span>
          </>
        }
      >
        <div style={{ borderBottom: '1px solid var(--divider)', paddingBottom: 12 }}>
          <ChannelsTable s={s} setS={setS} app={(st?.pushDevices ?? 0) > 0} telegram={!!telegramReady} />
        </div>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" checked={r.ai} onChange={(e) => setR({ ai: e.target.checked })} />
          Bilan du soir rédigé par l'IA
          <InfoTip>
            <span className="tip-p">
              L'IA (onglet <u>IA › Connexion</u>) écrit le message à partir des faits calculés par Mémento,
              selon le prompt « Bilan du jour ».
            </span>
            <span className="tip-p">
              IA absente ou en erreur : <b>le rapport simple</b> part à la place.
            </span>
          </InfoTip>
        </label>
        <Field
          label="Adresse de Mémento"
          hint="Pour le lien vers la page dans le message, ex. https://memento.example.lan"
        >
          <input
            type="url"
            value={s['notify.app_url']}
            onChange={(e) => setS({ ...s, 'notify.app_url': e.target.value.trim() })}
            placeholder="https://memento.example.lan"
          />
        </Field>
        <div className="flex items-center gap-3 flex-wrap">
          <button type="button" className="btn self-start" onClick={showPreview} disabled={busy !== null}>
            {busy === 'preview' ? <AiDots /> : null}
            {busy === 'preview' ? 'Préparation…' : 'Aperçu du bilan'}
          </button>
          <button type="button" className="btn self-start" onClick={send} disabled={!ready || busy !== null}>
            {busy === 'send' ? <AiDots /> : null}
            {busy === 'send' ? 'Envoi…' : 'Envoyer le bilan maintenant'}
          </button>
          <span className="text-[13px]" style={{ color: ready ? 'var(--ok)' : 'var(--text-faint)' }}>
            {ready
              ? `Envoyé sur : ${[telegramReady ? 'Telegram' : '', st?.pushDevices ? `${st.pushDevices} appareil(s)` : ''].filter(Boolean).join(' · ')}`
              : 'Aucun canal prêt : active l’application sur un appareil, ou Telegram, ci-dessous'}
          </span>
        </div>
        {preview && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
              {preview.ai
                ? 'Aperçu rédigé par l’IA (prompt enregistré)'
                : preview.aiError
                  ? `Aperçu : rapport simple (IA indisponible : ${preview.aiError})`
                  : 'Aperçu : rapport simple'}
            </span>
            <TelegramText html={preview.text} />
          </div>
        )}
      </Block>
      <Block
        id="cfg-appareil"
        title="Canal : l'application"
        info={
          <>
            <span className="tip-p">
              Les messages cochés arrivent en <b>notification</b> sur chaque appareil abonné ; un toucher
              ouvre la page.
            </span>
            <span className="tip-p">
              <b>À activer sur chaque appareil</b> (iPhone, iPad, PC), depuis cet appareil. La liste montre
              tous les appareils abonnés.
            </span>
          </>
        }
      >
        <PushConfig />
      </Block>
      <Block
        id="cfg-telegram"
        title="Canal : Telegram"
        info="Facultatif : les messages cochés, dans une conversation avec ton bot Telegram."
      >
        <p className="m-0 text-[13px]" style={{ color: telegramReady ? 'var(--ok)' : 'var(--text-muted)' }}>
          {telegramReady ? '✓ Telegram prêt.' : 'Jeton et chat à enregistrer.'}
        </p>
        <Field
          label="Jeton du bot"
          info={
            <>
              <span className="tip-p">
                Dans Telegram, écris à <b>@BotFather</b>, commande <code>/newbot</code> : il te donne un jeton
                du type <code>123456789:ABC…</code>
              </span>
              <span className="tip-p">
                Gardé dans la base de Mémento, <b>jamais réaffiché ni exporté</b>.
              </span>
            </>
          }
        >
          <div className="flex gap-2 items-center flex-wrap">
            <input
              type="password"
              autoComplete="off"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder={
                st?.tokenSource === 'saisie'
                  ? `Enregistré (${st.tokenHint}) — saisir pour remplacer`
                  : st?.tokenSource === 'env'
                    ? `Variable ${st.tokenEnv} (${st.tokenHint})`
                    : '123456789:ABC…'
              }
              style={{ flex: '1 1 260px' }}
            />
            {st?.tokenSource === 'saisie' && !botToken && (
              <button type="button" className="btn" onClick={clearToken}>
                Effacer le jeton
              </button>
            )}
          </div>
        </Field>
        <Field
          label="Chat"
          info={
            <>
              <span className="tip-li">
                ouvre ton bot dans Telegram et envoie-lui <code>/start</code> ;
              </span>
              <span className="tip-li">enregistre le jeton ;</span>
              <span className="tip-li">
                clique <b>« Trouver mon chat »</b>.
              </span>
            </>
          }
        >
          <div className="flex gap-2 items-center flex-wrap">
            <input
              value={s['notify.telegram_chat_id']}
              onChange={(e) => setS({ ...s, 'notify.telegram_chat_id': e.target.value.trim() })}
              placeholder="ex. 123456789"
              style={{ flex: '1 1 200px' }}
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={detect}
              disabled={!st?.tokenSource || busy !== null}
            >
              {busy === 'detect' ? 'Recherche…' : 'Trouver mon chat'}
            </button>
          </div>
        </Field>
      </Block>
    </>
  );
}

type DailyMessage = { ai: boolean; text: string; aiError: string | null };

type Vacations = { onVacation: boolean; periods: { from: string; to: string }[] };

/** D-119: an empty date field shrinks in a flex row (Safari): the same width filled or empty. */
const DATE_W = { width: 170 };

/** D-78: holiday periods, saved at once (own endpoint, also open to the AI through the MCP). */
function VacationsConfig() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['vacations'], queryFn: () => get<Vacations>('/vacations') });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['vacations'] });
      toast(done);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    }
  };
  const add = () =>
    run(async () => {
      await post('/vacations', { from, to: to || from });
      setFrom('');
      setTo('');
    }, 'Vacances enregistrées.');
  return (
    <Block
      id="cfg-vacances"
      title="Vacances"
      aside={q.data?.onVacation ? 'tu es en vacances en ce moment' : undefined}
      info={
        <>
          <span className="tip-p">
            Pendant ces jours : <b>aucun message</b>, et une semaine de vacances ne casse pas les semaines
            d'affilée.
          </span>
          <span className="tip-p">
            Le plan du lundi et les rapports figés ne changent pas. Enregistré tout de suite. Tu peux aussi le
            dire à l'IA (MCP).
          </span>
        </>
      }
    >
      {!!q.data?.periods.length && (
        <ul className="m-0 p-0 flex flex-col gap-1.5" style={{ listStyle: 'none' }}>
          {q.data.periods.map((p) => (
            <li key={p.from} className="flex items-center gap-2 text-[14px] flex-wrap">
              <span>
                {p.from === p.to ? `Le ${fmtDate(p.from)}` : `Du ${fmtDate(p.from)} au ${fmtDate(p.to)}`}
              </span>
              <button type="button" className="btn btn-sm" onClick={() => setDeleting(p.from)}>
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer ces vacances ?"
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          run(() => del(`/vacations/${deleting}`), 'Période supprimée.');
          setDeleting(null);
        }}
      >
        Les messages reprendront pendant ces jours.
      </ConfirmDialog>
      <div className="flex items-end gap-2 flex-wrap">
        <Field label="Du">
          <DateInput value={from} onChange={setFrom} style={DATE_W} />
        </Field>
        <Field label="Au (inclus)">
          <DateInput value={to} min={from || undefined} onChange={setTo} style={DATE_W} />
        </Field>
        <button type="button" className="btn" onClick={add} disabled={!from}>
          Ajouter
        </button>
      </div>
    </Block>
  );
}

const TG_TAGS: Record<string, React.CSSProperties> = {
  b: { fontWeight: 700 },
  strong: { fontWeight: 700 },
  i: { fontStyle: 'italic' },
  em: { fontStyle: 'italic' },
  u: { textDecoration: 'underline' },
  ins: { textDecoration: 'underline' },
  s: { textDecoration: 'line-through' },
  strike: { textDecoration: 'line-through' },
  del: { textDecoration: 'line-through' },
  code: { fontFamily: 'var(--font-mono)' },
  pre: { fontFamily: 'var(--font-mono)' },
  blockquote: { borderLeft: '3px solid var(--border)', paddingLeft: 8, display: 'inline-block' },
};
const unescapeTg = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

/** The Telegram message as it will look (its few HTML tags rendered as React, no innerHTML). */
function TelegramText({ html }: { html: string }) {
  const out: React.ReactNode[] = [];
  const stack: string[] = [];
  html.split(/(<\/?[a-z]+>)/).forEach((part, i) => {
    const m = /^<(\/?)([a-z]+)>$/.exec(part);
    if (m && TG_TAGS[m[2]]) {
      if (m[1]) stack.splice(stack.lastIndexOf(m[2]), 1);
      else stack.push(m[2]);
      return;
    }
    if (part)
      out.push(
        <span key={i} style={Object.assign({}, ...stack.map((t) => TG_TAGS[t]))}>
          {unescapeTg(part)}
        </span>,
      );
  });
  return (
    <div
      className="text-[14px] whitespace-pre-wrap"
      style={{
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 10,
        padding: '12px 14px',
        maxWidth: 520,
      }}
    >
      {out}
    </div>
  );
}

/** D-58 / D-66: Configuration › IA. Provider, URL, API key and model; the key is written, never read back. */
function AiConfig({
  s,
  setS,
  aiKey,
  setAiKey,
}: {
  s: Settings;
  setS: (s: Settings) => void;
  aiKey: string;
  setAiKey: (k: string) => void;
}) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => get<AiStatus>('/ai/status') });
  const st = status.data;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const provider = s['ai.provider'];
  const savedProvider = st?.provider === provider;
  const [check, setCheck] = useState<AiCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const defaultUrl = provider === 'none' ? '' : (st?.defaultUrls[provider] ?? '');
  // An older configuration may have an empty URL (= the usual one): show it instead of an empty field.
  useEffect(() => {
    if (defaultUrl && !s['ai.base_url']) setS({ ...s, 'ai.base_url': defaultUrl });
  }, [defaultUrl, s, setS]);
  const changeProvider = (p: Settings['ai.provider']) => {
    setCheck(null);
    setAiKey('');
    // The URL is always shown: switching provider fills in its usual address, and the model starts over.
    setS({
      ...s,
      'ai.provider': p,
      'ai.base_url': p === 'none' ? '' : (st?.defaultUrls[p] ?? ''),
      'ai.model': p === st?.provider ? (st?.model ?? '') : '',
    });
  };
  const runCheck = async () => {
    setChecking(true);
    try {
      setCheck(await post<AiCheck>('/ai/check', { provider, baseUrl: s['ai.base_url'], key: aiKey }));
    } catch (e) {
      setCheck(null);
      toast(e instanceof ApiError ? e.message : 'Test impossible', 'error');
    } finally {
      setChecking(false);
    }
  };
  const clearKey = async () => {
    try {
      await put('/ai/key', { provider, key: '' });
      toast('Clé effacée.');
      await qc.invalidateQueries({ queryKey: ['ai-status'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    }
  };
  const storedKey = savedProvider && st?.keySource === 'saisie';
  const envKey = savedProvider && st?.keySource === 'env';
  const modelOptions = check?.models.map((m) => ({ value: m.id, label: m.label, hint: m.hint })) ?? [];
  return (
    <>
      <Block
        id="cfg-connexion"
        title="Connexion"
        info={
          <>
            <span className="tip-p">
              Le fournisseur appelé par les boutons IA de Mémento (Proposer, Rédiger, Découper, Cap, bilan du
              soir…) : adresse, clé et modèle.
            </span>
            <span className="tip-p">
              La clé est gardée dans la base, <b>jamais réaffichée ni exportée</b>. Claude et les autres
              agents passent par les jetons (Sécurité), pas par ici.
            </span>
          </>
        }
      >
        <div className="cfg-grid">
          <Field label="Fournisseur">
            <select
              value={provider}
              onChange={(e) => changeProvider(e.target.value as Settings['ai.provider'])}
            >
              {AI_PROVIDER_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          {provider !== 'none' && (
            <>
              <Field
                label="URL de l'API"
                info={
                  <>
                    <span className="tip-p">
                      <b>Pré-remplie</b> avec l'adresse du fournisseur.
                    </span>
                    <span className="tip-p">
                      À changer pour Ollama en Docker (ex. <code>http://192.168.1.10:11434/v1</code>) ou un
                      autre serveur compatible OpenAI.
                    </span>
                  </>
                }
              >
                <input
                  value={s['ai.base_url']}
                  onChange={(e) => set('ai.base_url', e.target.value.trim())}
                  placeholder={defaultUrl || 'https://…/v1'}
                />
              </Field>
              <Field
                label="Clé d'API"
                info={
                  provider === 'openrouter' ? (
                    <>
                      <span className="tip-p">
                        Créée sur <u>openrouter.ai › Keys</u> (commence par <code>sk-or-</code>).
                      </span>
                      <span className="tip-p">
                        Gardée dans la base de Mémento, <b>jamais réaffichée ni exportée</b>.
                      </span>
                    </>
                  ) : provider === 'ollama' ? (
                    'Inutile pour un Ollama local.'
                  ) : (
                    'Gardée dans la base de Mémento, jamais réaffichée ni exportée.'
                  )
                }
              >
                <div className="flex gap-2 items-center flex-wrap">
                  <input
                    type="password"
                    autoComplete="off"
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder={
                      storedKey
                        ? `Clé enregistrée (${st?.keyHint}) — en saisir une autre pour la remplacer`
                        : envKey
                          ? `Clé lue dans ${st?.keyEnv} (${st?.keyHint})`
                          : 'Coller la clé ici'
                    }
                    style={{ flex: '1 1 260px' }}
                  />
                  {storedKey && !aiKey && (
                    <button type="button" className="btn" onClick={clearKey}>
                      Effacer la clé
                    </button>
                  )}
                </div>
              </Field>
              <Field
                label="Modèle"
                info={
                  provider === 'openrouter' ? (
                    <>
                      <span className="tip-p">
                        Clique <b>« Tester et charger les modèles »</b> pour choisir dans la liste (prix en $
                        par million de jetons, entrée / sortie).
                      </span>
                      <span className="tip-li">les modèles qui rendent un JSON structuré sont en tête ;</span>
                      <span className="tip-li">
                        identifiant au format <code>fournisseur/modèle</code>.
                      </span>
                    </>
                  ) : (
                    "Clique « Tester et charger les modèles » pour choisir dans la liste, ou saisis l'identifiant exact du modèle."
                  )
                }
              >
                {modelOptions.length > 0 ? (
                  <SearchSelect
                    value={s['ai.model']}
                    onChange={(v) => set('ai.model', v)}
                    options={
                      s['ai.model'] && !modelOptions.some((o) => o.value === s['ai.model'])
                        ? [
                            { value: s['ai.model'], label: s['ai.model'], hint: 'absent de la liste' },
                            ...modelOptions,
                          ]
                        : modelOptions
                    }
                    placeholder="Rechercher un modèle…"
                    ariaLabel="Modèle"
                  />
                ) : (
                  <input
                    value={s['ai.model']}
                    onChange={(e) => set('ai.model', e.target.value.trim())}
                    placeholder={
                      provider === 'anthropic'
                        ? 'claude-opus-5-5'
                        : provider === 'openrouter'
                          ? 'ex. anthropic/claude-opus-5.5'
                          : 'identifiant du modèle'
                    }
                  />
                )}
              </Field>
              <div className="flex flex-col gap-1 cfg-wide">
                <button type="button" className="btn self-start" onClick={runCheck} disabled={checking}>
                  {checking ? <AiDots /> : null}
                  {checking ? 'Test en cours…' : 'Tester et charger les modèles'}
                </button>
                {check && (
                  <span className="text-[14px]" style={{ color: 'var(--ok, #2E7D4F)' }}>
                    ✓ Connexion réussie{check.info ? ` : ${check.info}` : '.'} {check.models.length} modèles
                    disponibles.
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        {st && (
          <p
            className="m-0 text-[14px]"
            style={{ color: st.configured ? 'var(--ok, #2E7D4F)' : 'var(--warn, #B7791F)' }}
          >
            {st.configured ? `✓ Prêt : ${st.providerLabel}, modèle ${st.model}.` : `⚠ ${st.reason}`}
            <span style={{ color: 'var(--text-muted)' }}> (état des réglages enregistrés)</span>
          </p>
        )}
      </Block>
      <Block
        id="cfg-vault"
        title="Vault Obsidian"
        info={
          <>
            <span className="tip-p">
              Le vault où tes projets gardent leurs notes. <b>Son nom exact</b>, tel qu'Obsidian l'affiche.
            </span>
            <span className="tip-p">
              Il sert au lien ajouté à un projet dont la page du vault est renseignée. Vide : aucun lien.
            </span>
          </>
        }
      >
        <div className="cfg-grid">
          <Field label="Nom du vault">
            <input
              value={s['vault.name']}
              maxLength={100}
              onChange={(e) => set('vault.name', e.target.value)}
              placeholder="ex. Mes notes"
            />
          </Field>
        </div>
      </Block>
      <Block
        id="cfg-consignes"
        title="Consignes"
        info={
          <>
            <span className="tip-p">
              <b>Ton contexte</b> : pour l'IA de Mémento (boutons IA).
            </span>
            <span className="tip-p">
              <b>Ma méthode</b> : pour les IA qui appellent Mémento (Claude… par le MCP ou l'API).
            </span>
          </>
        }
      >
        <div className="cfg-grid">
          <Field
            label="Ton contexte"
            info={
              <>
                <span className="tip-p">
                  Qui tu es, ce que Mémento ne sait pas : situation, contraintes, préférences, biais connus
                  (ex. « je sous-estime le temps caché des projets »).
                </span>
                <span className="tip-p">
                  <b>Des faits, pas des ordres</b> : les règles de chaque travail sont dans les prompts.
                  Envoyé à chaque appel de l'IA de Mémento.
                </span>
              </>
            }
          >
            <textarea
              value={s['ai.instructions']}
              onChange={(e) => set('ai.instructions', e.target.value)}
              style={{ minHeight: 320 }}
            />
          </Field>
          <Field
            label="Ma méthode (agents IA)"
            info={
              <>
                <span className="tip-p">
                  Tes règles de travail, ajoutées à la fin du guide que lit chaque IA branchée (outil{' '}
                  <code>get_guide</code>). Ex. : « un objectif est SMART », « un projet tient en un mois,
                  sinon le découper ».
                </span>
                <span className="tip-p">
                  <b>Une seule source</b> pour toutes les IA ; dans chaque agent, garde seulement son ton et
                  son rôle.
                </span>
              </>
            }
          >
            <textarea
              value={s['method.text']}
              onChange={(e) => set('method.text', e.target.value)}
              style={{ minHeight: 320 }}
              placeholder={'- Un objectif est SMART.\n- Un projet tient en un mois, sinon le découper.'}
            />
          </Field>
        </div>
      </Block>
      <Block
        id="cfg-prompts"
        title="Prompts"
        info={
          <>
            <span className="tip-p">
              Ce que l'IA de Mémento reçoit pour chaque travail. Clique un prompt pour le lire ou le modifier.
            </span>
            <span className="tip-p">
              Le format de réponse attendu est ajouté automatiquement. <b>Modifié</b> = différent du texte
              d'origine, que « Rétablir » remet.
            </span>
          </>
        }
      >
        {AI_PROMPTS.map(([k, label, info]) => {
          const original = st?.defaultPrompts[k.slice('ai.prompt.'.length) as keyof typeof st.defaultPrompts];
          return (
            <details key={k} className="row-line" style={{ padding: '6px 0' }}>
              <summary className="cursor-pointer text-[14px] font-medium flex items-center gap-2">
                {label}
                {original !== undefined && s[k] !== original && (
                  <span className="text-[12px] font-normal" style={{ color: 'var(--primary)' }}>
                    modifié
                  </span>
                )}
              </summary>
              <span className="text-[13px] block pt-1" style={{ color: 'var(--text-muted)' }}>
                {info}
              </span>
              <div className="flex flex-col gap-1 pt-2">
                <textarea
                  aria-label={label}
                  value={s[k]}
                  onChange={(e) => set(k, e.target.value)}
                  style={{ minHeight: 360 }}
                />
                {st &&
                  s[k] !==
                    st.defaultPrompts[k.slice('ai.prompt.'.length) as keyof typeof st.defaultPrompts] && (
                    <button
                      type="button"
                      className="btn btn-sm self-start mt-1"
                      onClick={() =>
                        set(
                          k,
                          st.defaultPrompts[k.slice('ai.prompt.'.length) as keyof typeof st.defaultPrompts],
                        )
                      }
                    >
                      Rétablir le texte d'origine
                    </button>
                  )}
              </div>
            </details>
          );
        })}
      </Block>
    </>
  );
}

/** D-57: wipe meta-objectives, objectives, projects and tasks; the configuration stays. Typed confirmation. */
function PurgeButton() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setOpen(false);
    setWord('');
    setHistory(false);
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = await post<{ counts: Record<string, number>; backup: string | null }>('/purge', {
        confirm: word,
        history,
      });
      toast(
        `Données vidées : ${r.counts.project ?? 0} projets, ${r.counts.task ?? 0} tâches, ${r.counts.objective ?? 0} objectifs supprimés.${r.backup ? ` Sauvegarde : data/${r.backup}` : ''}`,
      );
      close();
      await qc.invalidateQueries();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Suppression impossible', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>
        Vider les données…
      </button>
      <ConfirmDialog
        open={open}
        title="Vider les données ?"
        confirmLabel="Tout supprimer"
        busy={busy}
        disabled={word !== 'SUPPRIMER'}
        onClose={close}
        onConfirm={run}
      >
        <p className="m-0">
          Tous les <b>méta-objectifs, objectifs, projets et tâches</b> (Inbox et expériences comprises) seront
          supprimés définitivement.
        </p>
        <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Restent : domaines et leurs descriptions, groupes, réglages, modèles, compte et jetons d'accès. Une
          copie de la base est faite juste avant, dans le dossier data/.
        </p>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
          Effacer aussi l'historique : plans de semaine, rapports et journal
        </label>
        <label className="flex flex-col gap-1 text-[14px]">
          Tape SUPPRIMER pour confirmer
          <input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
        </label>
      </ConfirmDialog>
    </>
  );
}

/** D-50: restore an export. Replaces all business data after confirmation; a SQLite backup is taken first. */
function ImportButton() {
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; data: unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await post<{ counts: Record<string, number>; backup: string | null }>('/import', file.data);
      toast(
        `Import terminé : ${r.counts.project ?? 0} projets, ${r.counts.task ?? 0} tâches.${r.backup ? ` Sauvegarde : data/${r.backup}` : ''}`,
      );
      setFile(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Import impossible', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className="btn cursor-pointer">
        Importer une sauvegarde…
        <input
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setFile({ name: f.name, data: JSON.parse(await f.text()) });
            } catch {
              toast('Fichier illisible : un export Mémento (.json) est attendu.', 'error');
            }
          }}
        />
      </label>
      <ConfirmDialog
        open={!!file}
        title="Remplacer toutes les données ?"
        confirmLabel="Importer et remplacer"
        busy={busy}
        onClose={() => setFile(null)}
        onConfirm={run}
      >
        <p className="m-0">
          Toutes les données actuelles (domaines, objectifs, projets, tâches, plans, rapports, réglages,
          journal) seront remplacées par celles de « {file?.name} ».
        </p>
        <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Une copie de la base actuelle est faite juste avant, dans le dossier data/. Ton compte et tes jetons
          d'accès ne changent pas.
        </p>
      </ConfirmDialog>
    </>
  );
}

/** Own account: rename the login and change the password (web session only, never by API token). */
function AccountConfig() {
  const me = useMe();
  const [login, setLogin] = useState(me.data?.login ?? '');
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const rename = useAction(() => patch('/auth/account', { login }), { toast: 'Identifiant modifié.' });
  const change = useAction(() => post('/auth/password', { current: pw.current, next: pw.next }), {
    onSuccess: () => setPw({ current: '', next: '', confirm: '' }),
    toast: 'Mot de passe modifié. Les autres sessions ont été déconnectées.',
  });
  const mismatch = pw.confirm.length > 0 && pw.next !== pw.confirm;
  return (
    <div className="flex flex-col gap-6">
      <Section
        id="cfg-compte"
        className="cfg-block"
        title="Identifiant"
        info={
          <>
            <span className="tip-p">Le nom pour te connecter à l'interface web.</span>
            <span className="tip-p">
              Il ne change rien aux données ni au Journal : tes actions restent signées <b>« moi »</b>.
            </span>
          </>
        }
      >
        <form
          className="flex flex-wrap gap-2 items-end"
          style={{ maxWidth: 560 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (login.trim() && login !== me.data?.login) rename.mutate(undefined);
          }}
        >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Identifiant" hint="Lettres, chiffres, . - ou _ (2 à 40 caractères)">
              <input autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} />
            </Field>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!login.trim() || login === me.data?.login || rename.isPending}
            style={{ marginBottom: 22 }}
          >
            Renommer
          </button>
        </form>
      </Section>
      <Section
        className="cfg-block"
        title="Mot de passe"
        info={
          <>
            <span className="tip-p">
              <b>12 caractères minimum</b> ; une phrase de passe est idéale. Le mot de passe actuel est
              demandé.
            </span>
            <span className="tip-p">
              Après le changement, tes autres sessions (autres navigateurs, iPhone) sont déconnectées ;
              celle-ci reste ouverte.
            </span>
          </>
        }
      >
        <form
          className="flex flex-col gap-4"
          style={{ maxWidth: 420 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!mismatch) change.mutate(undefined);
          }}
        >
          <Field label="Mot de passe actuel">
            <input
              type="password"
              autoComplete="current-password"
              value={pw.current}
              onChange={(e) => setPw({ ...pw, current: e.target.value })}
            />
          </Field>
          <Field label="Nouveau mot de passe" hint="12 caractères minimum">
            <input
              type="password"
              autoComplete="new-password"
              value={pw.next}
              onChange={(e) => setPw({ ...pw, next: e.target.value })}
            />
          </Field>
          <Field
            label="Confirmer le nouveau mot de passe"
            hint={
              mismatch ? (
                <span style={{ color: 'var(--late-text)' }}>Les deux saisies diffèrent.</span>
              ) : undefined
            }
          >
            <input
              type="password"
              autoComplete="new-password"
              value={pw.confirm}
              onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
            />
          </Field>
          <button
            type="submit"
            className="btn btn-primary self-start"
            disabled={!pw.current || pw.next.length < 12 || pw.next !== pw.confirm || change.isPending}
          >
            Changer le mot de passe
          </button>
        </form>
      </Section>
    </div>
  );
}

// ---------- Login ----------

export function LoginPage() {
  const qc = useQueryClient();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-screen grid place-items-center px-4" style={{ background: 'var(--bg)' }}>
      <form
        className="card flex flex-col gap-4 w-full"
        style={{ maxWidth: 380, padding: 28 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await post('/auth/login', { login, password });
            await qc.invalidateQueries();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Connexion impossible');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" width={32} height={32} />
          <h1 className="m-0 text-[24px] font-bold">Mémento</h1>
        </div>
        <Field label="Identifiant">
          <input autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus />
        </Field>
        <Field label="Mot de passe">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {error && (
          <div role="alert" className="text-[14px]" style={{ color: 'var(--late-text)' }}>
            {error}
          </div>
        )}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || !login || !password}
          style={{ minHeight: 44 }}
        >
          Se connecter
        </button>
      </form>
    </div>
  );
}
