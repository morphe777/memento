// D-203: one « Enregistrer » per Configuration tab, at the bottom and always visible. Each block of the tab tells
// the bar what it changed and how to save it; the button saves them all, one after the other.
import { useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import {
  createContext,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { ApiError } from '../lib/api.ts';
import { toast } from '../lib/hooks.ts';

export interface SaveEntry {
  dirty: boolean;
  /** False: the change cannot be saved as it is (the bar says so and waits). */
  valid?: boolean;
  save: () => Promise<unknown>;
}
type Ref = MutableRefObject<SaveEntry>;
const Ctx = createContext<{ register: (id: string, ref: Ref | null) => void; notify: () => void } | null>(
  null,
);

/** The bar itself: also used alone by the settings tabs. */
export function SaveBar({
  dirty,
  busy,
  invalid,
  onSave,
}: {
  dirty: boolean;
  busy?: boolean;
  invalid?: boolean;
  onSave: () => void;
}) {
  // Like the draft of the Plan view (D-104): warn before leaving the tab with unsaved changes.
  useBlocker({
    shouldBlockFn: () =>
      !window.confirm('Des réglages de cet onglet ne sont pas enregistrés. Quitter et les perdre ?'),
    enableBeforeUnload: dirty,
    disabled: !dirty,
  });
  return (
    <div
      className="save-bar flex items-center gap-3"
      style={{
        position: 'sticky',
        zIndex: 5,
        padding: '10px 0',
        background: 'var(--bg)',
        borderTop: '1px solid var(--border)',
      }}
    >
      <button type="button" className="btn btn-primary" onClick={onSave} disabled={busy || invalid}>
        Enregistrer
      </button>
      <span className="text-[13px]" style={{ color: invalid ? 'var(--status-red)' : 'var(--text-faint)' }}>
        {invalid
          ? 'Une valeur est à corriger avant d’enregistrer.'
          : dirty
            ? 'Des réglages de cet onglet ne sont pas enregistrés.'
            : 'Tout est enregistré.'}
      </span>
    </div>
  );
}

/** A tab whose blocks save through one bar at its bottom. */
export function SaveScope({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Ref>());
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const register = useCallback((id: string, ref: Ref | null) => {
    if (ref) entries.current.set(id, ref);
    else entries.current.delete(id);
    bump();
  }, []);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const list = [...entries.current.values()].map((r) => r.current);
  const dirty = list.filter((e) => e.dirty);
  const invalid = dirty.some((e) => e.valid === false);
  const saveAll = async () => {
    setBusy(true);
    try {
      for (const e of dirty) await e.save();
      toast('Réglages enregistrés.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Erreur', 'error');
    } finally {
      await qc.invalidateQueries();
      setBusy(false);
    }
  };
  return (
    <Ctx.Provider value={{ register, notify: bump }}>
      {children}
      <SaveBar dirty={dirty.length > 0} busy={busy} invalid={invalid} onSave={saveAll} />
    </Ctx.Provider>
  );
}

/** A block registers what it would save; the bar shows it and saves it. */
export function useSaveEntry(id: string, entry: SaveEntry) {
  const ctx = useContext(Ctx);
  const ref = useRef(entry);
  ref.current = entry;
  useEffect(() => {
    ctx?.register(id, ref);
    return () => ctx?.register(id, null);
  }, [ctx, id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-render the bar when what it shows changes
  useEffect(() => ctx?.notify(), [entry.dirty, entry.valid]);
}
