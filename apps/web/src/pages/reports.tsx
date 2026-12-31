// Reports (V-08, WF-08): history and frozen report view — mockup rapport-hebdo.dc.html. The page only reads the payload.
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { LivingView } from '../components/living.tsx';
import { BackLink, Breadcrumb, PageError } from '../components/shell.tsx';
import {
  DELAY_HELP,
  DelayBar,
  DelayLegend,
  DomainBars,
  Empty,
  ErrorBox,
  hasProgress,
  InfoTip,
  Loading,
  PageHeader,
  Section,
  Tabs,
} from '../components/ui.tsx';
import { ApiError, get, post } from '../lib/api.ts';
import { fmtDateTime, fmtMin, fmtMonthName, quarterLabel, shiftIsoWeek, weekNumber } from '../lib/format.ts';
import { toast, useAction, useMe, useResolvedTheme, useSettings } from '../lib/hooks.ts';
import type { Report, ReportRow, WeekPayload } from '../lib/types.ts';

const KIND_LABEL = { week: 'Hebdo', month: 'Mensuel', quarter: 'Trimestriel' } as const;
type Kind = keyof typeof KIND_LABEL;

const LIGHT = {
  green: 'var(--status-green)',
  orange: 'var(--status-orange)',
  red: 'var(--status-red)',
} as const;

function periodTitle(kind: Kind, key: string) {
  if (kind === 'week') return `Semaine ${weekNumber(key)} · ${key.slice(0, 4)}`;
  if (kind === 'month')
    return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${key}-15T00:00:00Z`),
    );
  return quarterLabel(key);
}

export function ReportsPage() {
  const [kind, setKind] = useState<Kind>('week');
  const me = useMe();
  const settings = useSettings(); // D-116, D-142: the times set in Configuration
  const list = useQuery({
    queryKey: ['reports', kind],
    queryFn: () => get<ReportRow[]>(`/reports?kind=${kind}`),
  });
  const navigate = useNavigate();
  const lastPeriod = () => {
    const today = me.data!.today;
    if (kind === 'week') return shiftIsoWeek(me.data!.currentWeek, -1);
    const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    if (kind === 'month') return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const q = Math.floor((m - 1) / 3) + 1;
    return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
  };
  const generate = useAction(
    () => post<{ report: Report; created: boolean }>('/reports/generate', { kind, periodKey: lastPeriod() }),
    {
      onSuccess: (r) => navigate({ to: '/rapports/$id', params: { id: r.report.id } }),
    },
  );
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb items={[{ label: 'Rapports' }]} />
        <PageHeader
          eyebrow="Rapports figés · générés automatiquement"
          title="Rapports"
          actions={
            <button
              type="button"
              className="btn"
              onClick={() => generate.mutate(undefined)}
              disabled={!me.data}
            >
              Générer le dernier {KIND_LABEL[kind].toLowerCase()}
            </button>
          }
        />
      </div>
      <Tabs
        value={kind}
        onChange={setKind}
        options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
      />
      <section className="card overflow-hidden">
        {list.isLoading && <Loading />}
        {list.isError && <ErrorBox error={list.error} />}
        {list.data?.length === 0 && (
          <Empty>
            Aucun rapport pour l'instant. Ils se figent seuls : la semaine le dimanche à{' '}
            {settings.data?.['schedule.week_report'].time ?? '…'}, le mois et le trimestre après leur dernier
            jour à {settings.data?.['schedule.reports'].time ?? '…'}.
          </Empty>
        )}
        {list.data?.map((r) => (
          <Link
            key={r.id}
            to="/rapports/$id"
            params={{ id: r.id }}
            className="row-line flex justify-between items-center gap-3 hover:no-underline"
            style={{ padding: '14px 20px' }}
          >
            <span className="text-[15px] font-semibold">{periodTitle(r.kind, r.periodKey)}</span>
            <span className="text-[13px]" style={{ color: 'var(--text-faint)' }}>
              figé le {fmtDateTime(r.generatedAt)}
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}

export function ReportPage({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['report', id], queryFn: () => get<Report>(`/reports/${id}`) });
  if (q.isError && !q.data) return <PageError error={q.error} to="/rapports" />;
  if (!q.data) return <Loading />;
  const r = q.data;
  const crumbs = [
    { label: 'Rapports', to: '/rapports' },
    { label: KIND_LABEL[r.kind], to: '/rapports' },
    { label: periodTitle(r.kind, r.periodKey) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackLink to="/rapports" />
        <Breadcrumb items={crumbs} />
      </div>
      {r.kind === 'week' ? (
        <WeekReport r={r} p={r.payload as WeekPayload} />
      ) : r.kind === 'month' ? (
        <MonthReport r={r} />
      ) : (
        <QuarterReport r={r} />
      )}
    </div>
  );
}

function useGoToPeriod() {
  const navigate = useNavigate();
  return async (kind: Kind, key: string) => {
    try {
      const rep = await get<Report>(`/reports/by-period/${kind}/${key}`);
      navigate({ to: '/rapports/$id', params: { id: rep.id } });
    } catch (e) {
      toast(
        e instanceof ApiError && e.status === 404
          ? `Pas de rapport ${KIND_LABEL[kind].toLowerCase()} pour ${periodTitle(kind, key)}.`
          : 'Erreur',
        'error',
      );
    }
  };
}

const generatedLabel = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Paris',
  }).format(d);
  const time = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(d);
  return `Rapport figé · ${day}, ${time}`;
};

function Hero({ light, title, sentence }: { light: keyof typeof LIGHT; title: string; sentence: string }) {
  return (
    <section className="card flex flex-wrap items-center gap-5" style={{ padding: 24 }}>
      <div
        className="flex-none grid place-items-center"
        style={{ width: 64, height: 64, borderRadius: 999, background: LIGHT[light] }}
      >
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28">
          {light === 'green' && (
            <path
              d="M7 14.5l4.5 4.5L21 9.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {light === 'orange' && <path d="M8 14h12" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />}
          {light === 'red' && (
            <path d="M9 9l10 10M19 9L9 19" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
          )}
        </svg>
      </div>
      <div className="min-w-0 flex flex-col gap-1.5" style={{ flex: '1 1 400px' }}>
        <div className="label-caps">Indicateur global</div>
        <div className="font-bold" style={{ fontSize: 26 }}>
          {title}
        </div>
        <div className="text-[15px]" style={{ color: 'var(--text-2)' }}>
          {sentence}
        </div>
      </div>
    </section>
  );
}

function Tile({
  label,
  dot,
  children,
  foot,
  big,
}: {
  label: string;
  dot?: string;
  children: React.ReactNode;
  foot: React.ReactNode;
  big?: boolean;
}) {
  return (
    <div className="card flex flex-col gap-2" style={{ padding: '18px 20px' }}>
      <div className="flex justify-between items-center">
        <span className="label-caps">{label}</span>
        {dot && <span className="dot" style={{ width: 10, height: 10, background: dot }} />}
      </div>
      <div className={big ? 'mono' : 'font-bold'} style={{ fontSize: big ? 30 : 26 }}>
        {children}
      </div>
      <div className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
        {foot}
      </div>
    </div>
  );
}

const FOCUS_TEXT: Record<string, string> = {
  'Cap tenu': 'la majorité du temps sur les objectifs actifs',
  'Semaine Inbox': 'la majorité du temps sur l’Inbox',
  Dispersé: 'la majorité du temps hors objectif',
  Mixte: 'temps partagé entre objectifs, Inbox et le reste',
  'Rien de fait': 'aucune heure de travail faite',
};

function WeekReport({ r, p }: { r: Report; p: WeekPayload }) {
  const theme = useResolvedTheme();
  const go = useGoToPeriod();
  const color = (x: { colorLight: string; colorDark: string }) =>
    theme === 'dark' ? x.colorDark : x.colorLight;
  const expOk = p.experiences.done >= p.experiences.target;
  return (
    <>
      <PageHeader
        eyebrow={generatedLabel(r.generatedAt)}
        title={p.period.label}
        actions={
          // User request 01/11/2026: « W. 42 » and the four buttons on one line (iPhone).
          <div className="flex gap-2">
            <button
              type="button"
              className="btn whitespace-nowrap"
              title={`Semaine ${weekNumber(p.navigation.previous)}`}
              onClick={() => go('week', p.navigation.previous)}
            >
              ‹ W. {weekNumber(p.navigation.previous)}
            </button>
            <button
              type="button"
              className="btn whitespace-nowrap"
              title={`Semaine ${weekNumber(p.navigation.next)}`}
              onClick={() => go('week', p.navigation.next)}
            >
              W. {weekNumber(p.navigation.next)} ›
            </button>
            <button type="button" className="btn" onClick={() => go('month', p.navigation.month)}>
              Mois
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                go(
                  'quarter',
                  // D-142: like « Mois », the quarter of the Thursday of the week.
                  `${p.navigation.month.slice(0, 4)}-Q${Math.ceil(Number(p.navigation.month.slice(5, 7)) / 3)}`,
                )
              }
            >
              Trimestre
            </button>
          </div>
        }
      />
      <Hero light={p.global.light} title={p.global.title} sentence={p.global.sentence} />

      <section className="card flex flex-col gap-3" style={{ padding: '20px 24px' }}>
        <div className="flex justify-between items-baseline gap-3 flex-wrap">
          <h2 className="h2">Mes réussites</h2>
          <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            Projets réussis et objectifs qui ont avancé · tâches faites : {p.tasksDone.count}
          </span>
        </div>
        {p.successes.length === 0 && (
          <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
            Pas de projet terminé ni d'objectif qui avance cette semaine.
          </div>
        )}
        <ul className="m-0 p-0 list-none flex flex-col gap-3.5">
          {p.successes.map((s) => (
            <li key={s.sentence} className="flex gap-3 items-baseline">
              <span className="dot" style={{ background: color(s) }} />
              <div className="flex flex-col gap-0.5">
                {s.entity.type === 'project' ? (
                  <Link to="/projets/$id" params={{ id: s.entity.id }} className="text-[16px] font-semibold">
                    {s.sentence}
                  </Link>
                ) : (
                  <Link
                    to="/objectifs/$id"
                    params={{ id: s.entity.id }}
                    className="text-[16px] font-semibold"
                  >
                    {s.sentence}
                  </Link>
                )}
                <span className="text-[13px]" style={{ color: 'var(--text-faint)' }}>
                  {s.name} · {s.detail}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <Tile
          label="Tâches terminées"
          big
          foot={`dont ${p.tasksDone.bonus} bonus · ${p.tasksDone.previousWeek} la semaine d'avant`}
        >
          {p.tasksDone.count}
        </Tile>
        <Tile label="Expériences" dot={expOk ? LIGHT.green : LIGHT.orange} big foot={expFoot(p.experiences)}>
          {p.experiences.done}{' '}
          <span style={{ fontSize: 18, color: 'var(--text-faint)' }}>/ {p.experiences.target}</span>
        </Tile>
        <Tile
          label="Focus"
          dot={
            p.focus === 'Cap tenu'
              ? LIGHT.green
              : p.focus === 'Semaine Inbox'
                ? 'var(--text-ghost)'
                : LIGHT.orange
          }
          foot={FOCUS_TEXT[p.focus]}
        >
          {p.focus}
        </Tile>
        <Tile
          label="Rythme"
          dot={p.rhythm.tier === 'OK' ? LIGHT.green : LIGHT.orange}
          foot={`${fmtMin(p.rhythm.doneMin)} faites pour un budget de ${fmtMin(p.rhythm.budgetMin)}${p.rhythm.bonus ? ` · ${p.rhythm.bonus} bonus` : ''}${p.budgetAdjustment ? ` · budget ajusté (au lieu de ${fmtMin(p.budgetAdjustment.defaultMin)})${p.budgetAdjustment.reason ? ` : « ${p.budgetAdjustment.reason} »` : ''}` : ''}`}
        >
          {p.rhythm.tier}
        </Tile>
        <Tile
          label="Évitement"
          dot={p.avoidance.count ? LIGHT.orange : LIGHT.green}
          foot={
            p.avoidance.count
              ? p.avoidance.tasks.map((t) => `« ${t.title} » reportée ${t.postponeCount} fois`).join(' · ')
              : 'aucune tâche reportée 3 fois'
          }
        >
          {p.avoidance.count} tâche{p.avoidance.count > 1 ? 's' : ''}
        </Tile>
      </div>

      <div className="flex flex-wrap gap-6 items-start">
        <section
          className="card flex flex-col gap-[18px] min-w-0"
          style={{ flex: '1 1 520px', padding: '20px 24px' }}
        >
          <div className="flex justify-between items-baseline gap-3">
            <h2 className="h2 flex items-center gap-2">
              Projets du mois
              <InfoTip>{DELAY_HELP}</InfoTip>
            </h2>
          </div>
          {p.delays.length > 0 && <DelayLegend progress={p.delays.every(hasProgress)} />}
          {p.delays.length === 0 && (
            <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
              Aucun projet du mois.
            </div>
          )}
          {p.delays.map((d) => (
            <DelayBar
              key={d.projectId}
              title={d.title}
              color={color(d)}
              deltaMin={d.deltaMin}
              done={'done' in d && !!d.done}
              to={{ id: d.projectId }}
              progress={d}
            />
          ))}
        </section>
        <section
          className="card flex flex-col gap-3 min-w-0"
          style={{ flex: '1 1 420px', padding: '20px 24px' }}
        >
          <h2 className="h2">Heures par domaine</h2>
          <DomainBars
            rows={p.hoursByDomain.map((h) => ({ name: h.name, color: color(h), minutes: h.minutes }))}
            labelWidth={140}
          />
          <div className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            Par ordre de priorité
          </div>
        </section>
      </div>
      {p.estimation && (
        <section className="card flex flex-col gap-3" style={{ padding: '20px 24px' }}>
          <h2 className="h2">Estimé / réel</h2>
          <Estimation e={p.estimation} />
        </section>
      )}
    </>
  );
}

type Estimation = NonNullable<WeekPayload['estimation']>;

/** D-61: estimate vs time actually spent (only tasks whose real time was entered differ from the estimate). */
function Estimation({ e }: { e: Estimation }) {
  if (!e.measuredCount)
    return (
      <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
        Aucun temps réel noté : tout est compté comme estimé. Note-le sur une tâche faite (« temps réel ? »
        dans Ma semaine) quand elle a pris plus ou moins que prévu.
      </div>
    );
  const off = e.ratioPct !== null && (e.ratioPct > 120 || e.ratioPct < 80);
  return (
    <div className="flex flex-col gap-2 text-[14px]">
      <div>
        <span className="font-semibold" style={{ color: off ? LIGHT.orange : undefined }}>
          {e.ratioPct} %
        </span>{' '}
        du temps estimé : {fmtMin(e.spentMin)} passées pour {fmtMin(e.estimatedMin)} prévues ·{' '}
        {e.measuredCount} temps réel{e.measuredCount > 1 ? 's' : ''} noté{e.measuredCount > 1 ? 's' : ''}
        {e.underruns ? ` · ${e.underruns} plus rapide${e.underruns > 1 ? 's' : ''} que prévu` : ''}
      </div>
      {e.overruns.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            Gros dépassements (× 1,5 et plus) : à surveiller pour mieux estimer ou découper
          </span>
          {e.overruns.map((o) => (
            <div key={o.title} className="flex gap-2">
              <span className="flex-1 min-w-0 truncate">{o.title}</span>
              <span className="mono text-[13px]" style={{ color: LIGHT.orange }}>
                {fmtMin(o.estimateMin)} → {fmtMin(o.actualMin)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type AnyPayload = Record<string, any>;

function MonthReport({ r }: { r: Report }) {
  const p = r.payload as AnyPayload;
  const theme = useResolvedTheme();
  const go = useGoToPeriod();
  const color = (x: { colorLight: string; colorDark: string }) =>
    theme === 'dark' ? x.colorDark : x.colorLight;
  return (
    <>
      <PageHeader
        eyebrow={generatedLabel(r.generatedAt)}
        title={`Mois · ${p.period.label}`}
        actions={
          <>
            <button type="button" className="btn" onClick={() => go('month', p.navigation.previous)}>
              ‹ Mois précédent
            </button>
            <button type="button" className="btn" onClick={() => go('month', p.navigation.next)}>
              Mois suivant ›
            </button>
          </>
        }
      />
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <Tile label="Tâches terminées" big foot={`${fmtMin(p.totals.doneMin)} de travail`}>
          {p.totals.tasksDone}
        </Tile>
        <Tile label="Expériences" big foot="vécues ce mois-ci">
          {p.totals.experiences}
          {/* D-154: the monthly target, absent from reports frozen before v1.2 */}
          {'experienceTarget' in p.totals && (
            <span style={{ fontSize: 18, color: 'var(--text-faint)' }}> / {p.totals.experienceTarget}</span>
          )}
        </Tile>
        <Tile label="Semaines en dépassement" big foot="au-delà de 110 % du budget">
          {p.weeksOverBudget}
        </Tile>
        <Tile label="Idées" big foot={`${p.ideas.promoted} promue(s) · ${p.ideas.dropped} abandonnée(s)`}>
          {p.ideas.created}
        </Tile>
      </div>
      <div className="flex flex-wrap gap-6 items-start">
        <Section title="Semaines" className="min-w-0">
          {p.weeks.length === 0 && (
            <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
              Aucun rapport hebdo ce mois-ci.
            </div>
          )}
          {p.weeks.map((w: AnyPayload) => (
            <div key={w.isoWeek} className="flex items-center gap-3 text-[14px]">
              <span
                className="dot"
                style={{ width: 10, height: 10, background: LIGHT[w.light as keyof typeof LIGHT] }}
              />
              <span className="font-medium">S{weekNumber(w.isoWeek)}</span>
              <span style={{ color: 'var(--text-faint)' }}>
                {w.tasksDone} tâches · {fmtMin(w.doneMin)} · {w.focus} · {w.rhythm}
              </span>
            </div>
          ))}
        </Section>
        <Section title="Projets terminés" className="min-w-0">
          {p.projectsFinished.length === 0 && (
            <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
              Aucun.
            </div>
          )}
          {p.projectsFinished.map((x: AnyPayload) => (
            <div key={x.projectId} className="flex items-center gap-2.5 text-[14px]">
              <span className="dot" style={{ background: color(x as never) }} />
              <Link to="/projets/$id" params={{ id: x.projectId }} className="font-medium">
                {x.title}
              </Link>
              <span style={{ color: x.success ? 'var(--ok)' : 'var(--late-text)' }}>
                {x.success ? 'réussi' : 'échec'}
              </span>
            </div>
          ))}
        </Section>
      </div>
      <div className="flex flex-wrap gap-6 items-start">
        <Section title="Journal des expériences" className="min-w-0">
          {p.experiencesJournal.length ? (
            p.experiencesJournal.map((t: string) => (
              <div key={t} className="text-[15px]">
                {t}
              </div>
            ))
          ) : (
            <div className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
              Aucune expérience ce mois-ci.
            </div>
          )}
        </Section>
        <Section title="3 idées à regarder" aside="domaine prioritaire, puis les plus anciennes">
          {p.ideas.surfaced.map((x: AnyPayload) => (
            <div key={x.projectId} className="flex items-center gap-2.5 text-[14px]">
              <span className="dot" style={{ background: color(x as never) }} />
              <Link to="/projets/$id" params={{ id: x.projectId }}>
                {x.title}
              </Link>
            </div>
          ))}
        </Section>
        <Section title="Heures par domaine">
          <DomainBars
            rows={p.hoursByDomain.map((h: AnyPayload) => ({
              name: h.name,
              color: color(h as never),
              minutes: h.minutes,
            }))}
            labelWidth={140}
          />
        </Section>
        {p.estimation && (
          <Section title="Estimé / réel">
            <Estimation e={p.estimation as Estimation} />
          </Section>
        )}
      </div>
    </>
  );
}

interface DriftFacts {
  plannedCount: number;
  plannedDone: number;
  plannedDonePct: number | null;
  unplannedCount: number;
  unplannedMin: number;
  unplannedSharePct: number;
  unplannedTasks: { title: string; projectTitle: string; minutes: number }[];
}

/** D-99, D-257: the drift from the plan over the quarter: what was planned and done, and what was done outside it. */
function Drift({ d }: { d: DriftFacts }) {
  const longest = [...d.unplannedTasks].sort((a, b) => b.minutes - a.minutes).slice(0, 5);
  return (
    <Section
      title={
        <>
          Dérive du plan
          <InfoTip>
            <span className="tip-p">
              <b>Prévu et fait</b> : les tâches mises dans « Semaine » et faites avant la fin du trimestre.
            </span>
            <span className="tip-p">
              <b>Hors plan</b> : le temps passé sur des tâches jamais prévues dans une semaine.
            </span>
          </InfoTip>
        </>
      }
    >
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
        <span>
          Prévu et fait : <b>{d.plannedDonePct === null ? '—' : `${d.plannedDonePct} %`}</b>{' '}
          <span style={{ color: 'var(--text-muted)' }}>
            ({d.plannedDone} tâche{d.plannedDone > 1 ? 's' : ''} sur {d.plannedCount})
          </span>
        </span>
        <span>
          Hors plan : <b>{d.unplannedSharePct} %</b>{' '}
          <span style={{ color: 'var(--text-muted)' }}>
            du temps fait ({fmtMin(d.unplannedMin)}, {d.unplannedCount} tâche{d.unplannedCount > 1 ? 's' : ''}
            )
          </span>
        </span>
      </div>
      {longest.length > 0 && (
        <div className="flex flex-col gap-1 text-[13px]">
          <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            Les plus longues hors plan
          </span>
          {longest.map((t, i) => (
            <div key={`${t.title}-${i}`} className="flex gap-3">
              <span className="flex-1 min-w-0 truncate">
                {t.title} <span style={{ color: 'var(--text-faint)' }}>· {t.projectTitle}</span>
              </span>
              <span className="mono flex-none">{fmtMin(t.minutes)}</span>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function QuarterReport({ r }: { r: Report }) {
  const p = r.payload as AnyPayload;
  const theme = useResolvedTheme();
  const go = useGoToPeriod();
  const color = (x: { colorLight: string; colorDark: string }) =>
    theme === 'dark' ? x.colorDark : x.colorLight;
  return (
    <>
      <PageHeader
        eyebrow={generatedLabel(r.generatedAt)}
        title={`Trimestre · ${quarterLabel(p.period.quarter)}`}
        actions={
          <>
            <button type="button" className="btn" onClick={() => go('quarter', p.navigation.previous)}>
              ‹ Trimestre précédent
            </button>
            <button type="button" className="btn" onClick={() => go('quarter', p.navigation.next)}>
              Trimestre suivant ›
            </button>
          </>
        }
      />
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <Tile label="Objectifs atteints" dot={LIGHT.green} big foot="">
          {p.objectives.achieved}
        </Tile>
        <Tile label="Partiels" dot={LIGHT.orange} big foot="">
          {p.objectives.partial}
        </Tile>
        <Tile label="Ratés / abandonnés" dot={LIGHT.red} big foot="">
          {p.objectives.failed}
        </Tile>
        <Tile label="Encore ouverts" big foot="à statuer en revue">
          {p.objectives.open}
        </Tile>
      </div>
      <div className="flex flex-wrap gap-6 items-start">
        <Section title="Objectifs du trimestre" className="min-w-0">
          {p.objectives.list.map((o: AnyPayload) => (
            <div key={o.id} className="flex items-center justify-between gap-3 text-[14px]">
              <Link to="/objectifs/$id" params={{ id: o.id }} className="font-medium">
                {o.title}
              </Link>
              <span className="mono" style={{ color: 'var(--text-muted)' }}>
                {o.progressPct} %
              </span>
            </div>
          ))}
        </Section>
        <Section title="Méta-objectifs" className="min-w-0">
          {p.metaObjectives.map((m: AnyPayload) => (
            <div key={m.id} className="flex items-center justify-between gap-3 text-[14px]">
              <Link to="/meta-objectifs/$id" params={{ id: m.id }} className="font-medium">
                {m.title}
              </Link>
              <span className="mono" style={{ color: 'var(--text-muted)' }}>
                {m.progressPct} %
              </span>
            </div>
          ))}
        </Section>
      </div>
      {p.drift && <Drift d={p.drift as DriftFacts} />}
      <Section title="Écart priorités / réalité" aside="ordre déclaré · heures réelles">
        {p.priorityGap.map((h: AnyPayload) => (
          <div key={h.name} className="flex items-center gap-3 text-[13px]">
            <span className="mono flex-none" style={{ width: 28, color: 'var(--text-faint)' }}>
              #{h.declaredRank}
            </span>
            <span className="dot" style={{ background: color(h as never) }} />
            <span className="flex-none" style={{ width: 150 }}>
              {h.name}
            </span>
            <span className="mono" style={{ color: 'var(--text-muted)' }}>
              {fmtMin(h.minutes)} · {h.sharePct} % · réel #{h.realRank || '—'}
            </span>
          </div>
        ))}
      </Section>
      <Section title="Journal des expériences">
        {p.experiencesJournal.length ? (
          p.experiencesJournal.map((t: string) => <div key={t}>{t}</div>)
        ) : (
          <div style={{ color: 'var(--text-faint)' }}>Aucune.</div>
        )}
      </Section>
      {/* D-167: frozen from v1.3 on; older quarter reports have no « Vivre ». */}
      {p.living && <LivingView v={p.living} />}
    </>
  );
}

/** D-154: the month of the target; a report frozen before v1.2 kept its sliding window. */
function expFoot(e: { month?: string; windowWeeks?: number }) {
  return e.month ? `cible de ${fmtMonthName(e.month)}` : `sur les ${e.windowWeeks} dernières semaines`;
}
