// D-213: « Focus » of the week (Planifier › Semaine, Ma semaine) and of the month (Planifier › Mois). Everything is
// computed by the API (focus order, pins, shares, cap out of date); the page shows it and sends pins and counts.
import { useEffect, useRef, useState } from 'react';
import { post, put } from '../lib/api.ts';
import { fmtMin } from '../lib/format.ts';
import { toast, useAction, useDomainLookup, useMe } from '../lib/hooks.ts';
import type { MonthFocusBoard, WeekFocusBoard } from '../lib/types.ts';
import { MotiveText } from './cap.tsx';
import { Chevron, Field, InfoTip, Panel, SAVE_HINT } from './ui.tsx';

type Cap = { at: string; outdated: boolean } | null;

/** « lun. 06:00 », Paris time. */
const fmtWritten = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(new Date(iso));

/** D-213: the cap of a scope, rewritten by the AI (↻), or on its own once the focus has changed. */
export function useCapWriter(scope: 'week' | 'month', period: string) {
  const url =
    scope === 'week' ? `/week-plans/${period}/focus/refresh` : `/month-plans/${period}/focus/refresh`;
  return useAction(() => post<{ aiError: string | null }>(url), {
    onSuccess: (r) => {
      if (r.aiError) toast('IA indisponible : le cap reprend les titres des focus.', 'error');
    },
  });
}

/**
 * D-213: once the focus is no longer the one the cap was written for (or nothing is written yet), the cap is
 * rewritten on its own, once per focus seen. Only for a period not past, and when the user may write.
 */
export function useAutoCap(
  writer: ReturnType<typeof useCapWriter>,
  board: { cap: Cap; toWrite: boolean; entries: unknown[] },
  focusKey: string,
  past: boolean,
) {
  const me = useMe();
  const done = useRef<string | null>(null);
  const due = (board.toWrite || !!board.cap?.outdated) && !past && me.data?.canWrite !== false;
  useEffect(() => {
    if (!due || writer.isPending || done.current === focusKey) return;
    done.current = focusKey;
    writer.mutate(undefined);
  }, [due, focusKey, writer]);
}

/** D-213: « Cap à jour · écrit lun. 06:00 » (green) or « Cap à revoir » (orange). */
export function CapBadge({ cap, writing, month }: { cap: Cap; writing: boolean; month?: boolean }) {
  const ok = !!cap && !cap.outdated && !writing;
  const label = writing
    ? 'Cap en cours d’écriture…'
    : ok
      ? `Cap${month ? ' du mois' : ''} à jour · écrit ${fmtWritten(cap!.at)}`
      : 'Cap à revoir';
  return (
    <span
      className="text-[12px] font-medium flex-none"
      style={{
        color: ok ? 'var(--status-green)' : 'var(--status-orange)',
        border: `1px solid color-mix(in srgb, ${ok ? 'var(--status-green)' : 'var(--status-orange)'} 45%, transparent)`,
        borderRadius: 999,
        padding: '1px 8px',
      }}
    >
      ● {label}
    </span>
  );
}

export function RewriteButton({ writer, label }: { writer: ReturnType<typeof useCapWriter>; label: string }) {
  const me = useMe();
  if (me.data?.canWrite === false) return null;
  return (
    <button
      type="button"
      className="icon-btn flex-none"
      onClick={() => writer.mutate(undefined)}
      disabled={writer.isPending}
      aria-label={label}
      title={label}
    >
      <span
        aria-hidden
        className={writer.isPending ? 'spin' : undefined}
        style={{ fontSize: 18, lineHeight: 1 }}
      >
        ↻
      </span>
    </button>
  );
}

/** D-213: ☆ / ★ — pins (or unpins) an element of the focus list. */
export function PinStar({
  pinned,
  onClick,
  disabled,
}: {
  pinned: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  const me = useMe();
  return (
    <button
      type="button"
      className="border-0 bg-transparent p-0 cursor-pointer flex-none"
      style={{ fontSize: 17, lineHeight: 1, color: pinned ? 'var(--warn)' : 'var(--text-faint)' }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled || me.data?.canWrite === false}
      aria-pressed={pinned}
      aria-label={pinned ? 'Désépingler' : 'Épingler en n°1'}
      title={pinned ? 'Désépingler' : 'Épingler en n°1 du focus'}
    >
      {pinned ? '★' : '☆'}
    </button>
  );
}

export function RankDot({ n, pinned }: { n: number; pinned?: boolean }) {
  return (
    <span
      className="mono text-[12px] font-semibold flex-none inline-flex items-center justify-center"
      style={{
        width: 22,
        height: 22,
        borderRadius: 999,
        background: pinned ? 'var(--warn)' : 'var(--primary)',
        color: '#fff',
      }}
    >
      {n}
    </span>
  );
}

/** D-213: background of a focus card: violet, amber once pinned. */
export const focusCardStyle = (pinned: boolean): React.CSSProperties => ({
  background: `color-mix(in srgb, ${pinned ? 'var(--warn)' : 'var(--primary)'} 10%, var(--surface))`,
  border: `1px solid color-mix(in srgb, ${pinned ? 'var(--warn)' : 'var(--primary)'} 35%, transparent)`,
  borderRadius: 12,
  padding: '10px 14px',
});

export const PinnedTag = () => (
  <span className="label-caps text-[10px] flex-none" style={{ color: 'var(--warn)' }}>
    ★ Épinglé
  </span>
);

export const OutTag = () => (
  <span
    className="text-[11px] flex-none"
    style={{
      color: 'var(--text-faint)',
      border: '1px solid var(--btn-border)',
      borderRadius: 999,
      padding: '0 6px',
    }}
  >
    sorti du focus
  </span>
);

/** D-213, D-40: the cap written by hand, one line per focus (closing saves if changed, Escape cancels). */
export function CapPanel({
  scope,
  period,
  lines: initial,
  onClose,
}: {
  scope: 'week' | 'month';
  period: string;
  lines: string[];
  onClose: () => void;
}) {
  const [lines, setLines] = useState(initial);
  const url = scope === 'week' ? `/week-plans/${period}/focus` : `/month-plans/${period}/focus`;
  const save = useAction((v: string[]) => put(url, { items: v }), {
    toast: scope === 'week' ? 'Cap de la semaine enregistré.' : 'Cap du mois enregistré.',
  });
  const close = () => {
    if (lines.join('\n') === initial.join('\n')) return onClose();
    if (!save.isPending) save.mutate(lines, { onSuccess: onClose });
  };
  return (
    <Panel
      open
      onClose={close}
      onCancel={onClose}
      title={scope === 'week' ? 'Cap de la semaine' : 'Cap du mois'}
      hint={SAVE_HINT}
    >
      <p className="m-0 text-[13px]" style={{ color: 'var(--text-faint)' }}>
        Une ligne par focus, dans l’ordre, en quelques mots ; le mot clé entre deux astérisques s’affiche en
        gras.
      </p>
      {lines.map((v, i) => (
        <Field
          key={i}
          label={`Focus ${i + 1}`}
          hint={v.trim() ? <MotiveText text={v} /> : 'ex. Poser le **carrelage**'}
        >
          <input
            value={v}
            maxLength={80}
            autoFocus={!i}
            onChange={(e) => setLines(lines.map((x, j) => (j === i ? e.target.value : x)))}
          />
        </Field>
      ))}
    </Panel>
  );
}

const WEEK_HELP = (
  <>
    <span className="tip-p">
      <b>Les projets du plan, triés par temps prévu</b> : les tâches « Semaine », faites ou non ; les
      expériences sont suivies à part.
    </span>
    <span className="tip-p">
      Les premiers forment le focus, leur nombre se règle dans <u>Configuration › Moteur</u>.{' '}
      <b>Une étoile ★</b>
      fait passer un projet n°1 sans augmenter ce nombre ; elle tombe en fin de semaine.
    </span>
    <span className="tip-p">
      Le cap s’écrit d’après le focus et se réécrit quand le focus change. L’Inbox n’est jamais un focus.
    </span>
  </>
);

/** D-213: « Focus de la semaine » in Planifier › Semaine (left column, like Planifier › Mois). */
export function WeekFocusBlock({ board, past }: { board: WeekFocusBoard; past: boolean }) {
  const dl = useDomainLookup();
  const me = useMe();
  const writer = useCapWriter('week', board.isoWeek);
  const focus = board.entries.filter((e) => e.focus);
  useAutoCap(writer, board, focus.map((e) => e.projectId).join(','), past);
  const pin = useAction((v: { id: string; pinned: boolean }) =>
    put(`/week-plans/${board.isoWeek}/focus/pins`, v),
  );
  const [editing, setEditing] = useState(false);
  const rest = board.entries.filter((e) => !e.focus);
  const canWrite = me.data?.canWrite !== false;
  return (
    <section className="card flex flex-col gap-3" style={{ padding: '18px 20px' }}>
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="h2 flex items-center gap-2">
          Focus de la semaine
          <InfoTip>{WEEK_HELP}</InfoTip>
        </h2>
        {focus.length > 0 && <CapBadge cap={board.cap} writing={writer.isPending} />}
        <span className="flex-1" />
        <RewriteButton writer={writer} label="Réécrire le cap d’après le focus" />
      </div>
      <p className="m-0 text-[13px]" style={{ color: 'var(--text-faint)' }}>
        Épinglés d’abord, puis projets triés par temps prévu.
      </p>
      {board.entries.length === 0 && board.inbox.taskCount === 0 && (
        <span className="text-[14px]" style={{ color: 'var(--text-faint)' }}>
          Rien de prévu : coche des tâches ci-dessous.
        </span>
      )}
      {focus.map((e) => (
        <div key={e.projectId} className="flex flex-col gap-1.5" style={focusCardStyle(e.pinned)}>
          <div className="flex items-center gap-2.5">
            <RankDot n={e.rank} pinned={e.pinned} />
            <button
              type="button"
              className="flex-1 min-w-0 text-left border-0 bg-transparent p-0 font-medium text-[15px]"
              style={{ color: 'var(--text)', cursor: canWrite ? 'pointer' : 'default' }}
              onClick={() => canWrite && setEditing(true)}
              title={canWrite ? 'Modifier le cap' : undefined}
            >
              <MotiveText text={e.capLine ?? e.title} />
            </button>
            {e.pinned && <PinnedTag />}
            <span className="mono text-[13px] flex-none">{fmtMin(e.plannedMin)}</span>
            <span className="mono text-[12px] flex-none" style={{ color: 'var(--text-muted)', width: 36 }}>
              {e.pct} %
            </span>
            <PinStar
              pinned={e.pinned}
              disabled={pin.isPending}
              onClick={() => pin.mutate({ id: e.projectId, pinned: !e.pinned })}
            />
          </div>
          <span className="text-[12px] truncate" style={{ color: 'var(--text-muted)', paddingLeft: 32 }}>
            {e.title}
            {e.objectiveTitle && ` · ${e.objectiveTitle}`} · {e.taskCount} tâche{e.taskCount > 1 ? 's' : ''}
          </span>
          <div className="track" style={{ height: 5, marginLeft: 32 }}>
            <div style={{ height: 5, width: `${e.pct}%`, background: dl.color(e.domainId) }} />
          </div>
        </div>
      ))}
      {(rest.length > 0 || board.inbox.taskCount > 0) && (
        <div className="label-caps text-[11px]" style={{ color: 'var(--text-faint)', marginTop: 4 }}>
          Le reste · ☆ pour épingler
        </div>
      )}
      {rest.map((e) => (
        <RestRow
          key={e.projectId}
          title={e.title}
          minutes={e.plannedMin}
          pct={e.pct}
          color={dl.color(e.domainId)}
          out={e.out}
          star={
            <PinStar
              pinned={false}
              disabled={pin.isPending}
              onClick={() => pin.mutate({ id: e.projectId, pinned: true })}
            />
          }
        />
      ))}
      {board.inbox.taskCount > 0 && (
        <RestRow
          title="Hors projet (Inbox)"
          minutes={board.inbox.plannedMin}
          pct={board.inbox.pct}
          color="var(--text-ghost)"
          star={<span style={{ width: 17 }} className="flex-none" />}
        />
      )}
      {board.totalMin > 0 && (
        <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
          Total {fmtMin(board.totalMin)}, expériences exclues
          {board.experienceMin > 0 && ` (${fmtMin(board.experienceMin)}, suivies à part)`}.
        </span>
      )}
      {editing && (
        <CapPanel
          scope="week"
          period={board.isoWeek}
          lines={focus.map((e) => e.capLine ?? '')}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}

function RestRow({
  title,
  minutes,
  pct,
  color,
  out,
  star,
}: {
  title: string;
  minutes: number;
  pct: number;
  color: string;
  out?: boolean;
  star: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 text-[14px]" style={{ padding: '0 4px' }}>
      {star}
      <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--text-2)' }}>
        {title}
      </span>
      {out && <OutTag />}
      <div className="track flex-none" style={{ height: 4, width: 60 }}>
        <div style={{ height: 4, width: `${pct}%`, background: color }} />
      </div>
      <span className="mono text-[12px] flex-none" style={{ width: 52, textAlign: 'right' }}>
        {fmtMin(minutes)}
      </span>
      <span className="mono text-[12px] flex-none" style={{ color: 'var(--text-muted)', width: 36 }}>
        {pct} %
      </span>
    </div>
  );
}

/**
 * D-213: the focus cards of Ma semaine — no task inside, to keep the list high on the screen.
 * D-262: `foldable` (iPhone) shows one line with the projects; the cards open from it, folded at each visit.
 */
export function WeekFocusCards({
  board,
  past,
  foldable,
}: {
  board: WeekFocusBoard;
  past: boolean;
  foldable?: boolean;
}) {
  const dl = useDomainLookup();
  const me = useMe();
  const writer = useCapWriter('week', board.isoWeek);
  const focus = board.entries.filter((e) => e.focus);
  useAutoCap(writer, board, focus.map((e) => e.projectId).join(','), past);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(!foldable);
  if (!focus.length) return null;
  const canWrite = me.data?.canWrite !== false;
  const cards = (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(240px, 100%), 1fr))` }}
    >
      {focus.map((e) => (
        <button
          key={e.projectId}
          type="button"
          className="flex flex-col gap-1 text-left"
          style={{ ...focusCardStyle(e.pinned), cursor: canWrite ? 'pointer' : 'default' }}
          onClick={() => canWrite && setEditing(true)}
          title={canWrite ? 'Modifier le cap' : undefined}
        >
          <span className="flex items-center gap-2 min-w-0">
            <RankDot n={e.rank} pinned={e.pinned} />
            <span className="label-caps text-[10px]" style={{ color: 'var(--primary)' }}>
              Focus
            </span>
            <span className="dot flex-none" style={{ background: dl.color(e.domainId) }} />
            <span className="text-[12px] truncate" style={{ color: 'var(--text-muted)' }}>
              {e.title}
            </span>
          </span>
          {/* User request 20/12/2026: the tasks of the week of this focus are all done — title struck, greyed. */}
          <span
            className="font-medium text-[15px]"
            style={
              e.leftCount
                ? { color: 'var(--text)' }
                : { color: 'var(--text)', opacity: 0.5, textDecoration: 'line-through' }
            }
          >
            <MotiveText text={e.capLine ?? e.title} />
          </span>
          <span className="text-[12px]" style={{ color: e.leftCount ? 'var(--text-faint)' : 'var(--ok)' }}>
            {e.leftCount
              ? `Reste ${fmtMin(e.leftMin)} · ${e.leftCount} tâche${e.leftCount > 1 ? 's' : ''} cette semaine`
              : '✓ Tâches de la semaine faites'}
          </span>
        </button>
      ))}
      {editing && (
        <CapPanel
          scope="week"
          period={board.isoWeek}
          lines={focus.map((e) => e.capLine ?? '')}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
  if (!foldable) return cards;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="card flex items-center gap-2 text-left cursor-pointer w-full"
        style={{ minHeight: 44, padding: '0 12px', color: 'var(--text-muted)' }}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron open={open} />
        <span className="label-caps text-[11px] flex-none" style={{ color: 'var(--primary)' }}>
          Focus
        </span>
        <span className="flex-1 min-w-0 truncate text-[13px]">
          {!open && focus.map((e) => e.title).join(' · ')}
        </span>
      </button>
      {open && cards}
    </div>
  );
}

/** D-213: ↻ beside the title of Ma semaine (rewrites the cap from the focus). */
export function WeekCapRewrite({ isoWeek }: { isoWeek: string }) {
  const writer = useCapWriter('week', isoWeek);
  return <RewriteButton writer={writer} label="Réécrire le cap d’après le focus" />;
}

export type MonthEntry = MonthFocusBoard['entries'][number];
