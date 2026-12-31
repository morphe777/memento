// Planifier › Mois (D-43): choose the month projects against the time available. Everything is computed by the
// API (GET /month-plans/{month}); the page only sends the choices back (POST /projects/{id}/month).
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { AiProposeButton } from '../components/ai.tsx';
import { MotiveText } from '../components/cap.tsx';
import {
  CapBadge,
  CapPanel,
  focusCardStyle,
  OutTag,
  PinnedTag,
  PinStar,
  RankDot,
  RewriteButton,
  useAutoCap,
  useCapWriter,
} from '../components/focus.tsx';
import { FoldButton, PlanAlerts, PlanTime, useFold } from '../components/plan-parts.tsx';
import {
  DomainBars,
  Empty,
  ErrorBox,
  InfoTip,
  Loading,
  PageHeader,
  Panel,
  Section,
  useDomainRows,
} from '../components/ui.tsx';
import { ApiError, get, post, put } from '../lib/api.ts';
import { fmtDate, fmtMin, fmtMonthName, quarterLabel } from '../lib/format.ts';
import { useAction, useDomainLookup, useMe } from '../lib/hooks.ts';
import type { MonthFocusBoard, MonthPlanningPage } from '../lib/types.ts';

type Row = MonthPlanningPage['chosen'][number];

const monthLabel = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

export function MonthPlanPage({ mois, tabs }: { mois?: string; tabs: React.ReactNode }) {
  const me = useMe();
  const month = mois ?? me.data?.today.slice(0, 7);
  const q = useQuery({
    queryKey: ['month-plan', month],
    queryFn: () => get<MonthPlanningPage>(`/month-plans/${month}`),
    enabled: !!month,
  });
  if (q.isError) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading />;
  return <MonthPlan page={q.data} tabs={tabs} />;
}

/** D-191: discreet marker of the month being planned, like the week's (D-116). */
function MonthTag({ month, current }: { month: string; current: string }) {
  const n =
    (Number(month.slice(0, 4)) - Number(current.slice(0, 4))) * 12 +
    Number(month.slice(5, 7)) -
    Number(current.slice(5, 7));
  const label =
    n === 0
      ? 'en cours'
      : n === 1
        ? 'prochain'
        : n > 1
          ? `dans ${n} mois`
          : n === -1
            ? 'dernier'
            : `il y a ${-n} mois`;
  const tone =
    n === 0
      ? { color: 'var(--primary)', borderColor: 'var(--primary)' }
      : n === 1
        ? { color: 'var(--text-muted)', borderColor: 'var(--border)' }
        : { color: 'var(--text-faint)', borderColor: 'transparent' };
  return (
    <span
      className="flex-none text-[11px] font-medium normal-case"
      style={{
        ...tone,
        border: '1px solid',
        borderRadius: 999,
        padding: '0 7px',
        lineHeight: '18px',
        letterSpacing: 0,
      }}
    >
      {label}
    </span>
  );
}

function MonthPlan({ page, tabs }: { page: MonthPlanningPage; tabs: React.ReactNode }) {
  const me = useMe();
  const navigate = useNavigate();
  const mixRows = useDomainRows(page.mix);
  const [gaps, setGaps] = useState<{ title: string; items: { code: string; label: string }[] } | null>(null);
  // D-192: a project of the current month is extended to this one, not moved here.
  const choose = useAction((v: { row: Row; month: string | null; bonus?: boolean }) =>
    v.row.running || v.row.extended
      ? post(`/projects/${v.row.id}/extend`, { on: !!v.month })
      : post(`/projects/${v.row.id}/month`, { month: v.month, bonus: v.bonus }),
  );
  const toggle = (row: Row, on: boolean, bonus = false) =>
    choose.mutate(
      { row, month: on ? page.month : null, bonus },
      {
        onError: (e) => {
          if (e instanceof ApiError && Array.isArray(e.details))
            setGaps({ title: row.title, items: e.details as never });
        },
      },
    );
  const go = (m: string) => navigate({ to: '/planifier', search: { vue: 'mois', mois: m } });
  const [chosenOpen, toggleChosen] = useFold('memento.month.fold.chosen');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        {tabs}
        <PageHeader
          eyebrow={
            <span className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-sm btn-ghost px-1"
                aria-label="Mois précédent"
                onClick={() => go(page.navigation.previous)}
              >
                ‹
              </button>
              {monthLabel(page.month)} · {quarterLabel(page.quarter)}
              {me.data && <MonthTag month={page.month} current={me.data.today.slice(0, 7)} />}
              <button
                type="button"
                className="btn btn-sm btn-ghost px-1"
                aria-label="Mois suivant"
                onClick={() => go(page.navigation.next)}
              >
                ›
              </button>
            </span>
          }
          title="Planifier le mois"
          actions={<AiProposeButton scope="month" period={page.month} disabled={page.isPast} />}
        />
      </div>
      <MonthTime page={page} />
      <div className="flex flex-wrap gap-6 items-start">
        <div className="min-w-0" style={{ flex: '3 1 420px' }}>
          <QuarterObjectives page={page} />
        </div>
        <div className="min-w-0 flex flex-col gap-6" style={{ flex: '2 1 300px' }}>
          {/* F1 (D-138): the balance of effort between the domains, above the alerts. */}
          <Section
            title="Répartition prévue"
            info={
              <>
                <span className="tip-p">Le temps par domaine, dans l'ordre de tes priorités :</span>
                <span className="tip-f">
                  fait ce mois-ci + reste des projets du mois + Inbox à échéance ce mois-ci
                </span>
                <span className="tip-p">Les expériences comptent ici.</span>
              </>
            }
          >
            <DomainBars rows={mixRows} />
          </Section>
          <PlanAlerts alerts={page.alerts} okWord="valider le mois" />
        </div>
      </div>
      <section className="bin flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <FoldButton open={chosenOpen} onClick={toggleChosen} what="les projets du mois" />
          <h2 className="h2-bin">Projets du mois</h2>
          <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {page.chosen.filter((r) => !r.bonus).length} · {fmtMin(page.budget.plannedMin)} de travail restant
            {page.chosen.some((r) => r.bonus) && ` · ${page.chosen.filter((r) => r.bonus).length} en bonus`}
          </span>
          <InfoTip>
            <span className="tip-p">
              <b>Bonus</b> : un projet du mois à avancer seulement s'il reste du temps.
            </span>
            <span className="tip-li">
              il ne compte ni dans la charge, ni dans les retards, ni dans les alertes ;
            </span>
            <span className="tip-li">
              ses tâches sont proposées en Bonus dans <u>Planifier › Semaine</u>.
            </span>
          </InfoTip>
        </div>
        {chosenOpen && (
          <div className="card overflow-hidden">
            {page.chosen.length === 0 && <Empty>Aucun projet choisi pour ce mois.</Empty>}
            {[...page.chosen]
              .sort((a, b) => Number(a.bonus) - Number(b.bonus))
              .map((r) => (
                <ProjectRow key={r.id} r={r} chosen disabled={page.isPast} onToggle={toggle} />
              ))}
          </div>
        )}
      </section>
      <Backlog page={page} onToggle={toggle} />
      <Panel
        open={!!gaps}
        onClose={() => setGaps(null)}
        title={`« ${gaps?.title} » n'est pas complet`}
        side={false}
        width={480}
      >
        <p className="m-0 text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Il manque :
        </p>
        <ul className="m-0 pl-5 flex flex-col gap-1 text-[15px]">
          {gaps?.items.map((g) => (
            <li key={g.code}>{g.label}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/** Time of the month (D-108), in the banner shared with Planifier › Semaine. */
function MonthTime({ page }: { page: MonthPlanningPage }) {
  const b = page.budget;
  const daysOff = page.weeks.reduce((a, w) => a + w.daysOff, 0); // D-250
  return (
    <PlanTime
      title="Temps du mois"
      info={
        <>
          <span className="tip-p">
            <b>Capacité</b> = budget de chaque semaine (ajusté dans <u>Planifier › Semaine</u>, sinon le
            budget par défaut), au prorata de ses jours dans le mois, vacances retirées.
          </span>
          <span className="tip-p">
            <b>Fait</b> = tout ce que tu as fait ce mois-ci (projets, Inbox, hors plan) : ça a consommé de la
            capacité.
          </span>
          <span className="tip-p">
            <b>Prévu</b> = travail restant des projets du mois + tâches Inbox à échéance ce mois-ci (réservées
            d'office).
          </span>
        </>
      }
      doneMin={b.spentMin}
      usedMin={b.spentMin + b.neededMin}
      totalMin={b.capacityMin}
      overMin={b.overMin}
      overText="retire un projet ou étale-le"
      detail={
        <>
          <span>Capacité du mois : {fmtMin(b.capacityMin)}</span>
          {daysOff > 0 && (
            <span>
              Vacances : {daysOff} jour{daysOff > 1 ? 's' : ''} sans temps disponible
            </span>
          )}
          {b.spentMin > 0 && <span>Déjà fait ce mois-ci : {fmtMin(b.spentMin)}</span>}
          <span>Projets du mois : {fmtMin(b.plannedMin)}</span>
          {b.inboxReserveMin > 0 && <span>Inbox à échéance : {fmtMin(b.inboxReserveMin)}</span>}
          {page.weeks.some((w) => w.reason) && (
            <span>
              Semaines ajustées :{' '}
              {page.weeks
                .filter((w) => w.reason)
                .map((w) => `S${Number(w.isoWeek.slice(-2))} (${w.reason})`)
                .join(', ')}
            </span>
          )}
        </>
      }
    />
  );
}

type Focus = MonthPlanningPage['objectives'][number]['focus'];
/** D-191: the progress bar takes the colour of the tag (« En cours » in violet). */
const FOCUS: Record<Focus, { label: string; color: string; bg: string; bar: string }> = {
  critical: { label: 'Critique', color: '#fff', bg: 'var(--status-red)', bar: 'var(--status-red)' },
  finish: { label: 'Presque fini', color: '#fff', bg: 'var(--status-green)', bar: 'var(--status-green)' },
  at_risk: {
    label: 'À risque',
    color: 'var(--text)',
    bg: 'var(--status-orange)',
    bar: 'var(--status-orange)',
  },
  on_track: { label: 'En cours', color: 'var(--primary)', bg: 'transparent', bar: 'var(--primary)' },
  can_wait: {
    label: 'Peut attendre',
    color: 'var(--text-faint)',
    bg: 'transparent',
    bar: 'var(--text-ghost)',
  },
  no_path: { label: 'Sans chemin', color: 'var(--text-faint)', bg: 'transparent', bar: 'var(--text-ghost)' },
  done: { label: 'Terminé', color: 'var(--ok)', bg: 'transparent', bar: 'var(--ok)' },
};

/** D-191: the colour code in the « i »: the colour of the badge and of the bar. */
function Swatch({ focus }: { focus: Focus }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 10,
        height: 10,
        borderRadius: 3,
        marginRight: 2,
        verticalAlign: '-1px',
        background: FOCUS[focus].bar,
      }}
    />
  );
}

const OBJECTIVES_HELP = (
  <>
    <span className="tip-p">
      <b>Les points ●●●</b> : la criticité, que tu choisis dans la fiche de l'objectif.
      <span className="tip-li">●●● critique ;</span>
      <span className="tip-li">●●○ moyenne ;</span>
      <span className="tip-li">●○○ faible.</span>
      Plus il y en a, plus ses tâches montent dans la proposition du lundi.
    </span>
    <span className="tip-p">
      <b>Le pourcentage</b> : la part du travail estimé du chemin déjà faite.
    </span>
    <span className="tip-f">% = durées des tâches faites ÷ toutes les durées</span>
    <span className="tip-p">
      « 2 / 5 projets » compte les projets terminés du chemin. 0 % : rien de fait encore, ou des tâches sans
      durée.
    </span>
    <span className="tip-p">
      <b>Les objectifs sont triés</b> du plus urgent au moins urgent. <b>La couleur</b> du badge et de la
      barre d'avancement dit où il en est :
      <span className="tip-li">
        <Swatch focus="critical" /> <b>Critique</b> : échéance dépassée, ou criticité 3 / échéance dans moins
        d'un mois sans projet ce mois-ci ;
      </span>
      <span className="tip-li">
        <Swatch focus="finish" /> <b>Presque fini</b> : au plus 4 h de travail (8 h si 75 % fait) — un petit
        effort et il est atteint ;
      </span>
      <span className="tip-li">
        <Swatch focus="at_risk" /> <b>À risque</b> : plus de travail que de temps d'ici l'échéance (même en
        n'y consacrant que lui) ;
      </span>
      <span className="tip-li">
        <Swatch focus="on_track" /> <b>En cours</b> : un projet du mois le fait avancer ;
      </span>
      <span className="tip-li">
        <Swatch focus="can_wait" /> <b>Peut attendre</b> : rien ce mois-ci, ni urgent ni critique.
      </span>
    </span>
    <span className="tip-p tip-dim">Si tu ne peux pas tout faire : prends dans l'ordre de la liste.</span>
  </>
);

/**
 * D-108: the quarter objectives sorted by where they stand. D-213: « Focus du mois » — the first N (pinned ones
 * first) as focus cards with their cap line, the others in compact lines under « Le reste du trimestre ».
 */
function QuarterObjectives({ page }: { page: MonthPlanningPage }) {
  const q = useQuery({
    queryKey: ['month-focus', page.month],
    queryFn: () => get<MonthFocusBoard>(`/month-plans/${page.month}/focus`),
  });
  const board = q.data;
  const me = useMe();
  const writer = useCapWriter('month', page.month);
  const focus = board?.entries.filter((e) => e.isFocus) ?? [];
  const empty = { cap: null, toWrite: false, entries: [] };
  useAutoCap(writer, board ?? empty, focus.map((e) => e.id).join(','), page.isPast);
  const pin = useAction((v: { id: string; pinned: boolean }) =>
    put(`/month-plans/${page.month}/focus/pins`, v),
  );
  const [editing, setEditing] = useState(false);
  const canWrite = me.data?.canWrite !== false;
  const rest = board?.entries.filter((e) => !e.isFocus) ?? [];
  const done = page.objectives.filter((o) => o.focus === 'done');
  return (
    <Section
      title="Objectifs du trimestre · Focus du mois"
      info={OBJECTIVES_HELP}
      aside={
        board && (
          <span className="flex items-center gap-2 flex-wrap">
            {focus.length > 0 && <CapBadge cap={board.cap} writing={writer.isPending} month />}
            <RewriteButton writer={writer} label="Réécrire le cap du mois d’après le focus" />
          </span>
        )
      }
    >
      {page.objectives.length === 0 && (
        <span className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
          Aucun objectif sur ce trimestre.
        </span>
      )}
      {focus.length > 0 && (
        <p className="m-0 text-[13px]" style={{ color: 'var(--text-faint)' }}>
          Ordre d’urgence de Mémento ; une étoile ★ fait passer un objectif n°1. Si tu ne peux pas tout faire
          : prends dans l’ordre.
        </p>
      )}
      {focus.map((o) => {
        const f = FOCUS[o.focus];
        return (
          <div key={o.id} className="flex flex-col gap-1.5" style={focusCardStyle(o.pinned)}>
            <div className="flex items-center gap-2 flex-wrap">
              <RankDot n={o.rank} pinned={o.pinned} />
              <FocusTag focus={o.focus} />
              <Link
                to="/objectifs/$id"
                params={{ id: o.id }}
                className="font-medium text-[14px] min-w-0"
                // Not enough room next to the dots: they go to the next line, the title keeps its width.
                style={{ flex: '1 1 160px', overflowWrap: 'anywhere' }}
              >
                {o.title}
              </Link>
              {o.pinned && <PinnedTag />}
              <span
                className="mono text-[12px] flex-none"
                style={{ color: 'var(--text-faint)' }}
                title={`Criticité ${o.criticality}/3`}
              >
                {'●'.repeat(o.criticality)}
                {'○'.repeat(3 - o.criticality)} · {fmtDate(o.deadline)}
              </span>
              <PinStar
                pinned={o.pinned}
                disabled={pin.isPending}
                onClick={() => pin.mutate({ id: o.id, pinned: !o.pinned })}
              />
            </div>
            <button
              type="button"
              className="text-left border-0 bg-transparent p-0 text-[14px]"
              style={{ color: 'var(--text-2)', cursor: canWrite ? 'pointer' : 'default', paddingLeft: 30 }}
              onClick={() => canWrite && setEditing(true)}
              title={canWrite ? 'Modifier le cap du mois' : undefined}
            >
              {o.capLine ? (
                <MotiveText text={o.capLine} />
              ) : (
                <span style={{ color: 'var(--text-faint)' }}>Cap du mois à écrire</span>
              )}
            </button>
            <div className="flex items-center gap-2.5" style={{ paddingLeft: 30 }}>
              <div className="track flex-1" style={{ height: 6 }}>
                <div style={{ height: 6, width: `${o.workPct}%`, background: f.bar }} />
              </div>
              <span className="mono text-[12px] flex-none" style={{ color: 'var(--text-muted)' }}>
                {o.workPct} % · {o.pathDone}/{o.pathTotal} projet{o.pathTotal > 1 ? 's' : ''}
              </span>
            </div>
            <ObjectiveHint o={o} />
          </div>
        );
      })}
      {(rest.length > 0 || done.length > 0) && (
        <div className="label-caps text-[11px]" style={{ color: 'var(--text-faint)', marginTop: 4 }}>
          Le reste du trimestre · ☆ pour épingler
        </div>
      )}
      {[...rest, ...done.map((o) => ({ ...o, rank: 0, isFocus: false, pinned: false, out: false }))].map(
        (o) => (
          <div
            key={o.id}
            className="flex items-center gap-2 flex-wrap text-[14px]"
            style={{ padding: '0 4px' }}
          >
            {o.focus === 'done' ? (
              <span style={{ width: 17 }} className="flex-none" />
            ) : (
              <PinStar
                pinned={false}
                disabled={pin.isPending}
                onClick={() => pin.mutate({ id: o.id, pinned: true })}
              />
            )}
            <FocusTag focus={o.focus} />
            <Link to="/objectifs/$id" params={{ id: o.id }} className="flex-1 min-w-0 truncate">
              {o.title}
            </Link>
            {o.out && <OutTag />}
            <span className="mono text-[12px] flex-none" style={{ color: 'var(--text-faint)' }}>
              {'●'.repeat(o.criticality)}
              {'○'.repeat(3 - o.criticality)} · {fmtDate(o.deadline)}
            </span>
            <span className="mono text-[12px] flex-none" style={{ color: 'var(--text-muted)', width: 40 }}>
              {o.workPct} %
            </span>
          </div>
        ),
      )}
      {editing && (
        <CapPanel
          scope="month"
          period={page.month}
          lines={focus.map((o) => o.capLine ?? '')}
          onClose={() => setEditing(false)}
        />
      )}
    </Section>
  );
}

function FocusTag({ focus }: { focus: Focus }) {
  const f = FOCUS[focus];
  return (
    <span
      className="text-[11px] font-semibold flex-none"
      style={{
        color: f.color,
        background: f.bg,
        border:
          f.bg === 'transparent'
            ? `1px solid ${focus === 'on_track' ? 'var(--primary)' : 'var(--btn-border)'}`
            : 0,
        borderRadius: 999,
        padding: '1px 8px',
      }}
    >
      {f.label}
    </span>
  );
}

/** The reason line under an objective (D-108), unchanged. */
function ObjectiveHint({ o }: { o: MonthPlanningPage['objectives'][number] }) {
  return (
    <span
      className="text-[12px]"
      style={{
        paddingLeft: 30,
        color:
          o.focus === 'critical'
            ? 'var(--status-red)'
            : o.focus === 'at_risk'
              ? 'var(--late-text)'
              : 'var(--text-muted)',
      }}
    >
      {o.reason}
      {o.monthProjects > 0 && ` · ${o.monthProjects} projet${o.monthProjects > 1 ? 's' : ''} ce mois-ci`}
      {!o.covered && o.readyProjects > 0
        ? ` · ${o.readyProjects} prêt${o.readyProjects > 1 ? 's' : ''} à choisir`
        : ''}
      {o.unestimated > 0 && ` · ${o.unestimated} tâche${o.unestimated > 1 ? 's' : ''} sans durée`}
    </span>
  );
}

type Sort = 'domain' | 'deadline';
type Toggle = (r: Row, on: boolean, bonus?: boolean) => void;

/**
 * D-103: the ready projects in two boxes — those of the quarter (in a quarter objective, or due within the
 * quarter) and the others — sorted by domain or by deadline, like Ma semaine.
 */
function Backlog({ page, onToggle }: { page: MonthPlanningPage; onToggle: Toggle }) {
  const dl = useDomainLookup();
  const [sort, setSort] = useState<Sort>(() => {
    try {
      return localStorage.getItem('memento.month.sort') === 'deadline' ? 'deadline' : 'domain';
    } catch {
      return 'domain';
    }
  });
  const choose = (v: Sort) => {
    setSort(v);
    try {
      localStorage.setItem('memento.month.sort', v);
    } catch {
      // private mode: not remembered
    }
  };
  const rank = new Map(dl.domains.map((d, i) => [d.id, i]));
  const sorted = page.candidates
    .map((r, i) => ({ r, i }))
    .sort((a, b) =>
      sort === 'domain'
        ? (rank.get(a.r.domainId ?? '') ?? 999) - (rank.get(b.r.domainId ?? '') ?? 999) || a.i - b.i
        : Number(!a.r.deadline) - Number(!b.r.deadline) ||
          (a.r.deadline ?? '').localeCompare(b.r.deadline ?? '') ||
          a.i - b.i,
    )
    .map((x) => x.r);
  const ofQuarter = (r: Row) =>
    r.inQuarterObjective || (!!r.deadline && quarterOfDate(r.deadline) === page.quarter);
  const folds = {
    quarter: useFold('memento.month.fold.quarter'),
    other: useFold('memento.month.fold.other'),
  };
  const boxes = [
    {
      key: 'quarter',
      title: 'Projets du trimestre',
      info: (
        <>
          Projets prêts <b>rattachés à un objectif de {quarterLabel(page.quarter)}</b>, ou dont la deadline
          tombe dans ce trimestre.
        </>
      ),
      rows: sorted.filter(ofQuarter),
      empty: 'Aucun projet prêt pour ce trimestre.',
    },
    {
      key: 'other',
      title: 'Autres projets prêts',
      info: (
        <>
          <span className="tip-p">Le reste du backlog : projets prêts sans objectif du trimestre.</span>
          <span className="tip-p">
            <b>Un projet incomplet ne peut pas être choisi</b> : complète-le d'abord.
          </span>
        </>
      ),
      rows: sorted.filter((r) => !ofQuarter(r)),
      empty: 'Aucun autre projet prêt.',
    },
  ];
  return (
    <>
      {boxes.map((b) => {
        const [open, toggle] = folds[b.key as keyof typeof folds];
        return (
          <section key={b.key} className="bin flex flex-col gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <FoldButton open={open} onClick={toggle} what={b.title.toLowerCase()} />
              <h2 className="h2-bin">{b.title}</h2>
              <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {b.rows.length}
              </span>
              <InfoTip>{b.info}</InfoTip>
              <span className="flex-1" />
              {b.key === 'quarter' && (
                <button
                  type="button"
                  className="border-0 bg-transparent p-0 cursor-pointer underline underline-offset-2 text-[13px]"
                  style={{ color: 'var(--text-muted)' }}
                  title="Changer le tri (les deux listes)"
                  onClick={() => choose(sort === 'domain' ? 'deadline' : 'domain')}
                >
                  {sort === 'domain' ? 'Tri par domaine' : 'Tri par échéance'}
                </button>
              )}
            </div>
            {open && (
              <div className="card overflow-hidden">
                {b.rows.length === 0 && <Empty>{b.empty}</Empty>}
                {b.rows.map((r) => (
                  <ProjectRow key={r.id} r={r} chosen={false} disabled={page.isPast} onToggle={onToggle} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

const quarterOfDate = (d: string) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;

function ProjectRow({
  r,
  chosen,
  disabled,
  onToggle,
}: {
  r: Row;
  chosen: boolean;
  disabled: boolean;
  onToggle: Toggle;
}) {
  const dl = useDomainLookup();
  const incomplete = r.gaps.length > 0;
  const done = r.status === 'done';
  // An extended project shows « ✓ Prolongé », in bonus or not.
  const main = chosen && (!r.bonus || r.extended);
  return (
    <div
      className="row-line flex flex-wrap items-center gap-3"
      style={{
        padding: '12px 16px',
        background: r.bonus ? 'var(--row-bonus)' : chosen ? 'var(--row-week)' : 'var(--surface)',
        opacity: done ? 0.6 : 1,
      }}
    >
      <span className="dot" style={{ background: dl.color(r.domainId) }} />
      <div className="min-w-0 flex flex-col gap-0.5" style={{ flex: '1 1 220px' }}>
        <Link to="/projets/$id" params={{ id: r.id }} className="text-[15px] font-semibold">
          {r.title}
        </Link>
        <span className="text-[12px] flex flex-wrap gap-x-2" style={{ color: 'var(--text-faint)' }}>
          <span>{dl.name(r.domainId)}</span>
          {r.objectiveTitle && (
            <span style={{ color: r.inQuarterObjective ? 'var(--text-2)' : undefined }}>
              · Objectif : {r.objectiveTitle}
            </span>
          )}
          {r.deadline && !chosen && <span>· échéance {fmtDate(r.deadline)}</span>}
          {r.carriedOver && <span style={{ color: 'var(--late-text)' }}>· non terminé le mois dernier</span>}
          {(r.extended || r.running) && r.monthFlag && (
            <span style={{ color: 'var(--text-2)' }}>
              · {r.extended ? 'suite de' : 'en cours en'} {fmtMonthName(r.monthFlag)}
            </span>
          )}
          {incomplete && !chosen && (
            <Link to="/projets/$id" params={{ id: r.id }} style={{ color: 'var(--status-red)' }}>
              · à compléter ({r.gaps.length})
            </Link>
          )}
          {done && <span>· terminé</span>}
        </span>
      </div>
      <span className="mono text-[13px] flex-none" style={{ color: 'var(--text-muted)' }}>
        {fmtMin(r.remainingMin)}
        {r.doneMin > 0 && <span style={{ color: 'var(--text-ghost)' }}> · {fmtMin(r.doneMin)} fait</span>}
      </span>
      {!done && (
        <button
          type="button"
          className={chosen ? 'btn btn-sm' : 'btn btn-sm'}
          disabled={disabled || (!chosen && incomplete)}
          aria-pressed={main}
          onClick={() => onToggle(r, !main)}
          style={{
            minWidth: 110,
            fontWeight: 600,
            background: main ? 'var(--primary)' : undefined,
            color: main ? 'var(--primary-text)' : undefined,
            borderColor: main ? 'var(--primary)' : undefined,
          }}
          title={!chosen && incomplete ? 'Complète le projet d’abord' : undefined}
        >
          {r.extended ? '✓ Prolongé' : r.running ? '+ Prolonger' : main ? '✓ Ce mois' : '+ Ce mois'}
        </button>
      )}
      {/* D-208: only with spare time. A project extended or running keeps the choice of its own month. */}
      {!done && !r.extended && !r.running && (
        <button
          type="button"
          className="btn btn-sm flex-none"
          disabled={disabled || (!chosen && incomplete)}
          aria-pressed={r.bonus}
          onClick={() => onToggle(r, !r.bonus, true)}
          style={{
            background: r.bonus ? 'var(--bin)' : 'var(--surface)',
            color: 'var(--text-2)',
            borderColor: r.bonus ? 'var(--text-ghost)' : 'var(--border)',
          }}
          title={!chosen && incomplete ? 'Complète le projet d’abord' : undefined}
        >
          {r.bonus ? '✓ Bonus' : 'Bonus'}
        </button>
      )}
    </div>
  );
}
