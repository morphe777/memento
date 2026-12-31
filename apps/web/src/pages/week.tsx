// "Ma semaine" (V-06, V-13, V-18) — mockups ma-semaine.dc.html and ma-semaine-iphone.dc.html.

import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, useState } from 'react';
import { CaptureSheet } from '../components/capture.tsx';
import { EnviePanel } from '../components/envie.tsx';
import { RankDot, WeekCapRewrite, WeekFocusCards } from '../components/focus.tsx';
import { Breadcrumb, usePageFab } from '../components/shell.tsx';
import { CaptureSouvenirButton, OnThisDayCard } from '../components/souvenir-home.tsx';
import { ActualTime, openTask } from '../components/tasks.tsx';
import {
  BonusBadge,
  DELAY_HELP,
  DelayBar,
  DelayLegend,
  DomainBars,
  Duration,
  Empty,
  ErrorBox,
  ExperienceBadge,
  InfoTip,
  Loading,
  PageHeader,
  Panel,
  TaskCheck,
  useDomainRows,
} from '../components/ui.tsx';
import { UnplannedPanel } from '../components/unplanned.tsx';
import { get, post, put } from '../lib/api.ts';
import { fmtDateShort, fmtMin, fmtMonthName, shiftIsoWeek, weekNumber } from '../lib/format.ts';
import { useAction, useDomainLookup, useIsPhone, useMe } from '../lib/hooks.ts';
import type { Execution } from '../lib/types.ts';

type Row = Execution['tasks'][number];

export function WeekPage({ semaine }: { semaine?: string }) {
  const me = useMe();
  const week = semaine ?? me.data?.currentWeek;
  const q = useQuery({
    queryKey: ['execution', week],
    queryFn: () => get<Execution>(`/weeks/${week}/execution`),
    enabled: !!week,
  });
  const phone = useIsPhone();
  if (q.isError) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading />;
  return phone ? <WeekPhone ex={q.data} /> : <WeekDesktop ex={q.data} />;
}

/** D-207: a « Bonus » task goes to « Semaine », from Ma semaine. */
function ToWeekButton({ id }: { id: string }) {
  const run = useAction(() => put(`/tasks/${id}/current-week`, { inWeek: true }), {
    toast: 'Ajoutée à la semaine en cours.',
  });
  return (
    <button
      type="button"
      className="btn btn-sm flex-none"
      disabled={run.isPending}
      onClick={() => run.mutate(undefined)}
    >
      + Semaine
    </button>
  );
}

function useToggle() {
  return useAction(({ id, done }: { id: string; done: boolean }) =>
    post(`/tasks/${id}/${done ? 'uncomplete' : 'complete'}`),
  );
}

/** Week label with ‹ › to look at the previous / next week (the next one shows what is already planned). */
function WeekNav({ ex }: { ex: Execution }) {
  const navigate = useNavigate();
  const me = useMe();
  const current = me.data?.currentWeek;
  const go = (w: string) => navigate({ to: '/semaine', search: w === current ? {} : { semaine: w } });
  return (
    <span className="flex items-center gap-2 flex-wrap">
      <button
        type="button"
        className="btn btn-sm btn-ghost px-1"
        aria-label="Semaine précédente"
        onClick={() => go(shiftIsoWeek(ex.isoWeek, -1))}
      >
        ‹
      </button>
      Semaine {weekNumber(ex.isoWeek)} · {ex.label}
      <button
        type="button"
        className="btn btn-sm btn-ghost px-1"
        aria-label="Semaine suivante"
        onClick={() => go(shiftIsoWeek(ex.isoWeek, 1))}
      >
        ›
      </button>
      {current && ex.isoWeek !== current && (
        <button type="button" className="btn btn-sm" onClick={() => go(current)}>
          {ex.isoWeek > current ? '← Cette semaine' : 'Cette semaine →'}
        </button>
      )}
    </span>
  );
}

function eyebrow(ex: Execution) {
  return <WeekNav ex={ex} />;
}

type Sort = 'domain' | 'deadline';

/** Compact view by default: done tasks and the detail line under each task are hidden until asked for. */
function useWeekView() {
  const [showDone, setShowDone] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [sort, setSort] = useState<Sort>('domain'); // user request 28/10/2026: by domain by default
  return { showDone, setShowDone, showDetail, setShowDetail, sort, setSort };
}

/**
 * Visible tasks in the chosen order; done tasks stay at the bottom, ties keep the plan order. D-220: the tasks chosen
 * for today come first; D-213: then those of the focus projects (by focus rank, `focusN`), then the rest.
 */
function useSortedTasks(ex: Execution, view: ReturnType<typeof useWeekView>) {
  const focusRank = new Map(ex.focusBoard.entries.filter((e) => e.focus).map((e) => [e.projectId, e.rank]));
  const n = (t: Row) => (t.projectId && !t.isExperience ? (focusRank.get(t.projectId) ?? null) : null);
  return usePlainSorted(ex, view)
    .map((t, i) => ({ t, i, f: n(t) }))
    .sort((a, b) => Number(b.t.today) - Number(a.t.today) || (a.f ?? 99) - (b.f ?? 99) || a.i - b.i)
    .map((x) => ({ ...x.t, focusN: x.f }));
}

type Placed = Row & { focusN: number | null };
const sectionOf = (t: Placed) => (t.today ? 'today' : t.focusN !== null ? 'focus' : 'rest');

/**
 * « AUJOURD'HUI » (D-220, with what is left of it), « FOCUS » (D-213) and « LE RESTE », each before its first task;
 * no label when everything is « le reste ».
 */
function SectionLabel({ list, i }: { list: Placed[]; i: number }) {
  const section = sectionOf(list[i]!);
  if (i ? section === sectionOf(list[i - 1]!) : section === 'rest') return null;
  const left = list.filter((t) => t.today && !t.done);
  const text = {
    today: [
      "Aujourd'hui",
      ...(left.length
        ? [
            `${left.length} tâche${left.length > 1 ? 's' : ''}`,
            fmtMin(left.reduce((sum, t) => sum + (t.durationMin ?? 0), 0)),
          ]
        : []),
    ].join(' · '),
    focus: 'Focus',
    rest: 'Le reste',
  }[section];
  const color = { today: 'var(--text)', focus: 'var(--primary)', rest: 'var(--text-faint)' }[section];
  return (
    <div className="label-caps text-[11px]" style={{ padding: '10px 20px 4px', color }}>
      {text}
    </div>
  );
}

/** D-220: ☀ — puts a task of the week in « Aujourd'hui », or back to its place. A done task keeps the room only. */
function TodayButton({ t }: { t: Row }) {
  const me = useMe();
  const run = useAction(() => put(`/tasks/${t.taskId}/today`, { today: !t.today }));
  if (t.done) return <span className="flex-none" style={{ width: 28 }} />;
  const label = t.today ? "Retirer d'aujourd'hui" : "Faire aujourd'hui";
  return (
    <button
      type="button"
      className="border-0 bg-transparent cursor-pointer flex-none inline-flex items-center justify-center"
      // 44 px to touch, 28 px in the row.
      style={{
        width: 44,
        height: 44,
        margin: '-10px -8px',
        color: t.today ? 'var(--warn)' : 'var(--text-faint)',
      }}
      disabled={run.isPending || me.data?.canWrite === false}
      aria-pressed={t.today}
      aria-label={label}
      title={label}
      onClick={() => run.mutate(undefined)}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 18 18"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <circle cx="9" cy="9" r="3.4" fill={t.today ? 'currentColor' : 'none'} />
        <path
          d="M9 1.2v2M9 14.8v2M1.2 9h2M14.8 9h2M3.5 3.5l1.4 1.4M13.1 13.1l1.4 1.4M3.5 14.5l1.4-1.4M13.1 4.9l1.4-1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

function usePlainSorted(ex: Execution, view: ReturnType<typeof useWeekView>) {
  const dl = useDomainLookup();
  const rank = new Map(dl.domains.map((d, i) => [d.id, i]));
  const key = (t: Row): [number, string] =>
    view.sort === 'domain'
      ? [t.domainId ? (rank.get(t.domainId) ?? 998) : 999, '']
      : [t.deadline ? 0 : 1, t.deadline ?? ''];
  const tasks = view.showDone ? ex.tasks : ex.tasks.filter((t) => !t.done);
  return tasks
    .map((t, i) => ({ t, i, k: key(t) }))
    .sort(
      (a, b) =>
        Number(a.t.done) - Number(b.t.done) || a.k[0] - b.k[0] || a.k[1].localeCompare(b.k[1]) || a.i - b.i,
    )
    .map((x) => x.t);
}

function ViewToggles({ view }: { view: ReturnType<typeof useWeekView> }) {
  return (
    <span className="flex items-center gap-4 flex-wrap text-[13px]" style={{ color: 'var(--text-muted)' }}>
      <button
        type="button"
        className="border-0 bg-transparent p-0 cursor-pointer underline underline-offset-2"
        style={{ color: 'inherit', font: 'inherit' }}
        title="Changer le tri"
        onClick={() => view.setSort(view.sort === 'domain' ? 'deadline' : 'domain')}
      >
        {view.sort === 'domain' ? 'Tri par domaine' : 'Tri par échéance'}
      </button>
      <label className="flex items-center gap-1.5 cursor-pointer">
        <input type="checkbox" checked={view.showDone} onChange={(e) => view.setShowDone(e.target.checked)} />
        Tâches terminées
      </label>
      <label className="flex items-center gap-1.5 cursor-pointer">
        <input
          type="checkbox"
          checked={view.showDetail}
          onChange={(e) => view.setShowDetail(e.target.checked)}
        />
        Détails
      </label>
    </span>
  );
}

function AllDone({ ex }: { ex: Execution }) {
  const done = ex.tasks.length - ex.remaining;
  return (
    <Empty>
      Tout est fait ({done} tâche{done > 1 ? 's' : ''} terminée{done > 1 ? 's' : ''}).
    </Empty>
  );
}

function WeekDesktop({ ex }: { ex: Execution }) {
  const me = useMe();
  const dl = useDomainLookup();
  const toggle = useToggle();
  const [showBonus, setShowBonus] = useState(false); // V-13: always folded by default, state not remembered
  const [replanOpen, setReplanOpen] = useState(false);
  const [unplannedOpen, setUnplannedOpen] = useState(false);
  const view = useWeekView();
  const tasks = useSortedTasks(ex, view);
  const current = ex.isoWeek === me.data?.currentWeek; // D-220
  const mixRows = useDomainRows(ex.domainMix);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div>
          <Breadcrumb items={[{ label: 'Ma semaine' }]} />
          <PageHeader
            eyebrow={eyebrow(ex)}
            title={
              <span className="flex items-center gap-2">
                Ma semaine
                {ex.focusBoard.entries.some((e) => e.focus) && <WeekCapRewrite isoWeek={ex.isoWeek} />}
              </span>
            }
          />
        </div>
        <WeekFocusCards board={ex.focusBoard} past={!!me.data && ex.isoWeek < me.data.currentWeek} />
      </div>

      {/* D-213: Fait and Expériences on one line under the focus cards (the list stays high on the screen). */}
      <div
        className="card flex items-center gap-x-6 gap-y-2 flex-wrap"
        style={{ borderRadius: 12, padding: '10px 16px' }}
      >
        <span className="flex items-baseline gap-2 flex-wrap">
          <span className="label-caps text-[11px]">Fait</span>
          <span className="mono text-[16px]">{fmtMin(ex.doneMin)}</span>
          {/* The bar of « Fait » (done ÷ budget), kept from the former card. */}
          <span
            className="track inline-block"
            style={{ height: 6, width: 120, background: 'var(--track)', alignSelf: 'center' }}
            title={`${fmtMin(ex.doneMin)} sur ${fmtMin(ex.budget.budgetMin)} de budget`}
          >
            <span
              className="block"
              style={{
                height: 6,
                width: `${Math.min(100, Math.round((ex.doneMin / Math.max(1, ex.budget.budgetMin)) * 100))}%`,
                background: 'var(--text)',
                borderRadius: 999,
              }}
            />
          </span>
          <DriftLine ex={ex} />
        </span>
        <span className="flex items-baseline gap-2 flex-wrap">
          <span className="label-caps text-[11px]">Expériences</span>
          <span className="mono text-[16px]">
            {ex.experiences.done}{' '}
            <span style={{ color: 'var(--text-faint)', fontSize: 13 }}>/ {ex.experiences.target}</span>
          </span>
          <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            cible de {fmtMonthName(ex.experiences.month)}
          </span>
        </span>
        <span className="flex-1" />
        <CaptureSouvenirButton className="link-btn text-[12px]" />
      </div>
      {/* EX-52: a souvenir of the same day (or week) of a past year, discreetly; nothing when there is none. */}
      <OnThisDayCard />
      <section className="card overflow-hidden min-w-0">
        <div
          className="flex justify-between items-baseline gap-3 flex-wrap"
          style={{ padding: '16px 20px', borderBottom: '1px solid var(--divider-2)' }}
        >
          <h2 className="h2">
            À faire · {ex.remaining} tâche{ex.remaining > 1 ? 's' : ''}
          </h2>
          <span className="flex items-center gap-4 flex-wrap">
            <ViewToggles view={view} />
            <UnplannedButton ex={ex} onClick={() => setUnplannedOpen(true)} />
          </span>
        </div>
        {ex.tasks.length === 0 ? (
          <Empty>
            Pas encore de plan pour cette semaine.{' '}
            <Link to="/planifier" search={{ semaine: ex.isoWeek }} className="underline">
              Planifier la semaine
            </Link>
          </Empty>
        ) : tasks.length === 0 ? (
          <AllDone ex={ex} />
        ) : (
          tasks.map((t, i) => (
            <Fragment key={t.taskId}>
              <SectionLabel list={tasks} i={i} />
              <WeekRow
                t={t}
                onToggle={() => toggle.mutate({ id: t.taskId, done: t.done })}
                color={dl.color(t.domainId)}
                domainName={dl.name(t.domainId)}
                detail={view.showDetail}
                choosable={current}
              />
            </Fragment>
          ))
        )}
        <button
          type="button"
          onClick={() => setShowBonus((v) => !v)}
          aria-expanded={showBonus}
          className="w-full flex items-center gap-2.5 border-0 text-left cursor-pointer"
          style={{
            padding: '14px 20px',
            background: 'var(--surface-2)',
            borderTop: '1px solid var(--divider)',
            fontSize: 14,
            color: 'var(--text-faint)',
          }}
        >
          <Chevron open={showBonus} />
          <span>Bonus · {ex.bonusOpen.length}</span>
          <span className="text-[12px]" style={{ color: 'var(--text-ghost)' }}>
            seulement si j'ai du temps ou de l'énergie en plus
          </span>
        </button>
        {showBonus && (
          <div style={{ background: 'var(--surface-2)' }}>
            {ex.bonusOpen.map((b) => (
              <div
                data-ctx-task={b.taskId}
                key={b.taskId}
                className="flex gap-3.5 items-center"
                style={{ padding: '12px 20px', borderTop: '1px solid var(--divider)' }}
              >
                <span className="dot" style={{ background: dl.color(b.domainId) }} />
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <button
                    type="button"
                    className="link-btn text-[15px]"
                    style={{ color: 'var(--text-2)' }}
                    onClick={() => openTask(b.taskId)}
                  >
                    {b.title}
                  </button>
                  {view.showDetail && (
                    <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                      {dl.name(b.domainId)}
                    </span>
                  )}
                </div>
                <ToWeekButton id={b.taskId} />
                {/* Same project column as the week's tasks. */}
                <span
                  className="flex-none truncate text-[13px]"
                  style={{ width: 'clamp(110px, 24%, 240px)', color: 'var(--text-muted)' }}
                  title={b.projectTitle ?? 'Inbox'}
                >
                  <ProjectLink r={b} />
                </span>
                {/* Same fixed width as the week's rows: the project column lines up with theirs. */}
                <span className="flex-none flex items-center justify-end gap-2" style={{ width: 170 }}>
                  <span className="mono text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {fmtMin(b.durationMin)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => toggle.mutate({ id: b.taskId, done: false })}
                  >
                    Fait
                  </button>
                </span>
                {current && <span className="flex-none" style={{ width: 28 }} />}
              </div>
            ))}
            {ex.bonusOpen.length === 0 && <Empty>Aucun bonus en attente.</Empty>}
          </div>
        )}
      </section>

      {/* Delay bars and domains side by side, one line per project / domain (user request 02/11/2026). */}
      <div className="flex flex-wrap gap-4 items-start">
        <section
          className="card flex flex-col gap-2.5 min-w-0"
          style={{ padding: '18px 20px', flex: '3 1 440px' }}
        >
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="h2 flex items-center gap-2">
              Projets du mois
              <InfoTip>{DELAY_HELP}</InfoTip>
            </h2>
            {ex.monthProjects.length > 0 && (
              <button type="button" className="btn btn-sm" onClick={() => setReplanOpen(true)}>
                Replanifier
              </button>
            )}
          </div>
          {ex.monthProjects.length > 0 && <DelayLegend />}
          {ex.monthProjects.length === 0 && (
            <div className="text-[13px]" style={{ color: 'var(--text-faint)' }}>
              Aucun projet coché « projet du mois ».
            </div>
          )}
          {ex.monthProjects.map((p) => (
            <DelayBar
              key={p.projectId}
              title={p.title}
              color={dl.color(p.domainId)}
              deltaMin={p.deltaMin}
              done={p.status === 'done'}
              to={{ id: p.projectId }}
              progress={p}
            />
          ))}
        </section>
        <section
          className="card flex flex-col gap-2.5 min-w-0"
          style={{ padding: '18px 20px', flex: '2 1 320px' }}
        >
          <h2 className="h2">Domaines cette semaine</h2>
          <DomainBars rows={mixRows} scaleMin={ex.budget.budgetMin} />
        </section>
      </div>
      <ReplanPanel open={replanOpen} onClose={() => setReplanOpen(false)} projects={ex.monthProjects} />
      <UnplannedPanel open={unplannedOpen} onClose={() => setUnplannedOpen(false)} />
    </div>
  );
}

/** D-99: « + Fait hors plan », only on the current week (the trace goes to the week of today). */
function UnplannedButton({ ex, onClick, small }: { ex: Execution; onClick: () => void; small?: boolean }) {
  const me = useMe();
  if (me.data?.canWrite === false || ex.isoWeek !== me.data?.currentWeek) return null;
  return (
    <button
      type="button"
      className="btn btn-sm btn-soft-primary"
      onClick={onClick}
      title="Tracer une tâche faite sans être prévue"
      style={small ? { minHeight: 36 } : undefined}
    >
      + Fait hors plan
    </button>
  );
}

/** D-99: what was done outside the plan this week, under « Fait ». */
function DriftLine({ ex }: { ex: Execution }) {
  const d = ex.drift;
  if (!d.unplannedCount) return null;
  return (
    <span
      className="text-[12px]"
      style={{ color: 'var(--text-muted)' }}
      title="Tâches faites sans avoir été prévues"
    >
      dont {fmtMin(d.unplannedMin)} hors plan ({d.unplannedCount})
    </span>
  );
}

export function UnplannedBadge() {
  return (
    <span
      className="text-[11px] font-medium whitespace-nowrap"
      title="Faite sans avoir été prévue cette semaine"
      style={{
        padding: '1px 7px',
        borderRadius: 999,
        border: '1px dashed var(--btn-border)',
        color: 'var(--text-muted)',
      }}
    >
      Hors plan
    </span>
  );
}

function ProjectLink({ r }: { r: Pick<Row, 'projectId' | 'projectTitle'> }) {
  return r.projectId ? (
    <Link to="/projets/$id" params={{ id: r.projectId }}>
      {r.projectTitle}
    </Link>
  ) : (
    <Link to="/inbox">Inbox</Link>
  );
}

function WeekRow({
  t,
  onToggle,
  color,
  domainName,
  detail,
  choosable,
}: {
  t: Row & { focusN?: number | null };
  onToggle: () => void;
  color: string;
  domainName: string;
  detail: boolean;
  /** D-220: this week's tasks can be chosen for today. */
  choosable: boolean;
}) {
  return (
    <div
      data-ctx-task={t.taskId}
      className={`row-line flex gap-3.5 ${detail ? 'items-start' : 'items-center'}`}
      style={{ padding: detail ? '14px 20px' : '10px 20px', opacity: t.done ? 0.65 : 1 }}
    >
      <TaskCheck done={t.done} color={color} onToggle={onToggle} label={t.title} />
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="link-btn text-[16px] font-semibold"
            style={{ color: 'inherit', textDecoration: t.done ? 'line-through' : undefined }}
            onClick={() => openTask(t.taskId)}
          >
            {t.focusN != null && (
              <span style={{ marginRight: 8, verticalAlign: '1px' }}>
                <RankDot n={t.focusN} />
              </span>
            )}
            {t.title}
          </button>
          {t.isExperience && <ExperienceBadge />}
          {t.kind === 'bonus' && <BonusBadge />}
          {t.unplanned && <UnplannedBadge />}
        </div>
        {detail && (
          <>
            <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              <span className="dot" style={{ background: color }} />
              <span className="font-medium" style={{ color: 'var(--text-2)' }}>
                {domainName}
              </span>
            </div>
            {t.why && !t.done && (
              <div className="text-[13px]" style={{ color: 'var(--text-faint)' }}>
                {t.why}
              </div>
            )}
          </>
        )}
        {t.done && <ActualTime taskId={t.taskId} durationMin={t.durationMin} actualMin={t.actualMin} />}
      </div>
      {/* User request 04/11/2026: the project gives the task its context, as a column. */}
      <span
        className="flex-none truncate text-[13px]"
        style={{ width: 'clamp(110px, 24%, 240px)', color: 'var(--text-muted)', paddingTop: detail ? 3 : 0 }}
        title={t.projectTitle ?? 'Inbox'}
      >
        <ProjectLink r={t} />
      </span>
      {/* Fixed width so the project column stays aligned whatever the tag. */}
      <span className="flex-none flex items-center justify-end gap-2" style={{ width: 170 }}>
        <UrgencyTag t={t} />
        <Duration min={t.durationMin} />
      </span>
      {choosable && <TodayButton t={t} />}
    </div>
  );
}

const URGENCY_LABEL = { late: 'En retard', today: "Aujourd'hui" } as const;

/** D-76: discreet tag next to the duration — warning when due within 2 days, stop when due today or late. */
function UrgencyTag({ t, small }: { t: Row; small?: boolean }) {
  if (!t.urgency || !t.deadline) return null;
  const stop = t.urgency !== 'soon';
  const label =
    t.urgency === 'soon' ? (t.daysLeft === 1 ? 'Demain' : `J-${t.daysLeft}`) : URGENCY_LABEL[t.urgency];
  return (
    <span
      className="flex-none inline-flex items-center gap-1 whitespace-nowrap"
      title={`Échéance ${fmtDateShort(t.deadline)}`}
      style={{
        fontSize: small ? 11 : 12,
        fontWeight: 500,
        padding: small ? '2px 7px' : '3px 8px',
        borderRadius: 999,
        border: '1px solid var(--border)',
        color: stop ? 'var(--late-text)' : 'var(--text-muted)',
      }}
    >
      <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12">
        {stop ? (
          <>
            <path d="M4 .8h4L11.2 4v4L8 11.2H4L.8 8V4z" fill="var(--status-red)" opacity="0.85" />
            <rect x="3.2" y="5.3" width="5.6" height="1.4" rx="0.5" fill="var(--surface)" />
          </>
        ) : (
          <>
            <path d="M6 1 11.3 10.5H.7z" fill="var(--warn)" opacity="0.85" strokeLinejoin="round" />
            <rect x="5.35" y="4.2" width="1.3" height="3.4" rx="0.5" fill="var(--surface)" />
            <rect x="5.35" y="8.3" width="1.3" height="1.3" rx="0.6" fill="var(--surface)" />
          </>
        )}
      </svg>
      {label}
    </span>
  );
}

export function Chevron({ open, size = 14 }: { open: boolean; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      style={{ transform: `rotate(${open ? 90 : 0}deg)`, transition: 'transform 0.15s', flex: 'none' }}
    >
      <path
        d="M5 3l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ReplanPanel({
  open,
  onClose,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  projects: Execution['monthProjects'];
}) {
  const dl = useDomainLookup();
  const replan = useAction((id: string) => post(`/projects/${id}/replan`, {}), {
    toast: 'Projet replanifié : le trait rejoint le fait.',
  });
  return (
    <Panel open={open} onClose={onClose} title="Replanifier" side={false} width={520}>
      <p className="m-0 text-[14px]" style={{ color: 'var(--text-muted)' }}>
        J'accepte le retard : le plan du projet est recalé sur le réel, le trait rejoint le fait. Les rapports
        passés gardent la trace.
      </p>
      {projects
        .filter((p) => p.status !== 'done')
        .map((p) => (
          <div key={p.projectId} className="card flex items-center gap-3 p-3">
            <div className="flex-1 min-w-0">
              <DelayBar title={p.title} color={dl.color(p.domainId)} deltaMin={p.deltaMin} progress={p} />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={Math.abs(p.deltaMin) < 15 || replan.isPending}
              onClick={() => replan.mutate(p.projectId)}
            >
              Replanifier
            </button>
          </div>
        ))}
    </Panel>
  );
}

/** iPhone tiles are narrow: "5h30" instead of "5 h 30" (display only). */
const compact = (m: number) => fmtMin(m).replace(/ h ?/, 'h');

function WeekPhone({ ex }: { ex: Execution }) {
  const me = useMe();
  const dl = useDomainLookup();
  const toggle = useToggle();
  const [showBonus, setShowBonus] = useState(false);
  const [adding, setAdding] = useState(false);
  const [unplannedOpen, setUnplannedOpen] = useState(false);
  // Inbox or week plan (user request 01/11/2026); D-176: or an envie.
  const [envie, setEnvie] = useState(false);
  usePageFab('Ajouter', [
    { label: '+ Tâche', run: () => setAdding(true) },
    { label: '+ Envie', run: () => setEnvie(true) },
  ]);
  const view = useWeekView();
  const tasks = useSortedTasks(ex, view);
  const current = ex.isoWeek === me.data?.currentWeek; // D-220
  return (
    <div className="flex flex-col" style={{ gap: 12 }}>
      <div className="flex flex-col gap-1" style={{ padding: '4px 8px 0' }}>
        <div className="eyebrow" style={{ fontSize: 12 }}>
          {eyebrow(ex)}
        </div>
        <h1 className="m-0 font-bold" style={{ fontSize: 28 }}>
          Ma semaine
        </h1>
      </div>
      <div style={{ padding: '0 8px' }}>
        <WeekFocusCards board={ex.focusBoard} past={!!me.data && ex.isoWeek < me.data.currentWeek} />
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', padding: '0 8px' }}
      >
        {[
          ['Fait', compact(ex.doneMin)],
          ['Expé.', `${ex.experiences.done} / ${ex.experiences.target}`],
        ].map(([l, v]) => (
          <div key={l} className="card flex flex-col gap-0.5" style={{ borderRadius: 10, padding: 10 }}>
            <span className="label-caps" style={{ fontSize: 11, letterSpacing: '0.04em' }}>
              {l}
            </span>
            <span className="mono whitespace-nowrap" style={{ fontSize: 16 }}>
              {v}
            </span>
          </div>
        ))}
      </div>
      <div className="card overflow-hidden flex flex-col">
        <div
          className="flex flex-col gap-2"
          style={{ padding: '12px 16px', borderBottom: '1px solid var(--divider-2)' }}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-[15px] font-semibold">
              À faire · {ex.remaining} tâche{ex.remaining > 1 ? 's' : ''}
            </span>
            {/* iPhone (D-107): « Fait hors plan » is the « Hors plan » choice of the « + » button. */}
          </span>
          <ViewToggles view={view} />
          <DriftLine ex={ex} />
        </div>
        {ex.tasks.length === 0 && <Empty>Pas encore de plan pour cette semaine.</Empty>}
        {ex.tasks.length > 0 && tasks.length === 0 && <AllDone ex={ex} />}
        {tasks.map((t, i) => {
          const color = dl.color(t.domainId);
          return (
            <Fragment key={t.taskId}>
              <SectionLabel list={tasks} i={i} />
              <div
                className="row-line flex gap-3 items-start"
                style={{
                  padding: '12px 16px',
                  opacity: t.done ? 0.65 : 1,
                }}
              >
                <TaskCheck
                  done={t.done}
                  color={color}
                  label={t.title}
                  onToggle={() => toggle.mutate({ id: t.taskId, done: t.done })}
                />
                <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                  <span className="text-[15px] font-semibold">
                    <button
                      type="button"
                      className="link-btn"
                      style={{ color: 'inherit', textDecoration: t.done ? 'line-through' : undefined }}
                      onClick={() => openTask(t.taskId)}
                    >
                      {t.title}
                    </button>{' '}
                    {t.unplanned && <UnplannedBadge />}
                  </span>
                  {/* D-256: the title alone on the first line, on the whole width; everything else under it. */}
                  <span className="flex items-center gap-2" style={{ minHeight: 28 }}>
                    {t.focusN != null && <RankDot n={t.focusN} />}
                    <UrgencyTag t={t} small />
                    <Duration min={t.durationMin} small />
                    {/* D-189: the project opens from here. */}
                    {t.projectId ? (
                      <Link
                        to="/projets/$id"
                        params={{ id: t.projectId }}
                        className="text-[13px] truncate flex-1 min-w-0"
                        style={{ color: 'var(--text-muted)', padding: '4px 0' }}
                      >
                        {t.projectTitle}
                      </Link>
                    ) : (
                      <span
                        className="text-[13px] truncate flex-1 min-w-0"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        Inbox
                      </span>
                    )}
                    {current && <TodayButton t={t} />}
                  </span>
                  {view.showDetail && (
                    <span
                      className="text-[12px] flex flex-wrap gap-1.5 items-center"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {[dl.name(t.domainId), t.isExperience ? 'Expérience' : t.why]
                        .filter(Boolean)
                        .join(' · ')}
                      {t.kind === 'bonus' && <BonusBadge />}
                    </span>
                  )}
                  {t.done && (
                    <ActualTime taskId={t.taskId} durationMin={t.durationMin} actualMin={t.actualMin} />
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
        <button
          type="button"
          onClick={() => setShowBonus((v) => !v)}
          aria-expanded={showBonus}
          className="flex items-center gap-2 border-0 text-left cursor-pointer"
          style={{
            padding: '14px 16px',
            minHeight: 48,
            background: 'var(--surface-2)',
            fontSize: 14,
            color: 'var(--text-faint)',
          }}
        >
          <Chevron open={showBonus} />
          Bonus · {ex.bonusOpen.length}
        </button>
        {showBonus &&
          ex.bonusOpen.map((b) => (
            <div
              key={b.taskId}
              className="flex gap-3 items-center"
              style={{
                padding: '10px 16px',
                borderTop: '1px solid var(--divider)',
                background: 'var(--surface-2)',
              }}
            >
              <span className="dot" style={{ background: dl.color(b.domainId) }} />
              <div className="flex-1 min-w-0 flex flex-col">
                <button
                  type="button"
                  className="link-btn text-[14px]"
                  style={{ color: 'var(--text-2)' }}
                  onClick={() => openTask(b.taskId)}
                >
                  {b.title}
                </button>
                {/* Like the week's tasks (D-189): the project under the title opens it. */}
                {b.projectId ? (
                  <Link
                    to="/projets/$id"
                    params={{ id: b.projectId }}
                    className="text-[13px] truncate"
                    style={{ color: 'var(--text-muted)', padding: '2px 0' }}
                  >
                    {b.projectTitle}
                  </Link>
                ) : (
                  <span className="text-[12px] truncate" style={{ color: 'var(--text-faint)' }}>
                    Inbox
                  </span>
                )}
                {view.showDetail && (
                  <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                    {dl.name(b.domainId)} · {fmtMin(b.durationMin)}
                  </span>
                )}
              </div>
              <ToWeekButton id={b.taskId} />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => toggle.mutate({ id: b.taskId, done: false })}
              >
                Fait
              </button>
            </div>
          ))}
      </div>
      <CaptureSheet
        open={adding}
        onClose={() => setAdding(false)}
        isoWeek={ex.isoWeek}
        onUnplanned={() => setUnplannedOpen(true)}
      />
      <UnplannedPanel open={unplannedOpen} onClose={() => setUnplannedOpen(false)} />
      {envie && <EnviePanel onClose={() => setEnvie(false)} />}
    </div>
  );
}
