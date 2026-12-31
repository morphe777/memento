// D-115: a task typed in plain French. The API reads the text while typing (debounced) and on submit; what it
// recognised is shown as chips under the field, a chip's × gives its words back to the title.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { post } from '../lib/api.ts';
import type { NaturalKind, ParsedTask } from '../lib/types.ts';
import { InfoTip } from './ui.tsx';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** `inbox`: recurrence, #domain and « cette semaine » are read too (DM-41: not for a project task). */
export function useNaturalTask(text: string, inbox: boolean) {
  const [ignore, setIgnore] = useState<NaturalKind[]>([]);
  const typed = useDebounced(text, 200);
  // A new text after a reset (empty field) starts with nothing undone.
  useEffect(() => {
    if (!text.trim()) setIgnore([]);
  }, [text]);
  const q = useQuery({
    queryKey: ['task-parse', typed, inbox, ignore],
    queryFn: () => post<ParsedTask>('/tasks/parse', { text: typed, inbox, ignore }),
    enabled: !!typed.trim(),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const parsed = text.trim() && q.data ? q.data : null;
  return {
    parsed,
    undo: (k: NaturalKind) => setIgnore((l) => (l.includes(k) ? l : [...l, k])),
    /** On submit: the text as it is now, not as it was 200 ms ago. */
    parseNow: () => post<ParsedTask>('/tasks/parse', { text, inbox, ignore }),
  };
}

/** D-228: the lines of a pasted list; one line (or none) is a plain title. */
export const taskLines = (text: string) => text.split('\n').filter((l) => l.trim());
export const isTaskList = (text: string) => text.includes('\n');
export const tasksAdded = (n: number) => `${n} tâche${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}`;

/** D-228: a task title; pasting several lines turns it into a list to check, one task per line. */
export function TaskTitleField({
  value,
  onChange,
  placeholder,
  label = placeholder,
  id,
  style,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  id?: string;
  style?: CSSProperties;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  const list = useRef<HTMLTextAreaElement>(null);
  const many = isTaskList(value);
  const was = useRef(many);
  // The field changes shape under the cursor: keep the focus, at the end of the text.
  useEffect(() => {
    if (was.current === many) return;
    was.current = many;
    const el = many ? list.current : input.current;
    el?.focus();
    el?.setSelectionRange(value.length, value.length);
  }, [many]);
  return many ? (
    <textarea
      ref={list}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={Math.min(12, value.split('\n').length + 1)}
      aria-label="Une tâche par ligne"
      style={{ ...style, resize: 'vertical' }}
    />
  ) : (
    <input
      ref={input}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text').replace(/\r\n?/g, '\n');
        if (taskLines(text).length < 2) return; // the browser pastes a single line as usual
        e.preventDefault();
        const { selectionStart: a, selectionEnd: b } = e.currentTarget;
        onChange(value.slice(0, a ?? value.length) + text.trim() + value.slice(b ?? value.length));
      }}
      placeholder={placeholder}
      aria-label={label}
      enterKeyHint="done"
      style={style}
    />
  );
}

export function TaskListHint() {
  return (
    <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
      Une tâche par ligne. Dates et durées sont lues dans chaque ligne ; le reste vient des champs.
    </span>
  );
}

const KIND_LABEL: Record<NaturalKind, string> = {
  date: 'Échéance',
  recurrence: 'Répète',
  duration: 'Durée',
  domain: 'Domaine',
  week: 'Semaine',
};

/** The « i » and the chips, under a task field. */
export function NaturalBar({
  parsed,
  onUndo,
  inbox,
  hint = false,
}: {
  parsed: ParsedTask | null;
  onUndo: (k: NaturalKind) => void;
  inbox: boolean;
  /** Show a short example while nothing is recognised. */
  hint?: boolean;
}) {
  const parts = parsed?.parts ?? [];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-faint)' }}>
      <NaturalHelp inbox={inbox} />
      {parts.length === 0 && hint && (
        <span>{inbox ? 'demain · tous les lundis · 15 min · #maison' : 'demain · le 14 nov. · 30 min'}</span>
      )}
      {parts.map((p) => (
        <span
          key={p.kind}
          className="inline-flex items-center gap-1"
          title={p.warning ? `${p.text} — ${p.warning}` : p.text}
          style={{
            padding: '2px 4px 2px 8px',
            borderRadius: 999,
            background: 'var(--chip)',
            color: 'var(--text-2)',
            border: p.warning ? '1px solid var(--warn)' : '1px solid transparent',
            maxWidth: '100%',
          }}
        >
          <span style={{ color: 'var(--text-faint)' }}>{KIND_LABEL[p.kind]}</span>
          <span className="truncate font-medium">{p.label}</span>
          {p.warning && (
            <span className="truncate" style={{ color: 'var(--warn)' }}>
              · {p.warning}
            </span>
          )}
          <button
            type="button"
            onClick={() => onUndo(p.kind)}
            aria-label={`Annuler : ${p.text} reste dans le titre`}
            title="Annuler : les mots restent dans le titre"
            className="border-0 bg-transparent cursor-pointer flex-none"
            style={{ padding: '0 4px', color: 'var(--text-faint)', fontSize: 14, lineHeight: 1 }}
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

export function NaturalHelp({ inbox }: { inbox: boolean }) {
  const li = (k: string, v: string) => (
    <span className="tip-li">
      <b>{k}</b> {v}
    </span>
  );
  return (
    <InfoTip>
      <span className="tip-p">
        <b>Écris la tâche comme tu la dis.</b> Ce qui est reconnu sort du titre et s'affiche en pastille.
      </span>
      <span className="tip-p">
        {li('Quand', "aujourd'hui, demain, vendredi, le 14, 14 nov., 14/11, dans 3 jours, fin du mois")}
        {inbox &&
          li(
            'Répète',
            'tous les jours, chaque lundi, les mardis et jeudis, chaque mois le 5, chaque année le 14 nov.',
          )}
        {li('Durée', '5 min, 15 min, 1h, 1h30 (arrondie : 5, 15, 30 min, 1 h, 2 h)')}
        {inbox && li('Domaine', '#santé, #maison')}
        {inbox && li('Semaine', '« cette semaine » : dans le plan de la semaine')}
      </span>
      <span className="tip-p">
        Pastille orange : à vérifier (deux dates, durée arrondie, domaine inconnu). Garder tel quel :{' '}
        <b>"entre guillemets"</b>. Le <b>×</b> d'une pastille rend ses mots au titre.
      </span>
      <span className="tip-p">
        <b>Colle plusieurs lignes</b> : une tâche par ligne, à relire avant d'ajouter.
      </span>
    </InfoTip>
  );
}
