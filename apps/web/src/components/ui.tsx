// Shared components, values copied from the validated mockups.
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../lib/api.ts';
import { fmtDateShort, fmtMin, isoWeekMonday } from '../lib/format.ts';
import { useDomainLookup, useMe } from '../lib/hooks.ts';

export function DomainDot({ color, size = 8 }: { color: string; size?: number }) {
  return <span className="dot" style={{ background: color, width: size, height: size }} aria-hidden />;
}

/** Task check box: domain colour border, filled when done (G-08: colour on dot and box only). */
export function TaskCheck({
  done,
  color,
  onToggle,
  disabled,
  label,
}: {
  done: boolean;
  color: string;
  onToggle?: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={done ? `Marquer « ${label} » comme à faire` : `Marquer « ${label} » comme fait`}
      aria-pressed={done}
      onClick={onToggle}
      disabled={disabled}
      className="task-check relative flex-none p-0 grid place-items-center cursor-pointer"
      style={{
        width: 26,
        height: 26,
        marginTop: 1,
        borderRadius: 7,
        border: `2px solid ${color}`,
        background: done ? color : 'var(--surface)',
        color: '#fff',
        fontSize: 15,
        fontWeight: 700,
        lineHeight: 1,
      }}
    >
      {/* enlarge the touch target to 44 px without changing the visual */}
      <span className="absolute -inset-[9px]" aria-hidden />
      {done ? '✓' : ''}
    </button>
  );
}

export const ExperienceBadge = () => <span className="badge-experience">Expérience</span>;
export const BonusBadge = () => <span className="badge-bonus">Bonus</span>;
/** D-151: the task is in the plan of this week or of a week ahead (the first one). */
export function PlannedBadge({ week, bonus }: { week: string | null | undefined; bonus?: boolean }) {
  const me = useMe();
  if (!week) return null;
  const current = week === me.data?.currentWeek;
  const monday = fmtDateShort(isoWeekMonday(week));
  // D-207: a « Bonus » is not planned work: it says so, and can still go to « Semaine ».
  if (bonus)
    return (
      <span
        className="badge-bonus"
        title={current ? 'En bonus cette semaine' : `En bonus, semaine du ${monday}`}
      >
        Bonus
      </span>
    );
  return (
    <span
      className="badge-planned"
      title={current ? 'Dans le plan de cette semaine' : `Dans le plan de la semaine du ${monday}`}
    >
      {current ? 'Cette semaine' : `Sem. du ${monday}`}
    </span>
  );
}
export const Duration = ({ min, small }: { min: number | null; small?: boolean }) => (
  <span className="chip-duration flex-none" style={small ? { fontSize: 12, padding: '3px 8px' } : undefined}>
    {min === null ? '?' : fmtMin(min)}
  </span>
);

export function PageHeader({
  eyebrow,
  title,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap justify-between items-end gap-4">
      <div className="flex flex-col gap-1 min-w-0">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="h1">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-3 items-stretch">{actions}</div>}
    </div>
  );
}

export function Kpi({
  label,
  children,
  foot,
  minWidth = 150,
}: {
  label: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  minWidth?: number;
}) {
  return (
    <div className="card flex flex-col gap-1.5" style={{ borderRadius: 12, padding: '12px 16px', minWidth }}>
      <div className="label-caps">{label}</div>
      <div className="mono" style={{ fontSize: 20 }}>
        {children}
      </div>
      {foot}
    </div>
  );
}

/** R-06 in plain words, for the (i) of the delay bars (user request 01/11/2026), laid out to be read quickly. */
export const DELAY_HELP = (
  <>
    <span className="tip-p">
      <b>Pour chaque projet du mois</b>, on compare ce qui est fait à ce qui aurait dû l'être.
    </span>
    <span className="tip-p">
      <b>La période</b> : du début à l'échéance du projet ; sans dates, le mois du projet.
    </span>
    <span className="tip-p">
      <b>Le travail attendu</b> (durée estimée des tâches, hors annulées) est réparti sur la période selon ton{' '}
      <b>temps disponible</b> : le budget de chaque semaine (celui du plan, sinon le budget par défaut), rien
      les jours de vacances. Une grosse semaine attend plus qu'une petite.
    </span>
    <span className="tip-p">
      <b>Jugé à la semaine</b> : est attendu ce qui tombe dans les semaines déjà finies. La semaine en cours
      ne compte qu'à sa fin, dimanche soir : pas de faux retard le mardi.
    </span>
    <span className="tip-p">
      <b>Écart</b> = durée estimée des tâches faites − attendu.
      <span className="tip-li tip-dim">le temps réel passé ne compte pas ;</span>
      <span className="tip-li tip-dim">une tâche sans durée compte 0.</span>
    </span>
    <span className="tip-p">
      <b>Lecture de la barre</b>
      <span className="tip-li">
        toute la barre = tout le travail du projet ; le remplissage = la part faite (%) ;
      </span>
      <span className="tip-li">le trait = ce qui devrait être fait à ce jour ;</span>
      <span className="tip-li">bleu : le remplissage dépasse le trait (avance) ;</span>
      <span className="tip-li">orange : il ne l'atteint pas (retard, l'écart est écrit) ;</span>
      <span className="tip-li">vert : moins de 15 min d'écart, dans les temps.</span>
    </span>
    <span className="tip-p">
      <b>Replanifier</b> repart du jour du recalage et du temps déjà fait : le trait rejoint le fait.
    </span>
  </>
);

/** Columns of the one-line delay bars: title, bar, value (user request 02/11/2026, compact like DomainBars). */
const DELAY_LABEL_W = 'clamp(90px, 32%, 190px)';
const DELAY_VALUE_W = 104;

/** What a D-180 bar draws (absent from reports frozen before 1.5.0, drawn as the old centred bar). */
export interface DelayProgress {
  totalMin?: number;
  doneMin?: number;
  expectedMin?: number;
}

/**
 * The legend of the delay bars, written once above them (user request 01/11/2026). D-180: the progress bars
 * read « done · ahead · late · expected today »; the old centred bars (frozen reports) keep their legend.
 */
export function DelayLegend({ progress = true }: { progress?: boolean }) {
  const chip = (bg: string) => (
    <span
      className="inline-block flex-none"
      style={{ width: 10, height: 6, borderRadius: 999, background: bg }}
    />
  );
  return (
    <div className="flex items-center gap-2.5 text-[11px]" style={{ color: 'var(--text-faint)' }}>
      <span className="flex-none" style={{ width: DELAY_LABEL_W }} />
      {progress ? (
        <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="flex items-center gap-1" style={{ color: 'var(--ahead-text)' }}>
            {chip('var(--ahead-bar)')}avance
          </span>
          <span className="flex items-center gap-1">{chip('var(--ontime-bar)')}dans les temps</span>
          <span className="flex items-center gap-1" style={{ color: 'var(--late-text)' }}>
            {chip('var(--late-bar)')}retard
          </span>
          <span className="flex items-center gap-1">
            <span
              className="inline-block flex-none"
              style={{ width: 2, height: 10, background: 'var(--text)' }}
            />
            attendu à ce jour
          </span>
        </span>
      ) : (
        <span className="flex-1 min-w-0 flex justify-between items-center gap-1">
          <span style={{ color: 'var(--late-text)' }}>← retard</span>
          <span>dans les temps</span>
          <span style={{ color: 'var(--ahead-text)' }}>avance →</span>
        </span>
      )}
      <span className="flex-none" style={{ width: DELAY_VALUE_W }} />
    </div>
  );
}

/** True when the bar can draw the progress of the project (D-180). */
export const hasProgress = (p: DelayProgress) =>
  typeof p.totalMin === 'number' && typeof p.doneMin === 'number' && typeof p.expectedMin === 'number';

/**
 * Delay bar of a month project (R-06), one line: title, bar, value (user request 02/11/2026).
 * D-180 (user request 24/11/2026): the bar is the progress of the project, filled from the left, 0 → 100 % of
 * its work; a vertical line marks what the calendar expects at that date. One colour for the fill (user request
 * 25/11/2026): blue past the line (ahead), orange short of it (late, the gap written), green within 15 min.
 * D-139: a finished project is never « ahead »: full, greyed, « terminé ».
 * Without the progress (reports frozen before 1.5.0): the old centred bar, ±4 h = half bar.
 */
export function DelayBar({
  title,
  color,
  deltaMin,
  done = false,
  to,
  progress,
}: {
  title: string;
  color: string;
  deltaMin: number;
  done?: boolean;
  to?: { id: string };
  progress?: DelayProgress;
}) {
  const late = deltaMin < 0;
  const onTime = Math.abs(deltaMin) < 15;
  const gap = onTime ? '' : `${late ? '−' : '+'}${fmtMin(Math.abs(deltaMin))}`;
  const drawn = progress && hasProgress(progress) && progress.totalMin! > 0 ? progress : null;
  const pct = (m: number) => Math.min(100, Math.max(0, (m / drawn!.totalMin!) * 100));
  const donePct = done ? 100 : drawn ? pct(drawn.doneMin!) : 0;
  const expPct = drawn ? pct(drawn.expectedMin!) : 50;
  const seg = (from: number, to: number, bg: string) =>
    to > from && (
      <div
        className="absolute top-0"
        style={{ height: 8, left: `${from}%`, width: `${to - from}%`, background: bg }}
      />
    );
  const a = (Math.min(Math.abs(deltaMin), 240) / 240) * 50;
  return (
    <div className="flex items-center gap-2.5 text-[13px]" style={done ? { opacity: 0.55 } : undefined}>
      <span className="flex-none flex items-center gap-2 min-w-0" style={{ width: DELAY_LABEL_W }}>
        <DomainDot color={color} />
        {to ? (
          <Link
            to="/projets/$id"
            params={{ id: to.id }}
            className="truncate"
            style={{ color: 'var(--text-2)' }}
            title={title}
          >
            {title}
          </Link>
        ) : (
          <span className="truncate" style={{ color: 'var(--text-2)' }} title={title}>
            {title}
          </span>
        )}
      </span>
      <div
        className="relative flex-1 overflow-visible"
        style={{ height: 8, background: 'var(--track)', borderRadius: 999 }}
        title={
          drawn && !done
            ? `Fait ${fmtMin(drawn.doneMin!)} sur ${fmtMin(drawn.totalMin!)} · attendu à ce jour ${fmtMin(drawn.expectedMin!)}`
            : undefined
        }
      >
        {drawn || done ? (
          <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: 999 }}>
            {seg(
              0,
              donePct,
              done || onTime ? 'var(--ontime-bar)' : late ? 'var(--late-bar)' : 'var(--ahead-bar)',
            )}
          </div>
        ) : (
          !onTime && (
            <div
              className="absolute top-0"
              style={{
                height: 8,
                left: late ? `${50 - a}%` : '50%',
                width: `${a}%`,
                background: late ? 'var(--late-bar)' : 'var(--ahead-bar)',
                borderRadius: 999,
              }}
            />
          )
        )}
        {!done && (
          <div
            className="absolute"
            style={{
              top: -3,
              left: `${expPct}%`,
              width: 2,
              height: 14,
              background: 'var(--text)',
              transform: 'translateX(-1px)',
            }}
          />
        )}
      </div>
      <span className="mono text-right flex-none flex justify-end gap-2" style={{ width: DELAY_VALUE_W }}>
        {done ? (
          <span style={{ color: 'var(--text-muted)' }}>terminé</span>
        ) : (
          <>
            {drawn && <span style={{ color: 'var(--text-muted)' }}>{Math.round(donePct)} %</span>}
            {gap && <span style={{ color: late ? 'var(--late-text)' : 'var(--ahead-text)' }}>{gap}</span>}
          </>
        )}
      </span>
    </div>
  );
}

/** Horizontal bars per domain, in priority order. */
export function DomainBars({
  rows,
  scaleMin,
  labelWidth = 92,
}: {
  rows: { name: string; color: string; minutes: number }[];
  scaleMin?: number;
  labelWidth?: number;
}) {
  const max = scaleMin ?? Math.max(60, ...rows.map((r) => r.minutes));
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-2.5 text-[13px]">
          <span className="flex-none truncate" style={{ width: labelWidth, color: 'var(--text-2)' }}>
            {r.name}
          </span>
          <div className="flex-1 track" style={{ height: 8 }}>
            <div
              style={{
                height: 8,
                width: `${Math.min(100, Math.round((r.minutes / max) * 100))}%`,
                background: r.color,
                borderRadius: 999,
              }}
            />
          </div>
          <span className="mono text-right flex-none" style={{ width: 56, color: 'var(--text-muted)' }}>
            {r.minutes ? fmtMin(r.minutes) : '—'}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Domain mix rows from {domainId, minutes}[] (null = Inbox). */
export function useDomainRows(mix: { domainId: string | null; minutes: number }[]) {
  const dl = useDomainLookup();
  return mix
    .filter((m) => m.domainId !== null || m.minutes > 0)
    .map((m) => ({ name: dl.name(m.domainId), color: dl.color(m.domainId), minutes: m.minutes }));
}

export function Section({
  title,
  aside,
  info,
  children,
  className = '',
  id,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  info?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Anchor (Configuration: the list of blocks at the top of a tab jumps to it). */
  id?: string;
}) {
  return (
    <section
      id={id}
      className={`card flex flex-col gap-4 ${className}`}
      style={{ padding: '18px 20px', scrollMarginTop: 16 }}
    >
      {(title || aside) && (
        <div className="flex justify-between items-baseline gap-3 flex-wrap">
          {title && (
            <h2 className="h2 flex items-center gap-2">
              {title}
              {info && <InfoTip>{info}</InfoTip>}
            </h2>
          )}
          {aside && (
            <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
              {aside}
            </span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="text-[14px] py-6 text-center" style={{ color: 'var(--text-faint)' }}>
      {children}
    </div>
  );
}

export function Loading() {
  return (
    <div className="py-10 text-center text-[14px]" style={{ color: 'var(--text-ghost)' }}>
      Chargement…
    </div>
  );
}

/** `retry`: the error comes from a page that did not load (not from an action). */
export function ErrorBox({ error, retry = true }: { error: unknown; retry?: boolean }) {
  const qc = useQueryClient();
  const again = () => qc.refetchQueries({ predicate: (q) => q.state.status === 'error' });
  return (
    <div
      className="card p-4 text-[14px] flex flex-wrap items-center gap-3"
      style={{ color: 'var(--late-text)' }}
    >
      {(error as Error)?.message ?? 'Erreur'}
      {retry && error instanceof ApiError && error.status >= 500 && (
        <button type="button" className="btn btn-sm" onClick={again}>
          Réessayer
        </button>
      )}
    </div>
  );
}

export function StatusPill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'ok' | 'warn';
}) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--late-text)' : 'var(--text-muted)';
  return (
    <span
      className="text-[12px] font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap flex-none"
      style={{ background: 'var(--bin)', color }}
    >
      {children}
    </span>
  );
}

// Only the top-most open panel reacts to Escape (a confirmation over an edit drawer).
const panelStack: number[] = [];
let panelSeq = 0;

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** The keyboard stays in the open panel: TAB on its last control goes to the first, and back. */
function keepTabInside(e: React.KeyboardEvent<HTMLElement>) {
  // A dialog opened over the panel is inside it: it handles its own keys.
  if (e.key !== 'Tab' || (e.target as HTMLElement).closest('[role="dialog"]') !== e.currentTarget) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (x) => x.tabIndex >= 0 && x.getClientRects().length > 0,
  );
  const [first, last] = [all[0], all.at(-1)];
  if (!first || !last) return;
  const from = document.activeElement;
  if (e.shiftKey ? from === first || from === e.currentTarget : from === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** Enter in a one-line field of an edit drawer (not in a form of its own, nor in a list with search). */
const isLineEnter = (e: React.KeyboardEvent<HTMLElement>) =>
  e.key === 'Enter' &&
  !e.defaultPrevented &&
  !e.nativeEvent.isComposing &&
  e.target instanceof HTMLInputElement &&
  ['text', 'number', 'url'].includes(e.target.type) &&
  e.target.getAttribute('role') !== 'combobox' &&
  !e.target.form &&
  e.target.closest('[role="dialog"]') === e.currentTarget;

/**
 * Side drawer (edits, D-40) or centred dialog (confirmations). Clicking outside or on ✕ calls `onClose`
 * (edit drawers save there, and on Enter in a one-line field); Escape calls `onCancel` (discard), which defaults to `onClose`.
 */
export function Panel({
  open,
  onClose,
  onCancel,
  title,
  children,
  side = true,
  width = 720,
  hint,
}: {
  open: boolean;
  onClose: () => void;
  onCancel?: () => void;
  title: ReactNode;
  children: ReactNode;
  side?: boolean;
  width?: number;
  hint?: ReactNode;
}) {
  const cancel = useRef(onCancel ?? onClose);
  cancel.current = onCancel ?? onClose;
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // The focus enters the panel (the panel itself, not a field: no keyboard popping up on a phone), unless a
  // field took it, and goes back where it was when the panel closes.
  const opener = useRef<Element | null>(null);
  if (!open) opener.current = null;
  else opener.current ??= document.activeElement;
  useEffect(() => {
    if (!open) return;
    let back = opener.current;
    if (!box.current?.contains(document.activeElement)) {
      back = document.activeElement;
      box.current?.focus({ preventScroll: true });
    }
    return () => {
      // Another panel took its place (loading, then the form): it has the focus.
      if (document.activeElement?.closest('[role="dialog"]')) return;
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const id = ++panelSeq;
    panelStack.push(id);
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && panelStack.at(-1) === id) {
        e.stopPropagation();
        cancel.current();
      }
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
      panelStack.splice(panelStack.indexOf(id), 1);
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex"
      style={{ justifyContent: side ? 'flex-end' : 'center', alignItems: side ? 'stretch' : 'flex-start' }}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Fermer"
        className="absolute inset-0 border-0 cursor-default"
        style={{ background: 'rgba(20,20,18,0.28)' }}
        onClick={onClose}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          keepTabInside(e);
          if (hint === SAVE_HINT && isLineEnter(e)) {
            e.preventDefault(); // else the same key press clicks the button that gets the focus back
            onClose();
          }
        }}
        className="relative flex flex-col overflow-hidden"
        style={{
          outline: 'none',
          width: `min(${width}px, 100vw)`,
          background: 'var(--bg)',
          borderLeft: side ? '1px solid var(--border)' : undefined,
          borderRadius: side ? 0 : 14,
          marginTop: side ? 0 : '8vh',
          maxHeight: side ? '100vh' : '84vh',
          boxShadow: '0 10px 40px rgba(0,0,0,0.18)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}
        >
          <div id={titleId} className="h2 min-w-0 truncate">
            {title}
          </div>
          <span className="flex items-center gap-3 flex-none">
            {hint && (
              <span className="panel-hint text-[12px]" style={{ color: 'var(--text-ghost)' }}>
                {hint}
              </span>
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Fermer">
              ✕
            </button>
          </span>
        </div>
        <div className="panel-body overflow-y-auto p-5 flex flex-col gap-4">{children}</div>
      </div>
    </div>
  );
}

/** Hint shown in the header of drawers that save on close. */
export const SAVE_HINT = 'Enregistré en fermant · Échap pour annuler';

/**
 * Small circled « i » that explains a setting (hover, focus or tap). A span, not a button, so that it is never
 * the control targeted by an enclosing <label>. The bubble is rendered in a portal on top of everything
 * (drawers included) and kept inside the viewport.
 */
export function InfoTip({ children }: { children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !ref.current || !pop.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    const w = pop.current.offsetWidth;
    const h = pop.current.offsetHeight;
    const margin = 8;
    const left = Math.min(Math.max(margin, r.left - 8), window.innerWidth - w - margin);
    const below = r.bottom + 6;
    const top = below + h > window.innerHeight - margin ? Math.max(margin, r.top - h - 6) : below;
    setPos({ left, top });
  }, [open]);
  return (
    <span
      ref={ref}
      role="button"
      tabIndex={-1} // a help is read on demand: TAB goes from field to field
      aria-label="Aide"
      aria-expanded={open}
      className="info-tip"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setOpen((o) => !o);
        }
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="8" cy="5" r="0.95" fill="currentColor" />
        <path d="M8 7.3v4.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {open &&
        createPortal(
          <span
            ref={pop}
            role="tooltip"
            className="info-pop"
            style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
          >
            {children}
          </span>,
          document.body,
        )}
    </span>
  );
}

/** Confirmation dialog for irreversible actions (deletion). */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Supprimer',
  onConfirm,
  onClose,
  busy,
  disabled,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <Panel open={open} onClose={onClose} title={title} side={false} width={480}>
      <div className="text-[15px] flex flex-col gap-2">{children}</div>
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="btn btn-danger-solid"
          disabled={busy || disabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Panel>
  );
}

export function Field({
  label,
  children,
  hint,
  info,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  info?: ReactNode;
}) {
  return (
    <label className="field">
      <span className="flex items-center gap-1.5">
        {label}
        {info && <InfoTip>{info}</InfoTip>}
      </span>
      {children}
      {hint && (
        <span className="text-[12px] font-normal" style={{ color: 'var(--text-ghost)' }}>
          {hint}
        </span>
      )}
    </label>
  );
}

export function Tabs<T extends string>({
  value,
  options,
  onChange,
  accent,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  /** D-198: the chosen tab in violet, as the active item of the sidebar (main menus, e.g. Configuration). */
  accent?: boolean;
}) {
  return (
    <div className="inline-flex rounded-lg p-1 gap-1" style={{ background: 'var(--bin)' }} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className="border-0 rounded-md px-3 text-[13px] font-medium cursor-pointer"
          style={{
            minHeight: 34,
            background: value === o.value ? (accent ? 'var(--nav-active)' : 'var(--surface)') : 'transparent',
            color:
              value === o.value ? (accent ? 'var(--nav-active-text)' : 'var(--text)') : 'var(--text-muted)',
            boxShadow: value === o.value ? '0 1px 2px rgba(0,0,0,0.08)' : undefined,
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Multi-select domain filter (several domains at once; none selected = all). */
export function DomainFilter({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const dl = useDomainLookup();
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par domaine">
      <button
        type="button"
        aria-pressed={!value.length}
        onClick={() => onChange([])}
        className="rounded-full text-[13px] cursor-pointer"
        style={{
          minHeight: 32,
          padding: '0 12px',
          border: `1px solid ${value.length ? 'var(--border)' : 'var(--text)'}`,
          background: value.length ? 'var(--surface)' : 'var(--bin)',
          fontWeight: value.length ? 400 : 600,
        }}
      >
        Tous les domaines
      </button>
      {dl.domains.map((d) => {
        const on = value.includes(d.id);
        return (
          <button
            key={d.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d.id) : [...value, d.id])}
            className="flex items-center gap-1.5 rounded-full text-[13px] cursor-pointer"
            style={{
              minHeight: 32,
              padding: '0 12px',
              border: `1px solid ${on ? dl.colorOf(d) : 'var(--border)'}`,
              background: on ? 'var(--bin)' : 'var(--surface)',
              fontWeight: on ? 600 : 400,
            }}
          >
            <span className="dot" style={{ background: dl.colorOf(d) }} />
            {d.name}
          </button>
        );
      })}
    </div>
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Dropdown with search (user request 25/10/2026): type to filter the list, accents and case ignored, updated
 * at each letter. ↑ ↓ to move, Entrée to choose, Échap to close (without closing the surrounding panel).
 */
export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = 'Choisir…',
  ariaLabel,
  emptyLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string; hint?: string }[];
  placeholder?: string;
  ariaLabel?: string;
  /** Adds a first choice with value "" (e.g. « Aucun objectif »). */
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const all = emptyLabel !== undefined ? [{ value: '', label: emptyLabel }, ...options] : options;
  const shown = query ? all.filter((o) => fold(`${o.label} ${o.hint ?? ''}`).includes(fold(query))) : all;
  const selected = all.find((o) => o.value === value);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };
  return (
    <div ref={wrap} className="relative">
      <input
        role="combobox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        value={open ? query : (selected?.label ?? '')}
        placeholder={open ? (selected?.label ?? placeholder) : placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            if (shown[active]) choose(shown[active].value);
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation(); // close the list, not the panel around it
            setOpen(false);
            setQuery('');
          } else if (e.key === 'Tab') setOpen(false);
        }}
        style={{ paddingRight: 32, width: '100%' }}
      />
      <span
        aria-hidden="true"
        className="absolute pointer-events-none"
        style={{
          right: 12,
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-faint)',
          fontSize: 11,
        }}
      >
        ▼
      </span>
      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 p-1 overflow-y-auto rounded-lg"
          style={{
            top: 'calc(100% + 4px)',
            maxHeight: 280,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            boxShadow: '0 8px 24px rgba(0,0,0,.14)',
          }}
        >
          {shown.length === 0 && (
            <div className="px-3 py-2 text-[14px]" style={{ color: 'var(--text-faint)' }}>
              Aucun résultat
            </div>
          )}
          {shown.map((o, i) => (
            <div
              key={o.value || '__empty'}
              role="option"
              tabIndex={-1}
              aria-selected={o.value === value}
              className="px-3 py-2 rounded-md cursor-pointer text-[14px] flex justify-between gap-3"
              style={{
                background: i === active ? 'var(--bin)' : undefined,
                fontWeight: o.value === value ? 600 : 400,
              }}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o.value);
              }}
            >
              <span className="min-w-0 truncate">{o.label}</span>
              {o.hint && (
                <span className="flex-none text-[12px]" style={{ color: 'var(--text-faint)' }}>
                  {o.hint}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Sortable table (user request 25/10/2026): every column header sorts on click, a second click reverses.
 * `cmp` gives one comparator per column; ties fall back to `tie`.
 */
export function useTableSort<T, K extends string>(
  rows: T[],
  cmp: Record<K, (a: T, b: T) => number>,
  initial: NoInfer<K>,
  tie?: (a: T, b: T) => number,
) {
  const [sort, setSort] = useState<{ key: K; desc: boolean }>({ key: initial, desc: false });
  const sorted = [...rows].sort(
    (a, b) => (sort.desc ? -1 : 1) * cmp[sort.key](a, b) || (tie ? tie(a, b) : 0),
  );
  const th = (key: K, label: ReactNode, align: 'left' | 'right' = 'left') => (
    <th
      className="font-semibold text-[12px] uppercase tracking-wide py-2 px-3 cursor-pointer whitespace-nowrap select-none"
      style={{ color: sort.key === key ? 'var(--text)' : 'var(--text-muted)', textAlign: align }}
      aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      tabIndex={0}
      onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }));
        }
      }}
    >
      {label} <span aria-hidden>{sort.key === key ? (sort.desc ? '↑' : '↓') : ''}</span>
    </th>
  );
  return { sorted, th };
}

/** D-98: shown while an AI call runs (everywhere the user waits for the model): three soft dots and a shimmer. */
export function AiWait({ label = 'L’IA réfléchit…' }: { label?: string }) {
  return (
    <span className="ai-wait" role="status" aria-live="polite">
      <AiDots />
      <span className="ai-wait-label">{label}</span>
    </span>
  );
}

/** The dots alone, to put inside a busy button. */
export function AiDots() {
  return (
    <span className="ai-dots" aria-hidden>
      <span />
      <span />
      <span />
    </span>
  );
}

/**
 * Every date field (user request 21/11/2026, D-174): a ✕ empties it. On iPad / iPhone, the « Réinitialiser » of
 * the native picker gives back the field's default value, which React keeps equal to the current one: it never
 * empties it. `required`: no ✕ (a souvenir's first day, the start of a holiday).
 */
export function DateInput({
  value,
  onChange,
  required,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  min?: string;
  max?: string;
  title?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}) {
  const clearable = !required && !!value;
  return (
    <span className="date-input" style={rest.style}>
      <input
        type="date"
        value={value}
        min={rest.min}
        max={rest.max}
        title={rest.title}
        aria-label={rest['aria-label']}
        onChange={(e) => (e.target.value || !required) && onChange(e.target.value)}
        style={clearable ? { paddingRight: 34 } : undefined}
      />
      {clearable && (
        <button
          type="button"
          className="date-clear"
          aria-label="Effacer la date"
          title="Effacer la date"
          onClick={(e) => {
            e.preventDefault();
            onChange('');
          }}
        >
          ✕
        </button>
      )}
    </span>
  );
}

/** › of a fold, turned down once open. */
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
